function RequestCard({ roomName, capacity, availability }) {
  return (
    <div className="card">
      <h2>{roomName}</h2>
      <p>Capacity: {capacity}</p>
      <p>Availability: {availability}</p>
    </div>
  )
}

export default RequestCard
