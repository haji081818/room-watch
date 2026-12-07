const BADGE = { free: 'badge-free', inuse: 'badge-busy', reserved: 'badge-reserved' }

function LabCard({ lab }) {
  return (
    <div className="card">
      <div className="lab-head">
        <h2>{lab.name}</h2>
        <span className={`badge ${BADGE[lab.state] || 'badge-rank'}`}>{lab.badge}</span>
      </div>
      <p className="meta">{lab.seats} seats · {lab.computers} computers · {lab.note}</p>
      <div className="timeline" role="img" aria-label={`${lab.name} schedule, 7 AM to 7 PM`}>
        {lab.timeline.map((s, i) => (
          <div key={i} className={`seg ${s.state}`} style={{ flex: s.end - s.start }} />
        ))}
      </div>
      <small className="meta">7 AM to 7 PM today</small>
    </div>
  )
}

export default LabCard
