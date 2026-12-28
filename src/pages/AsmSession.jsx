import React, { useEffect, useRef, useState, useCallback } from "react";
import { Link, useParams } from "react-router-dom";
import QRCode from "qrcode";
import { api, supabase, getUser } from "../api.js";
import { TopBar, adminLinks, asmLinks, Err, BlockView, useToast } from "../ui.jsx";
import { slidesFor, tr, why, objectionMatches, fmtMins, phoneDigits } from "../shared.js";

const OUT = [["interested", "Interested"], ["follow_up", "Follow-up needed"], ["not_interested", "Not interested"]];

export default function AsmSession() {
  const { code } = useParams();
  const user = getUser();
  const [s, setS] = useState(null);
  const [events, setEvents] = useState([]);
  const [err, setErr] = useState("");
  const [qr, setQr] = useState("");
  const [peer, setPeer] = useState({ here: false, i: null, n: null, done: false });
  const [alertQ, setAlertQ] = useState(null);
  const [panel, setPanel] = useState(null);
  const [talk, setTalk] = useState(null);
  const [note, setNote] = useState("");
  const [toast, toastNode] = useToast();
  const chan = useRef(null);
  const sRef = useRef(null);
  sRef.current = s;
  const link = `${location.origin}/p/${code}`;
  const links = user?.role === "admin" ? adminLinks : asmLinks;

  const load = useCallback(async () => {
    try { const r = await api("sess.get", { code }); setS(r.session); setEvents(r.events); } catch (e) { setErr(e.message); }
  }, [code]);
  useEffect(() => { load(); }, [load]);
  useEffect(() => { QRCode.toDataURL(link, { margin: 1, width: 480 }).then(setQr); }, [link]);

  const broadcast = useCallback((state, browse) => {
    chan.current?.send({ type: "broadcast", event: "state", payload: { state, browse } });
  }, []);

  useEffect(() => {
    const ch = supabase.channel("session-" + code, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "hello" }, () => { setPeer((p) => ({ ...p, here: true })); const c = sRef.current; if (c) broadcast(c.state, c.browse_allowed); })
      .on("broadcast", { event: "progress" }, ({ payload }) => setPeer((p) => ({ ...p, here: true, ...(payload.done ? { done: true } : { i: payload.i, n: payload.n }) })))
      .on("broadcast", { event: "question" }, ({ payload }) => { setAlertQ(payload); load(); })
      .subscribe();
    chan.current = ch;
    return () => { supabase.removeChannel(ch); };
  }, [code, broadcast, load]);

  // Until the meeting is live, keep checking for the prospect's quiz.
  useEffect(() => {
    if (!s || s.status === "live") return;
    const id = setInterval(load, s.status === "ended" ? 10000 : 3000);
    return () => clearInterval(id);
  }, [s?.status, load]);

  if (!s) return <><TopBar links={links} /><main className="page"><Err>{err}</Err></main></>;

  const snap = s.snapshot;
  const lang = s.lang || "en";
  const byId = Object.fromEntries([...snap.blocks, ...snap.extra_blocks].map((b) => [b.id, b]));
  const order = s.final_order || s.suggested_order || snap.blocks.map((b) => b.id);
  const run = async (fn, okMsg) => { try { const r = await fn(); if (okMsg) toast(okMsg); return r; } catch (e) { toast(e.message, true); } };

  // ---- before the meeting ----
  const setOrder = async (o) => { setS({ ...s, final_order: o }); await run(() => api("sess.setOrder", { code, order: o })); };
  const move = (i, d) => { const o = [...order]; const j = i + d; if (j < 0 || j >= o.length) return; if (byId[o[i]].position_type !== "flex" || byId[o[j]].position_type !== "flex") return; [o[i], o[j]] = [o[j], o[i]]; setOrder(o); };
  const setBrowse = async (allowed) => { setS({ ...s, browse_allowed: allowed }); await run(() => api("sess.setBrowse", { code, allowed })); broadcast(s.state, allowed); };
  const start = async () => { const r = await run(() => api("sess.start", { code })); if (r) { setS({ ...s, status: "live", state: r.state }); broadcast(r.state, s.browse_allowed); } };

  // ---- during the meeting ----
  const state = s.state || {};
  const curBlock = byId[state.blockId];
  const curSlides = curBlock ? slidesFor(curBlock, lang) : [];
  const go = async (ns, extra = {}) => {
    setS({ ...s, state: ns }); broadcast(ns, s.browse_allowed);
    await run(() => api("sess.state", { code, state: ns, ...extra }));
  };
  const calcTimer = useRef(null);
  const goCalc = (blockId, c) => {
    const ns = { ...state, calc: { ...(state.calc || {}), [blockId]: c } };
    setS((p) => ({ ...p, state: ns })); broadcast(ns, s.browse_allowed);
    clearTimeout(calcTimer.current);
    calcTimer.current = setTimeout(() => run(() => api("sess.state", { code, state: ns })), 400);
  };
  const jump = (blockId) => { setTalk(null); setAlertQ(null); go({ phase: "live", blockId, slideIdx: 0, objectionId: null, returnTo: null, videoPlaying: false }, { nav: blockId }); };
  const returnFromObjection = () => { const r = state.returnTo; setTalk(null); go({ phase: "live", blockId: r.blockId, slideIdx: r.slideIdx, objectionId: null, returnTo: null, videoPlaying: false }, { nav: r.blockId }); };
  const next = () => {
    if (state.slideIdx < curSlides.length - 1) return go({ ...state, slideIdx: state.slideIdx + 1, videoPlaying: false });
    if (state.objectionId) return returnFromObjection();
    const i = order.indexOf(state.blockId); if (i >= 0 && i < order.length - 1) jump(order[i + 1]);
  };
  const prev = () => {
    if (state.slideIdx > 0) return go({ ...state, slideIdx: state.slideIdx - 1, videoPlaying: false });
    if (state.objectionId) return returnFromObjection();
    const i = order.indexOf(state.blockId); if (i > 0) jump(order[i - 1]);
  };
  const openObjection = (o) => {
    setPanel(null); setAlertQ(null);
    setTalk({ q: tr(o.question, lang), points: o.talking_points });
    if (!o.answer_block_id || !byId[o.answer_block_id]) { api("sess.state", { code, state, objection: o.id }).catch(() => {}); return; }
    go({ phase: "live", blockId: o.answer_block_id, slideIdx: 0, objectionId: o.id, returnTo: state.objectionId ? state.returnTo : { blockId: state.blockId, slideIdx: state.slideIdx }, videoPlaying: false }, { nav: o.answer_block_id, objection: o.id });
  };
  const end = async (outcome) => {
    const ns = { ...state, phase: "ended" };
    const r = await run(() => api("sess.end", { code, outcome, note }));
    if (r) { broadcast(ns, false); setPanel(null); await load(); }
  };

  const objections = [...snap.objections].sort((a, b) => objectionMatches(snap, s.answers, b) - objectionMatches(snap, s.answers, a));
  const slide = curSlides[state.slideIdx] || curSlides[0];
  const notes = state.objectionId ? snap.objections.find((o) => o.id === state.objectionId)?.talking_points : slide?.notes;
  const lastQuestion = [...events].reverse().find((e) => e.type === "question");

  const header = (
    <div className="row wrap" style={{ marginBottom: 6 }}>
      <div className="grow"><h1 style={{ fontSize: 22 }}>{s.prospect_name}</h1>
        <div className="small muted">{snap.presentation.name} · version {s.presentation_version}{s.prospect_phone ? " · " + s.prospect_phone : ""}</div></div>
    </div>
  );

  // ================= created: share =================
  if (s.status === "created") {
    const msg = `Hello ${s.prospect_name}, here is your SuperK meeting link: ${link}`;
    const wa = `https://wa.me/${phoneDigits(s.prospect_phone)}?text=${encodeURIComponent(msg)}`;
    return (
      <>
        <TopBar links={links} />
        <main className="page col" style={{ gap: 16 }}>
          {header}
          <div className="row wrap" style={{ alignItems: "stretch", gap: 16 }}>
            <div className="card col grow" style={{ alignItems: "center", minWidth: 300 }}>
              <h2 style={{ alignSelf: "flex-start" }}>Share with {s.prospect_name}</h2>
              <div className="small muted" style={{ alignSelf: "flex-start" }}>Ask them to scan this with their phone camera.</div>
              {qr && <img className="qr" src={qr} alt="QR code for the meeting link" />}
              <div className="small" style={{ fontFamily: "monospace", background: "#F3F4F6", padding: "8px 12px", borderRadius: 8, wordBreak: "break-all" }}>{link}</div>
              <div className="row wrap" style={{ width: "100%" }}>
                <a className="btn primary grow" style={{ height: 52 }} href={wa} target="_blank" rel="noreferrer">Send on WhatsApp</a>
                <button className="btn" style={{ height: 52 }} onClick={() => navigator.clipboard?.writeText(link).then(() => toast("Link copied"))}>Copy link</button>
              </div>
            </div>
            <div className="col" style={{ width: 340, maxWidth: "100%" }}>
              <div className="card col" style={{ gap: 8 }}>
                <div className="xs muted" style={{ fontWeight: 700, letterSpacing: ".04em" }}>LIVE STATUS</div>
                <div className="row"><span className={"dot " + (peer.here ? "" : "off")} /><b>{peer.here ? "Prospect opened the link" : "Waiting for the prospect to open the link"}</b></div>
                {peer.here && peer.n ? <><div className="small muted">Quiz question {Math.min(peer.i + 1, peer.n)} of {peer.n}</div><div className="progress"><i style={{ width: ((peer.i + 1) / peer.n) * 100 + "%" }} /></div></> : null}
              </div>
              <div className="card small muted">The link keeps working for 7 days after the meeting, so the prospect can show their family.</div>
              <button className="btn dark lg" style={{ height: 52, fontSize: 15 }} onClick={load}>Check quiz status</button>
            </div>
          </div>
        </main>
        {toastNode}
      </>
    );
  }

  // ================= quiz done: lobby =================
  if (s.status === "quiz_done") {
    const answerRows = snap.questions.map((q) => {
      const a = s.answers?.[q.id]; const picked = Array.isArray(a) ? a : a ? [a] : [];
      return { q: tr(q.text, "en"), a: q.options.filter((o) => picked.includes(o.id)).map((o) => tr(o.label, lang)).join(", ") || "-" };
    });
    return (
      <>
        <TopBar links={links} />
        <main className="page col" style={{ gap: 16, maxWidth: 1200 }}>
          <div className="row wrap">{header}<span className="pill teal">Quiz done · consent given</span>
            <button className="btn primary right" style={{ height: 48 }} onClick={start}>Start meeting</button></div>
          <div className="steps">
            <section className="card col" style={{ gap: 10, alignSelf: "start" }}>
              <h2>Their answers</h2>
              {answerRows.map((r, i) => <div key={i} style={{ borderTop: i ? "1px solid #F3F4F6" : 0, paddingTop: i ? 10 : 0 }}><div className="xs muted">{r.q}</div><div style={{ fontWeight: 600 }}>{r.a}</div></div>)}
            </section>
            <section className="card col" style={{ gap: 8 }}>
              <div className="row wrap"><h2>Meeting order</h2><span className="small muted">suggested by the quiz, arrows to change</span></div>
              {order.map((bid, i) => {
                const b = byId[bid]; if (!b) return null;
                const flex = b.position_type === "flex";
                const reasons = why(snap, s.answers, bid, lang);
                return (
                  <div key={bid} className="row" style={{ padding: "8px 10px 8px 12px", border: "1px solid var(--line)", borderRadius: 10, background: flex ? "#fff" : "#F3F4F6" }}>
                    <span className="pill teal" style={{ width: 28, textAlign: "center", padding: "4px 0" }}>{i + 1}</span>
                    <div className="grow"><b className="small">{b.name}</b>
                      <div className="xs muted">{flex ? (reasons.length ? "Because: " + reasons.join("; ") : "No matching answers") : b.position_type === "start" ? "Always first" : "Always last"}</div></div>
                    {flex && <>
                      <button className="icon" aria-label="Move up" disabled={i === 0 || byId[order[i - 1]].position_type !== "flex"} onClick={() => move(i, -1)}>↑</button>
                      <button className="icon" aria-label="Move down" disabled={i === order.length - 1 || byId[order[i + 1]].position_type !== "flex"} onClick={() => move(i, 1)}>↓</button>
                    </>}
                  </div>
                );
              })}
            </section>
            <div className="col" style={{ alignSelf: "start" }}>
              <section className="card col" style={{ gap: 8 }}>
                <h2>Likely objections</h2>
                {objections.filter((o) => objectionMatches(snap, s.answers, o) > 0).map((o) => <div key={o.id} className="small" style={{ borderTop: "1px solid #F3F4F6", paddingTop: 8 }}>{tr(o.question, lang)}</div>)}
                {!objections.some((o) => objectionMatches(snap, s.answers, o) > 0) && <div className="small muted">None stand out from these answers.</div>}
              </section>
              <section className="card col" style={{ gap: 8 }}>
                <h2>Prospect's screen</h2>
                <div className="row"><button className={"switch " + (s.browse_allowed ? "on" : "")} role="switch" aria-checked={!!s.browse_allowed} aria-label="Let the prospect browse on their own" onClick={() => setBrowse(!s.browse_allowed)}><i /></button>
                  <span className="small">{s.browse_allowed ? "Can browse on their own" : "Follows my slides only"}</span></div>
                <div className="xs muted">You can change this during the meeting.</div>
              </section>
            </div>
          </div>
        </main>
        {toastNode}
      </>
    );
  }

  // ================= live: presenter =================
  if (s.status === "live") {
    const idx = order.indexOf(state.blockId);
    const isVideo = slide?.type === "video";
    return (
      <>
        <TopBar links={links} />
        <div className="presenter">
          <nav className="side" aria-label="Jump to block">
            <div className="xs muted" style={{ fontWeight: 700, letterSpacing: ".04em", padding: "0 10px 6px" }}>JUMP TO BLOCK</div>
            {order.map((bid) => <button key={bid} className={bid === state.blockId || (state.objectionId && state.returnTo?.blockId === bid) ? "on" : ""} onClick={() => jump(bid)}>{byId[bid]?.name}</button>)}
          </nav>
          <main className="grow col" style={{ padding: "16px 20px 40px", gap: 12 }}>
            <div className="row wrap">
              <b>{s.prospect_name}</b><span className="row small"><span className="dot" /> following</span>
              <span className="row small right" style={{ gap: 8 }}><button className={"switch " + (s.browse_allowed ? "on" : "")} role="switch" aria-checked={!!s.browse_allowed} aria-label="Let the prospect browse on their own" onClick={() => setBrowse(!s.browse_allowed)}><i /></button>{s.browse_allowed ? "Prospect can browse" : "Prospect follows me"}</span>
              <button className="btn" onClick={() => setPanel("objections")}>Objections</button>
              <button className="btn dark" onClick={() => setPanel("end")}>End meeting</button>
            </div>
            {(alertQ || lastQuestion) && alertQ && (
              <div className="row" style={{ padding: "10px 14px", borderRadius: 10, background: "#FEF2F2", border: "1px solid #FCA5A5" }}>
                <span className="pill" style={{ background: "var(--red)", color: "#fff" }}>Question</span>
                <span className="small">The prospect tapped "I have a question"{byId[alertQ.blockId] ? ` on ${byId[alertQ.blockId].name}` : ""}</span>
                <button className="btn sm right" onClick={() => setAlertQ(null)}>Dismiss</button>
              </div>
            )}
            {state.objectionId && (
              <div className="row wrap" style={{ padding: "10px 14px", borderRadius: 10, background: "var(--teal-soft)", border: "1px solid var(--teal-line)" }}>
                <b className="small">Showing objection: {tr(snap.objections.find((o) => o.id === state.objectionId)?.question, lang)}</b>
                <button className="btn primary sm right" onClick={returnFromObjection}>Back to where we were</button>
              </div>
            )}
            <div className="small muted" style={{ fontWeight: 700 }}>{curBlock?.name}{curBlock?.kind === "slides" && curSlides.length ? ` · slide ${Math.min(state.slideIdx + 1, curSlides.length)} of ${curSlides.length}` : ""}</div>
            <BlockView block={curBlock} lang={lang} slideIdx={state.slideIdx} playing={state.videoPlaying} controls={false} calcProps={curBlock?.kind === "calculator" ? { calc: state.calc?.[curBlock.id] || {}, onCalc: (c) => goCalc(curBlock.id, c), editFigures: true } : undefined} />
            <div className="row">
              <button className="btn" style={{ height: 52, width: 120 }} onClick={prev} disabled={idx <= 0 && state.slideIdx === 0 && !state.objectionId}>Previous</button>
              {isVideo && <button className="btn grow" style={{ height: 52 }} onClick={() => go({ ...state, videoPlaying: !state.videoPlaying })}>{state.videoPlaying ? "Pause video" : "Play video"}</button>}
              <span className="grow" />
              <button className="btn primary" style={{ height: 52, width: 120 }} onClick={next}>Next</button>
            </div>
            <div className="card" style={{ padding: 14 }}>
              <div className="xs muted" style={{ fontWeight: 700 }}>YOUR NOTES (only you see these)</div>
              <div style={{ whiteSpace: "pre-wrap", marginTop: 4 }}>{(talk?.points && state.objectionId ? talk.points : notes) || <span className="muted">No notes for this slide.</span>}</div>
              {talk && !state.objectionId && <div style={{ marginTop: 8, whiteSpace: "pre-wrap" }}><b className="small">{talk.q}</b><div>{talk.points}</div></div>}
            </div>
          </main>
        </div>
        {panel === "objections" && (
          <div className="overlay" style={{ justifyContent: "flex-end" }} onClick={() => setPanel(null)}>
            <div style={{ width: 400, maxWidth: "100%", background: "#fff", padding: 20, overflow: "auto" }} className="col" onClick={(e) => e.stopPropagation()}>
              <div className="row"><h2>Objections</h2><button className="btn sm right" onClick={() => setPanel(null)}>Close</button></div>
              <div className="xs muted" style={{ fontWeight: 700 }}>LIKELY FOR THIS PROSPECT FIRST</div>
              {objections.map((o) => (
                <button key={o.id} className="opt" style={{ flexDirection: "column", alignItems: "flex-start", gap: 2, fontSize: 16 }} onClick={() => openObjection(o)}>
                  {tr(o.question, lang)}<span className="xs muted" style={{ fontWeight: 400 }}>{objectionMatches(snap, s.answers, o) ? "Matches their answers" : "Common"}{o.answer_block_id ? "" : " · talking points only"}</span>
                </button>
              ))}
              {!objections.length && <div className="muted">No objections set up for this presentation.</div>}
            </div>
          </div>
        )}
        {panel === "end" && (
          <div className="overlay" style={{ alignItems: "center", justifyContent: "center" }}>
            <div className="card col" style={{ width: 460, maxWidth: "92vw" }}>
              <h2 style={{ fontSize: 20 }}>How did the meeting go?</h2>
              <label className="field small">Note (optional)<textarea value={note} onChange={(e) => setNote(e.target.value)} /></label>
              {OUT.map(([k, l]) => <button key={k} className="btn" style={{ height: 52, fontSize: 15 }} onClick={() => end(k)}>{l}</button>)}
              <div className="small muted">The prospect's phone asks them to rate the meeting.</div>
              <button className="btn" onClick={() => setPanel(null)}>Keep presenting</button>
            </div>
          </div>
        )}
        {toastNode}
      </>
    );
  }

  // ================= ended: summary =================
  const reopens = events.filter((e) => e.type === "reopen");
  const views = events.filter((e) => e.type === "views");
  const viewSecs = {};
  views.forEach((e) => Object.entries(e.payload.blocks || {}).forEach(([k, v]) => { viewSecs[k] = (viewSecs[k] || 0) + v; }));
  const questions = events.filter((e) => e.type === "question");
  const objUsed = events.filter((e) => e.type === "objection").map((e) => snap.objections.find((o) => o.id === e.payload.id)).filter(Boolean);
  const expires = s.expires_at ? new Date(s.expires_at) : null;
  return (
    <>
      <TopBar links={links} />
      <main className="page col" style={{ gap: 16, maxWidth: 860 }}>
        <div className="row wrap">{header}
          <span className={"pill " + (s.outcome === "interested" ? "teal" : s.outcome === "not_interested" ? "red" : "")}>{OUT.find((o) => o[0] === s.outcome)?.[1]}</span></div>
        {reopens.length > 0 && <div className="ok"><b>Family viewing alert.</b> The link was opened {reopens.length} time{reopens.length > 1 ? "s" : ""} after the meeting (latest {new Date(reopens.at(-1).created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}).{Object.keys(viewSecs).length ? " They looked at: " + Object.entries(viewSecs).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${byId[k]?.name || "a topic"} (${fmtMins(v)})`).join(", ") + "." : ""} A good moment for a call.</div>}
        <div className="grid2">
          <div className="card col" style={{ gap: 6 }}><h2>Time per block</h2>
            {order.map((bid) => s.block_time?.[bid] != null && <div key={bid} className="row small"><span className="grow">{byId[bid]?.name}</span><b>{fmtMins(s.block_time[bid])}</b></div>)}
            {Object.keys(s.block_time || {}).filter((k) => !order.includes(k)).map((k) => <div key={k} className="row small"><span className="grow">{byId[k]?.name}</span><b>{fmtMins(s.block_time[k])}</b></div>)}
          </div>
          <div className="card col" style={{ gap: 6 }}><h2>Meeting notes</h2>
            <div className="small">Rating from prospect: <b>{s.rating ? s.rating + " of 5" : "not given"}</b>{s.rating_comment ? <div className="muted">"{s.rating_comment}"</div> : null}</div>
            <div className="small">Questions asked: <b>{questions.length}</b></div>
            <div className="small">Objections opened: <b>{objUsed.length ? objUsed.map((o) => tr(o.question, lang)).join(", ") : "none"}</b></div>
            {s.outcome_note && <div className="small">Your note: {s.outcome_note}</div>}
          </div>
        </div>
        <div className="card small muted">The prospect's link works until {expires ? expires.toLocaleDateString("en-IN", { dateStyle: "long" }) : "7 days after the meeting"}: <span style={{ fontFamily: "monospace" }}>{link}</span></div>
        <Link className="btn primary" to="/asm">Back to my sessions</Link>
      </main>
      {toastNode}
    </>
  );
}
