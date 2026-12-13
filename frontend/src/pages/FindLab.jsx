import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api.js";
import { scrollToElement, timeRange, todayISO } from "../utils.js";

const startTimeHasPassed = (date, start) => {
  if (date !== todayISO() || !start) return false;
  const [hours, minutes] = start.split(":").map(Number);
  const now = new Date();
  return hours * 60 + minutes <= now.getHours() * 60 + now.getMinutes();
};

const defaultSearchForm = () => {
  const now = new Date();
  const currentMinutes = now.getHours() * 60 + now.getMinutes();
  const openingMinutes = 7 * 60;
  const closingMinutes = 19 * 60;
  const durationMinutes = 2 * 60;
  const nextHour = (Math.floor(currentMinutes / 60) + 1) * 60;
  const startMinutes =
    currentMinutes < openingMinutes ? openingMinutes : nextHour;
  const useToday = startMinutes + durationMinutes <= closingMinutes;
  const date = useToday ? now : new Date(now);

  if (!useToday) date.setDate(date.getDate() + 1);

  const formatDate = (value) =>
    `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  const formatTime = (minutes) =>
    `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
  const start = useToday ? startMinutes : openingMinutes;

  return {
    date: formatDate(date),
    start: formatTime(start),
    end: formatTime(start + durationMinutes),
    students: 28,
  };
};

