import React, { useEffect, useRef, useState, useCallback } from "react";
import { useParams } from "react-router-dom";
import { api, supabase } from "../api.js";
import { LOGO, BlockView, Err } from "../ui.jsx";
import QuizFlow from "../quiz.jsx";
import { slidesFor } from "../shared.js";

const L = {
  en: { follow: "Following your area manager", browse: "Browsing on your own", ready: "Your meeting is ready", readyText: "We'll start with what you said matters most. Your area manager will begin in a moment.", ask: "I have a question", asked: "Sent. Your area manager will answer this shortly.", live: "Back to live", blocks: "All topics", expired: "This link has expired", expiredText: "Please ask your SuperK area manager for a new link.", thanks: "Thank you for meeting us", rate: "How clear was this meeting?", notClear: "Not clear", veryClear: "Very clear", more: "What else would you like to know? (optional)", send: "Send", recap: "Your SuperK meeting", recapText: "Share this link with your family. It works for 7 days after the meeting.", prev: "Previous", next: "Next", offline: "Weak signal. Your slides are saved on this phone.", waiting: "Waiting for your area manager to start", notFound: "Meeting not found", close: "Close", tryIt: "Try your own numbers. Your area manager sees them too.", tryAlone: "Try your own numbers.", turn: "Turn your phone sideways for a bigger slide.", full: "Full screen", exitFull: "Exit full screen" },
  te: { follow: "మీ ఏరియా మేనేజర్‌ను అనుసరిస్తున్నారు", browse: "మీరే చూస్తున్నారు", ready: "మీ సమావేశం సిద్ధంగా ఉంది", readyText: "మీకు ఏది ముఖ్యమని చెప్పారో దానితో ప్రారంభిస్తాం. మీ ఏరియా మేనేజర్ కొద్దిసేపటిలో మొదలుపెడతారు.", ask: "నాకు ఒక ప్రశ్న ఉంది", asked: "పంపబడింది. మీ ఏరియా మేనేజర్ త్వరలో సమాధానం ఇస్తారు.", live: "లైవ్‌కు తిరిగి", blocks: "అన్ని అంశాలు", expired: "ఈ లింక్ గడువు ముగిసింది", expiredText: "దయచేసి కొత్త లింక్ కోసం మీ SuperK ఏరియా మేనేజర్‌ను అడగండి.", thanks: "మమ్మల్ని కలిసినందుకు ధన్యవాదాలు", rate: "ఈ సమావేశం ఎంత స్పష్టంగా ఉంది?", notClear: "స్పష్టంగా లేదు", veryClear: "చాలా స్పష్టం", more: "మీరు ఇంకా ఏమి తెలుసుకోవాలనుకుంటున్నారు? (ఐచ్ఛికం)", send: "పంపు", recap: "మీ SuperK సమావేశం", recapText: "దీన్ని మీ కుటుంబంతో పంచుకోండి. ఈ లింక్ సమావేశం తర్వాత 7 రోజులు పనిచేస్తుంది.", prev: "మునుపటి", next: "తదుపరి", offline: "సిగ్నల్ బలహీనం. మీ స్లైడ్‌లు ఈ ఫోన్‌లో సేవ్ అయ్యాయి.", waiting: "మీ ఏరియా మేనేజర్ ప్రారంభించడానికి వేచి ఉంది", notFound: "సమావేశం కనపడలేదు", close: "మూసివేయి" },
};

// Full wording normally, a symbol where the slide fills the screen.
const Label = ({ long, short }) => <><span className="long">{long}</span><span className="short" aria-hidden="true">{short}</span></>;

// The slide takes the whole screen on a phone held sideways, or after tapping Full screen.
function useImmersive() {
  const q = "(orientation: landscape) and (max-height: 500px)";
  const [on, setOn] = useState({ turned: matchMedia(q).matches, full: !!document.fullscreenElement });
  useEffect(() => {
    const m = matchMedia(q), h = () => setOn({ turned: m.matches, full: !!document.fullscreenElement });
    m.addEventListener("change", h); document.addEventListener("fullscreenchange", h);
    return () => { m.removeEventListener("change", h); document.removeEventListener("fullscreenchange", h); };
  }, []);
  return [on.turned || on.full, on.full];
}

