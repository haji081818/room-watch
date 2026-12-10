import { Fragment, useEffect, useState } from "react";
import { api } from "../api.js";
import { TextLoader } from "generative-loaders";
import "generative-loaders/styles.css";

const STATUS = {
  free: { label: "Free", className: "free" },
  inuse: { label: "In use", className: "in-use" },
  reserved: { label: "Reserved", className: "reserved" },
  maintenance: { label: "Maintenance", className: "maintenance" },
};

const DESTINATIONS = [
  {
    number: "01",
    title: "Find a lab",
    description:
      "Enter your schedule and class size. Get the free labs ranked by best fit.",
    badge: "AI ranked",
  },
  {
    number: "02",
    title: "Availability",
    description: "See which labs are free, in use or reserved right now.",
    badge: "Updates every 30 seconds",
  },
  {
    number: "03",
    title: "My requests",
    description:
      "Track your reservation requests. Pending, approved or declined.",
    badge: "Staff review each request",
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

const HOME_TITLE_WORDS = [
  "Find",
  "a",
  "computer",
  "lab",
  "that",
  "fits",
  "your",
  "class.",
];

function Home({ onNavigate }) {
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

  return (
    <section className="home-page">
      <section className="home-hero" aria-labelledby="home-title">
        <div className="home-intro">
          <p className="home-eyebrow">COT Comlab · Room Reservation System</p>
          <h1
            id="home-title"
            aria-label="Find a computer lab that fits your class."
          >
            <span className="text-loader" aria-hidden="true">
              {HOME_TITLE_WORDS.map((word, index) => (
                <Fragment key={word}>
                  <span
                    className="text-loader-word"
                    style={{ "--word-index": index }}
                  >
                    <TextLoader text={word} variant="cascade" />
                  </span>
                  {index < HOME_TITLE_WORDS.length - 1 ? " " : null}
                </Fragment>
              ))}
            </span>
          </h1>
          <p className="home-description">
            Check which labs are free, get the best fit for your class size and
            track your requests in one place.
          </p>
          <div className="home-hero-actions">
            <button
              className="home-button home-button-primary"
              type="button"
              onClick={() => onNavigate("find")}
            >
              Find a lab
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
              <h2 id="home-live-title">Labs right now</h2>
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
            <p className="home-live-state" role="status">
              Loading lab availability...
            </p>
          )}
          {rooms?.length === 0 && !error && (
            <p className="home-live-state">No laboratory data available.</p>
          )}
          {rooms?.length > 0 && (
            <div className="home-lab-list">
              {rooms.map((room) => {
                const status = STATUS[room.state] || {
                  label: room.badge || "Status unavailable",
                  className: "unknown",
                };
                return (
                  <article className="home-lab-row" key={room.id}>
                    <div className="home-lab-main">
                      <h3>{room.name}</h3>
                      <span>{room.seats} seats</span>
                      <p>{room.note || `${room.computers} computers`}</p>
                    </div>
                    <span
                      className={`home-status home-status-${status.className}`}
                    >
                      <span className="home-status-dot" aria-hidden="true" />
                      {status.label}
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
        {DESTINATIONS.map(({ number, title, description, badge }) => (
          <article className="home-destination" key={number}>
            <span className="home-destination-top">
              <span className="home-destination-number">{number}</span>
              <span className="home-destination-badge">{badge}</span>
            </span>
            <span className="home-destination-copy">
              <strong>{title}</strong>
              <span>{description}</span>
            </span>
          </article>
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
