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
  database: process.env.DB_NAME || "roomwatchdb",
  allowPublicKeyRetrieval: true,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,
});

const sessions = new Map();
const cancelledReservations = new Set();
const scheduleInstructors = new Map();
let insightCache = { expiresAt: 0, text: "" };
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
const startTimeHasPassed = (date, start) => {
  if (date !== today()) return false;
  const now = new Date();
  return start <= now.getHours() * 60 + now.getMinutes();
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
    "SELECT room_id AS id, room_number AS name, seats, computers, status FROM rooms ORDER BY room_number",
  );
  return rows;
}

async function blocksFor(roomId, date, skipReservationId = 0) {
  const day = dayNumber(date);
  const [classes] = await pool.execute(
    "SELECT start_time AS startTime, end_time AS endTime, section AS subject FROM class_schedules WHERE room_id = ? AND day_of_week = ? ORDER BY start_time",
    [roomId, day],
  );
  const [reservations] = await pool.execute(
    "SELECT r.start_time AS startTime, r.end_time AS endTime, r.status, u.full_name AS requesterName, r.purpose FROM reservations r JOIN users u ON u.user_id = r.user_id WHERE r.room_id = ? AND r.request_date = ? AND r.status IN ('pending', 'approved') AND r.reserve_id <> ? ORDER BY r.start_time",
    [roomId, date, skipReservationId],
  );
  return [
    ...classes.map((item) => ({ ...item, state: "inuse" })),
    ...reservations.map((item) => ({
      ...item,
      state: item.status === "approved" ? "reserved" : "pending",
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
  const blocks = await blocksFor(room.id, date);
  const opening = 7 * 60;
  const closing = 19 * 60;
  const isToday = date === today();
  const clock = new Date();
  const now = isToday
    ? Math.max(
        opening,
        Math.min(clock.getHours() * 60 + clock.getMinutes(), closing),
      )
    : opening;
  const active = blocks.find(
    (block) =>
      timeValue(block.startTime) <= now && timeValue(block.endTime) > now,
  );
  const activeState = active?.state === "reserved" ? "inuse" : active?.state;
  const state =
    room.status === "maintenance" ? "maintenance" : activeState || "free";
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
  const badgeState =
    state === "free" && ["pending", "reserved"].includes(nextBlock?.state)
      ? nextBlock.state
      : state;
  const nextBlockLabel =
    nextBlock?.state === "reserved"
      ? "Reserved"
      : nextBlock?.state === "pending"
        ? "Pending approval"
        : "In use";
  const nextBlockDetails =
    nextBlock && state !== "maintenance"
      ? {
          state: nextBlock.state,
          label: nextBlockLabel,
          start: readableTime(timeValue(nextBlock.startTime)),
          end: readableTime(timeValue(nextBlock.endTime)),
        }
      : null;
  const nextBlockNote = nextBlockDetails
    ? `${nextBlockDetails.label} ${nextBlockDetails.start} to ${nextBlockDetails.end}`
    : null;
  const timeline = [];
  let cursor = opening;
  for (const block of blocks) {
    const start = Math.max(opening, timeValue(block.startTime));
    const end = Math.min(closing, timeValue(block.endTime));
    if (start > cursor)
      timeline.push({ start: cursor, end: start, state: "free" });
    if (end > start)
      timeline.push({
        start,
        end,
        state: block.state,
        ...(block.state === "reserved" && {
          requesterName: block.requesterName,
          purpose: block.purpose,
        }),
      });
    cursor = Math.max(cursor, end);
  }
  if (cursor < closing)
    timeline.push({ start: cursor, end: closing, state: "free" });
  const label =
    state === "free"
      ? badgeState === "pending"
        ? "Pending later"
        : badgeState === "reserved"
          ? "Reserved"
          : isToday
            ? "Free now"
            : "Free at opening"
      : state === "reserved"
        ? isToday
          ? "Reserved now"
          : "Reserved at opening"
        : state === "pending"
          ? isToday
            ? "Pending approval now"
            : "Pending approval at opening"
          : state === "maintenance"
            ? "Under maintenance"
            : isToday
              ? "In use now"
              : "In use at opening";
  const noteLead =
    state === "maintenance"
      ? "Unavailable while this lab is under maintenance"
      : state === "free"
        ? isToday
          ? "Free now"
          : "Free at opening"
        : nextOpen < closing
          ? nextBlock
            ? `Available ${readableTime(nextOpen)} to ${readableTime(timeValue(nextBlock.startTime))}`
            : `Available ${readableTime(nextOpen)} to ${readableTime(closing)}`
          : "No more openings today";
  const note =
    state === "maintenance"
      ? noteLead
      : state === "free"
        ? nextBlockNote
          ? `${noteLead} · Next: ${nextBlockNote}`
          : isToday
            ? "Free for the rest of the day"
            : "Free at opening"
        : nextOpen < closing && nextBlockNote
          ? `${noteLead} · Next: ${nextBlockNote}`
          : noteLead;
  return {
    ...room,
    state,
    badgeState,
    badge: label,
    note,
    noteLead,
    nextBlock: nextBlockDetails,
    nextAvailableAt: nextOpen < closing ? minutesToTime(nextOpen) : null,
    timeline,
  };
}

async function seedDatabase() {
  const [userRows] = await pool.query("SELECT COUNT(*) AS total FROM users");
  if (userRows[0].total === 0) {
    const demos = [
      [
        "Charlie Shane Rivera",
        "faculty1@roomwatch.test",
        "faculty123",
        "faculty",
      ],
      ["Rica Leonor", "student@roomwatch.test", "student123", "student"],
      ["Yeki Staff", "staff@roomwatch.test", "staff123", "staff"],
    ];
    for (const [name, email, password, role] of demos) {
      await pool.execute(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        [name, email, makePassword(password), role],
      );
    }
  }
  await pool.execute(
    "UPDATE users SET full_name = ? WHERE email = ? AND role = 'faculty'",
    ["Charlie Shane Rivera", "faculty1@roomwatch.test"],
  );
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
      "SELECT user_id, full_name, email, password_hash, role, is_active FROM users WHERE email = ?",
      [email],
    );
    const user = rows[0];
    if (
      !user ||
      !user.is_active ||
      !checkPassword(password, user.password_hash)
    )
      throw fail(401, "Email or password is incorrect.");
    const token = crypto.randomBytes(32).toString("hex");
    sessions.set(token, publicUser(user));
    const [activeRows] = await pool.execute(
      "SELECT is_active FROM users WHERE user_id = ?",
      [user.user_id],
    );
    if (!activeRows[0]?.is_active) {
      sessions.delete(token);
      throw fail(401, "Email or password is incorrect.");
    }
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
  "/api/staff/accounts",
  requireStaff,
  route(async (req, res) => {
    const [accounts] = await pool.query(
      "SELECT user_id AS id, full_name AS name, email, role, is_active AS active FROM users ORDER BY full_name, email",
    );
    res.json({
      accounts: accounts.map((account) => ({
        ...account,
        active: Boolean(account.active),
      })),
    });
  }),
);

app.post(
  "/api/staff/accounts",
  requireStaff,
  route(async (req, res) => {
    const name = String(req.body?.name || "").trim();
    const email = String(req.body?.email || "")
      .trim()
      .toLowerCase();
    const password = String(req.body?.password || "");
    const role = String(req.body?.role || "");
    if (!name || name.length > 100)
      throw fail(400, "Enter a name of up to 100 characters.");
    if (email.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      throw fail(400, "Enter a valid email address.");
    if (password.length < 8)
      throw fail(400, "Use a password with at least 8 characters.");
    if (!["student", "faculty", "staff"].includes(role))
      throw fail(400, "Choose student, faculty, or staff.");

    try {
      const [result] = await pool.execute(
        "INSERT INTO users (full_name, email, password_hash, role) VALUES (?, ?, ?, ?)",
        [name, email, makePassword(password), role],
      );
      res.status(201).json({
        account: { id: result.insertId, name, email, role, active: true },
      });
    } catch (error) {
      if (error.code === "ER_DUP_ENTRY")
        throw fail(409, "An account with that email already exists.");
      throw error;
    }
  }),
);

app.put(
  "/api/staff/accounts/:id/deactivate",
  requireStaff,
  route(async (req, res) => {
    const accountId = Number(req.params.id);
    if (!Number.isInteger(accountId) || accountId < 1)
      throw fail(400, "Choose a valid account.");
    if (accountId === req.user.id)
      throw fail(400, "You cannot deactivate your own account.");

    const [result] = await pool.execute(
      "UPDATE users SET is_active = 0 WHERE user_id = ? AND is_active = 1",
      [accountId],
    );
    if (!result.affectedRows) {
      const [accounts] = await pool.execute(
        "SELECT user_id FROM users WHERE user_id = ?",
        [accountId],
      );
      if (!accounts.length) throw fail(404, "Account was not found.");
    }

    for (const [token, session] of sessions) {
      if (session.id === accountId) sessions.delete(token);
    }
    res.json({ ok: true, active: false });
  }),
);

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
    const [upcomingRows] = await pool.execute(
      "SELECT room_id AS roomId, request_date AS date, start_time AS startTime, end_time AS endTime, status FROM reservations WHERE request_date > ? AND status IN ('pending', 'approved') ORDER BY request_date, start_time",
      [date],
    );
    const upcomingByRoom = new Map();
    for (const reservation of upcomingRows) {
      if (upcomingByRoom.has(reservation.roomId)) continue;
      upcomingByRoom.set(reservation.roomId, {
        date: String(reservation.date).slice(0, 10),
        start: readableTime(timeValue(reservation.startTime)),
        end: readableTime(timeValue(reservation.endTime)),
        status: reservation.status,
      });
    }
    const availability = await Promise.all(
      rooms.map((room) => roomAvailability(room, date)),
    );
    res.json({
      date,
      rooms: availability.map((room) => ({
        ...room,
        nextUpcomingReservation: upcomingByRoom.get(room.id) || null,
      })),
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
    if (startTimeHasPassed(date, start))
      throw fail(
        400,
        "This start time has already passed. Choose a future time.",
      );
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
    const purpose = String(req.body.purpose || "")
      .trim()
      .replace(/\p{L}/u, (letter) => letter.toUpperCase());
    if (
      !roomId ||
      !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      end <= start ||
      start < 420 ||
      end > 1140 ||
      students < 1 ||
      !purpose ||
      purpose.length > 120
    )
      throw fail(
        400,
        "Enter a valid reservation date, time, and purpose of 1 to 120 characters.",
      );
    if (date < today()) throw fail(400, "Choose today or a future date.");
    if (startTimeHasPassed(date, start))
      throw fail(
        400,
        "This start time has already passed. Choose a future time.",
      );
    const [roomRows] = await pool.execute(
      "SELECT room_id AS id, seats, computers, status FROM rooms WHERE room_id = ?",
      [roomId],
    );
    const room = roomRows[0];
    if (!room || room.status !== "active")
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
      "INSERT INTO reservations (user_id, room_id, request_date, start_time, end_time, student_count, purpose, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
      [
        req.user.id,
        roomId,
        date,
        req.body.start,
        req.body.end,
        students,
        purpose,
        "pending",
      ],
    );
    res.status(201).json({ id: result.insertId, status: "pending" });
  }),
);

const reservationSelect = `SELECT r.reserve_id AS id, u.full_name AS userName, rm.room_number AS roomName, r.request_date AS date, r.start_time AS startTime, r.end_time AS endTime, r.student_count AS students, r.purpose, r.decline_reason AS declineReason, 'Computer Lab' AS classType, r.status FROM reservations r JOIN users u ON u.user_id = r.user_id JOIN rooms rm ON rm.room_id = r.room_id`;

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

app.delete(
  "/api/staff/reservations/:id",
  requireStaff,
  route(async (req, res) => {
    const id = Number(req.params.id);
    if (!Number.isSafeInteger(id) || id < 1)
      throw fail(400, "Choose a valid reservation.");
    const [result] = await pool.execute(
      "DELETE FROM reservations WHERE reserve_id = ?",
      [id],
    );
    if (!result.affectedRows)
      throw fail(404, "That reservation could not be found.");
    cancelledReservations.delete(id);
    res.json({ ok: true });
  }),
);

async function reviewReservation(id, reviewerId, status, reason = "") {
  const declineReason =
    status === "declined" ? String(reason ?? "").trim() : null;
  if (status === "declined" && !declineReason)
    throw fail(400, "Provide a reason before declining this request.");
  if (declineReason && declineReason.length > 500)
    throw fail(400, "The decline reason must be 500 characters or fewer.");

  const connection = await pool.getConnection();
  let transactionStarted = false;
  try {
    await connection.beginTransaction();
    transactionStarted = true;
    const [rows] = await connection.execute(
      "SELECT reserve_id, room_id, request_date, start_time, end_time, status FROM reservations WHERE reserve_id = ? FOR UPDATE",
      [id],
    );
    const reservation = rows[0];
    if (!reservation || reservation.status !== "pending")
      throw fail(400, "This request is no longer pending.");

    if (status === "approved") {
      const [roomRows] = await connection.execute(
        "SELECT status FROM rooms WHERE room_id = ? FOR UPDATE",
        [reservation.room_id],
      );
      if (!roomRows.length) throw fail(400, "This lab is no longer available.");
      if (roomRows[0].status !== "active")
        throw fail(400, "This lab is under maintenance.");

      const [classes] = await connection.execute(
        "SELECT start_time AS startTime, end_time AS endTime FROM class_schedules WHERE room_id = ? AND day_of_week = ? AND start_time < ? AND end_time > ?",
        [
          reservation.room_id,
          dayNumber(String(reservation.request_date).slice(0, 10)),
          reservation.end_time,
          reservation.start_time,
        ],
      );
      const [bookings] = await connection.execute(
        "SELECT reserve_id FROM reservations WHERE room_id = ? AND request_date = ? AND status = 'approved' AND reserve_id <> ? AND start_time < ? AND end_time > ?",
        [
          reservation.room_id,
          reservation.request_date,
          reservation.reserve_id,
          reservation.end_time,
          reservation.start_time,
        ],
      );
      if (classes.length || bookings.length)
        throw fail(
          400,
          "This request conflicts with another approved reservation or class.",
        );
    }

    await connection.execute(
      "UPDATE reservations SET status = ?, reviewed_by = ?, reviewed_at = CURRENT_TIMESTAMP, decline_reason = ? WHERE reserve_id = ?",
      [status, reviewerId, declineReason, reservation.reserve_id],
    );
    await connection.commit();
    transactionStarted = false;
  } catch (error) {
    if (transactionStarted) {
      try {
        await connection.rollback();
      } catch (rollbackError) {
        console.error("Could not roll back reservation review.", rollbackError);
      }
    }
    throw error;
  } finally {
    connection.release();
  }
}

app.put(
  "/api/bookings/:id/approve",
  requireStaff,
  route(async (req, res) => {
    await reviewReservation(req.params.id, req.user.id, "approved");
    res.json({ ok: true, status: "approved" });
  }),
);

app.put(
  "/api/bookings/:id/decline",
  requireStaff,
  route(async (req, res) => {
    await reviewReservation(
      req.params.id,
      req.user.id,
      "declined",
      req.body?.reason,
    );
    res.json({ ok: true, status: "declined" });
  }),
);

app.patch(
  "/api/reservations/:id/decision",
  requireStaff,
  route(async (req, res) => {
    const status = String(req.body.status || "");
    if (!["approved", "declined"].includes(status))
      throw fail(400, "Choose approve or decline.");
    await reviewReservation(
      req.params.id,
      req.user.id,
      status,
      req.body.reason,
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

async function setRoomStatus(roomId, status) {
  const [result] = await pool.execute(
    "UPDATE rooms SET status = ? WHERE room_id = ?",
    [status, roomId],
  );
  if (!result.affectedRows) {
    const [rows] = await pool.execute(
      "SELECT room_id FROM rooms WHERE room_id = ?",
      [roomId],
    );
    if (!rows.length) throw fail(404, "Lab was not found.");
  }
}

app.put(
  "/api/rooms/:id/maintenance",
  requireStaff,
  route(async (req, res) => {
    if (typeof req.body.closed !== "boolean")
      throw fail(400, "Choose whether the lab is closed for maintenance.");
    await setRoomStatus(
      req.params.id,
      req.body.closed ? "maintenance" : "active",
    );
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
    await setRoomStatus(req.params.id, status);
    res.json({ ok: true });
  }),
);

async function staffDashboardSnapshot() {
  const date = today();
  const day = dayNumber(date);
  const rooms = await listRooms();
  const labs = await Promise.all(
    rooms.map((room) => roomAvailability(room, date)),
  );
  const openLabs = rooms.filter((room) => room.status === "active").length;
  const [
    [pendingRows],
    [approvedRows],
    [classHoursRows],
    [reservationHoursRows],
    [hourRows],
    [upcoming],
  ] = await Promise.all([
    pool.execute(
      "SELECT COUNT(*) AS total FROM reservations WHERE status = 'pending'",
    ),
    pool.execute(
      "SELECT COUNT(*) AS total FROM reservations WHERE status = 'approved' AND DATE(reviewed_at) = ?",
      [date],
    ),
    pool.execute(
      "SELECT COALESCE(SUM(TIME_TO_SEC(TIMEDIFF(LEAST(cs.end_time, '19:00:00'), GREATEST(cs.start_time, '07:00:00'))) / 3600), 0) AS hours FROM class_schedules cs JOIN rooms rm ON rm.room_id = cs.room_id WHERE cs.day_of_week = ? AND rm.status = 'active' AND cs.start_time < '19:00:00' AND cs.end_time > '07:00:00'",
      [day],
    ),
    pool.execute(
      "SELECT COALESCE(SUM(TIME_TO_SEC(TIMEDIFF(LEAST(r.end_time, '19:00:00'), GREATEST(r.start_time, '07:00:00'))) / 3600), 0) AS hours FROM reservations r JOIN rooms rm ON rm.room_id = r.room_id WHERE r.status = 'approved' AND r.request_date = ? AND rm.status = 'active' AND r.start_time < '19:00:00' AND r.end_time > '07:00:00'",
      [date],
    ),
    pool.execute(
      "SELECT hour, SUM(value) AS value FROM (SELECT HOUR(start_time) AS hour, COUNT(*) AS value FROM class_schedules WHERE day_of_week = ? GROUP BY HOUR(start_time) UNION ALL SELECT HOUR(start_time) AS hour, COUNT(*) AS value FROM reservations WHERE status = 'approved' AND request_date = ? GROUP BY HOUR(start_time)) AS starts GROUP BY hour ORDER BY hour",
      [day, date],
    ),
    pool.execute(
      `${reservationSelect} WHERE r.status = 'approved' AND r.request_date >= ? ORDER BY r.request_date, r.start_time LIMIT 8`,
      [date],
    ),
  ]);
  const busiestHours = Array.from({ length: 12 }, (_, index) => {
    const hour = index + 7;
    const value = hourRows.find((row) => Number(row.hour) === hour)?.value || 0;
    return { hour, value: Number(value) };
  });
  const usedHours =
    Number(classHoursRows[0].hours) + Number(reservationHoursRows[0].hours);
  const utilizationToday = openLabs
    ? Math.round((usedHours / (12 * openLabs)) * 100)
    : 0;
  return {
    stats: {
      pending: Number(pendingRows[0].total),
      approvedToday: Number(approvedRows[0].total),
      busyNow: labs.filter((lab) =>
        ["inuse", "reserved", "pending"].includes(lab.state),
      ).length,
      openLabs,
      utilizationToday,
    },
    busiestHours,
    upcoming,
    labs,
  };
}

app.get(
  "/api/staff/overview",
  requireStaff,
  route(async (req, res) => res.json(await staffDashboardSnapshot())),
);

app.get(
  "/api/staff/requests/pending",
  requireStaff,
  route(async (req, res) => {
    const [reservations] = await pool.execute(
      `SELECT r.reserve_id AS id, u.full_name AS userName, rm.room_number AS roomName, r.request_date AS date, r.start_time AS startTime, r.end_time AS endTime, r.student_count AS students, r.purpose, r.status, (EXISTS (SELECT 1 FROM class_schedules cs WHERE cs.room_id = r.room_id AND cs.day_of_week = MOD(DAYOFWEEK(r.request_date) + 5, 7) + 1 AND cs.start_time < r.end_time AND cs.end_time > r.start_time) OR EXISTS (SELECT 1 FROM reservations other WHERE other.room_id = r.room_id AND other.request_date = r.request_date AND other.status = 'approved' AND other.reserve_id <> r.reserve_id AND other.start_time < r.end_time AND other.end_time > r.start_time)) AS has_clash FROM reservations r JOIN users u ON u.user_id = r.user_id JOIN rooms rm ON rm.room_id = r.room_id WHERE r.status = 'pending' ORDER BY r.request_date, r.start_time`,
    );
    res.json({
      reservations: reservations.map((reservation) => ({
        ...reservation,
        has_clash: Boolean(reservation.has_clash),
      })),
    });
  }),
);

app.get(
  "/api/ai/insights",
  requireStaff,
  route(async (req, res) => {
    if (insightCache.expiresAt > Date.now())
      return res.json({ text: insightCache.text });

    const apiUrl = String(process.env.AI_API_URL || "").trim();
    const apiKey = String(process.env.AI_API_KEY || "").trim();
    const model = String(process.env.AI_MODEL || "").trim();
    if (!apiUrl || !model)
      throw fail(503, "AI insights are temporarily unavailable.");

    const { stats, busiestHours } = await staffDashboardSnapshot();
    const metrics = {
      ...stats,
      busiestHours,
    };
    let response;
    try {
      response = await fetch(apiUrl, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages: [
            {
              role: "system",
              content:
                "Write one concise, factual operations insight from the supplied aggregate lab metrics. Do not infer causes or mention people.",
            },
            { role: "user", content: JSON.stringify(metrics) },
          ],
          temperature: 0.3,
        }),
        signal: AbortSignal.timeout(10000),
      });
    } catch {
      throw fail(503, "AI insights are temporarily unavailable.");
    }

    let result;
    try {
      result = await response.json();
    } catch {
      result = null;
    }
    const text = result?.choices?.[0]?.message?.content;
    if (!response.ok || typeof text !== "string" || !text.trim())
      throw fail(503, "AI insights are temporarily unavailable.");

    insightCache = {
      expiresAt: Date.now() + 60 * 60 * 1000,
      text: text.trim(),
    };
    res.json({ text: insightCache.text });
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

async function ensureDashboardSchema() {
  const [columns] = await pool.execute(
    "SELECT TABLE_NAME AS tableName, COLUMN_NAME AS columnName FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND ((TABLE_NAME = 'rooms' AND COLUMN_NAME = 'status') OR (TABLE_NAME = 'reservations' AND COLUMN_NAME IN ('reviewed_by', 'reviewed_at', 'purpose', 'decline_reason')) OR (TABLE_NAME = 'users' AND COLUMN_NAME = 'is_active'))",
  );
  const present = new Set(
    columns.map((column) => `${column.tableName}.${column.columnName}`),
  );
  if (!present.has("rooms.status"))
    await pool.query(
      "ALTER TABLE rooms ADD COLUMN status ENUM('active','maintenance') NOT NULL DEFAULT 'active'",
    );
  if (!present.has("reservations.reviewed_by"))
    await pool.query(
      "ALTER TABLE reservations ADD COLUMN reviewed_by INT NULL",
    );
  if (!present.has("reservations.reviewed_at"))
    await pool.query(
      "ALTER TABLE reservations ADD COLUMN reviewed_at DATETIME NULL",
    );
  if (!present.has("reservations.purpose"))
    await pool.query(
      "ALTER TABLE reservations ADD COLUMN purpose VARCHAR(120) NOT NULL DEFAULT ''",
    );
  if (!present.has("reservations.decline_reason"))
    await pool.query(
      "ALTER TABLE reservations ADD COLUMN decline_reason VARCHAR(500) NULL",
    );
  if (!present.has("users.is_active"))
    await pool.query(
      "ALTER TABLE users ADD COLUMN is_active TINYINT(1) NOT NULL DEFAULT 1",
    );

  const [reviewerForeignKeys] = await pool.execute(
    "SELECT CONSTRAINT_NAME FROM information_schema.KEY_COLUMN_USAGE WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'reviewed_by' AND REFERENCED_TABLE_NAME = 'users'",
  );
  if (!reviewerForeignKeys.length)
    await pool.query(
      "ALTER TABLE reservations ADD CONSTRAINT fk_reservations_reviewed_by FOREIGN KEY (reviewed_by) REFERENCES users(user_id) ON DELETE SET NULL",
    );
}

async function start() {
  await pool.query("SELECT 1");
  await ensureDashboardSchema();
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