export default function Prospect() {
  const { code } = useParams();
  const [v, setV] = useState(null);
  const [err, setErr] = useState("");
  const [state, setState] = useState({});
  const [browseOK, setBrowseOK] = useState(false);
  const [local, setLocal] = useState(null);
  const [drawer, setDrawer] = useState(false);
  const [asked, setAsked] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  const [rated, setRated] = useState(false);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const [recapBlock, setRecapBlock] = useState(null);
  const chan = useRef(null);
  const attended = useRef(sessionStorage.getItem("sk_att_" + code) === "1");
  const watch = useRef({ id: null, since: Date.now(), secs: {} });
  const device = useRef(Math.random().toString(36).slice(2, 10));
  const [joined, setJoined] = useState(false);
  const statusRef = useRef("");
  const [immersive, isFull] = useImmersive();
  const lang = v?.lang || "en";
  const t = { ...L.en, ...L[lang] };
  // Ignore a position older than the one on screen (a slow poll can arrive after a newer live message).
  const moveTo = useCallback((ns) => setState((cur) => ((ns?.v || 0) < (cur?.v || 0) ? cur : ns || {})), []);

  const load = useCallback(async (reopen) => {
    try {
      const r = await api("pub.get", { code, reopen: !!reopen && !attended.current, ua: navigator.userAgent });
      setV(r); moveTo(r.state); setBrowseOK(r.browse_allowed);
      return r;
    } catch (e) { setErr(e.message); }
  }, [code, moveTo]);

  useEffect(() => { load(true); }, [load]);

  // Realtime: the area manager's screen moves ours. Polling below covers a dropped connection.
  useEffect(() => {
    const ch = supabase.channel("session-" + code, { config: { broadcast: { self: false } } });
    ch.on("broadcast", { event: "state" }, ({ payload }) => { moveTo(payload.state); setBrowseOK(!!payload.browse); if (payload.state?.phase && payload.state.phase !== statusRef.current) load(); })
      .subscribe((s) => { setJoined(s === "SUBSCRIBED"); if (s === "SUBSCRIBED") ch.send({ type: "broadcast", event: "hello", payload: {} }); });
    chan.current = ch;
    return () => { setJoined(false); supabase.removeChannel(ch); };
  }, [code, load, moveTo]);

  statusRef.current = v?.status;
  useEffect(() => {
    const id = setInterval(async () => {
      try {
        const p = await api("pub.poll", { code });
        setOffline(false);
        moveTo(p.state); setBrowseOK(p.browse_allowed);
        if (p.status !== statusRef.current) load();
      } catch { setOffline(true); }
    }, 4000);
    const on = () => setOffline(false), off = () => setOffline(true);
    window.addEventListener("online", on); window.addEventListener("offline", off);
    return () => { clearInterval(id); window.removeEventListener("online", on); window.removeEventListener("offline", off); };
  }, [code, load, moveTo]);

  // Tell the area manager what this device is showing.
  const mode = browseOK && local ? "browsing" : "following";
  const shown = (browseOK && local ? local : state).blockId;
  useEffect(() => { if (!browseOK) setLocal(null); }, [browseOK]);
  useEffect(() => {
    if (!v?.status || !joined) return;
    const say = (event, more) => { chan.current?.send({ type: "broadcast", event, payload: { id: device.current, ...more } }); };
    const tell = () => say("status", { mode: document.visibilityState === "hidden" ? "away" : mode, blockId: shown });
    const bye = () => say("bye");
    tell();
    const id = setInterval(tell, 4000);
    document.addEventListener("visibilitychange", tell); window.addEventListener("pagehide", bye);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", tell); window.removeEventListener("pagehide", bye); };
  }, [v?.status, joined, mode, shown]);

  // The prospect's own calculator changes. They show at once here, and stay until the area manager's screen has taken them.
  const [mine, setMine] = useState({});
  const mineRef = useRef(mine);
  mineRef.current = mine;
  const seq = useRef(0), calcTimer = useRef(null);
  const sendCalc = useCallback(() => {
    calcTimer.current = null;
    if (statusRef.current !== "live") return;
    for (const [blockId, m] of Object.entries(mineRef.current)) chan.current?.send({ type: "broadcast", event: "calc", payload: { id: device.current, blockId, ...m } });
  }, []);
  const changeCalc = (blockId, patch) => {
    setMine((m) => ({ ...m, [blockId]: { seq: ++seq.current, inputs: { ...(m[blockId]?.inputs || {}), ...patch } } }));
    if (!calcTimer.current) calcTimer.current = setTimeout(sendCalc, 150);
  };
  const calcOf = (id) => { const c = state.calc?.[id] || {}; return mine[id] ? { ...c, inputs: { ...(c.inputs || {}), ...mine[id].inputs } } : c; };
  useEffect(() => {
    if (v?.status !== "live") return;
    setMine((m) => { const left = Object.entries(m).filter(([id, x]) => !((state.calc?.[id]?.ack?.[device.current] || 0) >= x.seq)); return left.length === Object.keys(m).length ? m : Object.fromEntries(left); });
  }, [state.calc, v?.status]);
  const unsent = Object.keys(mine).length > 0;
  useEffect(() => { if (!unsent || !joined) return; const id = setInterval(sendCalc, 2000); return () => clearInterval(id); }, [unsent, joined, sendCalc]);

  // Save the slides on this phone once the quiz is done.
  useEffect(() => {
    if (!v || v.status === "created" || !("serviceWorker" in navigator)) return;
    const urls = [...v.blocks, ...v.extra_blocks].flatMap((b) => Object.values(b.slides).flat()).filter((s) => s.type === "image" && /^https?:/.test(s.url)).map((s) => s.url);
    if (!urls.length) return;
    navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready).then((reg) => reg.active?.postMessage({ type: "cache", urls })).catch(() => {});
  }, [v?.status, v?.blocks?.length]);

  if (v?.status === "live") { attended.current = true; sessionStorage.setItem("sk_att_" + code, "1"); }

  const allBlocks = v ? [...v.blocks, ...v.extra_blocks] : [];
  const byId = Object.fromEntries(allBlocks.map((b) => [b.id, b]));

  // Track time per topic once the meeting is over, so the area manager can see what the family looked at.
  const flushViews = useCallback(() => {
    const w = watch.current;
    if (w.id) { w.secs[w.id] = (w.secs[w.id] || 0) + Math.round((Date.now() - w.since) / 1000); w.since = Date.now(); }
    const blocks = Object.fromEntries(Object.entries(w.secs).filter(([, s]) => s >= 3));
    if (Object.keys(blocks).length && v?.status === "ended" && !attended.current) {
      api("pub.event", { code, type: "views", payload: { blocks } }, { keepalive: true }).catch(() => {});
      w.secs = {};
    }
  }, [code, v?.status]);
  useEffect(() => {
    const h = () => document.visibilityState === "hidden" && flushViews();
    document.addEventListener("visibilitychange", h); window.addEventListener("pagehide", flushViews);
    return () => { document.removeEventListener("visibilitychange", h); window.removeEventListener("pagehide", flushViews); };
  }, [flushViews]);
  const watching = (id) => { const w = watch.current; if (w.id !== id) { if (w.id) w.secs[w.id] = (w.secs[w.id] || 0) + Math.round((Date.now() - w.since) / 1000); w.id = id; w.since = Date.now(); } };

  const ask = async () => {
    const cur = local || state;
    setAsked(true); setTimeout(() => setAsked(false), 6000);
    chan.current?.send({ type: "broadcast", event: "question", payload: { blockId: cur.blockId, slideIdx: cur.slideIdx || 0 } });
    api("pub.event", { code, type: "question", payload: { blockId: cur.blockId, slideIdx: cur.slideIdx || 0 } }).catch(() => {});
  };
  const sendRating = async () => {
    try { await api("pub.rate", { code, rating: stars, comment }); } catch { /* the thanks screen shows either way */ }
    setRated(true);
  };

  const stage = (b) => (b?.kind === "slides" ? (immersive ? "stage immersive " : "stage ") : b ? "wide " : "");
  const fullButton = document.fullscreenEnabled && (
    <button className="btn full" onClick={() => (isFull ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => {})}><Label long={isFull ? t.exitFull : t.full} short={isFull ? "✕" : "⛶"} /></button>
  );
  const head = (
    <>
      <div className="phone-head"><img src={LOGO} alt="SuperK" /></div>
      {v && v.status === "live" && <div className="live-pill"><span className={"pill " + (local && browseOK ? "" : "teal")}>{local && browseOK ? t.browse : t.follow}</span></div>}
    </>
  );
  const offlineBar = offline && <div style={{ background: "#FEF3C7", padding: "8px 14px", fontSize: 13, fontWeight: 600 }} role="status">{t.offline}</div>;

  if (err && !v) return <div className="phone">{head}<div className="phone-body"><Err>{err}</Err></div></div>;
  if (!v) return <div className="phone">{head}<div className="phone-body muted">Loading…</div></div>;
  if (v.expired) return <div className="phone">{head}<div className="phone-body" style={{ paddingTop: 60 }}><h1>{t.expired}</h1><p className="muted">{t.expiredText}</p></div></div>;

  // 1. Quiz
  if (v.status === "created") return (
    <div className="phone">{head}{offlineBar}
      <QuizFlow name={v.prospect_name} questions={v.questions} languages={v.presentation.languages}
        onProgress={(i, n) => chan.current?.send({ type: "broadcast", event: "progress", payload: { i, n } })}
        onSubmit={async (answers, language) => {
          try { await api("pub.submit", { code, answers, lang: language, consent: true }); }
          catch (e) { const r = await load(); if (!r || r.status === "created") throw e; return; } // the area manager already started
          await load(); chan.current?.send({ type: "broadcast", event: "progress", payload: { done: true } }); }} />
    </div>
  );

  // 2. Waiting for the meeting to start
  if (v.status === "quiz_done") return (
    <div className="phone">{head}{offlineBar}
      <div className={"phone-body " + (lang === "te" ? "te" : "")} style={{ alignItems: "center", textAlign: "center", paddingTop: 70 }}>
        <div style={{ width: 88, height: 88, borderRadius: "50%", background: "var(--teal-soft)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#00806A" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l5 5L19 7" /></svg>
        </div>
        <h1>{t.ready}</h1>
        <p className="muted" style={{ fontSize: 16, lineHeight: 1.5, margin: 0 }}>{t.readyText}</p>
        <div className="small muted" style={{ marginTop: "auto" }}>{t.waiting}…</div>
      </div>
    </div>
  );

  // 3. Live meeting
  if (v.status === "live") {
    const cur = browseOK && local ? local : state;
    const block = byId[cur.blockId] || v.blocks[0];
    const slides = block ? slidesFor(block, lang) : [];
    const idx = Math.min(cur.slideIdx || 0, Math.max(0, slides.length - 1));
    const goLocal = (blockId, slideIdx) => setLocal({ blockId, slideIdx });
    const bi = v.blocks.findIndex((b) => b.id === block?.id);
    const step = (d) => {
      if (d > 0 && idx < slides.length - 1) return goLocal(block.id, idx + 1);
      if (d < 0 && idx > 0) return goLocal(block.id, idx - 1);
      const nb = v.blocks[bi + d]; if (nb) goLocal(nb.id, d < 0 ? Math.max(0, slidesFor(nb, lang).length - 1) : 0);
    };
    return (
      <div className={"phone " + stage(block) + (lang === "te" ? "te" : "")}>{head}{offlineBar}
        <div className="phone-body">
          <div className="small slide-title">{block?.name}{block?.kind === "slides" && slides.length > 1 ? ` · ${idx + 1} / ${slides.length}` : ""}</div>
          <BlockView key={block?.id} block={block} lang={lang} slideIdx={idx} playing={local ? undefined : state.videoPlaying} controls={!!local || !!browseOK} calcProps={block?.kind === "calculator" ? { calc: calcOf(block.id), onInputs: (p) => changeCalc(block.id, p), hint: t.tryIt } : undefined} />
          {block?.kind === "slides" && <div className="small muted turn-hint">{t.turn}</div>}
          {browseOK && (
            <div className="row slide-nav">
              <button className="btn" onClick={() => step(-1)}><Label long={t.prev} short="‹" /></button>
              <button className="btn" onClick={() => setDrawer(true)}><Label long={t.blocks} short="☰" /></button>
              <button className="btn primary right" onClick={() => step(1)}><Label long={t.next} short="›" /></button>
            </div>
          )}
          {browseOK && local && <button className="btn back-live" onClick={() => setLocal(null)}>{t.live}</button>}
          {asked && <div className="ok asked" role="status">{t.asked}</div>}
          <div className="slide-actions">
            <button className="btn lg ask" onClick={ask}><Label long={t.ask} short="?" /></button>
            {block?.kind === "slides" && fullButton}
          </div>
        </div>
        {drawer && (
          <div className="overlay" style={{ alignItems: "flex-end" }} onClick={() => setDrawer(false)}>
            <div className="card col" style={{ width: "100%", maxWidth: 520, margin: "0 auto", borderRadius: "18px 18px 0 0", maxHeight: "80vh", overflow: "auto" }} onClick={(e) => e.stopPropagation()}>
              <h2>{t.blocks}</h2>
              {v.blocks.map((b) => <button key={b.id} className="opt" style={{ minHeight: 52, fontSize: 16 }} onClick={() => { goLocal(b.id, 0); setDrawer(false); }}>{b.name}</button>)}
              <button className="btn" onClick={() => setDrawer(false)}>{t.close}</button>
            </div>
          </div>
        )}
      </div>
    );
  }

  // 4. After the meeting: a short rating for whoever was there, then the family view for 7 days
  if (attended.current && !rated && !v.rating) return (
    <div className={"phone " + (lang === "te" ? "te" : "")}>{head}{offlineBar}
      <div className="phone-body" style={{ paddingTop: 30 }}>
        <h1>{t.thanks}</h1>
        <div style={{ fontWeight: 600, fontSize: 16 }}>{t.rate}</div>
        <div className="row" style={{ gap: 8 }}>
          {[1, 2, 3, 4, 5].map((n) => <button key={n} className={"opt " + (n <= stars ? "on" : "")} style={{ justifyContent: "center", minHeight: 56, padding: 0, fontSize: 18 }} aria-pressed={n === stars} onClick={() => setStars(n)}>{n}</button>)}
        </div>
        <div className="row small muted"><span>{t.notClear}</span><span className="right">{t.veryClear}</span></div>
        <label className="field">{t.more}<textarea value={comment} onChange={(e) => setComment(e.target.value)} /></label>
        <button className="btn primary lg" style={{ marginTop: "auto" }} disabled={!stars} onClick={sendRating}>{t.send}</button>
        <button className="btn" onClick={() => setRated(true)}>{t.close}</button>
      </div>
    </div>
  );

  const block = recapBlock && byId[recapBlock.id];
  if (block) watching(block.id); else watching(null);
  const slides = block ? slidesFor(block, lang) : [];
  return (
    <div className={"phone " + stage(block) + (lang === "te" ? "te" : "")}>{head}{offlineBar}
      <div className="phone-body">
        {!block && <h1 style={{ fontSize: 22 }}>{t.recap}</h1>}
        {!block && <>
          <div className="small muted">{t.recapText}</div>
          {v.blocks.map((b, i) => (
            <button key={b.id} className="opt" style={{ minHeight: 56, fontSize: 16 }} onClick={() => setRecapBlock({ id: b.id, i: 0 })}>
              <span className="pill teal">{i + 1}</span>{b.name}
            </button>
          ))}
        </>}
        {block && <>
          <div className="small slide-title">{block.name}{slides.length > 1 ? ` · ${recapBlock.i + 1} / ${slides.length}` : ""}</div>
          <BlockView key={block.id} block={block} lang={lang} slideIdx={recapBlock.i} controls calcProps={block.kind === "calculator" ? { initial: calcOf(block.id), hint: t.tryAlone } : undefined} />
          {block.kind === "slides" && <div className="small muted turn-hint">{t.turn}</div>}
          <div className="row slide-nav">
            <button className="btn" disabled={recapBlock.i === 0} onClick={() => setRecapBlock({ ...recapBlock, i: recapBlock.i - 1 })}><Label long={t.prev} short="‹" /></button>
            <button className="btn" onClick={() => setRecapBlock(null)}><Label long={t.blocks} short="☰" /></button>
            <button className="btn primary right" disabled={recapBlock.i >= slides.length - 1} onClick={() => setRecapBlock({ ...recapBlock, i: recapBlock.i + 1 })}><Label long={t.next} short="›" /></button>
          </div>
          {block.kind === "slides" && <div className="slide-actions">{fullButton}</div>}
        </>}
      </div>
    </div>
  );
}
