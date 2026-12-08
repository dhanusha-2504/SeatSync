import { Link } from "react-router-dom";

function NotFoundPage() {
  return (
    <div className="container page-section">
      <div className="empty-state-card">
        <span className="eyebrow-label" style={{ justifyContent: "center" }}>
          <span className="eyebrow-dot" aria-hidden="true" />
          404 Error
        </span>
        <h1 style={{ marginTop: "0.75rem" }}>Page Not Found</h1>
        <p>The page you requested does not exist or may have moved.</p>
        <div className="hero-actions" style={{ justifyContent: "center" }}>
          <Link to="/" className="btn btn-primary">
            Go to Home
          </Link>
          <Link to="/events" className="btn btn-secondary">
            Explore Events
          </Link>
        </div>
      </div>
    </div>
  );
}

export default NotFoundPage;
