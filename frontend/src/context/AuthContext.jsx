import { createContext, useContext, useEffect, useState } from "react";
import { fetchCurrentUser } from "../services/api";

const TOKEN_STORAGE_KEY = "seatsync_token";
const AuthContext = createContext(null);

/**
 * Provides authenticated user state, JWT session persistence, and logout helper.
 * User identity is always verified with the backend via GET /api/auth/me.
 */
export function AuthProvider({ children }) {
  const [token, setToken] = useState(() => {
    try {
      return localStorage.getItem(TOKEN_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [user, setUser] = useState(null);
  const [authLoading, setAuthLoading] = useState(Boolean(token));

  useEffect(() => {
    let isMounted = true;

    async function loadSession() {
      if (!token) {
        if (isMounted) {
          setUser(null);
          setAuthLoading(false);
        }
        return;
      }

      setAuthLoading(true);
      try {
        const data = await fetchCurrentUser(token);
        if (isMounted) {
          setUser(data.user);
        }
      } catch (error) {
        if (isMounted) {
          // Clear invalid or expired tokens returned by the backend
          if (error.status === 401 || error.status === 404) {
            try {
              localStorage.removeItem(TOKEN_STORAGE_KEY);
            } catch {
              // Ignore storage errors in restricted environments
            }
            setToken("");
          }
          setUser(null);
        }
      } finally {
        if (isMounted) {
          setAuthLoading(false);
        }
      }
    }

    loadSession();

    return () => {
      isMounted = false;
    };
  }, [token]);

  function loginSession(newToken, authenticatedUser) {
    try {
      localStorage.setItem(TOKEN_STORAGE_KEY, newToken);
    } catch {
      // Ignore storage errors in restricted environments
    }
    setToken(newToken);
    setUser(authenticatedUser);
  }

  function logout() {
    try {
      localStorage.removeItem(TOKEN_STORAGE_KEY);
    } catch {
      // Ignore storage errors in restricted environments
    }
    setToken("");
    setUser(null);
  }

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        authLoading,
        isAuthenticated: Boolean(user && token),
        loginSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used inside an AuthProvider");
  }
  return context;
}
