import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, getUser } from "../api.js";
import { TopBar, adminLinks, asmLinks, Err } from "../ui.jsx";

const OUT = { interested: ["Interested", "teal"], follow_up: ["Follow-up", ""], not_interested: ["Not interested", "red"] };
const ST = { created: "Waiting for the prospect", quiz_done: "Quiz done", live: "Live now", ended: "Ended" };

export default function AsmHome() {
  const nav = useNavigate();
  const user = getUser();
  const [pres, setPres] = useState([]);
  const [list, setList] = useState([]);
  const [f, setF] = useState({ presentation_id: "", prospect_name: "", prospect_phone: "" });
  const [err, setErr] = useState("");
  const [all, setAll] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api("presentations.published").then((r) => { setPres(r.presentations); if (r.presentations[0]) setF((x) => ({ ...x, presentation_id: r.presentations[0].id })); }).catch((e) => setErr(e.message));
  }, []);
  useEffect(() => {
    api("sess.list", { all: user?.role === "admin" && all }).then((r) => setList(r.sessions)).catch((e) => setErr(e.message));
  }, [all]);
  const create = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try { const r = await api("sess.create", f); nav("/asm/s/" + r.code); } catch (x) { setErr(x.message); setBusy(false); }
  };
  return (
    <>
      <TopBar links={user?.role === "admin" ? adminLinks : asmLinks} />
      <main className="page col" style={{ gap: 18, maxWidth: 760 }}>
        <form className="card col" onSubmit={create}>
          <h1>New session</h1>
          {!pres.length && <div className="muted small">No published presentations yet. An admin needs to publish one first.</div>}
          <div>
            <div className="small" style={{ fontWeight: 600, marginBottom: 8 }}>Presentation</div>
            <div className="row wrap">
              {pres.map((p) => (
                <button type="button" key={p.id} className="opt" style={{ flex: "1 1 200px", width: "auto", fontSize: 16, flexDirection: "column", alignItems: "flex-start", gap: 2 }}
                  aria-pressed={f.presentation_id === p.id} onClick={() => setF({ ...f, presentation_id: p.id })} data-on={f.presentation_id === p.id}>
                  <span className={f.presentation_id === p.id ? "pill teal" : "pill"}>{f.presentation_id === p.id ? "Selected" : "Tap to select"}</span>
                  <b>{p.name}</b><span className="xs muted" style={{ fontWeight: 400 }}>{p.description}</span>
                </button>
              ))}
            </div>
          </div>
          <label className="field">Prospect name<input value={f.prospect_name} onChange={(e) => setF({ ...f, prospect_name: e.target.value })} style={{ height: 48 }} /></label>
          <label className="field">WhatsApp number<input inputMode="tel" placeholder="+91" value={f.prospect_phone} onChange={(e) => setF({ ...f, prospect_phone: e.target.value })} style={{ height: 48 }} /></label>
          <Err>{err}</Err>
          <button className="btn primary lg" disabled={busy || !f.presentation_id}>Create session</button>
        </form>
        <div className="card list" style={{ padding: 0 }}>
          <div className="row" style={{ padding: "16px 18px" }}>
            <h2 className="grow">{all ? "All meetings" : "Recent sessions"}</h2>
            {user?.role === "admin" && <button className="btn sm" onClick={() => setAll(!all)}>{all ? "Show only mine" : "Show everyone's meetings"}</button>}
          </div>
          {list.map((s) => (
            <Link key={s.code} to={"/asm/s/" + s.code} className="row wrap" style={{ padding: "12px 18px", textDecoration: "none", color: "inherit" }}>
              <div className="grow"><b>{s.prospect_name}</b><div className="xs muted">{all && s.asm?.name ? s.asm.name + " · " : ""}{s.presentation?.name} · {new Date(s.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</div></div>
              {s.reopens > 0 && <span className="pill teal">Family opened the link ×{s.reopens}</span>}
              {s.outcome ? <span className={"pill " + OUT[s.outcome][1]}>{OUT[s.outcome][0]}</span> : <span className="pill">{ST[s.status]}</span>}
            </Link>
          ))}
          {!list.length && <div className="muted" style={{ padding: "0 18px 18px" }}>No sessions yet.</div>}
        </div>
      </main>
    </>
  );
}
