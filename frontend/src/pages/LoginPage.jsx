import { useState } from "react";
import { Link } from "react-router-dom";
import { loginUser } from "../services/api";
import { useAuth } from "../context/AuthContext";

function LoginPage() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const { user, isAuthenticated, loginSession, logout } = useAuth();

  async function handleSubmit(e) {
    e.preventDefault();
    setErrorMessage("");
    setSuccessMessage("");
    setSubmitting(true);

    try {
      const data = await loginUser({ email, password });
      loginSession(data.token, data.user);
      setSuccessMessage(
        `Welcome back, ${data.user.name}! You are now signed in.`
      );
      setPassword("");
    } catch (error) {
      setErrorMessage(error.message || "Unable to log in. Please try again.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="container auth-page">
      <div className="auth-visual-panel" aria-hidden="true">
        <img
          src="/images/cat-music.jpg"
          alt=""
          className="auth-visual-img"
        />
        <div className="auth-visual-scrim" />
        <div className="auth-visual-copy">
          <span className="eyebrow-label">
            <span className="eyebrow-dot" />
            SeatSync Access
          </span>
          <h2>Reserve Live Moments Without Waiting.</h2>
          <p>
            Sign in to hold seats with real-time 10-minute locks, confirm
            bookings idempotently, and manage your upcoming passes.
          </p>
        </div>
      </div>

      <div className="auth-card">
        <span className="eyebrow-label">
          <span className="eyebrow-dot" aria-hidden="true" />
          Member Sign In
        </span>
        <h1>{isAuthenticated ? "Signed In" : "Welcome Back"}</h1>
        <p className="auth-subtitle">
          {isAuthenticated
            ? "Your SeatSync student session is active."
            : "Sign in to your SeatSync student account."}
        </p>

        {isAuthenticated && user ? (
          <div className="user-profile-box">
            <p className="user-profile-row">
              <span>Name</span>
              <strong>{user.name}</strong>
            </p>
            <p className="user-profile-row">
              <span>Email</span>
              <strong>{user.email}</strong>
            </p>
            {successMessage && (
              <p className="success-notice" role="status">
                {successMessage}
              </p>
            )}
            <div className="auth-logged-actions">
              <Link to="/events" className="btn btn-primary btn-full">
                Explore Events
              </Link>
              <Link to="/my-bookings" className="btn btn-secondary btn-full">
                My Bookings
              </Link>
              <button
                type="button"
                className="btn btn-ghost btn-full"
                onClick={logout}
              >
                Logout
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="auth-form">
            <div className="form-group">
              <label htmlFor="login-email" className="form-label">
                Email
              </label>
              <input
                id="login-email"
                type="email"
                className="form-input"
                placeholder="student@university.edu"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>

            <div className="form-group">
              <label htmlFor="login-password" className="form-label">
                Password
              </label>
              <input
                id="login-password"
                type="password"
                className="form-input"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>

            <button
              type="submit"
              className="btn btn-primary btn-full btn-lg"
              disabled={submitting}
            >
              {submitting ? "Signing in..." : "Login"}
            </button>
          </form>
        )}

        {errorMessage && (
          <p className="error-notice" role="alert">
            {errorMessage}
          </p>
        )}

        {!isAuthenticated && (
          <p className="auth-switch">
            New to SeatSync? <Link to="/register">Create an account</Link>
          </p>
        )}
      </div>
    </div>
  );
}

export default LoginPage;
