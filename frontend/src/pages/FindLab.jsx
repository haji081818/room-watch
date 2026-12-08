import { useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { scrollToElement, timeRange, todayISO } from "../utils.js";

function FindLab({ onNavigate }) {
  const [form, setForm] = useState({
    date: todayISO(),
    start: "14:00",
    end: "16:00",
    students: 28,
  });
  const [result, setResult] = useState(null);
  const [searchedForm, setSearchedForm] = useState(null);
  const [loading, setLoading] = useState(false);
  const [requesting, setRequesting] = useState(null);
  const [confirmation, setConfirmation] = useState(false);
  const [requestedLab, setRequestedLab] = useState(null);
  const [error, setError] = useState("");
  const resultsRef = useRef(null);
  const confirmationRef = useRef(null);
  const searchFormRef = useRef(null);

  useEffect(() => {
    if (!result) return undefined;
    const target = resultsRef.current;
    if (!target) return undefined;
    return scrollToElement(target);
  }, [result]);

  useEffect(() => {
    if (!confirmation || !confirmationRef.current) return;
    const target = confirmationRef.current;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    target.focus({ preventScroll: true });
  }, [confirmation]);

  const set = (key) => (event) =>
    setForm({ ...form, [key]: event.target.value });
  const body = () => ({
    ...form,
    classType: "Computer Lab",
    students: Number(form.students),
  });

  const search = async (event) => {
    event.preventDefault();
    if (loading) return;
    setLoading(true);
    setError("");
    setConfirmation(false);
    setRequestedLab(null);
    const query = body();
    try {
      const data = await api("/recommendations", {
        method: "POST",
        body: query,
      });
      setResult(data);
      setSearchedForm(query);
    } catch (err) {
      setError(err.message);
      setResult(null);
      setSearchedForm(null);
    } finally {
      setLoading(false);
    }
  };

  const request = async (lab) => {
    if (requesting) return;
    setError("");
    setRequesting(lab.id);
    try {
      await api("/reservations", {
        method: "POST",
        body: { ...searchedForm, roomId: lab.id },
      });
      setRequestedLab(lab);
      setConfirmation(true);
      setResult(null);
    } catch (err) {
      setError(err.message);
    } finally {
      setRequesting(null);
    }
  };

  const searchAgain = () => {
    setConfirmation(false);
    const form = searchFormRef.current;
    if (!form) return;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    form.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
    form.querySelector("input")?.focus({ preventScroll: true });
  };

  const rooms = result?.rooms ?? [];
  const selectedDate = searchedForm
    ? new Date(`${searchedForm.date}T12:00:00`).toLocaleDateString("en-US", {
        weekday: "long",
        month: "long",
        day: "numeric",
      })
    : "";

  return (
    <div className="find-lab-page">
      <header className="page-head">
        <p className="eyebrow">COT Comlab - Room Reservation System</p>

        <h1 className="page-title">Find a room that fits.</h1>

        <p className="page-sub">
          Enter your preferred schedule and class size. RoomWatch checks room
          schedules and reservations to find available labs for your class.
        </p>
      </header>

      <form
        ref={searchFormRef}
        className="card search search-panel"
        onSubmit={search}
      >
        <div className="search-intro">
          <span className="search-step">01</span>
          <div>
            <h2>Your class details</h2>
            <p>Rooms are open from 7:00 AM to 7:00 PM</p>
          </div>
        </div>
        <label className="field">
          Date
          <input
            type="date"
            min={todayISO()}
            value={form.date}
            onChange={set("date")}
            required
          />
        </label>
        <label className="field">
          Start time
          <input
            type="time"
            min="07:00"
            max="19:00"
            value={form.start}
            onChange={set("start")}
            required
          />
        </label>
        <label className="field">
          End time
          <input
            type="time"
            min="07:00"
            max="19:00"
            value={form.end}
            onChange={set("end")}
            required
          />
        </label>
        <label className="field">
          Student
          <input
            type="number"
            min="1"
            max="1000"
            value={form.students}
            onChange={set("students")}
            required
          />
        </label>
        <button
          className="btn btn-primary search-submit"
          type="submit"
          disabled={loading}
          aria-busy={loading}
        >
          <span>Show available rooms</span>
        </button>
      </form>

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {confirmation && (
        <section
          ref={confirmationRef}
          className="request-confirmation"
          role="status"
          aria-labelledby="request-confirmation-title"
          tabIndex={-1}
        >
          <div className="confirmation-message">
            <span className="confirmation-mark" aria-hidden="true">
              ✓
            </span>
            <div className="confirmation-copy">
              <h2 id="request-confirmation-title">Request sent</h2>
              <p className="confirmation-summary">
                <strong>{requestedLab?.name}</strong>
                <span>
                  {selectedDate} ·{" "}
                  {timeRange(searchedForm.start, searchedForm.end)} ·{" "}
                  {searchedForm.students} students
                </span>
              </p>
              <span className="confirmation-status">Pending staff review</span>
            </div>
          </div>
          <div className="confirmation-actions">
            <button
              className="btn btn-primary"
              type="button"
              onClick={() => onNavigate?.("requests")}
            >
              Track request
            </button>
            <button className="link-btn" type="button" onClick={searchAgain}>
              Find another room
            </button>
          </div>
        </section>
      )}

      {result && (
        <div ref={resultsRef} className="results" aria-live="polite">
          <div className="results-head">
            <div>
              <p className="eyebrow">MATCHING COMPUTER LABS</p>
              <h2>
                {rooms.length} {rooms.length === 1 ? "room fits" : "rooms fit"}{" "}
                your search
              </h2>
              <p className="results-context">
                {selectedDate} ·{" "}
                {timeRange(searchedForm.start, searchedForm.end)} ·{" "}
                {searchedForm.students} people
              </p>
            </div>
            <span className="badge badge-rank">
              {result.source === "ai" ? "AI ranked" : "Rule ranked"}
            </span>
          </div>
          {rooms.length === 0 && (
            <div className="card empty-state">
              <h3>No rooms fit this search</h3>
              <p>
                Try a different time or a smaller group. Results only include
                rooms that fit everyone for the full time slot.
              </p>
            </div>
          )}
          {rooms.map((lab, index) => (
            <article key={lab.id} className="card result room-result">
              <div className="room-result-content">
                <div className="result-title">
                  <span
                    className={`badge ${index === 0 ? "badge-free" : "badge-rank"}`}
                  >
                    {index === 0 ? "Best fit" : `Option ${index + 1}`}
                  </span>
                  {lab.name}
                </div>
                <p className="meta room-capacity">
                  {lab.seats} seats <span aria-hidden="true">·</span>{" "}
                  {lab.computers} computers <span aria-hidden="true">·</span>{" "}
                  Fits {searchedForm.students} people
                </p>
                <p className="reason">{lab.reason}</p>
              </div>
              <button
                className={`btn ${index === 0 ? "btn-primary" : ""}`}
                onClick={() => request(lab)}
                disabled={Boolean(requesting)}
              >
                {requesting === lab.id
                  ? "Sending request…"
                  : "Request this room"}
              </button>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default FindLab;
