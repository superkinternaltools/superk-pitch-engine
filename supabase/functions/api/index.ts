// Pitch engine API: one Supabase Edge Function. Content is data; nothing here is SuperK specific.
import { createClient } from "npm:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
class HttpError extends Error {
  status: number;
  constructor(msg: string, status = 400) { super(msg); this.status = status; }
}
const enc = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
const unhex = (s: string) => new Uint8Array(s.match(/.{2}/g)!.map((h) => parseInt(h, 16)));
const b64u = (s: string) => btoa(s).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
const unb64u = (s: string) => atob(s.replaceAll("-", "+").replaceAll("_", "/"));
const need = <T>(v: T | null | undefined, msg = "Not found", status = 404): T => {
  if (v === null || v === undefined) throw new HttpError(msg, status);
  return v;
};
const check = ({ error }: { error: any }) => { if (error) throw new HttpError(error.message, 400); };

// ---- auth ----
let tokenKey: CryptoKey | null = null;
async function getKey() {
  if (tokenKey) return tokenKey;
  const { data, error } = await db.from("app_secrets").select("value").eq("key", "token_key").single();
  if (error) throw new HttpError("Server not ready", 500);
  tokenKey = await crypto.subtle.importKey("raw", enc.encode(data.value), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return tokenKey;
}
async function sign(payload: object) {
  const body = b64u(JSON.stringify(payload));
  const sig = await crypto.subtle.sign("HMAC", await getKey(), enc.encode(body));
  return body + "." + hex(sig);
}
async function verify(token?: string) {
  if (!token) return null;
  const [body, sig] = token.split(".");
  if (!body || !sig) return null;
  const good = await crypto.subtle.sign("HMAC", await getKey(), enc.encode(body));
  if (hex(good) !== sig) return null;
  const p = JSON.parse(unb64u(body));
  return p.exp > Date.now() ? p : null;
}
async function hashPin(pin: string, saltHex?: string) {
  const salt = saltHex ? unhex(saltHex) : crypto.getRandomValues(new Uint8Array(16));
  const k = await crypto.subtle.importKey("raw", enc.encode(pin), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", salt, iterations: 100000, hash: "SHA-256" }, k, 256);
  return hex(salt) + ":" + hex(bits);
}
async function checkPin(pin: string, stored: string) {
  const [salt] = stored.split(":");
  return (await hashPin(pin, salt)) === stored;
}
// Indian mobiles are kept as 10 digits, however they are typed (+91, 91 or a leading 0). Other numbers keep their digits.
const cleanPhone = (p: string) => {
  const d = String(p || "").replace(/[^0-9]/g, "").replace(/^00/, "");
  if (d.length === 12 && d.startsWith("91")) return d.slice(2);
  if (d.length === 11 && d.startsWith("0")) return d.slice(1);
  return d;
};
const validPhone = (p: string) => cleanPhone(p).length >= 10 && cleanPhone(p).length <= 15;
const BAD_PHONE = "Enter a 10-digit phone number";
// Accounts saved before numbers were tidied may still hold +91 or a leading 0.
async function findUsers(phone: string) {
  const n = cleanPhone(phone);
  if (!n) return [];
  const { data } = await db.from("app_users").select("*").in("phone", [n, "+" + n, "91" + n, "+91" + n, "0" + n]);
  return data || [];
}
const validPin = (p: string) => /^[0-9]{4,8}$/.test(String(p || ""));

async function requireUser(a: any, admin = false) {
  const t = await verify(a.token);
  if (!t) throw new HttpError("Please log in again", 401);
  const { data } = await db.from("app_users").select("id,name,phone,role,active").eq("id", t.uid).single();
  if (!data || !data.active) throw new HttpError("Account disabled", 401);
  if (admin && data.role !== "admin") throw new HttpError("Admin only", 403);
  return data;
}
async function tokenFor(u: any) {
  return await sign({ uid: u.id, exp: Date.now() + 1000 * 60 * 60 * 24 * 14 });
}

// ---- content snapshot (what a meeting shows) ----
async function buildSnapshot(presentationId: string) {
  const { data: pres } = await db.from("presentations").select("*").eq("id", presentationId).single();
  need(pres);
  const { data: pb } = await db.from("presentation_blocks").select("block_id,sort,position_type").eq("presentation_id", presentationId).order("sort");
  const { data: qs } = await db.from("quiz_questions").select("*").eq("presentation_id", presentationId).order("sort");
  const { data: obs } = await db.from("objections").select("*").eq("presentation_id", presentationId).order("sort");
  const ids = new Set<string>((pb || []).map((x: any) => x.block_id));
  (obs || []).forEach((o: any) => o.answer_block_id && ids.add(o.answer_block_id));
  const { data: blocks } = await db.from("blocks").select("*").in("id", [...ids]);
  const { data: slides } = await db.from("slides").select("*").in("block_id", [...ids]).order("sort");
  const mk = (b: any) => {
    const by: Record<string, any[]> = {};
    (slides || []).filter((s: any) => s.block_id === b.id).forEach((s: any) => {
      (by[s.lang] ||= []).push({ id: s.id, type: s.type, url: s.url, notes: s.notes });
    });
    return { id: b.id, name: b.name, kind: b.kind, config: b.config, slides: by };
  };
  const bmap = new Map((blocks || []).map((b: any) => [b.id, b]));
  const main = (pb || []).map((x: any) => ({ ...mk(bmap.get(x.block_id)), position_type: x.position_type }));
  const mainIds = new Set(main.map((b: any) => b.id));
  const extra = [...ids].filter((i) => !mainIds.has(i)).map((i) => mk(bmap.get(i)));
  return {
    presentation: { id: pres.id, name: pres.name, languages: pres.languages, branding: pres.branding },
    blocks: main,
    extra_blocks: extra,
    questions: (qs || []).map((q: any) => ({ id: q.id, type: q.type, max_choices: q.max_choices, text: q.text, options: q.options })),
    objections: (obs || []).map((o: any) => ({ id: o.id, question: o.question, talking_points: o.talking_points, answer_block_id: o.answer_block_id, boost: o.boost })),
  };
}

// ---- scoring: add up points, sort reorderable blocks ----
function picked(answers: any, qid: string): string[] {
  const a = answers?.[qid];
  return a == null ? [] : Array.isArray(a) ? a : [a];
}
function suggestOrder(snap: any, answers: any): string[] {
  const score: Record<string, number> = {};
  for (const q of snap.questions) {
    const p = picked(answers, q.id);
    for (const o of q.options) {
      if (!p.includes(o.id)) continue;
      for (const [bid, pts] of Object.entries(o.points || {})) score[bid] = (score[bid] || 0) + Number(pts);
    }
  }
  const idx = new Map(snap.blocks.map((b: any, i: number) => [b.id, i]));
  const by = (t: string) => snap.blocks.filter((b: any) => b.position_type === t);
  const flex = by("flex").sort((a: any, b: any) => (score[b.id] || 0) - (score[a.id] || 0) || (idx.get(a.id)! as number) - (idx.get(b.id)! as number));
  return [...by("start"), ...flex, ...by("end")].map((b: any) => b.id);
}
const CODE_CHARS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (x) => CODE_CHARS[x % CODE_CHARS.length]).join("");

// ---- public view of a session (no ASM-only notes) ----
function stripBlock(b: any) {
  const slides: any = {};
  for (const [l, arr] of Object.entries(b.slides || {})) slides[l] = (arr as any[]).map(({ id, type, url }) => ({ id, type, url }));
  return { id: b.id, name: b.name, kind: b.kind, config: b.config, position_type: b.position_type, slides };
}
function publicView(s: any) {
  const snap = s.snapshot;
  const order: string[] = s.final_order || s.suggested_order || snap.blocks.map((b: any) => b.id);
  const byId = new Map(snap.blocks.map((b: any) => [b.id, b]));
  const expired = s.expires_at && new Date(s.expires_at).getTime() < Date.now();
  return {
    code: s.code, prospect_name: s.prospect_name, status: s.status, lang: s.lang, expired: !!expired,
    consent_at: s.consent_at, browse_allowed: s.browse_allowed, state: s.state, rating: s.rating,
    presentation: snap.presentation,
    questions: s.status === "created" ? snap.questions : [],
    blocks: order.map((id) => byId.get(id)).filter(Boolean).map(stripBlock),
    extra_blocks: snap.extra_blocks.map(stripBlock),
  };
}

async function getSessionByCode(code: string) {
  const { data } = await db.from("sessions").select("*").eq("code", String(code || "").toUpperCase()).single();
  return need(data, "Meeting not found");
}
async function ownSession(a: any, user: any) {
  const s = await getSessionByCode(a.code);
  if (s.asm_id !== user.id && user.role !== "admin") throw new HttpError("Not your session", 403);
  return s;
}

async function replaceRows(table: string, presentationId: string, rows: any[]) {
  check(await db.from(table).delete().eq("presentation_id", presentationId));
  if (rows.length) check(await db.from(table).insert(rows.map((r, i) => ({ ...r, presentation_id: presentationId, sort: i + 1 }))));
}

async function saveQuiz(s: any, a: any) {
  if (!a.consent) throw new HttpError("Please tick the consent box to continue");
  const order = suggestOrder(s.snapshot, a.answers || {});
  // Only while still waiting, so a late quiz can't undo a meeting that has started.
  const { data, error } = await db.from("sessions").update({
    answers: a.answers || {}, lang: a.lang || "en", consent_at: new Date().toISOString(),
    suggested_order: order, final_order: order, status: "quiz_done",
  }).eq("id", s.id).eq("status", "created").select("id");
  if (error) throw new HttpError(error.message);
  if (!data?.length) throw new HttpError("The quiz was already submitted");
  return { ok: true };
}

// ---- actions ----
const actions: Record<string, (a: any) => Promise<any>> = {
  async setupStatus() {
    const { count } = await db.from("app_users").select("id", { count: "exact", head: true });
    return { needsSetup: !count };
  },
  async setup(a) {
    const { count } = await db.from("app_users").select("id", { count: "exact", head: true });
    if (count) throw new HttpError("Already set up", 403);
    if (!a.name || !validPhone(a.phone) || !validPin(a.pin)) throw new HttpError("Enter a name, a phone number and a PIN of 4 to 8 digits");
    const { data, error } = await db.from("app_users").insert({ name: a.name, phone: cleanPhone(a.phone), pin_hash: await hashPin(a.pin), role: "admin" }).select().single();
    if (error) throw new HttpError(error.message);
    return { token: await tokenFor(data), user: { id: data.id, name: data.name, role: data.role } };
  },
  async login(a) {
    const data = (await findUsers(a.phone)).find((x: any) => x.active);
    if (!data) throw new HttpError("Wrong phone or PIN", 401);
    const { data: allowed, error } = await db.rpc("login_attempt", { uid: data.id });
    if (error) throw new HttpError("Something went wrong", 500);
    if (!allowed) throw new HttpError("Too many wrong PINs. Try again in 15 minutes, or ask an admin to set a new PIN.", 429);
    if (!(await checkPin(String(a.pin || ""), data.pin_hash))) throw new HttpError("Wrong phone or PIN", 401);
    check(await db.from("app_users").update({ failed_logins: 0, locked_until: null }).eq("id", data.id));
    return { token: await tokenFor(data), user: { id: data.id, name: data.name, role: data.role } };
  },
  async me(a) {
    const u = await requireUser(a);
    return { user: u };
  },

  // ---- admin: library and presentations ----
  async "adm.overview"(a) {
    await requireUser(a, true);
    const [p, b, s, u] = await Promise.all([
      db.from("presentations").select("*").order("created_at"),
      db.from("blocks").select("*").order("created_at"),
      db.from("slides").select("block_id,lang"),
      db.from("app_users").select("id,name,phone,role,area,active,created_at").order("created_at"),
    ]);
    const counts: Record<string, Record<string, number>> = {};
    (s.data || []).forEach((x: any) => { counts[x.block_id] ||= {}; counts[x.block_id][x.lang] = (counts[x.block_id][x.lang] || 0) + 1; });
    return { presentations: p.data, blocks: (b.data || []).map((x: any) => ({ ...x, counts: counts[x.id] || {} })), users: u.data };
  },
  async "pres.create"(a) {
    await requireUser(a, true);
    const { data, error } = await db.from("presentations").insert({ name: a.name || "New presentation", description: a.description || null }).select().single();
    if (error) throw new HttpError(error.message);
    return { presentation: data };
  },
  async "pres.get"(a) {
    await requireUser(a, true);
    const { data: presentation } = await db.from("presentations").select("*").eq("id", a.id).single();
    need(presentation);
    const [pb, q, o, v] = await Promise.all([
      db.from("presentation_blocks").select("block_id,sort,position_type").eq("presentation_id", a.id).order("sort"),
      db.from("quiz_questions").select("*").eq("presentation_id", a.id).order("sort"),
      db.from("objections").select("*").eq("presentation_id", a.id).order("sort"),
      db.from("presentation_versions").select("version,published_at").eq("presentation_id", a.id).order("version", { ascending: false }),
    ]);
    return { presentation, blocks: pb.data, questions: q.data, objections: o.data, versions: v.data };
  },
  async "pres.update"(a) {
    await requireUser(a, true);
    const patch: any = { updated_at: new Date().toISOString() };
    for (const k of ["name", "description", "languages", "branding"]) if (a[k] !== undefined) patch[k] = a[k];
    check(await db.from("presentations").update(patch).eq("id", a.id));
    return { ok: true };
  },
  async "pres.delete"(a) {
    await requireUser(a, true);
    const { count } = await db.from("sessions").select("id", { count: "exact", head: true }).eq("presentation_id", a.id);
    if (count) throw new HttpError("This presentation has meetings saved, so it can't be deleted");
    check(await db.from("presentations").delete().eq("id", a.id));
    return { ok: true };
  },
  async "pres.setBlocks"(a) {
    await requireUser(a, true);
    check(await db.from("presentation_blocks").delete().eq("presentation_id", a.id));
    const rows = (a.items || []).map((x: any, i: number) => ({ presentation_id: a.id, block_id: x.block_id, sort: i + 1, position_type: x.position_type }));
    if (rows.length) check(await db.from("presentation_blocks").insert(rows));
    check(await db.from("presentations").update({ updated_at: new Date().toISOString() }).eq("id", a.id));
    return { ok: true };
  },
  async "quiz.save"(a) {
    await requireUser(a, true);
    await replaceRows("quiz_questions", a.id, (a.questions || []).map((q: any) => ({
      type: q.type, max_choices: q.type === "multi" ? q.max_choices || null : null, text: q.text, options: q.options,
    })));
    return { ok: true };
  },
  async "obj.save"(a) {
    await requireUser(a, true);
    await replaceRows("objections", a.id, (a.objections || []).map((o: any) => ({
      question: o.question, talking_points: o.talking_points || null, answer_block_id: o.answer_block_id || null, boost: o.boost || [],
    })));
    return { ok: true };
  },
  async "pres.preview"(a) {
    await requireUser(a, true);
    return { snapshot: await buildSnapshot(a.id) };
  },
  async "pres.publish"(a) {
    await requireUser(a, true);
    const snap = await buildSnapshot(a.id);
    if (!snap.blocks.length) throw new HttpError("Add at least one block first");
    if (!snap.questions.length) throw new HttpError("Add at least one quiz question first");
    const { data: p } = await db.from("presentations").select("published_version").eq("id", a.id).single();
    const version = (p?.published_version || 0) + 1;
    check(await db.from("presentation_versions").insert({ presentation_id: a.id, version, snapshot: snap }));
    check(await db.from("presentations").update({ published_version: version }).eq("id", a.id));
    return { version };
  },

  // ---- admin: blocks and slides ----
  async "block.create"(a) {
    await requireUser(a, true);
    const { data, error } = await db.from("blocks").insert({ name: a.name || "New block", kind: a.kind || "slides", config: a.config || {} }).select().single();
    if (error) throw new HttpError(error.message);
    return { block: data };
  },
  async "block.get"(a) {
    await requireUser(a, true);
    const { data: block } = await db.from("blocks").select("*").eq("id", a.id).single();
    need(block);
    const { data: slides } = await db.from("slides").select("*").eq("block_id", a.id).order("sort");
    const { data: used } = await db.from("presentation_blocks").select("presentation_id").eq("block_id", a.id);
    return { block, slides, usedIn: (used || []).length };
  },
  async "block.update"(a) {
    await requireUser(a, true);
    const patch: any = {};
    for (const k of ["name", "config"]) if (a[k] !== undefined) patch[k] = a[k];
    check(await db.from("blocks").update(patch).eq("id", a.id));
    return { ok: true };
  },
  async "block.delete"(a) {
    await requireUser(a, true);
    const { count } = await db.from("presentation_blocks").select("block_id", { count: "exact", head: true }).eq("block_id", a.id);
    if (count) throw new HttpError("This block is used in a presentation. Remove it there first.");
    check(await db.from("blocks").delete().eq("id", a.id));
    return { ok: true };
  },
  async "upload.sign"(a) {
    await requireUser(a, true);
    const ext = String(a.ext || "jpg").replace(/[^a-z0-9]/gi, "").slice(0, 5).toLowerCase();
    const path = `${a.block_id}/${crypto.randomUUID()}.${ext}`;
    const { data, error } = await db.storage.from("slides").createSignedUploadUrl(path);
    if (error) throw new HttpError(error.message);
    const { data: pub } = db.storage.from("slides").getPublicUrl(path);
    return { path, token: data.token, publicUrl: pub.publicUrl };
  },
  async "slide.add"(a) {
    await requireUser(a, true);
    const { data: last } = await db.from("slides").select("sort").eq("block_id", a.block_id).eq("lang", a.lang).order("sort", { ascending: false }).limit(1);
    const sort = (last?.[0]?.sort || 0) + 1;
    const { data, error } = await db.from("slides").insert({ block_id: a.block_id, lang: a.lang, type: a.type || "image", url: a.url, sort }).select().single();
    if (error) throw new HttpError(error.message);
    return { slide: data };
  },
  async "slide.update"(a) {
    await requireUser(a, true);
    check(await db.from("slides").update({ notes: a.notes ?? null }).eq("id", a.id));
    return { ok: true };
  },
  async "slide.delete"(a) {
    await requireUser(a, true);
    check(await db.from("slides").delete().eq("id", a.id));
    return { ok: true };
  },
  async "slide.reorder"(a) {
    await requireUser(a, true);
    for (let i = 0; i < a.ids.length; i++) check(await db.from("slides").update({ sort: i + 1 }).eq("id", a.ids[i]));
    return { ok: true };
  },

  // ---- admin: people ----
  async "user.create"(a) {
    await requireUser(a, true);
    if (!a.name || !validPhone(a.phone) || !validPin(a.pin)) throw new HttpError("Enter a name, a 10-digit phone number and a PIN of 4 to 8 digits");
    if ((await findUsers(a.phone)).length) throw new HttpError("That phone number already has an account");
    const { error } = await db.from("app_users").insert({ name: a.name, phone: cleanPhone(a.phone), pin_hash: await hashPin(a.pin), role: a.role === "admin" ? "admin" : "asm", area: a.area || null });
    if (error) throw new HttpError(error.code === "23505" ? "That phone number already has an account" : error.message);
    return { ok: true };
  },
  async "user.update"(a) {
    const me = await requireUser(a, true);
    const patch: any = {};
    if (a.pin !== undefined) { if (!validPin(a.pin)) throw new HttpError("PIN must be 4 to 8 digits"); patch.pin_hash = await hashPin(a.pin); patch.failed_logins = 0; patch.locked_until = null; }
    if (a.active !== undefined) { if (a.id === me.id && !a.active) throw new HttpError("You can't disable yourself"); patch.active = !!a.active; }
    if (a.area !== undefined) patch.area = a.area;
    check(await db.from("app_users").update(patch).eq("id", a.id));
    return { ok: true };
  },

  // ---- ASM ----
  async "presentations.published"(a) {
    await requireUser(a);
    const { data } = await db.from("presentations").select("id,name,description,published_version").gt("published_version", 0).order("name");
    return { presentations: data };
  },
  async "sess.create"(a) {
    const u = await requireUser(a);
    if (!String(a.prospect_name || "").trim()) throw new HttpError("Enter the prospect's name");
    if (cleanPhone(a.prospect_phone) && !validPhone(a.prospect_phone)) throw new HttpError(BAD_PHONE);
    const { data: pres } = await db.from("presentations").select("id,published_version").eq("id", a.presentation_id).single();
    need(pres);
    if (!pres.published_version) throw new HttpError("This presentation isn't published yet");
    const { data: v } = await db.from("presentation_versions").select("snapshot").eq("presentation_id", pres.id).eq("version", pres.published_version).single();
    need(v);
    for (let i = 0; i < 5; i++) {
      const { data, error } = await db.from("sessions").insert({
        code: newCode(), presentation_id: pres.id, presentation_version: pres.published_version, snapshot: v.snapshot,
        asm_id: u.id, prospect_name: String(a.prospect_name).trim(), prospect_phone: cleanPhone(a.prospect_phone) || null,
      }).select("code").single();
      if (!error) return { code: data.code };
      if (error.code !== "23505") throw new HttpError(error.message);
    }
    throw new HttpError("Try again", 500);
  },
  async "sess.list"(a) {
    const u = await requireUser(a);
    let q = db.from("sessions").select("code,prospect_name,status,outcome,created_at,ended_at,presentation_version,snapshot->presentation,asm:app_users!sessions_asm_id_fkey(name)").order("created_at", { ascending: false }).limit(50);
    if (u.role !== "admin" || !a.all) q = q.eq("asm_id", u.id);
    const { data } = await q;
    const { data: ev } = await db.from("session_events").select("session_id,type,sessions!inner(code)").in("type", ["reopen"]).limit(500);
    const reopen: Record<string, number> = {};
    (ev || []).forEach((e: any) => { reopen[e.sessions.code] = (reopen[e.sessions.code] || 0) + 1; });
    return { sessions: (data || []).map((s: any) => ({ ...s, reopens: reopen[s.code] || 0 })) };
  },
  async "sess.get"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    const { data: events } = await db.from("session_events").select("id,type,payload,created_at").eq("session_id", s.id).neq("type", "nav").order("created_at");
    return {
      session: { ...s, order: s.final_order || s.suggested_order },
      events,
    };
  },
  async "sess.setOrder"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    check(await db.from("sessions").update({ final_order: a.order }).eq("id", s.id));
    return { ok: true };
  },
  async "sess.setBrowse"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    check(await db.from("sessions").update({ browse_allowed: !!a.allowed }).eq("id", s.id));
    return { ok: true };
  },
  // The area manager fills in the quiz with a prospect who has no phone to hand.
  async "sess.submitQuiz"(a) {
    const u = await requireUser(a);
    return await saveQuiz(await ownSession(a, u), a);
  },
  async "sess.start"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    if (s.status === "ended") throw new HttpError("This meeting has ended");
    if (s.status === "live") return { state: s.state };
    const order = s.final_order || s.suggested_order || suggestOrder(s.snapshot, {});
    const state = { phase: "live", blockId: order[0], slideIdx: 0, objection: null, videoPlaying: false };
    check(await db.from("sessions").update({ status: "live", final_order: order, state, started_at: s.started_at || new Date().toISOString() }).eq("id", s.id));
    await db.from("session_events").insert({ session_id: s.id, type: "nav", payload: { blockId: state.blockId } });
    return { state };
  },
  async "sess.state"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    if (s.status !== "live") throw new HttpError("This meeting isn't live");
    check(await db.from("sessions").update({ state: a.state }).eq("id", s.id));
    // Each event carries its age, so topic times stay right when changes were made without a signal.
    const rows = (Array.isArray(a.events) ? a.events : []).slice(0, 200).filter((e: any) => ["nav", "objection"].includes(e.type)).map((e: any) => ({
      session_id: s.id, type: e.type, payload: e.type === "nav" ? { blockId: e.id } : { id: e.id },
      created_at: new Date(Math.max(new Date(s.started_at).getTime(), Date.now() - Math.max(0, Number(e.ago) || 0))).toISOString(),
    }));
    if (rows.length) check(await db.from("session_events").insert(rows));
    return { ok: true };
  },
  async "sess.end"(a) {
    const u = await requireUser(a);
    const s = await ownSession(a, u);
    if (!["interested", "follow_up", "not_interested"].includes(a.outcome)) throw new HttpError("Choose an outcome");
    const { data: navs } = await db.from("session_events").select("payload,created_at").eq("session_id", s.id).eq("type", "nav").order("created_at");
    const now = Date.now();
    const time: Record<string, number> = {};
    (navs || []).forEach((n: any, i: number) => {
      const end = i + 1 < navs!.length ? new Date(navs![i + 1].created_at).getTime() : now;
      time[n.payload.blockId] = (time[n.payload.blockId] || 0) + Math.max(0, Math.round((end - new Date(n.created_at).getTime()) / 1000));
    });
    const ended = new Date();
    const state = { ...(s.state || {}), phase: "ended" };
    check(await db.from("sessions").update({
      status: "ended", outcome: a.outcome, outcome_note: a.note || null, ended_at: ended.toISOString(),
      expires_at: new Date(ended.getTime() + 7 * 86400000).toISOString(), block_time: time, state,
    }).eq("id", s.id));
    return { ok: true };
  },

  // ---- prospect (no login; the code is the key) ----
  async "pub.get"(a) {
    const s = await getSessionByCode(a.code);
    if (a.reopen && s.status === "ended") {
      await db.from("session_events").insert({ session_id: s.id, type: "reopen", payload: { ua: String(a.ua || "").slice(0, 120) } });
    }
    return publicView(s);
  },
  async "pub.poll"(a) {
    const s = await getSessionByCode(a.code);
    return { status: s.status, state: s.state, browse_allowed: s.browse_allowed, expired: !!(s.expires_at && new Date(s.expires_at).getTime() < Date.now()), blocks_order: s.final_order };
  },
  async "pub.submit"(a) {
    return await saveQuiz(await getSessionByCode(a.code), a);
  },
  async "pub.event"(a) {
    const s = await getSessionByCode(a.code);
    if (!["question", "views"].includes(a.type)) throw new HttpError("Unknown event");
    check(await db.from("session_events").insert({ session_id: s.id, type: a.type, payload: a.payload || {} }));
    return { ok: true };
  },
  async "pub.rate"(a) {
    const s = await getSessionByCode(a.code);
    const r = Number(a.rating);
    if (!(r >= 1 && r <= 5)) throw new HttpError("Choose 1 to 5");
    check(await db.from("sessions").update({ rating: r, rating_comment: String(a.comment || "").slice(0, 1000) || null }).eq("id", s.id));
    return { ok: true };
  },
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const a = await req.json();
    const fn = actions[a.action];
    if (!fn) throw new HttpError("Unknown action", 404);
    const out = await fn(a);
    return new Response(JSON.stringify(out), { headers: { ...cors, "Content-Type": "application/json" } });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e);
    return new Response(JSON.stringify({ error: e instanceof HttpError ? e.message : "Something went wrong" }), { status, headers: { ...cors, "Content-Type": "application/json" } });
  }
});
