import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api.js";

// Saves the presenter's position one change at a time. Without a signal it keeps the latest position
// (also across a page refresh) and sends it as soon as the connection is back.
export function useStateSync(code, { onSent, onError }) {
  const key = "sk_pending_" + code;
  const [offline, setOffline] = useState(false);
  const cb = useRef({});
  cb.current = { onSent, onError };
  const q = useRef(null);
  if (!q.current) {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(key)); } catch { /* start clean */ }
    q.current = { state: saved?.state || null, events: saved?.events || [], busy: null, timer: null, gone: false, last: saved?.state || null };
  }

  const keep = useCallback(() => {
    const { state, events } = q.current;
    try { state ? localStorage.setItem(key, JSON.stringify({ state, events })) : localStorage.removeItem(key); } catch { /* storage full or blocked */ }
  }, [key]);

  const flush = useCallback(() => {
    const c = q.current;
    clearTimeout(c.timer);
    if (c.busy) return c.busy;
    c.busy = (async () => {
      while (c.state) {
        const state = c.state, events = [...c.events];
        try {
          await api("sess.state", { code, state, events: events.map(({ type, id, at }) => ({ type, id, ago: Date.now() - at })) }, { timeout: 10000 });
          c.events.splice(0, events.length);
          if (c.state === state) c.state = null;
          setOffline(false); keep(); cb.current.onSent?.(state);
        } catch (e) {
          if (e.retry) { setOffline(true); if (!c.gone) c.timer = setTimeout(flush, 2000); return false; }
          c.state = null; c.events = []; keep(); cb.current.onError?.(e); return false;
        }
      }
      return true;
    })().finally(() => { c.busy = null; });
    return c.busy;
  }, [code, keep]);

  const push = useCallback((state, events = [], delay = 0) => {
    const c = q.current;
    c.state = c.last = state;
    c.events.push(...events.map((e) => ({ ...e, at: Date.now() })));
    keep();
    clearTimeout(c.timer);
    c.timer = setTimeout(flush, delay);
  }, [flush, keep]);

  useEffect(() => {
    const c = q.current;
    c.gone = false;
    if (c.state) flush();
    const on = () => { setOffline(false); if (c.state) flush(); }, off = () => setOffline(true);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { c.gone = true; clearTimeout(c.timer); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [flush]);

  // drain: true once everything is saved. latest: the newest position set here, or left unsent before a refresh.
  const drain = useCallback(async () => { while (q.current.state) if (!(await flush())) return false; return true; }, [flush]);
  const latest = useCallback(() => q.current.last, []);
  return { push, drain, latest, offline };
}
