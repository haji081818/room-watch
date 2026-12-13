import CampusIcon from './CampusIcon.jsx'

function LabCard({ room, children, onReserve }) {
  return (
    <article className="campus-room">
      <div>
        {room.building && <span className="campus-tag">{room.building}</span>}
        <h3 className="campus-mono">{room.name}</h3>
        <small>{room.type || 'Computer lab'} · <span className="campus-mono">{room.seats}</span> seats</small>
        <div className="campus-equipment"><CampusIcon name="monitor" /> {room.computers} computers</div>
      </div>
      {children}
      <div>
        {onReserve && <button className="campus-primary" type="button" onClick={onReserve}>Reserve slot</button>}
      </div>
    </article>
  )
}

export default LabCard
