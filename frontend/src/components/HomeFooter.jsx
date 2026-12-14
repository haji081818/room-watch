const PAGE_LINKS = [
  { page: 'find', label: 'Find a lab' },
  { page: 'availability', label: 'Availability' },
  { page: 'requests', label: 'My reservations' },
]

const STAFF_PAGE_LINKS = [
  { page: 'availability', label: 'Availability' },
  { page: 'requests', label: 'My reservations' },
  { page: 'reservations', label: 'Approvals' },
  { page: 'schedules', label: 'Class schedule' },
  { page: 'staff', label: 'Utilization' },
  { page: 'accounts', label: 'Accounts' },
]

function HomeFooter({ onNavigate, variant = 'home', isStaff = false }) {
  const pageLinks = isStaff ? STAFF_PAGE_LINKS : PAGE_LINKS
  return (
    <footer className={`home-footer${variant === 'page' ? ' home-footer-page' : ''}${isStaff ? ' home-footer-staff' : ''}`}>
      <div className="home-footer-inner">
        <div className="home-footer-columns">
          <div className="home-footer-brand">
            <strong>RoomWatch</strong>
            <p>Computer laboratory availability and reservation for COT students and faculty at CTU Danao.</p>
          </div>

          <nav className="home-footer-column" aria-label="Pages">
            <h2>PAGES</h2>
            <div className="home-footer-links">
              {pageLinks.map(({ page, label }) => (
                <button type="button" key={page} onClick={() => onNavigate(page)}>
                  {label}
                </button>
              ))}
            </div>
          </nav>

          <section className="home-footer-column" aria-labelledby="home-footer-hours">
            <h2 id="home-footer-hours">LAB HOURS</h2>
            <p>Daily, 7:00 AM to 7:00 PM</p>
            <p>Status updates every 30 seconds.</p>
          </section>

          <section className="home-footer-column" aria-labelledby="home-footer-help">
            <h2 id="home-footer-help">NEED HELP?</h2>
            <p>{isStaff ? 'Review approvals and keep laboratory availability up to date.' : 'Ask the COT facility staff about your account or a room change.'}</p>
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
