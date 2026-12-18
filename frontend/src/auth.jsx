import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api, post, setUnauthorizedHandler } from "./api.js";

const Ctx = createContext(null);
export const useAuth = () => useContext(Ctx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(undefined); // undefined = still checking, null = signed out
  useEffect(() => {
    setUnauthorizedHandler(() => setUser(null));
    api("/auth/me").then(setUser).catch(() => setUser(null));
  }, []);
  const login = useCallback(async (email, password) => setUser(await post("/auth/login", { email, password })), []);
  const register = useCallback(async (body) => setUser(await post("/auth/register", body)), []);
  const changePassword = useCallback(async (current_password, new_password) => setUser(await post("/auth/password", { current_password, new_password })), []);
  const logout = useCallback(async () => { await post("/auth/logout").catch(() => {}); setUser(null); }, []);
  const value = useMemo(() => ({ user, login, register, logout, changePassword, setUser }), [user, login, register, logout, changePassword]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
