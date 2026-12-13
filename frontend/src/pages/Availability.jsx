import { useEffect, useState } from "react";
import LabCard from "../components/LabCard.jsx";
import { api, getToken } from "../api.js";

const snapshotsByToken = new Map();

const STATUS_CARDS = [
  { key: "free", label: "Free", tone: "free" },
  { key: "inuse", label: "In Use", tone: "inuse" },
  { key: "reserved", label: "Reserved", tone: "reserved" },
  { key: "pending", label: "Pending approval", tone: "pending" },
  { key: "maintenance", label: "Maintenance", tone: "maintenance" },
];

function Availability() {
  const [snapshot, setSnapshot] = useState(
    () => snapshotsByToken.get(getToken()) ?? null,
  );
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const [retrying, setRetrying] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    let alive = true;
    const load = () => {
      api("/availability")
        .then((data) => {
          if (!alive) return;
          snapshotsByToken.set(getToken(), data);
          setSnapshot(data);
          setLastUpdated(new Date());
          setError("");
        })
        .catch((err) => {
          if (alive) setError(err.message);
        })
        .finally(() => {
          if (alive) setRetrying(false);
        });
    };

    load();
    const timer = setInterval(load, 30000);
    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [retryKey]);

  const rooms = snapshot?.rooms ?? [];
  const date = snapshot?.date;
  const dateLabel = date
    ? new Date(`${date}T12:00:00`).toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      })
    : "";
  const count = (state) =>
    rooms.filter((room) => (room.badgeState || room.state) === state).length;

  return (
    <section className="availability-page">
      <header className="page-head">
        <p className="eyebrow">LIVE ROOM STATUS</p>
        <h1 className="page-title">Computer room availability</h1>
        <p className="page-sub">
          View today’s room schedules and current availability across all
          computer rooms.
        </p>
      </header>

      {error && (
        <div className="alert availability-error">
          <div className="availability-error-copy" role="alert">
            <span>{error}</span>
            {snapshot && lastUpdated && (
              <span className="availability-stale">
                Showing the last successful update from{" "}
                {lastUpdated.toLocaleTimeString("en-US", {
                  hour: "numeric",
                  minute: "2-digit",
                })}
                . Availability may be out of date.
              </span>
            )}
          </div>
          <button
            className="link-btn availability-retry"
            type="button"
            disabled={retrying}
            onClick={() => {
              setRetrying(true);
              setRetryKey((current) => current + 1);
            }}
          >
            {retrying ? "Retrying…" : "Try again"}
          </button>
        </div>
      )}
      {!snapshot && !error && (
        <p className="empty" role="status">
          Loading availability…
        </p>
      )}

      {snapshot && (
        <>
          <div className="availability-context">
            <div className="availability-context-item">
              <span>Current date</span>
              <strong>{dateLabel}</strong>
            </div>
            <div className="availability-context-item availability-total">
              <span>Total rooms</span>
              <strong>{rooms.length}</strong>
            </div>
            <p className="availability-refresh">Updates every 30 seconds</p>
          </div>

          <div
            className="availability-stat-grid"
            aria-label="Room status summary"
            aria-live="polite"
          >
            {STATUS_CARDS.map(({ key, label, tone }) => (
              <article className="availability-stat-card" key={key}>
                <div className="availability-stat-label">
                  <span
                    className={`availability-status-dot ${tone}`}
                    aria-hidden="true"
                  />
                  <span>{label}</span>
                </div>
                <strong className="availability-stat-value">
                  {count(key)}
                </strong>
              </article>
            ))}
          </div>

          <section
            className="availability-labs"
            aria-labelledby="laboratories-heading"
          >
            <div className="availability-section-heading">
              <div>
                <h2 id="laboratories-heading">Rooms</h2>
                <p>Daily schedules from 7:00 AM to 7:00 PM</p>
              </div>
              <span>
                {rooms.length} {rooms.length === 1 ? "room" : "rooms"}
              </span>
            </div>

            {rooms.length === 0 ? (
              <div className="card empty-state">
                <h3>No room data available</h3>
                <p>Room schedules will appear here when they are available.</p>
              </div>
            ) : (
              <div className="lab-grid">
                {rooms.map((lab) => (
                  <LabCard key={lab.id} lab={lab} date={date} />
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </section>
  );
}

export default Availability;
