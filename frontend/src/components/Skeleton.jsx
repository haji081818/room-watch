import './Skeleton.css'

export function Skeleton({ className = '' }) {
  return <span className={`skeleton ${className}`} aria-hidden="true" />
}

export function SkeletonRows({ label, count = 3 }) {
  return (
    <div className="skeleton-rows" role="status">
      <span className="staff-visually-hidden">{label}</span>
      {Array.from({ length: count }, (_, index) => (
        <div className="skeleton-row" key={index} aria-hidden="true">
          <div className="skeleton-copy">
            <Skeleton className="skeleton-title" />
            <Skeleton className="skeleton-detail" />
          </div>
          <Skeleton className="skeleton-badge" />
        </div>
      ))}
    </div>
  )
}

export function FinderSkeleton() {
  return (
    <div className="finder-results" aria-hidden="true">
      <div className="finder-results-heading">
        <div className="skeleton-copy">
          <Skeleton className="skeleton-heading" />
          <Skeleton className="skeleton-detail" />
        </div>
        <Skeleton className="skeleton-badge" />
      </div>
      <div className="campus-panel finder-insight">
        <Skeleton className="skeleton-icon" />
        <div className="skeleton-copy">
          <Skeleton className="skeleton-label" />
          <Skeleton className="skeleton-heading" />
          <Skeleton className="skeleton-description" />
          <div className="finder-insight-criteria">
            <Skeleton className="skeleton-metric" />
            <Skeleton className="skeleton-metric" />
            <Skeleton className="skeleton-metric" />
          </div>
        </div>
      </div>
      <div className="campus-panel">
        {Array.from({ length: 2 }, (_, index) => (
          <div className="campus-room" key={index}>
            <div className="skeleton-copy">
              <Skeleton className="skeleton-title" />
              <Skeleton className="skeleton-detail" />
            </div>
            <Skeleton className="skeleton-badge" />
            <Skeleton className="skeleton-title" />
            <Skeleton className="skeleton-control" />
          </div>
        ))}
      </div>
    </div>
  )
}

export function AvailabilitySkeleton() {
  return (
    <div className="skeleton-availability" role="status">
      <span className="staff-visually-hidden">Loading lab availability…</span>
      <div className="campus-panel availability-toolbar">
        <div className="availability-toolbar-heading">
          <div className="skeleton-copy">
            <Skeleton className="skeleton-heading" />
            <Skeleton className="skeleton-detail" />
          </div>
          <Skeleton className="skeleton-badge" />
        </div>
        <div className="campus-fields">
          <Skeleton className="skeleton-control" />
          <Skeleton className="skeleton-control" />
        </div>
      </div>
      <Skeleton className="skeleton-detail" />
      <div className="availability-grid">
        {Array.from({ length: 4 }, (_, index) => (
          <div className="campus-panel availability-card" key={index}>
            <div className="availability-card-heading">
              <Skeleton className="skeleton-icon" />
              <div className="skeleton-copy">
                <Skeleton className="skeleton-title" />
                <Skeleton className="skeleton-detail" />
              </div>
              <Skeleton className="skeleton-badge" />
            </div>
            <Skeleton className="skeleton-info" />
            <Skeleton />
            <Skeleton className="skeleton-title" />
            <Skeleton className="skeleton-control" />
          </div>
        ))}
      </div>
    </div>
  )
}
