import { createClient } from "@supabase/supabase-js";
import { API_URL, SUPABASE_URL, SUPABASE_KEY } from "./config.js";

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });

export const getToken = () => localStorage.getItem("sk_token");
export const setSession = (token, user) => {
  if (token) { localStorage.setItem("sk_token", token); localStorage.setItem("sk_user", JSON.stringify(user)); }
  else { localStorage.removeItem("sk_token"); localStorage.removeItem("sk_user"); }
};
export const getUser = () => { try { return JSON.parse(localStorage.getItem("sk_user")); } catch { return null; } };

export async function api(action, data = {}, opts = {}) {
  let res;
  try {
    res = await fetch(API_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: SUPABASE_KEY },
      body: JSON.stringify({ action, token: getToken(), ...data }),
      keepalive: !!opts.keepalive,
    });
  } catch {
    throw new Error("No connection. Check your signal and try again.");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && getToken() && action !== "login") { setSession(null); location.href = "/login"; }
    throw new Error(body.error || "Something went wrong");
  }
  return body;
}
