import { useEffect, useState } from "react";
import { api } from "../api.js";
import { fmtDate } from "../utils.js";
import CampusIcon from "../components/CampusIcon.jsx";
import { SkeletonRows } from "../components/Skeleton.jsx";

const STATUS = {
  free: { label: "Free", className: "free" },
  inuse: { label: "In use", className: "in-use" },
  reserved: { label: "Reserved", className: "reserved" },
  pending: { label: "Pending approval", className: "pending" },
  maintenance: { label: "Maintenance", className: "maintenance" },
};

const DESTINATIONS = [
  {
    key: "find",
    icon: "search",
    title: "Find a room",
    description:
      "Enter your schedule and class size. Get the free labs ranked by best fit.",
  },
  {
    key: "availability",
    icon: "pulse",
    title: "Availability",
    description:
      "See which labs are free, in use, reserved, or pending approval.",
  },
  {
    key: "requests",
    icon: "calendar",
    title: "My requests",
    description:
      "Track your reservation requests. Pending, approved or declined.",
  },
];

const STEPS = [
  {
    title: "Enter your class details",
    description: "Date, time and number of students.",
  },
  {
    title: "The system checks the labs",
    description:
      "Class schedules and approved reservations decide what is free.",
  },
  {
    title: "Request the lab",
    description: "Staff approve or decline your request.",
  },
];

function Home({ onNavigate, isStaff = false }) {
  const [rooms, setRooms] = useState(null);
  const [error, setError] = useState("");
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    let active = true;
    const load = () => {
      api("/availability")
        .then((data) => {
          if (!active) return;
          setRooms(data.rooms || []);
          setError("");
        })
        .catch((err) => {
          if (active) setError(err.message);
        });
    };

    load();
    const refreshTimer = setInterval(load, 30000);
    const clockTimer = setInterval(() => setNow(new Date()), 30000);
    return () => {
      active = false;
      clearInterval(refreshTimer);
      clearInterval(clockTimer);
    };
  }, []);

  const currentTime = now.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
  });
  const Destination = isStaff ? "div" : "button";

  return (
    <section className="home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-intro">
          <p className="home-eyebrow">COT • COMLAB ROOM RESERVATION</p>
          <h1 id="home-title">Find a lab for your class.</h1>
          <p className="home-description">
            Check which labs are free, get the best fit for your class size and
            track your requests in one place.
          </p>
          <div className="home-hero-actions">
            <button
              className="home-button home-button-primary"
              type="button"
              onClick={isStaff ? undefined : () => onNavigate("find")}
              disabled={isStaff}
            >
              Find a room <CampusIcon name="arrow" />
            </button>
            <button
              className="home-button home-button-secondary"
              type="button"
              onClick={() => onNavigate("availability")}
            >
              View availability
            </button>
          </div>
        </div>

        <section className="home-live-card" aria-labelledby="home-live-title">
          <div className="home-live-heading">
            <div>
              <h2 id="home-live-title">
                <CampusIcon name="pulse" /> Labs right now
              </h2>
              <p>Current availability</p>
            </div>
            <div className="home-clock-group">
              <span>Current time</span>
              <time className="home-clock" dateTime={now.toISOString()}>
                {currentTime}
              </time>
            </div>
          </div>

          {error && (
            <div className="home-live-error" role="alert">
              <p>{error}</p>
              <button
                type="button"
                onClick={() => {
                  api("/availability")
                    .then((data) => {
                      setRooms(data.rooms || []);
                      setError("");
                    })
                    .catch((err) => setError(err.message));
                }}
              >
                Try again
              </button>
            </div>
          )}

          {rooms === null && !error && (
            <SkeletonRows label="Loading lab availability…" count={4} />
          )}
          {rooms?.length === 0 && !error && (
            <p className="home-live-state">No laboratory data available.</p>
          )}
          {rooms?.length > 0 && (
            <div className="home-lab-list">
              {rooms.map((room) => {
                const status = STATUS[room.badgeState || room.state] || {
                  label: room.badge || "Status unavailable",
                  className: "unknown",
                };
                const hasUpcomingReservedBlock =
                  room.nextBlock?.state === "reserved" ||
                  room.nextUpcomingReservation?.status === "approved";
                const hasUpcomingPendingBlock =
                  room.nextBlock?.state === "pending" ||
                  room.nextUpcomingReservation?.status === "pending";
                return (
                  <article
                    className={`home-lab-row${hasUpcomingReservedBlock ? " home-lab-row-upcoming-reserved" : ""}${hasUpcomingPendingBlock ? " home-lab-row-upcoming-pending" : ""}`}
                    key={room.id}
                  >
                    <div className="home-lab-main">
                      <h3>{room.name}</h3>
                      <span>{room.seats} seats</span>
                      <p>
                        {room.noteLead && room.nextBlock ? (
                          <>
                            {room.noteLead} · Next:{" "}
                            <span
                              className={`home-next-block home-next-block-${room.nextBlock.state}`}
                            >
                              {room.nextBlock.label} {room.nextBlock.start} to{" "}
                              {room.nextBlock.end}
                            </span>
                          </>
                        ) : (
                          room.note || `${room.computers} computers`
                        )}
                      </p>
                      {room.nextUpcomingReservation && (
                        <p
                          className={`home-next-reservation home-next-reservation-${room.nextUpcomingReservation.status}`}
                        >
                          <span className="home-next-reservation-label">
                            {room.nextUpcomingReservation.status === "approved"
                              ? "Next reservation"
                              : "Pending request"}
                          </span>
                          <span
                            className={`home-next-reservation-details home-next-reservation-details-${room.nextUpcomingReservation.status}`}
                          >
                            {fmtDate(room.nextUpcomingReservation.date)} ·{" "}
                            {room.nextUpcomingReservation.start} to{" "}
                            {room.nextUpcomingReservation.end}
                          </span>
                        </p>
                      )}
                    </div>
                    <span
                      className={`home-status home-status-${status.className}`}
                    >
                      <span className="home-status-dot" aria-hidden="true" />
                      {room.badge || status.label}
                    </span>
                  </article>
                );
              })}
            </div>
          )}
          <div className="home-live-footer">Refreshes every 30 seconds</div>
        </section>
      </section>

      <section className="home-destinations" aria-label="RoomWatch pages">
        {DESTINATIONS.map(({ key, icon, title, description }) => (
          <Destination
            className={`home-destination${isStaff ? " home-destination-static" : ""}`}
            type={isStaff ? undefined : "button"}
            key={key}
            onClick={isStaff ? undefined : () => onNavigate(key)}
            aria-disabled={isStaff ? "true" : undefined}
          >
            <span className="campus-tile-icon">
              <CampusIcon name={icon} />
            </span>
            <span className="home-destination-copy">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
            <span className="destination-arrow">
              <CampusIcon name="arrow" />
            </span>
          </Destination>
        ))}
      </section>

      <section className="home-steps" aria-label="How RoomWatch works">
        {STEPS.map(({ title, description }, index) => (
          <div className="home-step" key={title}>
            <span>0{index + 1}</span>
            <div className="home-step-copy">
              <p className="home-step-title">{title}</p>
              <p className="home-step-description">{description}</p>
            </div>
          </div>
        ))}
      </section>
    </section>
  );
}

export default Home;
