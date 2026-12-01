
import RequestCard from './components/RequestCard.jsx';
import './App.css';

function App() {
  return (
    <main>
      <h1>RoomWatch</h1>
      <p>Find the rooms, mag klase nata</p>

      <div className="card">
        <RequestCard roomName="Room 201" capacity={45} availability="Available" />
        <RequestCard roomName="Room 202" capacity={50} availability="Occupied" />
        <RequestCard roomName="Room 203" capacity={50} availability="Available" />
      </div>
    </main>
  );
}

export default App;