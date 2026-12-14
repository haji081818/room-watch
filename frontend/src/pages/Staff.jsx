import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api.js";
import StaffDeclineForm from "../components/StaffDeclineForm.jsx";
import CampusIcon from "../components/CampusIcon.jsx";
import { Skeleton, SkeletonRows } from "../components/Skeleton.jsx";
import { fmtDate, timeRange } from "../utils.js";

const DASHBOARD_REFRESH_INTERVAL = 15000;
const CHART_HOURS = Array.from({ length: 13 }, (_, index) => index + 7);
const HOUR_TICKS = CHART_HOURS.map((hour, index) => ({
  hour,
  label: `${hour % 12 || 12}${hour < 12 ? "AM" : "PM"}`,
  position: ((index + 0.5) / CHART_HOURS.length) * 100,
}));
const STATUS_LABELS = {
  free: "Free",
  inuse: "In use",
  reserved: "Reserved",
  pending: "Pending approval",
  maintenance: "Maintenance",
};

function Staff() {
  const [data, setData] = useState(null);
  const [pending, setPending] = useState([]);
  const [summary, setSummary] = useState(null);
  const [summaryError, setSummaryError] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [toast, setToast] = useState(null);
  const [toastClosing, setToastClosing] = useState(false);
  const [working, setWorking] = useState("");
  const [decliningId, setDecliningId] = useState(null);
  const [declineReason, setDeclineReason] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);
  const refreshInFlightRef = useRef(false);
  const refreshRequestedRef = useRef(false);

  const refresh = useCallback(async () => {
    if (refreshInFlightRef.current) {
      refreshRequestedRef.current = true;
      return;
    }

    refreshInFlightRef.current = true;
    try {
      do {
        refreshRequestedRef.current = false;
        try {
          const [overview, requests] = await Promise.all([
            api("/staff/overview"),
            api("/staff/requests/pending"),
          ]);
          setData(overview);
          setPending(requests.reservations);
          setLastUpdated(new Date());
          setError("");
        } catch (err) {
          setError(err.message);
        }
      } while (refreshRequestedRef.current);
    } finally {
      setLoading(false);
      refreshInFlightRef.current = false;
    }
  }, []);

  const refreshSummary = useCallback(async () => {
    try {
      const result = await api("/ai/insights");
      setSummary(result);
      setSummaryError("");
    } catch (err) {
      setSummaryError(err.message);
    }
  }, []);

  useEffect(() => {
    if (!toast) return;
    const fadeTimer = setTimeout(() => setToastClosing(true), 3200);
    const removeTimer = setTimeout(() => setToast(null), 3500);
    return () => {
      clearTimeout(fadeTimer);
      clearTimeout(removeTimer);
    };
  }, [toast]);

  useEffect(() => {
    const initialLoad = setTimeout(() => {
      void refresh();
      void refreshSummary();
    }, 0);
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, DASHBOARD_REFRESH_INTERVAL);
    const refreshWhenVisible = () => {
      if (document.visibilityState === "visible") void refresh();
    };
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      clearTimeout(initialLoad);
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refresh, refreshSummary]);

  const decide = async (id, decision, reason) => {
    const actionKey = `${id}-${decision}`;
    setWorking(actionKey);
    setToast(null);
    setToastClosing(false);
    try {
      const options = { method: "PUT" };
      if (decision === "decline") options.body = { reason };
      await api(`/bookings/${id}/${decision}`, options);
      if (decision === "decline") {
        setDecliningId(null);
        setDeclineReason("");
      }
      setToastClosing(false);
      setToast({
        kind: "success",
        message:
          decision === "approve" ? "Request approved." : "Request declined.",
      });
      await refresh();
    } catch (err) {
      setToastClosing(false);
      setToast({ kind: "error", message: err.message });
    } finally {
      setWorking("");
    }
  };

  const submitDecline = (event, id) => {
    event.preventDefault();
    const reason = declineReason.trim();
    if (reason) void decide(id, "decline", reason);
  };

  const setMaintenance = async (lab) => {
    const closed = lab.status !== "maintenance";
    const actionKey = `lab-${lab.id}`;
    setWorking(actionKey);
    setToast(null);
    setToastClosing(false);
    try {
      await api(`/rooms/${lab.id}/maintenance`, {
        method: "PUT",
        body: { closed },
      });
      setToastClosing(false);
      setToast({
        kind: "success",
        message: closed
          ? `${lab.name} closed for maintenance.`
          : `${lab.name} reopened.`,
      });
      await refresh();
    } catch (err) {
      setToastClosing(false);
      setToast({ kind: "error", message: err.message });
    } finally {
      setWorking("");
    }
  };

  const stats = data?.stats;
  const maxHourValue = Math.max(
    ...(data?.busiestHours.map((item) => item.value) ?? [0]),
    1,
  );
  const chartHours = CHART_HOURS.map((hour) => ({
    hour,
    value: data?.busiestHours.find((item) => item.hour === hour)?.value ?? 0,
  }));
  const currentDate = new Intl.DateTimeFormat("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  }).format(new Date());

  return (
    <section className="staff-dashboard">
      <header className="campus-page-banner">
        <h1>Lab utilization</h1>
        <p>
          {currentDate} <span aria-hidden="true">·</span> Review requests and
          keep the labs up to date.
        </p>
        <p className="staff-auto-refresh">
          Checks for updates every 15 seconds
          {lastUpdated && (
            <>
              {" "}
              <span aria-hidden="true">·</span> Updated{" "}
              {lastUpdated.toLocaleTimeString([], {
                hour: "numeric",
                minute: "2-digit",
              })}
            </>
          )}
        </p>
      </header>

      {toast && (
        <div
          className={`staff-toast staff-toast-${toast.kind}${toastClosing ? " staff-toast-closing" : ""}`}
          role="status"
        >
          {toast.message}
        </div>
      )}
      {error && (
        <div className="staff-error" role="alert">
          <span>
            {error}
            {data &&
              " Showing the last successful data; it may be out of date."}
          </span>
          <button
            type="button"
            className="staff-button staff-button-secondary"
            onClick={() => {
              if (!data) setLoading(true);
              refresh();
            }}
          >
            Retry
          </button>
        </div>
      )}

      <div className="staff-stat-grid" aria-label="Today at a glance">
        {[
          ["Pending requests", stats?.pending, "clock"],
          ["Approved today", stats?.approvedToday, "check"],
          [
            "Labs busy now",
            stats ? `${stats.busyNow} of ${stats.openLabs}` : null,
            "monitor",
          ],
          [
            "Lab utilization today",
            stats ? `${stats.utilizationToday}%` : null,
            "chart",
          ],
        ].map(([label, value, icon]) => (
          <article className="staff-card staff-stat-card" key={label}>
            <span className="campus-tile-icon">
              <CampusIcon name={icon} />
            </span>
            <span className="staff-muted">{label}</span>
            {loading && !data ? (
              <Skeleton className="staff-stat-skeleton" />
            ) : (
              <strong>{value ?? "—"}</strong>
            )}
          </article>
        ))}
      </div>

      <div className="staff-columns staff-request-columns">
        <section className="staff-card" aria-labelledby="pending-heading">
          <div className="staff-card-heading">
            <div>
              <h2 id="pending-heading">Pending reservation requests</h2>
              <p>Approve checks for class and reservation clashes first.</p>
            </div>
            <span className="staff-count">
              {data
                ? `${pending.length} pending`
                : loading
                  ? "Loading"
                  : "Unavailable"}
            </span>
          </div>
          {loading && !data ? (
            <SkeletonRows label="Loading requests…" />
          ) : !data ? (
            <p className="staff-empty" role="status">
              Pending requests could not be loaded.
            </p>
          ) : pending.length === 0 ? (
            <p className="staff-empty" role="status">
              No pending requests. You’re all caught up.
            </p>
          ) : (
            <div className="staff-request-list">
              {pending.map((request) => (
                <article className="staff-request" key={request.id}>
                  <div className="staff-request-copy">
                    <div className="staff-request-title">
                      <h3>{request.userName}</h3>
                      {request.has_clash && (
                        <span className="staff-chip staff-chip-clash">
                          Clash
                        </span>
                      )}
                    </div>
                    <p>{request.roomName}</p>
                    <p>
                      {fmtDate(request.date)} <span aria-hidden="true">·</span>{" "}
                      {timeRange(request.startTime, request.endTime)}
                    </p>
                    <p>
                      <strong>Purpose:</strong>{" "}
                      {request.purpose || "Purpose not provided."}
                    </p>
                  </div>
                  <div className="staff-actions">
                    {decliningId === request.id ? (
                      <StaffDeclineForm
                        value={declineReason}
                        onChange={(event) =>
                          setDeclineReason(event.target.value)
                        }
                        onCancel={() => {
                          setDecliningId(null);
                          setDeclineReason("");
                        }}
                        onSubmit={(event) => submitDecline(event, request.id)}
                        disabled={working === `${request.id}-decline`}
                      />
                    ) : (
                      <>
                        <button
                          type="button"
                          className="staff-button staff-button-primary"
                          disabled={Boolean(working)}
                          onClick={() => decide(request.id, "approve")}
                        >
                          {working === `${request.id}-approve`
                            ? "Approving…"
                            : "Approve"}
                        </button>
                        <button
                          type="button"
                          className="staff-button staff-button-secondary"
                          disabled={Boolean(working)}
                          onClick={() => {
                            setDecliningId(request.id);
                            setDeclineReason("");
                          }}
                        >
                          Decline
                        </button>
                      </>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="staff-card" aria-labelledby="upcoming-heading">
          <div className="staff-card-heading">
            <div>
              <h2 id="upcoming-heading">Upcoming approved</h2>
              <p>Next confirmed reservations</p>
            </div>
          </div>
          {!data && loading ? (
            <SkeletonRows label="Loading reservations…" />
          ) : !data ? (
            <p className="staff-empty" role="status">
              Upcoming reservations could not be loaded.
            </p>
          ) : data?.upcoming.length ? (
            <div className="staff-upcoming-list">
              {data.upcoming.map((request) => (
                <article className="staff-upcoming" key={request.id}>
                  <div>
                    <h3>{request.roomName}</h3>
                    <p>
                      {request.userName} <span aria-hidden="true">·</span>{" "}
                      {fmtDate(request.date)}
                    </p>
                    <p>{timeRange(request.startTime, request.endTime)}</p>
                    <p>
                      <strong>Purpose:</strong>{" "}
                      {request.purpose || "Purpose not provided."}
                    </p>
                  </div>
                  <span className="staff-chip staff-chip-approved">
                    Approved
                  </span>
                </article>
              ))}
            </div>
          ) : (
            <p className="staff-empty" role="status">
              No upcoming approved reservations.
            </p>
          )}
        </section>
      </div>

      <div className="staff-columns staff-insight-columns">
        <section className="staff-card" aria-labelledby="hours-heading">
          <div className="staff-card-heading">
            <div>
              <h2 id="hours-heading">Busiest hours</h2>
              <p>Reservation and class starts today</p>
            </div>
          </div>
          {!data && loading ? (
            <Skeleton className="staff-chart-skeleton" />
          ) : !data ? (
            <p className="staff-empty">Busiest hours could not be loaded.</p>
          ) : (
            <>
              <div
                className="staff-chart"
                aria-label="Hourly starts from 7 AM to 7 PM"
              >
                <div className="staff-chart-bars" aria-hidden="true">
                  {chartHours.map(({ hour, value }) => (
                    <div
                      className="staff-chart-column"
                      key={hour}
                      title={`${value} start${value === 1 ? "" : "s"} at ${hour % 12 || 12}${hour < 12 ? " AM" : " PM"}`}
                    >
                      <div className="staff-chart-track">
                        <span
                          style={{
                            height: `${value ? Math.max((value / maxHourValue) * 100, 4) : 0}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <div className="staff-chart-axis" aria-hidden="true">
                  {HOUR_TICKS.map(({ hour, label, position }) => (
                    <span
                      className="staff-chart-axis-label"
                      key={hour}
                      style={{ left: `${position}%` }}
                    >
                      {label}
                    </span>
                  ))}
                </div>
              </div>
              <table className="staff-visually-hidden">
                <caption>Class and reservation starts by hour</caption>
                <thead>
                  <tr>
                    <th>Hour</th>
                    <th>Starts</th>
                  </tr>
                </thead>
                <tbody>
                  {chartHours.map(({ hour, value }) => (
                    <tr key={hour}>
                      <td>{`${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`}</td>
                      <td>{value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </section>

        <section className="staff-card" aria-labelledby="ai-heading">
          <div className="staff-card-heading">
            <div>
              <h2 id="ai-heading">Lab usage summary</h2>
              <p>
                {summary?.source === "ai"
                  ? "AI-generated from lab metrics"
                  : "Operational snapshot"}
              </p>
            </div>
          </div>
          {summaryError || summary ? (
            <p
              className="staff-summary"
              role={summaryError ? "alert" : undefined}
            >
              {summaryError || summary.text}
            </p>
          ) : (
            <div className="skeleton-copy" role="status">
              <span className="staff-visually-hidden">
                Preparing a summary…
              </span>
              <Skeleton />
              <Skeleton />
              <Skeleton className="skeleton-detail" />
            </div>
          )}
        </section>
      </div>

      <section className="staff-laboratories" aria-labelledby="labs-heading">
        <div className="staff-section-heading">
          <div>
            <h2 id="labs-heading">Laboratories</h2>
            <p>Staff can close a lab for maintenance.</p>
          </div>
        </div>
        {!data && loading ? (
          <div className="staff-lab-grid" aria-label="Loading laboratories">
            <div className="staff-card">
              <Skeleton />
              <Skeleton />
            </div>
            <div className="staff-card">
              <Skeleton />
              <Skeleton />
            </div>
          </div>
        ) : !data ? (
          <p className="staff-empty" role="status">
            Laboratory data could not be loaded.
          </p>
        ) : data?.labs.length ? (
          <div className="staff-lab-grid">
            {data.labs.map((lab) => (
              <article className="staff-card staff-lab-card" key={lab.id}>
                <div className="staff-lab-heading">
                  <h3>{lab.name}</h3>
                  <span
                    className={`staff-chip staff-chip-${lab.badgeState || lab.state}`}
                  >
                    {lab.badge || STATUS_LABELS[lab.state] || "Free"}
                  </span>
                </div>
                <p className="staff-lab-capacity">
                  {lab.seats} seats <span aria-hidden="true">·</span>{" "}
                  {lab.computers} computers
                </p>
                <p className="staff-lab-note">{lab.note}</p>
                <button
                  type="button"
                  className="staff-button staff-button-secondary staff-maintenance-button"
                  disabled={Boolean(working)}
                  onClick={() => setMaintenance(lab)}
                >
                  {working === `lab-${lab.id}`
                    ? "Updating…"
                    : lab.status === "maintenance"
                      ? "Reopen lab"
                      : "Close for maintenance"}
                </button>
              </article>
            ))}
          </div>
        ) : (
          <p className="staff-empty" role="status">
            No laboratory data available.
          </p>
        )}
      </section>
    </section>
  );
}

export default Staff;
