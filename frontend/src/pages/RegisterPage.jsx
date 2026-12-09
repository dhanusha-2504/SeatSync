import { useState } from "react";
import { Link } from "react-router-dom";
import { registerUser } from "../services/api";
import { useAuth } from "../context/AuthContext";

function RegisterPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [role, setRole] = useState("STUDENT");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const { user, isAuthenticated, logout } = useAuth();

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setSubmitting(true);

    try {
      const data = await registerUser({ name, email, password, role });
      setSuccessMessage(
        `Account created for ${data.user.name} (${data.user.email}). You can now log in.`
      );
      setName("");
      setEmail("");
      setPassword("");
      setRole("STUDENT");
    } catch (error) {
      setErrorMessage(
        error.message || "Unable to register. Please check your details."
      );
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container auth-page">
      <div className="auth-visual-panel" aria-hidden="true">
        <img
          src="/images/cat-technology.jpg"
          alt=""
          className="auth-visual-img"
        />
        <div className="auth-visual-scrim" />
        <div className="auth-visual-copy">
          <span className="eyebrow-label">
            <span className="eyebrow-dot" />
            Join SeatSync
          </span>
          <h2>One Pass for Every Campus &amp; Live Experience.</h2>
          <p>
            Create your account in seconds to hold seats, track your bookings,
            and receive instant, reliable booking confirmation.
          </p>
        </div>
      </div>

      <div className="auth-card">
        <span className="eyebrow-label">
          <span className="eyebrow-dot" aria-hidden="true" />
          New Account
        </span>
        <h1>Create Your Account</h1>
        <p className="auth-subtitle">
          Join SeatSync with your student details to reserve campus event seats.
        </p>

        {isAuthenticated && user ? (
          <div className="user-profile-box">
            <p className="info-notice">
              You are currently signed in as <strong>{user.name}</strong> (
              {user.email}).
            </p>
            <div className="auth-logged-actions">
              <Link to="/" className="btn btn-primary btn-full">
                Go to Home
              </Link>
              <button
                type="button"
                className="btn btn-secondary btn-full"
                onClick={logout}
              >
                Logout
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="register-name" className="form-label">
                Name
              </label>
              <input
                id="register-name"
                type="text"
                className="form-input"
                placeholder="Alex Johnson"
                value={name}
                onChange={(e) => setName(e.target.value)}
                minLength={2}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="register-email" className="form-label">
                Email
              </label>
              <input
                id="register-email"
                type="email"
                className="form-input"
                placeholder="student@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="register-password" className="form-label">
                Password
              </label>
              <input
                id="register-password"
                type="password"
                className="form-input"
                placeholder="At least 8 characters"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={8}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="register-role" className="form-label">
                Account Type
              </label>
              <select
                id="register-role"
                className="form-input"
                value={role}
                onChange={(e) => setRole(e.target.value)}
              >
                <option value="STUDENT">Attendee (Browse &amp; Book Seats)</option>
                <option value="ADMIN">Organiser (Create &amp; Manage Events)</option>
              </select>
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full btn-lg"
              disabled={submitting}
            >
              {submitting ? "Creating account..." : "Register"}
            </button>
          </form>
        )}

        {errorMessage && (
          <p className="error-notice" role="alert">
            {errorMessage}
          </p>
        )}

        {successMessage && (
          <div className="success-notice" role="status">
            <p>{successMessage}</p>
            <p className="notice-link-wrap">
              <Link to="/login">Go to Login &rarr;</Link>
            </p>
          </div>
        )}

        {!isAuthenticated && (
          <p className="auth-switch">
            Already have an account? <Link to="/login">Login here</Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default RegisterPage;
