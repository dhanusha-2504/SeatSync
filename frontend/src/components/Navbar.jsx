import { useEffect, useRef, useState } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";

function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const profileRef = useRef(null);

  const { user, isAuthenticated, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const isHome = location.pathname === "/";

  useEffect(() => {
    function handleScroll() {
      setScrolled(window.scrollY > 40);
    }
    handleScroll();
    window.addEventListener("scroll", handleScroll, { passive: true });
    return () => window.removeEventListener("scroll", handleScroll);
  }, []);

  useEffect(() => {
    function handleClickOutside(e) {
      if (profileRef.current && !profileRef.current.contains(e.target)) {
        setProfileOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  function closeMenus() {
    setMenuOpen(false);
    setProfileOpen(false);
  }

  function handleLogout() {
    logout();
    closeMenus();
    navigate("/login");
  }

  const wrapperClass = [
    "navbar-wrapper",
    isHome && !scrolled ? "navbar-wrapper--hero" : "",
    scrolled ? "navbar-wrapper--scrolled" : "",
  ]
    .filter(Boolean)
    .join(" ");

  const userInitial = user?.name ? user.name.trim().charAt(0) : "S";

  return (
    <header className={wrapperClass}>
      <nav className="navbar container" aria-label="Main navigation">
        <Link to="/" className="brand-link" onClick={closeMenus}>
          <img
            src="/favicon.svg"
            alt="SeatSync logo"
            className="brand-logo"
            width="34"
            height="34"
          />
          <span className="brand-name">SeatSync</span>
        </Link>

        <button
          type="button"
          className="menu-toggle"
          aria-expanded={menuOpen}
          aria-label="Toggle navigation menu"
          onClick={() => setMenuOpen((prev) => !prev)}
        >
          <span className="menu-bar" />
          <span className="menu-bar" />
          <span className="menu-bar" />
        </button>

        <div
          className={`navbar-desktop-group ${
            menuOpen ? "navbar-desktop-group--open" : ""
          }`}
        >
          <ul className="nav-center-links">
            <li>
              <NavLink
                to="/"
                end
                onClick={closeMenus}
                className={({ isActive }) =>
                  isActive ? "nav-link nav-link-active" : "nav-link"
                }
              >
                Home
              </NavLink>
            </li>
            <li>
              <NavLink
                to="/events"
                onClick={closeMenus}
                className={({ isActive }) =>
                  isActive ? "nav-link nav-link-active" : "nav-link"
                }
              >
                Explore Events
              </NavLink>
            </li>
            <li>
              <Link
                to="/#categories"
                onClick={closeMenus}
                className="nav-link"
              >
                Categories
              </Link>
            </li>
            <li>
              <Link to="/#about" onClick={closeMenus} className="nav-link">
                About
              </Link>
            </li>
          </ul>

          <div className="nav-right-actions">
            {!isAuthenticated ? (
              <>
                <NavLink
                  to="/login"
                  onClick={closeMenus}
                  className={({ isActive }) =>
                    isActive ? "nav-link nav-link-active" : "nav-link"
                  }
                >
                  Login
                </NavLink>
                <NavLink
                  to="/register"
                  onClick={closeMenus}
                  className={({ isActive }) =>
                    isActive ? "nav-link nav-link-active" : "nav-link"
                  }
                >
                  Register
                </NavLink>
              </>
            ) : (
              <>
                <NavLink
                  to="/my-bookings"
                  onClick={closeMenus}
                  className={({ isActive }) =>
                    isActive ? "nav-link nav-link-active" : "nav-link"
                  }
                >
                  My Bookings
                </NavLink>

                <div className="profile-menu-wrap" ref={profileRef}>
                  <button
                    type="button"
                    className="profile-trigger"
                    aria-expanded={profileOpen}
                    aria-haspopup="menu"
                    onClick={() => setProfileOpen((prev) => !prev)}
                  >
                    <span className="profile-avatar" aria-hidden="true">
                      {userInitial}
                    </span>
                    <span>{user?.name}</span>
                  </button>

                  {profileOpen && (
                    <div className="profile-dropdown" role="menu">
                      <div className="profile-dropdown-header">
                        <p className="profile-dropdown-name">{user?.name}</p>
                        <p className="profile-dropdown-email">{user?.email}</p>
                        {user?.role && (
                          <span className="profile-role-badge">{user.role}</span>
                        )}
                      </div>
                      <Link
                        to="/my-bookings"
                        className="profile-dropdown-link"
                        role="menuitem"
                        onClick={closeMenus}
                      >
                        My Bookings
                      </Link>
                      <Link
                        to="/events"
                        className="profile-dropdown-link"
                        role="menuitem"
                        onClick={closeMenus}
                      >
                        Explore Events
                      </Link>
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  className="nav-logout-btn"
                  onClick={handleLogout}
                >
                  Logout
                </button>
              </>
            )}

            <Link
              to="/events"
              className="btn btn-primary btn-sm"
              onClick={closeMenus}
            >
              Explore Events
            </Link>
          </div>
        </div>
      </nav>
    </header>
  );
}

export default Navbar;