function FindLab({ onNavigate }) {
  const [form, setForm] = useState(defaultSearchForm);
  const [formEdited, setFormEdited] = useState(false);
  const [purpose, setPurpose] = useState("");
  const [result, setResult] = useState(null);
  const [requestLab, setRequestLab] = useState(null);
  const [searchedForm, setSearchedForm] = useState(null);
  const [loading, setLoading] = useState(false);
  const [requesting, setRequesting] = useState(null);
  const [confirmation, setConfirmation] = useState(false);
  const [requestedLab, setRequestedLab] = useState(null);
  const [searchNeedsRefresh, setSearchNeedsRefresh] = useState(false);
  const [error, setError] = useState("");
  const [requestError, setRequestError] = useState("");
  const resultsRef = useRef(null);
  const userScrolledDuringSearchRef = useRef(false);
  const requestFormRef = useRef(null);
  const requestErrorRef = useRef(null);
  const endTimeRef = useRef(null);
  const requestCardRef = useRef(null);
  const requestTriggerRef = useRef(null);
  const returnToResultsRef = useRef(null);
  const confirmationRef = useRef(null);

  useLayoutEffect(() => {
    if (requestLab || !returnToResultsRef.current) return;
    const target = returnToResultsRef.current;
    returnToResultsRef.current = null;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "start",
    });
    requestTriggerRef.current?.focus({ preventScroll: true });
  }, [requestLab]);

  useEffect(() => {
    if (!loading) return undefined;
    const handleScroll = () => {
      userScrolledDuringSearchRef.current = true;
    };
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, [loading]);

  useEffect(() => {
    if (!result || userScrolledDuringSearchRef.current) return undefined;
    const target = resultsRef.current;
    if (!target) return undefined;
    return scrollToElement(target);
  }, [result]);

  useEffect(() => {
    if (!requestLab || !requestFormRef.current) return;
    const target = requestFormRef.current;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    target.querySelector("textarea")?.focus({ preventScroll: true });
  }, [requestLab]);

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

  useEffect(() => {
    if (!requestError || !requestErrorRef.current) return;
    const target = requestErrorRef.current;
    const reducedMotion = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    target.scrollIntoView({
      behavior: reducedMotion ? "auto" : "smooth",
      block: "center",
    });
    target.focus({ preventScroll: true });
  }, [requestError]);

  const set = (key) => (event) => {
    setForm((current) => ({ ...current, [key]: event.target.value }));
    setFormEdited(true);
    setError("");
    setRequestError("");
    if (result) {
      setResult(null);
      setRequestLab(null);
      setSearchNeedsRefresh(true);
    }
  };
  const setRequestPurpose = (event) => {
    setPurpose(event.target.value);
    setRequestError("");
  };
  const body = () => ({
    ...form,
    classType: "Computer Lab",
    students: Number(form.students),
  });

  const search = async (event) => {
    event.preventDefault();
    if (loading || requesting) return;
    let query = body();
    if (query.end <= query.start) {
      setError("End time must be after the start time.");
      endTimeRef.current?.focus();
      return;
    }
    if (startTimeHasPassed(query.date, query.start)) {
      if (formEdited) {
        setError("This start time has already passed. Choose a future time.");
        setResult(null);
        setRequestLab(null);
        setSearchedForm(null);
        setSearchNeedsRefresh(false);
        setConfirmation(false);
        setRequestedLab(null);
        return;
      }

      const refreshedForm = defaultSearchForm();
      setForm(refreshedForm);
      query = {
        ...refreshedForm,
        classType: "Computer Lab",
        students: Number(refreshedForm.students),
      };
    }
    userScrolledDuringSearchRef.current = false;
    setLoading(true);
    setError("");
    setSearchNeedsRefresh(false);
    setResult(null);
    setRequestLab(null);
    setSearchedForm(null);
    setConfirmation(false);
    setRequestedLab(null);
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

  const beginRequest = (lab, trigger) => {
    requestTriggerRef.current = trigger;
    setError("");
    setRequestError("");
    setPurpose("");
    setRequestLab(lab);
  };

  const backToResults = () => {
    returnToResultsRef.current = requestCardRef.current;
    setRequestError("");
    setRequestLab(null);
  };

  const request = async (event) => {
    event.preventDefault();
    if (!requestLab || requesting) return;
    if (startTimeHasPassed(searchedForm.date, searchedForm.start)) {
      setRequestError(
        "This start time has already passed. Search again for a future time.",
      );
      return;
    }
    if (!purpose.trim()) {
      setRequestError(
        "Enter a course, subject, or activity purpose before requesting a room.",
      );
      return;
    }
    const formattedPurpose = purpose
      .trim()
      .replace(/\p{L}/u, (letter) => letter.toUpperCase());
    setRequestError("");
    setPurpose(formattedPurpose);
    setRequesting(requestLab.id);
    try {
      await api("/reservations", {
        method: "POST",
        body: {
          ...searchedForm,
          purpose: formattedPurpose,
          roomId: requestLab.id,
        },
      });
      setRequestedLab(requestLab);
      setConfirmation(true);
      setResult(null);
      setRequestLab(null);
    } catch (err) {
      setRequestError(err.message);
    } finally {
      setRequesting(null);
    }
  };

  const rooms = result?.rooms ?? [];
  const bestRoom = rooms[0];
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

        <h1 className="page-title">Find a room that fits</h1>

        <p className="page-sub">
          Enter your preferred schedule and class size. RoomWatch checks room
          schedules and reservations to find available rooms for your class.
        </p>
      </header>

      <form className="card search search-panel" onSubmit={search}>
        <div className="search-intro">
          <span className="search-step">01</span>
          <div>
            <h2>Search details</h2>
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
            disabled={loading || Boolean(requesting)}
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
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <label className="field">
          End time
          <input
            type="time"
            min="07:00"
            max="19:00"
            ref={endTimeRef}
            value={form.end}
            onChange={set("end")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <label className="field">
          Students
          <input
            type="number"
            min="1"
            max="1000"
            value={form.students}
            onChange={set("students")}
            disabled={loading || Boolean(requesting)}
            required
          />
        </label>
        <button
          className="btn btn-primary search-submit"
          type="submit"
          disabled={loading || Boolean(requesting)}
          aria-busy={loading || Boolean(requesting)}
        >
          <span>{loading ? "Searching rooms…" : "Show available rooms"}</span>
        </button>
      </form>

      {loading && (
        <p className="search-status" role="status">
          Checking room availability and ranking matches…
        </p>
      )}

      {searchNeedsRefresh && (
        <p className="notice" role="status">
          Search details changed. Search again to refresh matching rooms.
        </p>
      )}

      {error && (
        <p className="alert" role="alert">
          {error}
        </p>
      )}

      {loading && (
        <div
          className="room-results-loading"
          aria-label="Loading room recommendations"
          aria-busy="true"
          aria-hidden="true"
        >
          {Array.from({ length: 3 }, (_, index) => (
            <article
              key={index}
              className="card room-result room-result-skeleton"
            >
              <div className="room-result-content">
                <span className="room-skeleton room-skeleton-title" />
                <span className="room-skeleton room-skeleton-meta" />
                <span className="room-skeleton room-skeleton-reason" />
              </div>
              <span className="room-skeleton room-skeleton-action" />
            </article>
          ))}
        </div>
      )}

      {!result && !confirmation && (
        <section className="card find-help" aria-labelledby="find-help-title">
          <div className="find-help-intro">
            <h2 id="find-help-title">Need some help choosing?</h2>
            <p>
              Here is how RoomWatch picks a room, so you know what to expect
              before you search.
            </p>
          </div>
          <ul className="find-help-list">
            <li>
              <h3>Closest fit first</h3>
              <p>
                Rooms are ranked by how little space is left over, so a small
                group is not placed in the biggest room.
              </p>
            </li>
            <li>
              <h3>Requests hold the slot</h3>
              <p>
                A pending request already blocks that time for other students,
                so request only the time you need.
              </p>
            </li>
            <li>
              <h3>Staff make the final call</h3>
              <p>
                Staff approve or decline each request. You can follow the result
                in My requests.
              </p>
            </li>
          </ul>
        </section>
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
                <span>Purpose: {purpose.trim()}</span>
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
          </div>
        </section>
      )}

      {result && (
        <div ref={resultsRef} className="results" aria-live="polite">
          <div className="results-head">
            <div>
              <p className="eyebrow">MATCHING COMPUTER ROOMS</p>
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
          {bestRoom && (
            <section
              className="recommendation-insight"
              aria-labelledby="recommendation-insight-title"
            >
              <span className="recommendation-insight-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none">
                  <path
                    d="m12 3 1.7 5.3L19 10l-5.3 1.7L12 17l-1.7-5.3L5 10l5.3-1.7L12 3Z"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                  />
                  <path
                    d="m19 15 .9 2.1L22 18l-2.1.9L19 21l-.9-2.1L16 18l2.1-.9L19 15Z"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinejoin="round"
                  />
                </svg>
              </span>
              <div className="recommendation-insight-content">
                <div className="recommendation-insight-heading">
                  <h3 id="recommendation-insight-title">
                    {result.source === "ai"
                      ? "AI Recommendation Insight"
                      : "Rule-based Recommendation Insight"}
                  </h3>
                  <span className="recommendation-insight-source">
                    {result.source === "ai" ? "AI ranked" : "Rule based"}
                  </span>
                </div>
                <p className="recommendation-insight-match">
                  Best match: <strong>{bestRoom.name}</strong>
                </p>
                {bestRoom.reason && (
                  <p className="recommendation-insight-reason">
                    {bestRoom.reason}
                  </p>
                )}
                <p className="recommendation-insight-criteria">
                  Matched using {bestRoom.seats} seats, {bestRoom.computers}{" "}
                  computers, and your group of {searchedForm.students}.
                </p>
              </div>
            </section>
          )}
          {rooms.map((lab, index) => (
            <article
              key={lab.id}
              ref={requestLab?.id === lab.id ? requestCardRef : null}
              className="card result room-result"
            >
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
                type="button"
                className={`btn ${index === 0 ? "btn-primary" : ""}`}
                onClick={(event) => beginRequest(lab, event.currentTarget)}
                disabled={Boolean(requesting)}
              >
                {requesting === lab.id
                  ? "Sending request…"
                  : "Request this room"}
              </button>
              {requestLab?.id === lab.id && (
                <form
                  ref={requestFormRef}
                  className="room-request-form"
                  onSubmit={request}
                >
                  <div className="room-request-heading">
                    <h2>Request {requestLab.name}</h2>
                    <p>
                      {selectedDate} ·{" "}
                      {timeRange(searchedForm.start, searchedForm.end)} ·{" "}
                      {searchedForm.students} students
                    </p>
                  </div>
                  <label className="field">
                    Course / subject or activity purpose (required)
                    <textarea
                      value={purpose}
                      onChange={setRequestPurpose}
                      maxLength={120}
                      rows={2}
                      placeholder="e.g. CS 101 lecture or group project"
                      disabled={Boolean(requesting)}
                      aria-describedby={`room-request-purpose-help${requestError ? " room-request-error" : ""}`}
                      required
                    />
                    <small id="room-request-purpose-help">
                      Shown with approved room bookings so others know what the
                      room is being used for.
                    </small>
                  </label>
                  {requestError && (
                    <p
                      ref={requestErrorRef}
                      id="room-request-error"
                      className="alert"
                      role="alert"
                      tabIndex={-1}
                    >
                      {requestError}
                    </p>
                  )}
                  <div className="room-request-actions">
                    <button
                      className="btn btn-primary"
                      type="submit"
                      disabled={Boolean(requesting)}
                    >
                      {requesting ? "Sending request…" : "Send request"}
                    </button>
                    <button
                      className="btn"
                      type="button"
                      onClick={backToResults}
                      disabled={Boolean(requesting)}
                    >
                      Back to results
                    </button>
                  </div>
                </form>
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}

export default FindLab;
