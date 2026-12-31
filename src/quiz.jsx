import React, { useState } from "react";
import { tr } from "./shared.js";
import { Err } from "./ui.jsx";

const T = {
  en: { welcome: "Welcome", choose: "Choose your language. A few quick questions will help us talk about what matters most to you.", q: "Question", of: "of", next: "Next", pickUp: "Pick up to", consentTitle: "One last thing", consentText: "I agree that SuperK can save my name, phone number, quiz answers and notes from this meeting, to discuss a SuperK franchise with me and follow up. I can ask SuperK to delete this at any time by contacting the SuperK Team.", start: "Start", intro: "A few quick questions will help us talk about what matters most to you.", go: "Continue", placeholder: "PLACEHOLDER QUESTION", back: "Back" },
  te: { welcome: "స్వాగతం", choose: "మీ భాషను ఎంచుకోండి. కొన్ని ప్రశ్నలు మీకు ఏది ముఖ్యమో మాట్లాడటానికి సహాయపడతాయి.", q: "ప్రశ్న", of: "/", next: "తదుపరి", pickUp: "గరిష్టంగా ఎంచుకోండి", consentTitle: "చివరిగా ఒక విషయం", /* consentText: needs an approved Telugu version; English shows until then */ go: "కొనసాగించు", placeholder: "PLACEHOLDER QUESTION", back: "వెనుకకు" },
};
export const t = (lang, k) => (T[lang] || T.en)[k] ?? T.en[k];

// Language, quiz questions, consent. Reports progress and the final answers.
export default function QuizFlow({ name, questions, languages, onProgress, onSubmit, assisted }) {
  const [step, setStep] = useState("lang");
  const [lang, setLang] = useState("en");
  const [i, setI] = useState(0);
  const [answers, setAnswers] = useState({});
  const [ok, setOk] = useState(false);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const cls = lang === "te" ? "te" : "";
  const q = questions[i];

  const pickLang = (l) => { setLang(l); if (!questions.length) return setStep("consent"); setStep("q"); onProgress?.(0, questions.length); };
  const choose = (o) => {
    const cur = answers[q.id];
    if (q.type === "multi") {
      const arr = Array.isArray(cur) ? cur : [];
      const max = q.max_choices || 99;
      const next = arr.includes(o.id) ? arr.filter((x) => x !== o.id) : arr.length >= max ? arr : [...arr, o.id];
      setAnswers({ ...answers, [q.id]: next });
    } else {
      setAnswers({ ...answers, [q.id]: o.id });
      setTimeout(() => advance(), 180);
    }
  };
  const advance = () => setI((n) => {
    if (n + 1 < questions.length) { onProgress?.(n + 1, questions.length); return n + 1; }
    setStep("consent"); return n;
  });
  const answered = q && (Array.isArray(answers[q?.id]) ? answers[q.id].length > 0 : !!answers[q?.id]);
  const submit = async () => {
    if (!ok) return;
    setBusy(true); setErr("");
    try { await onSubmit(answers, lang, true); } catch (e) { setErr(e.message); } finally { setBusy(false); }
  };

  const langs = languages?.length ? languages : ["en"];
  if (step === "lang" && langs.length === 1) return (
    <div className="phone-body" style={{ paddingTop: 36 }}>
      <h1 style={{ fontSize: 26, lineHeight: 1.25 }}>{assisted ? `Quiz with ${name}` : `${t(langs[0], "welcome")}, ${name}`}</h1>
      <p className="muted" style={{ margin: "0 0 12px", fontSize: 16, lineHeight: 1.5 }}>{assisted ? "Read each question aloud and tap the answer they give." : t(langs[0], "intro")}</p>
      <button className="btn primary lg" onClick={() => pickLang(langs[0])}>{t(langs[0], "start")}</button>
    </div>
  );
  if (step === "lang") return (
    <div className="phone-body" style={{ paddingTop: 36 }}>
      <h1 style={{ fontSize: 26, lineHeight: 1.25 }}>{t("en", "welcome")}, {name}</h1>
      <p className="muted" style={{ margin: "0 0 12px", fontSize: 16, lineHeight: 1.5 }}>{t("en", "choose")}</p>
      {(languages || ["en"]).includes("en") && <button className="opt" style={{ justifyContent: "center", fontSize: 18, height: 64 }} onClick={() => pickLang("en")}>English</button>}
      {(languages || []).includes("te") && <button className="opt te" style={{ justifyContent: "center", fontSize: 20, height: 64 }} onClick={() => pickLang("te")}>తెలుగు</button>}
    </div>
  );
  if (step === "q") return (
    <div className={"phone-body " + cls}>
      <div className="small muted" style={{ fontWeight: 600 }}>{t(lang, "q")} {i + 1} {t(lang, "of")} {questions.length}</div>
      <div className="progress"><i style={{ width: ((i + 1) / questions.length) * 100 + "%" }} /></div>
      <h1 style={{ fontSize: 24, lineHeight: 1.3, marginTop: 10 }}>{tr(q.text, lang)}</h1>
      {q.text?.placeholder && <div className="xs" style={{ color: "var(--red)", fontWeight: 700, letterSpacing: ".04em" }}>{t(lang, "placeholder")}</div>}
      {q.type === "multi" && q.max_choices ? <div className="small muted">{t(lang, "pickUp")} {q.max_choices}</div> : null}
      <div className="col" style={{ gap: 10 }}>
        {q.options.map((o) => {
          const cur = answers[q.id]; const on = Array.isArray(cur) ? cur.includes(o.id) : cur === o.id;
          return <button key={o.id} className={"opt " + (on ? "on" : "")} aria-pressed={on} onClick={() => choose(o)}><span className={"box " + (q.type === "multi" ? "" : "round")}>{on && q.type === "multi" ? "✓" : ""}</span>{tr(o.label, lang)}</button>;
        })}
      </div>
      <div className="row" style={{ marginTop: "auto" }}>
        {i > 0 && <button className="btn" onClick={() => setI(i - 1)}>{t(lang, "back")}</button>}
        {q.type === "multi" && <button className="btn primary right" disabled={!answered} onClick={advance}>{t(lang, "next")}</button>}
      </div>
    </div>
  );
  return (
    <div className={"phone-body " + cls}>
      <h1 style={{ fontSize: 24 }}>{t(lang, "consentTitle")}</h1>
      {assisted && <p className="muted" style={{ margin: 0 }}>Read this to {name}. Tick it only if they agree. If they don't, close this and start without the quiz.</p>}
      <button className="opt" style={{ alignItems: "flex-start", fontSize: 15, fontWeight: 500, lineHeight: 1.5, borderColor: ok ? "var(--teal)" : "var(--line)" }} aria-pressed={ok} onClick={() => setOk(!ok)}>
        <span className="box" style={{ background: ok ? "var(--teal)" : "#fff" }}>{ok ? "✓" : ""}</span>
        <span>{t(lang, "consentText")}</span>
      </button>
      <Err>{err}</Err>
      <button className="btn primary lg" style={{ marginTop: "auto", opacity: ok ? 1 : 0.5 }} disabled={!ok || busy} onClick={submit}>{t(lang, "go")}</button>
    </div>
  );
}
