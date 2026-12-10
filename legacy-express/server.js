require("dotenv").config();

const express = require("express");
const mysql = require("mysql2/promise");
const crypto = require("node:crypto");

const app = express();
const port = Number(process.env.PORT || 3001);
const pool = mysql.createPool({
  host: process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || "root",
  password: process.env.DB_PASSWORD || "",
  database: process.env.DB_NAME || "roomwatch",
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
});

const sessions = new Map();
const cancelledReservations = new Set();
const roomStatuses = new Map();
const scheduleInstructors = new Map();
const timeValue = (value) => {
  const [hours, minutes] = String(value).split(":").map(Number);
  return hours * 60 + minutes;
};
const minutesToTime = (value) =>
  `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
const readableTime = (value) => {
  const hour = Math.floor(value / 60);
  const minute = value % 60;
  return `${hour % 12 || 12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "AM" : "PM"}`;
};
const dayNumber = (date) => {
  const day = new Date(`${date}T12:00:00`).getDay();
  return day === 0 ? 7 : day;
};
const today = () => {
  const date = new Date();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
};
const makePassword = (password) => {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
};
const checkPassword = (password, stored) => {
  const [kind, salt, hash] = String(stored).split("$");
  if (kind !== "scrypt" || !salt || !hash) return false;
  const actual = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return (
    actual.length === expected.length &&
    crypto.timingSafeEqual(actual, expected)
  );
};
const publicUser = (user) => ({
  id: user.user_id,
  name: user.full_name,
  email: user.email,
  role: user.role,
});
const fail = (status, message) => Object.assign(new Error(message), { status });

app.use(express.json());
app.use((req, res, next) => {
  const token = String(req.headers.authorization || "").replace(
    /^Bearer\s+/i,
    "",
  );
  req.user = sessions.get(token) || null;
  req.token = token;
  next();
});

const requireUser = (req, res, next) => {
  if (!req.user)
    return res.status(401).json({ error: "Please sign in to continue." });
  next();
};
const requireStaff = (req, res, next) => {
  if (!req.user)
    return res.status(401).json({ error: "Please sign in to continue." });
  if (req.user.role !== "staff")
    return res.status(403).json({ error: "Staff access is required." });
  next();
};
const route = (handler) => (req, res, next) =>
  Promise.resolve(handler(req, res, next)).catch(next);

async function listRooms() {
  const [rows] = await pool.query(
    "SELECT room_id AS id, room_number AS name, seats, computers FROM rooms ORDER BY room_number",
  );
  return rows.map((room) => ({
    ...room,
    status: roomStatuses.get(room.id) || "active",
  }));
}

async function blocksFor(roomId, date, skipReservationId = 0, includePending = true) {
  const day = dayNumber(date);
  const reservationStatuses = includePending
    ? "('pending', 'approved')"
    : "('approved')";
  const [classes] = await pool.execute(
    "SELECT start_time AS startTime, end_time AS endTime, section AS subject FROM class_schedules WHERE room_id = ? AND day_of_week = ? ORDER BY start_time",
    [roomId, day],
  );
  const [reservations] = await pool.execute(
    `SELECT start_time AS startTime, end_time AS endTime, status FROM reservations WHERE room_id = ? AND request_date = ? AND status IN ${reservationStatuses} AND reserve_id <> ? ORDER BY start_time`,
    [roomId, date, skipReservationId],
  );
  return [
    ...classes.map((item) => ({ ...item, state: "inuse" })),
    ...reservations.map((item) => ({
      ...item,
      state: item.status === "approved" ? "reserved" : "inuse",
    })),
  ].sort((a, b) => timeValue(a.startTime) - timeValue(b.startTime));
}

function hasOverlap(blocks, start, end) {
  return blocks.some(
    (block) =>
      timeValue(block.startTime) < end && timeValue(block.endTime) > start,
  );
}

async function roomAvailability(room, date) {
  const blocks = await blocksFor(room.id, date, 0, false);
  const opening = 7 * 60;
  const closing = 19 * 60;
  const isToday = date === today();
  const clock = new Date();
  const now = isToday
    ? Math.max(opening, Math.min(clock.getHours() * 60 + clock.getMinutes(), closing))
    : opening;
  const active = blocks.find(
    (block) =>
      timeValue(block.startTime) <= now && timeValue(block.endTime) > now,
  );
  const state =
    room.status === "maintenance" ? "maintenance" : active?.state || "free";
  let nextOpen = now;
  for (const block of blocks) {
    const start = Math.max(opening, timeValue(block.startTime));
    const end = Math.min(closing, timeValue(block.endTime));
    if (end <= nextOpen) continue;
    if (start > nextOpen) break;
    nextOpen = Math.max(nextOpen, end);
  }
  const nextBlock = blocks.find(
    (block) =>
      timeValue(block.startTime) >= nextOpen &&
      timeValue(block.startTime) < closing,
  );
  const timeline = [];
  let cursor = opening;
  for (const block of blocks) {
    const start = Math.max(opening, timeValue(block.startTime));
    const end = Math.min(closing, timeValue(block.endTime));
    if (start > cursor)
      timeline.push({ start: cursor, end: start, state: "free" });
    if (end > start) timeline.push({ start, end, state: block.state });
    cursor = Math.max(cursor, end);
  }
  if (cursor < closing)
    timeline.push({ start: cursor, end: closing, state: "free" });
  const label =
    state === "free"
      ? isToday ? "Free now" : "Free at opening"
      : state === "reserved"
        ? isToday ? "Reserved now" : "Reserved at opening"
        : state === "maintenance"
          ? "Under maintenance"
          : isToday ? "In use now" : "In use at opening";
  const note =
    state === "maintenance"
      ? "Unavailable while this lab is under maintenance"
      : state === "free"
        ? nextBlock
          ? `Free until ${readableTime(timeValue(nextBlock.startTime))}`
          : "Free for the rest of the day"
        : nextOpen < closing
          ? nextBlock
            ? `Available ${readableTime(nextOpen)} to ${readableTime(timeValue(nextBlock.startTime))}`
            : `Available ${readableTime(nextOpen)} to ${readableTime(closing)}`
          : "No more openings today";
  return {
    ...room,
    state,
    badge: label,
    note,
    nextAvailableAt: nextOpen < closing ? minutesToTime(nextOpen) : null,
    timeline,
  };
}

async function seedDatabase() {
  const [userRows] = await pool.query("SELECT COUNT(*) AS total FROM users");
  if (userRows[0].total === 0) {
    const demos = [
      ["Alex Faculty", "faculty1@roomwatch.test", "faculty123", "faculty"],
      ["Sam Student", "student@roomwatch.test", "student123", "student"],
      ["Casey Staff", "staff@roomwatch.test", "staff123", "staff"],
    ];
    for (const [name, email, password, role] of demos) {
      await pool.execute(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        [name, email, makePassword(password), role],
      );
    }
  }
  const [roomRows] = await pool.query("SELECT COUNT(*) AS total FROM rooms");
  if (roomRows[0].total === 0) {
    const rooms = [
      ["COMLAB 201", 40, 40],
      ["COMLAB 202", 35, 35],
      ["COMLAB 203", 30, 30],
      ["COMLAB 204", 45, 45],
    ];
    for (const [name, seats, computers] of rooms) {
      await pool.execute(
        "INSERT INTO rooms (room_number, seats, computers, capacity) VALUES (?, ?, ?, ?)",
        [name, seats, computers, seats],
      );
    }
  }
  const legacyRoomNames = [
    ["CL 1", "COMLAB 201"],
    ["CL 2", "COMLAB 202"],
    ["CL 3", "COMLAB 203"],
    ["CL 4", "COMLAB 204"],
  ];
  for (const [legacyName, roomName] of legacyRoomNames) {
    await pool.execute(
      "UPDATE rooms SET room_number = ? WHERE room_number = ?",
      [roomName, legacyName],
    );
  }
  const [scheduleRows] = await pool.query(
    "SELECT COUNT(*) AS total FROM class_schedules",
  );
  if (scheduleRows[0].total === 0) {
    const [rooms] = await pool.query(
      "SELECT room_id FROM rooms ORDER BY room_id",
    );
    const samples = [
      [rooms[0].room_id, "Programming 1", 1, "08:00", "10:00"],
      [rooms[1].room_id, "Database Management", 2, "10:00", "12:00"],
      [rooms[2].room_id, "Web Development", 3, "13:00", "15:00"],
    ];
    for (const [roomId, subject, day, start, end] of samples) {
      await pool.execute(
        "INSERT INTO class_schedules (room_id, section, student_count, day_of_week, start_time, end_time, semester, school_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        [roomId, subject, 1, day, start, end, "First Semester", "2026-2027"],
      );
    }
  }
}

app.get("/api", (req, res) =>
  res.json({ name: "RoomWatch API", status: "ok" }),
);
app.get("/", (req, res) => res.json({ name: "RoomWatch API", status: "ok" }));

app.post(
  "/api/auth/login",
  route(async (req, res) => {
    const email = String(req.body.email || "")
      .trim()
      .toLowerCase();
    const password = String(req.body.password || "");
    const [rows] = await pool.execute(
      "SELECT user_id, full_name, email, password_hash, role FROM users WHERE email = ?",
      [email],
    );
    const user = rows[0];
    if (!user || !checkPassword(password, user.password_hash))
      throw fail(401, "Email or password is incorrect.");
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, publicUser(user));
    res.json({ token, user: publicUser(user) });
  }),
);

app.get("/api/auth/me", requireUser, (req, res) =>
  res.json({ user: req.user }),
);
app.post("/api/auth/logout", requireUser, (req, res) => {
  sessions.delete(req.token);
  res.json({ ok: true });
});

app.get(
  "/api/rooms",
  requireUser,
  route(async (req, res) => res.json({ rooms: await listRooms() })),
);

app.get(
  "/api/availability",
  requireUser,
  route(async (req, res) => {
    const date = String(req.query.date || today());
    const [year, month, day] = date.split("-").map(Number);
    const parsedDate = new Date(year, month - 1, day);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      parsedDate.getFullYear() !== year ||
      parsedDate.getMonth() !== month - 1 ||
      parsedDate.getDate() !== day
    )
      throw fail(400, "Choose a valid date.");
    if (date < today()) throw fail(400, "Choose today or a future date.");
    const rooms = await listRooms();
    res.json({
      date,
      rooms: await Promise.all(rooms.map((room) => roomAvailability(room, date))),
    });
  }),
);

app.post(
  "/api/recommendations",
  requireUser,
  route(async (req, res) => {
    const date = String(req.body.date || "");
    const start = timeValue(req.body.start);
    const end = timeValue(req.body.end);
    const students = Number(req.body.students);
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      start < 420 ||
      end > 1140 ||
      students < 1
    ) {
      throw fail(
        400,
        "Choose a valid date and time between 7:00 AM and 7:00 PM.",
      );
    }
    if (date < today()) throw fail(400, "Choose today or a future date.");
    const rooms = await listRooms();
    const options = [];
    for (const room of rooms) {
      if (
        room.status !== "active" ||
        room.seats < students ||
        room.computers < students
      )
        continue;
      const blocks = await blocksFor(room.id, date);
      if (hasOverlap(blocks, start, end)) continue;
      const capacity = Math.min(room.seats, room.computers);
      options.push({
        id: room.id,
        name: room.name,
        seats: room.seats,
        computers: room.computers,
        freeFrom: req.body.start,
        freeUntil: req.body.end,
        reason: `${capacity - students} places remain for your group. The lab is free for your full time slot.`,
        score: capacity - students,
      });
    }
    options.sort((a, b) => a.score - b.score);
    res.json({ rooms: options, source: "rules" });
  }),
);

app.post(
  "/api/reservations",
  requireUser,
  route(async (req, res) => {
    const roomId = Number(req.body.roomId);
    const date = String(req.body.date || "");
    const start = timeValue(req.body.start);
    const end = timeValue(req.body.end);
    const students = Number(req.body.students);
    if (
      !roomId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      start < 420 ||
      end > 1140 ||
      students < 1
    )
      throw fail(400, "Enter a valid reservation date and time.");
    if (date < today()) throw fail(400, "Choose today or a future date.");
    const [roomRows] = await pool.execute(
      "SELECT room_id AS id, seats, computers FROM rooms WHERE room_id = ?",
      [roomId],
    );
    const room = roomRows[0];
    if (!room || (roomStatuses.get(roomId) || "active") !== "active")
      throw fail(400, "This lab is not available for requests.");
    if (students > room.seats || students > room.computers)
      throw fail(400, "This lab does not have enough seats or computers.");
    const blocks = await blocksFor(roomId, date);
    if (hasOverlap(blocks, start, end))
      throw fail(
        409,
        "This lab was just booked for part of that time. Search again to see current availability.",
      );
    const [result] = await pool.execute(
      "INSERT INTO reservations (user_id, room_id, request_date, start_time, end_time, student_count, status) VALUES (?, ?, ?, ?, ?, ?, ?)",
      [
        req.user.id,
        roomId,
        date,
        req.body.start,
        req.body.end,
        students,
        "pending",
      ],
    );
    res.status(201).json({ id: result.insertId, status: "pending" });
  }),
);

const reservationSelect = `SELECT r.reserve_id AS id, u.full_name AS userName, rm.room_number AS roomName, r.request_date AS date, r.start_time AS startTime, r.end_time AS endTime, r.student_count AS students, 'Computer Lab' AS classType, r.status FROM reservations r JOIN users u ON u.user_id = r.user_id JOIN rooms rm ON rm.room_id = r.room_id`;

app.get(
  "/api/reservations/mine",
  requireUser,
  route(async (req, res) => {
    const [reservations] = await pool.execute(
      `${reservationSelect} WHERE r.user_id = ? ORDER BY r.request_date DESC, r.start_time`,
      [req.user.id],
    );
    res.json({
      reservations: reservations.map((item) => ({
        ...item,
        status: cancelledReservations.has(item.id) ? "cancelled" : item.status,
      })),
    });
  }),
);

app.get(
  "/api/reservations",
  requireStaff,
  route(async (req, res) => {
    const status = String(req.query.status || "");
    const allowed = ["pending", "approved", "declined", "cancelled"];
    const filter =
      allowed.includes(status) && status !== "cancelled"
        ? " WHERE r.status = ?"
        : "";
    const values = filter ? [status] : [];
    const [rows] = await pool.query(
      `${reservationSelect}${filter} ORDER BY r.request_date, r.start_time`,
      values,
    );
    const reservations = rows.map((item) => ({
      ...item,
      status: cancelledReservations.has(item.id) ? "cancelled" : item.status,
    }));
    res.json({
      reservations:
        status === "cancelled"
          ? reservations.filter((item) => item.status === "cancelled")
          : reservations,
    });
  }),
);

app.patch(
  "/api/reservations/:id/cancel",
  requireUser,
  route(async (req, res) => {
    const [result] = await pool.execute(
      "UPDATE reservations SET status = 'declined' WHERE reserve_id = ? AND user_id = ? AND status IN ('pending', 'approved')",
      [req.params.id, req.user.id],
    );
    if (!result.affectedRows)
      throw fail(404, "That request could not be cancelled.");
    cancelledReservations.add(Number(req.params.id));
    res.json({ ok: true });
  }),
);

app.delete(
  "/api/reservations/:id",
  requireUser,
  route(async (req, res) => {
    const [result] = await pool.execute(
      "DELETE FROM reservations WHERE reserve_id = ? AND user_id = ? AND status = 'declined'",
      [req.params.id, req.user.id],
    );
    if (!result.affectedRows)
      throw fail(404, "Only declined or cancelled requests can be deleted.");
    cancelledReservations.delete(Number(req.params.id));
    res.json({ ok: true });
  }),
);

app.patch(
  "/api/reservations/:id/decision",
  requireStaff,
  route(async (req, res) => {
    const status = String(req.body.status || "");
    if (!["approved", "declined"].includes(status))
      throw fail(400, "Choose approve or decline.");
    const [rows] = await pool.execute(
      "SELECT reserve_id, room_id, request_date, start_time, end_time, status FROM reservations WHERE reserve_id = ?",
      [req.params.id],
    );
    const reservation = rows[0];
    if (!reservation || reservation.status !== "pending")
      throw fail(404, "This request is no longer pending.");
    if (status === "approved") {
      const blocks = await blocksFor(
        reservation.room_id,
        reservation.request_date,
        reservation.reserve_id,
      );
      const ownStart = timeValue(reservation.start_time);
      const ownEnd = timeValue(reservation.end_time);
      const [classes] = await pool.execute(
        "SELECT start_time AS startTime, end_time AS endTime FROM class_schedules WHERE room_id = ? AND day_of_week = ?",
        [reservation.room_id, dayNumber(reservation.request_date)],
      );
      if (
        hasOverlap(blocks, ownStart, ownEnd) ||
        hasOverlap(classes, ownStart, ownEnd)
      )
        throw fail(
          409,
          "This request conflicts with another booking or class.",
        );
    }
    await pool.execute(
      "UPDATE reservations SET status = ? WHERE reserve_id = ?",
      [status, req.params.id],
    );
    res.json({ ok: true, status });
  }),
);

app.get(
  "/api/schedules",
  requireStaff,
  route(async (req, res) => {
    const roomId = Number(req.query.roomId);
    if (!roomId) throw fail(400, "Choose a lab first.");
    const [schedules] = await pool.execute(
      "SELECT schedule_id AS id, room_id AS roomId, day_of_week AS day, start_time AS startTime, end_time AS endTime, section AS subject, '' AS instructor FROM class_schedules WHERE room_id = ? ORDER BY day_of_week, start_time",
      [roomId],
    );
    res.json({
      schedules: schedules.map((item) => ({
        ...item,
        instructor: scheduleInstructors.get(item.id) || "",
      })),
    });
  }),
);

function validateSchedule(body) {
  const day = Number(body.day);
  const start = timeValue(body.startTime);
  const end = timeValue(body.endTime);
  if (
    !Number.isInteger(day) ||
    day < 1 ||
    day > 7 ||
    !String(body.subject || "").trim() ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 420 ||
    end > 1140 ||
    end <= start
  )
    throw fail(
      400,
      "Enter a subject and a valid class time between 7:00 AM and 7:00 PM.",
    );
  return { day, start, end };
}

async function saveSchedule(req, res, edit) {
  const roomId = Number(req.body.roomId);
  const { day, start, end } = validateSchedule(req.body);
  if (!roomId) throw fail(400, "Choose a lab first.");
  const [conflicts] = await pool.execute(
    "SELECT schedule_id FROM class_schedules WHERE room_id = ? AND day_of_week = ? AND start_time < ? AND end_time > ? AND schedule_id <> ?",
    [
      roomId,
      day,
      req.body.endTime,
      req.body.startTime,
      edit ? req.params.id : 0,
    ],
  );
  const [reservations] = await pool.execute(
    "SELECT request_date AS requestDate, start_time AS startTime, end_time AS endTime FROM reservations WHERE room_id = ? AND status = 'approved' AND request_date >= CURDATE() AND start_time < ? AND end_time > ?",
    [roomId, req.body.endTime, req.body.startTime],
  );
  const reservationConflict = reservations.some(
    (item) =>
      dayNumber(String(item.requestDate).slice(0, 10)) === day &&
      timeValue(item.startTime) < end &&
      timeValue(item.endTime) > start,
  );
  if (conflicts.length || reservationConflict)
    throw fail(
      409,
      "That class overlaps an existing class or approved reservation.",
    );
  const values = [
    roomId,
    String(req.body.subject).trim(),
    1,
    day,
    req.body.startTime,
    req.body.endTime,
    "First Semester",
    "2026-2027",
  ];
  const instructor = String(req.body.instructor || "").trim();
  if (edit) {
    await pool.execute(
      "UPDATE class_schedules SET room_id = ?, section = ?, student_count = ?, day_of_week = ?, start_time = ?, end_time = ?, semester = ?, school_year = ? WHERE schedule_id = ?",
      [...values, req.params.id],
    );
    scheduleInstructors.set(Number(req.params.id), instructor);
  } else {
    const [result] = await pool.execute(
      "INSERT INTO class_schedules (room_id, section, student_count, day_of_week, start_time, end_time, semester, school_year) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      values,
    );
    scheduleInstructors.set(result.insertId, instructor);
  }
  res.json({ ok: true });
}

app.post(
  "/api/schedules",
  requireStaff,
  route((req, res) => saveSchedule(req, res, false)),
);
app.put(
  "/api/schedules/:id",
  requireStaff,
  route((req, res) => saveSchedule(req, res, true)),
);
app.delete(
  "/api/schedules/:id",
  requireStaff,
  route(async (req, res) => {
    const [result] = await pool.execute(
      "DELETE FROM class_schedules WHERE schedule_id = ?",
      [req.params.id],
    );
    if (!result.affectedRows) throw fail(404, "Class schedule was not found.");
    scheduleInstructors.delete(Number(req.params.id));
    res.json({ ok: true });
  }),
);

app.patch(
  "/api/rooms/:id",
  requireStaff,
  route(async (req, res) => {
    const status = String(req.body.status || "");
    if (!["active", "maintenance"].includes(status))
      throw fail(400, "Choose active or maintenance.");
    const [rows] = await pool.execute(
      "SELECT room_id FROM rooms WHERE room_id = ?",
      [req.params.id],
    );
    if (!rows.length) throw fail(404, "Lab was not found.");
    roomStatuses.set(Number(req.params.id), status);
    res.json({ ok: true });
  }),
);

app.get(
  "/api/staff/dashboard",
  requireStaff,
  route(async (req, res) => {
    const [pending] = await pool.query(
      "SELECT COUNT(*) AS total FROM reservations WHERE status = 'pending'",
    );
    const [approved] = await pool.query(
      "SELECT COUNT(*) AS total FROM reservations WHERE status = 'approved' AND YEARWEEK(request_date, 1) = YEARWEEK(CURDATE(), 1)",
    );
    const [rooms] = await pool.query("SELECT COUNT(*) AS total FROM rooms");
    const [booked] = await pool.query(
      "SELECT COUNT(DISTINCT room_id) AS total FROM reservations WHERE request_date = CURDATE() AND status = 'approved'",
    );
    const [hours] = await pool.query(
      "SELECT HOUR(start_time) AS hour, COUNT(*) AS value FROM reservations WHERE status = 'approved' AND request_date >= CURDATE() GROUP BY HOUR(start_time) ORDER BY hour",
    );
    const [upcoming] = await pool.query(
      `${reservationSelect} WHERE r.status = 'approved' AND r.request_date >= CURDATE() ORDER BY r.request_date, r.start_time LIMIT 8`,
    );
    const busiestHours = Array.from({ length: 12 }, (_, index) => ({
      hour: index + 7,
      value: 0,
    }));
    for (const row of hours) {
      const slot = busiestHours.find((item) => item.hour === Number(row.hour));
      if (slot) slot.value = Number(row.value);
    }
    res.json({
      pending: Number(pending[0].total),
      approvedThisWeek: Number(approved[0].total),
      utilization: rooms[0].total
        ? Math.round((Number(booked[0].total) / Number(rooms[0].total)) * 100)
        : 0,
      busiestHours,
      upcoming,
    });
  }),
);

app.get(
  "/api/staff/summary",
  requireStaff,
  route(async (req, res) => {
    const [stats] = await pool.query(
      "SELECT COUNT(*) AS total, SUM(status = 'approved') AS approved, SUM(status = 'pending') AS pending FROM reservations WHERE request_date >= CURDATE()",
    );
    const total = Number(stats[0].total);
    const approved = Number(stats[0].approved);
    res.json({
      text: total
        ? `${approved} of ${total} upcoming reservation requests are approved. Staff can review the remaining requests in the dashboard.`
        : "No upcoming reservation requests yet. New requests will appear here for staff review.",
    });
  }),
);

app.use((err, req, res, next) => {
  const status = err.status || 500;
  if (status === 500) console.error(err);
  res.status(status).json({
    error:
      status === 500
        ? "The server could not complete that request."
        : err.message,
  });
});

async function start() {
  await pool.query("SELECT 1");
  await seedDatabase();
  app.listen(port, () =>
    console.log(`RoomWatch API is running on http://localhost:${port}`),
  );
}

start().catch((error) => {
  console.error(
    "Could not connect to the RoomWatch database. Check the backend .env settings.",
    error.message,
  );
  process.exit(1);
});
