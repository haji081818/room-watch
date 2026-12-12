const PAGE_LINKS = [
  { page: 'find', label: 'Find a room' },
  { page: 'availability', label: 'Availability' },
  { page: 'requests', label: 'My requests' },
]

function HomeFooter({ onNavigate, variant = 'home' }) {
  if (variant === 'staff') {
    return (
      <footer className="home-footer home-footer-staff">
        <div className="home-footer-inner">
          <div className="home-footer-bottom">
            <span>
              <strong>RoomWatch</strong> · COT staff console
            </span>
            <span>© {new Date().getFullYear()} RoomWatch · CTU Danao Campus</span>
          </div>
        </div>
      </footer>
    )
  }

  return (
    <footer className={`home-footer${variant === 'page' ? ' home-footer-page' : ''}`}>
      <div className="home-footer-inner">
        <div className="home-footer-columns">
          <div className="home-footer-brand">
            <strong>RoomWatch</strong>
            <p>Computer room availability and reservation for COT students and faculty at CTU Danao.</p>
          </div>

          <nav className="home-footer-column" aria-label="Pages">
            <h2>Pages</h2>
            <div className="home-footer-links">
              {PAGE_LINKS.map(({ page, label }) => (
                <button type="button" key={page} onClick={() => onNavigate(page)}>
                  {label}
                </button>
              ))}
            </div>
          </nav>

          <section className="home-footer-column" aria-labelledby="home-footer-hours">
            <h2 id="home-footer-hours">Room hours</h2>
            <p>Daily, 7:00 AM to 7:00 PM</p>
            <p>Status updates every 30 seconds.</p>
          </section>

          <section className="home-footer-column" aria-labelledby="home-footer-help">
            <h2 id="home-footer-help">Need help?</h2>
            <p>Ask the COT facility staff about your account or a room change.</p>
          </section>
        </div>

        <div className="home-footer-bottom">
          <span>© {new Date().getFullYear()} RoomWatch · CTU Danao Campus</span>
          <span>Built by Group CodeBrew for CC316 and PC3180</span>
        </div>
      </div>
    </footer>
  )
}

export default HomeFooter
