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

const fmtUnit = (n, unit) => {
  if (n < 0) return "−" + fmtUnit(-n, unit);
  if (unit === "₹") return fmtInr(n);
  if (unit === "L") return "₹" + fmtNum(n) + " L";
  return fmtNum(n) + (unit === "%" ? "%" : unit ? " " + unit : "");
};

// One calculator number: drag the slider for big moves, tap − or + for exact ones.
function NumberInput({ i, value, lang, onChange }) {
  const label = tr(i.label, lang), n = Number(value) || 0;
  if (i.max == null || i.min == null) return (
    <label className="field">{label}{i.unit ? ` (${i.unit})` : ""}
      <input inputMode="decimal" value={value} placeholder="0" onChange={(e) => onChange(e.target.value.replace(/[^0-9.]/g, ""))} style={{ height: 52, fontSize: 18 }} />
    </label>
  );
  const step = Number(i.step) || 1;
  const to = (x) => onChange(Number(Math.min(i.max, Math.max(i.min, x)).toFixed(4)));
  return (
    <div className="calc-input">
      <div className="calc-label"><span>{label}</span><b>{fmtUnit(n, i.unit)}</b></div>
      <div className="calc-slide">
        <button type="button" aria-label={`Less: ${label}`} disabled={n <= i.min} onClick={() => to(n - step)}>−</button>
        <input type="range" aria-label={label} aria-valuetext={fmtUnit(n, i.unit)} min={i.min} max={i.max} step={step} value={n} onChange={(e) => to(Number(e.target.value))} style={{ "--p": ((n - i.min) / (i.max - i.min || 1)) * 100 + "%" }} />
        <button type="button" aria-label={`More: ${label}`} disabled={n >= i.max} onClick={() => to(n + step)}>+</button>
      </div>
    </div>
  );
}

// Calculator block: works only from figures and formulas the admin entered.
// calc = the meeting's shared values {inputs, figures}; onInputs(patch) changes them. Without onInputs it keeps its own copy, starting from initial.
// The first two results stay in view while the numbers change. Inputs marked "more" are tucked away on small screens.
// onFigure lets the ASM change the store figures for this meeting; the prospect never sees that panel.
export function Calculator({ block, lang, calc, onInputs, onFigure, onResetAll, initial, hint }) {
  const cfg = block.config || {};
  const [own, setOwn] = useState(initial || {});
  const [open, setOpen] = useState(false);
  const cur = (onInputs ? calc : own) || {};
  const change = (patch) => (onInputs ? onInputs(patch) : setOwn((o) => ({ ...o, inputs: { ...(o.inputs || {}), ...patch } })));
  const all = cfg.inputs || [], figures = cfg.figures || [], outputs = cfg.outputs || [];
  const inV = (i) => cur.inputs?.[i.id] ?? i.default ?? "";
  const fgV = (f) => cur.figures?.[f.id] ?? f.value;
  const vars = { ...Object.fromEntries(figures.map((f) => [f.id, fgV(f)])), ...Object.fromEntries(all.map((i) => [i.id, inV(i)])) };
  const result = (o) => fmtUnit(evalFormula(o.formula, vars), o.unit);
  const figuresMissing = figures.length > 0 && figures.every((f) => !Number(fgV(f)));
  const changed = all.some((i) => String(inV(i)) !== String(i.default ?? ""));
  const more = all.filter((i) => i.more), main = all.filter((i) => !i.more);
  const field = (i) => <NumberInput key={i.id} i={i} lang={lang} value={inV(i)} onChange={(x) => change({ [i.id]: x })} />;
  return (
    <div className="calc-wrap"><div className="calc">
      <div className="calc-side">
      <div className="calc-top" aria-live="polite">
        {outputs.slice(0, 2).map((o) => <div key={o.id}><span>{tr(o.label, lang)}</span><b>{result(o)}</b></div>)}
      </div>
      <div className="calc-rest">
        {outputs.slice(2).map((o) => <div key={o.id} className="calc-line"><span>{tr(o.label, lang)}</span><b>{result(o)}</b></div>)}
        {figuresMissing && <div className="xs" style={{ color: "#991B1B" }}>Figures are not set yet, so results show zero. Your team enters them in Admin.</div>}
        <div className="xs muted" style={{ paddingTop: 10 }}>{tr(cfg.disclaimer, lang)}</div>
      </div>
      </div>
      <div className="calc-inputs">
        {hint && <div className="small muted">{hint}</div>}
        {main.map(field)}
        {more.length > 0 && <button type="button" className="btn calc-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Show fewer numbers" : `More numbers (${more.length})`}</button>}
        {more.length > 0 && <div className={"calc-more" + (open ? " open" : "")}>{more.map(field)}</div>}
        {changed && <button type="button" className="btn sm" style={{ alignSelf: "flex-start" }} onClick={() => change(Object.fromEntries(all.map((i) => [i.id, i.default ?? ""])))}>Start again</button>}
      </div>
    </div>
      {onFigure && figures.length > 0 && (
        <details className="card" style={{ marginTop: 14 }}>
          <summary style={{ cursor: "pointer", fontWeight: 700 }}>Store figures for this meeting (only you see this)</summary>
          <div className="xs muted" style={{ margin: "8px 0" }}>Start from the admin defaults. Changes apply to this meeting only and update the prospect's results.</div>
          <div className="grid2">
            {figures.map((f) => (
              <label key={f.id} className="field xs">{tr(f.label, lang)}
                <input inputMode="decimal" value={fgV(f)} onChange={(e) => onFigure(f.id, e.target.value.replace(/[^0-9.]/g, ""))} />
              </label>
            ))}
          </div>
          <button className="btn sm" style={{ marginTop: 10 }} onClick={onResetAll}>Reset everything to admin defaults</button>
        </details>
      )}
    </div>
  );
}

// What a block shows: its slides, or the calculator.
export function BlockView({ block, lang, slideIdx, playing, controls, calcProps }) {
  if (!block) return null;
  if (block.kind === "calculator") return <Calculator block={block} lang={lang} {...(calcProps || {})} />;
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
