import { Link } from "react-router-dom";

function Footer() {
  return (
    <footer className="footer">
      <div className="container">
        <div className="footer-grid">
          <div>
            <Link to="/" className="footer-brand-row">
              <img
                src="/favicon.svg"
                alt="SeatSync logo"
                width="30"
                height="30"
              />
              <span className="footer-brand">SeatSync</span>
            </Link>
            <p className="footer-text">
              Editorial event discovery and real-time seat reservations. Built
              for live experiences, clear seat availability, and effortless
              booking management.
            </p>
          </div>

          <div>
            <p className="footer-col-title">Navigation</p>
            <div className="footer-links">
              <Link to="/">Home</Link>
              <Link to="/events">Explore Events</Link>
              <Link to="/#categories">Categories</Link>
              <Link to="/#about">About</Link>
            </div>
          </div>

          <div>
            <p className="footer-col-title">Account</p>
            <div className="footer-links">
              <Link to="/my-bookings">My Bookings</Link>
              <Link to="/login">Login</Link>
              <Link to="/register">Register</Link>
            </div>
          </div>
        </div>

        <div className="footer-bottom">
          <span>
            &copy; {new Date().getFullYear()} SeatSync. All rights reserved.
          </span>
          <span>Live Seat Holds &amp; PostgreSQL Availability</span>
        </div>
      </div>
    </footer>
  );
}

export default Footer;
