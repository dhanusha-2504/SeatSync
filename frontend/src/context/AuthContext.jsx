import { createContext, useContext, useEffect, useRef, useState } from "react";
import { fetchCurrentUser } from "../services/api";

const TOKEN_STORAGE_KEY = "seatsync_token";
const AuthContext = createContext(null);

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Provides authenticated user state, JWT session persistence, and logout helper.
 * User identity is verified with the backend via GET /api/auth/me.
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
  const skipNextVerifyRef = useRef(false);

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

      // Fresh loginSession already received a server-verified user + token
      if (skipNextVerifyRef.current) {
        skipNextVerifyRef.current = false;
        if (isMounted) {
          setAuthLoading(false);
        }
        return;
      }

      setAuthLoading(true);
      try {
        let data;
        try {
          data = await fetchCurrentUser(token);
        } catch (firstError) {
          // Retry once on transient network/cold-start errors (do not retry 401/404)
          if (firstError.status === 401 || firstError.status === 404) {
            throw firstError;
          }
          await delay(800);
          if (!isMounted) return;
          data = await fetchCurrentUser(token);
        }

        if (isMounted) {
          setUser(data.user);
        }
      } catch (error) {
        if (isMounted) {
          if (error.status === 401 || error.status === 404) {
            try {
              localStorage.removeItem(TOKEN_STORAGE_KEY);
            } catch {
              // Ignore storage errors in restricted environments
            }
            setToken("");
            setUser(null);
          }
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
    skipNextVerifyRef.current = Boolean(authenticatedUser);
    setToken(newToken);
    setUser(authenticatedUser);
    setAuthLoading(false);
  }

  function logout() {
    skipNextVerifyRef.current = false;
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
