import { useCallback, useEffect, useRef, useState } from "react";

let onUnauthorized = () => {};
export const setUnauthorizedHandler = (fn) => { onUnauthorized = fn; };

export class ApiError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}

function readError(data, status) {
  const d = data?.detail;
  if (typeof d === "string") return d;
  if (Array.isArray(d) && d.length) {
    const f = d[0];
    const field = f.loc?.filter((x) => x !== "body").join(".");
    return (field ? field + ": " : "") + (f.msg || "Invalid value").replace(/^Value error, /, "");
  }
  return status ? `Request failed (${status})` : "Could not reach the server";
}

// One place for every request: same-origin cookie session + the CSRF header the server requires.
export async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch("/api" + path, {
      method,
      credentials: "same-origin",
      headers: { "X-Requested-With": "agentcrm", ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError("Could not reach the server. Is the backend running on port 8000?", 0);
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith("/auth/")) onUnauthorized();
    throw new ApiError(readError(data, res.status), res.status);
  }
  return data;
}
export const post = (p, body) => api(p, { method: "POST", body: body ?? {} });
export const patch = (p, body) => api(p, { method: "PATCH", body });
export const del = (p) => api(p, { method: "DELETE" });

export function useApi(path, { skip = false } = {}) {
  const [state, setState] = useState({ data: null, error: null, loading: !skip });
  const seq = useRef(0);
  const load = useCallback(() => {
    if (skip || !path) return Promise.resolve();
    const mine = ++seq.current;
    return api(path)
      .then((data) => mine === seq.current && setState({ data, error: null, loading: false }))
      .catch((e) => mine === seq.current && setState((s) => ({ data: s.data, error: e.message, loading: false })));
  }, [path, skip]);
  useEffect(() => { load(); }, [load]);
  return { ...state, reload: load, setData: (fn) => setState((s) => ({ ...s, data: typeof fn === "function" ? fn(s.data) : fn })) };
}
