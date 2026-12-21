import React, { useEffect, useState, useCallback } from "react";
import { NavLink, Link, useNavigate } from "react-router-dom";
import { setSession, getUser } from "./api.js";
import { tr, evalFormula, fmtNum, fmtInr, slidesFor } from "./shared.js";

export const LOGO = "/superk-logo.jpg";

export function useToast() {
  const [t, setT] = useState(null);
  const show = useCallback((msg, bad) => {
    setT({ msg, bad });
    setTimeout(() => setT(null), bad ? 5000 : 2200);
  }, []);
  const node = t ? <div className={"toast" + (t.bad ? " bad" : "")} role="status">{t.msg}</div> : null;
  return [show, node];
}

export function TopBar({ links }) {
  const nav = useNavigate();
  const user = getUser();
  return (
    <header className="topbar">
      <Link to="/"><img src={LOGO} alt="SuperK" /></Link>
      <nav className="nav" aria-label="Main">
        {links.map((l) => (
          <NavLink key={l.to} to={l.to} end={l.end} className={({ isActive }) => (isActive ? "on" : "")}>{l.label}</NavLink>
        ))}
      </nav>
      <span className="right small muted">{user?.name}</span>
      <button className="btn sm" onClick={() => { setSession(null); nav("/login"); }}>Log out</button>
    </header>
  );
}

export const adminLinks = [
  { to: "/admin", label: "Presentations", end: true },
  { to: "/admin/blocks", label: "Block library" },
  { to: "/admin/asms", label: "People" },
  { to: "/asm", label: "Sessions" },
];
export const asmLinks = [{ to: "/asm", label: "My sessions", end: true }];

export function Err({ children }) {
  return children ? <div className="err" role="alert">{children}</div> : null;
}

// One slide: an uploaded image or video, or a clearly marked placeholder card.
export function Slide({ slide, playing, controls = true }) {
  if (!slide) return <div className="slide-box"><div className="ph"><span>No slides in this block yet</span></div></div>;
  if (slide.url?.startsWith("placeholder:")) {
    const [title, n] = slide.url.slice(12).split("|");
    return (
      <div className="slide-box">
        <div className="ph"><b className="tag">PLACEHOLDER SLIDE</b><b className="t">{title}</b><span>Slide {n}. Your team's uploaded slide shows here.</span></div>
      </div>
    );
  }
  if (slide.type === "video") return <VideoSlide url={slide.url} playing={playing} controls={controls} />;
  return <div className="slide-box"><img src={slide.url} alt="" /></div>;
}
function VideoSlide({ url, playing, controls }) {
  const ref = React.useRef(null);
  useEffect(() => {
    const v = ref.current;
    if (!v || playing === undefined) return;
    if (playing) v.play().catch(() => {}); else v.pause();
  }, [playing]);
  return <div className="slide-box"><video ref={ref} src={url} controls={controls} playsInline preload="metadata" /></div>;
}
export function Thumb({ slide }) {
  if (!slide) return <div className="thumb" />;
  if (slide.url?.startsWith("placeholder:")) {
    const [title] = slide.url.slice(12).split("|");
    return <div className="thumb"><div className="ph"><b className="tag">PLACEHOLDER</b><b className="t">{title}</b></div></div>;
  }
  return <div className="thumb">{slide.type === "video" ? <video src={slide.url} preload="metadata" muted /> : <img src={slide.url} alt="" loading="lazy" />}</div>;
}

// Calculator block: works only from figures and formulas the admin entered.
export function Calculator({ block, lang }) {
  const cfg = block.config || {};
  const [vals, setVals] = useState(() => Object.fromEntries((cfg.inputs || []).map((i) => [i.id, i.default ?? ""])));
  const vars = { ...Object.fromEntries((cfg.figures || []).map((f) => [f.id, f.value])), ...vals };
  const figuresMissing = (cfg.figures || []).length > 0 && (cfg.figures || []).every((f) => !Number(f.value));
  return (
    <div className="col" style={{ gap: 14 }}>
      <h2 style={{ fontSize: 22 }}>{block.name}</h2>
      {(cfg.inputs || []).map((i) => (
        i.max != null && i.min != null ? (
          <label key={i.id} className="field">
            <span className="row" style={{ justifyContent: "space-between" }}>{tr(i.label, lang)}<b>{i.unit === "₹" ? fmtInr(Number(vals[i.id])) : fmtNum(Number(vals[i.id]))}{i.unit && i.unit !== "₹" ? " " + i.unit : ""}</b></span>
            <input type="range" min={i.min} max={i.max} step={i.step || 1} value={vals[i.id] === "" ? i.min : vals[i.id]} onChange={(e) => setVals({ ...vals, [i.id]: e.target.value })} style={{ width: "100%" }} />
          </label>
        ) : (
          <label key={i.id} className="field">{tr(i.label, lang)}{i.unit ? ` (${i.unit})` : ""}
            <input inputMode="decimal" value={vals[i.id]} placeholder="0" onChange={(e) => setVals({ ...vals, [i.id]: e.target.value.replace(/[^0-9.]/g, "") })} style={{ height: 52, fontSize: 18 }} />
          </label>
        )
      ))}
      <div className="grid2">
        {(cfg.outputs || []).map((o) => (
          <div key={o.id} style={{ padding: 14, borderRadius: 12, background: "#F0FDFA" }}>
            <div className="xs" style={{ color: "#374151" }}>{tr(o.label, lang)}</div>
            <div style={{ fontSize: 22, fontWeight: 700, marginTop: 4 }}>{o.unit === "₹" ? fmtInr(evalFormula(o.formula, vars)) : fmtNum(evalFormula(o.formula, vars))}{o.unit && o.unit !== "₹" ? " " + o.unit : ""}</div>
          </div>
        ))}
      </div>
      {figuresMissing && <div className="xs" style={{ color: "#991B1B" }}>Figures are not set yet, so results show zero. Your team enters them in Admin.</div>}
      <div className="xs muted">{tr(cfg.disclaimer, lang)}</div>
    </div>
  );
}

// What a block shows: its slides, or the calculator.
export function BlockView({ block, lang, slideIdx, playing, controls }) {
  if (!block) return null;
  if (block.kind === "calculator") return <Calculator block={block} lang={lang} />;
  const slides = slidesFor(block, lang);
  return <Slide slide={slides[slideIdx] || slides[0]} playing={playing} controls={controls} />;
}

export function Confirm({ text, onYes, onNo, yes = "Yes" }) {
  return (
    <div className="overlay" style={{ alignItems: "center", justifyContent: "center" }}>
      <div className="card col" style={{ width: 420, maxWidth: "92vw" }}>
        <div>{text}</div>
        <div className="row"><button className="btn primary" onClick={onYes}>{yes}</button><button className="btn" onClick={onNo}>Cancel</button></div>
      </div>
    </div>
  );
}
