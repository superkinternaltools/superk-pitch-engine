import React, { useEffect, useState } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { TopBar, adminLinks, Err, useToast, Confirm } from "../ui.jsx";
import { rid, tr } from "../shared.js";

const POS = [{ id: "start", label: "Fixed at the start" }, { id: "flex", label: "Reorderable by the quiz" }, { id: "end", label: "Fixed at the end" }];

export default function PresentationEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [tab, setTab] = useState("blocks");
  const [lib, setLib] = useState([]);
  const [pres, setPres] = useState(null);
  const [items, setItems] = useState([]);
  const [qs, setQs] = useState([]);
  const [obs, setObs] = useState([]);
  const [versions, setVersions] = useState([]);
  const [err, setErr] = useState("");
  const [dirty, setDirty] = useState({});
  const [delAsk, setDelAsk] = useState(false);
  const [toast, toastNode] = useToast();

  const load = async () => {
    try {
      const [o, r] = await Promise.all([api("adm.overview"), api("pres.get", { id })]);
      setLib(o.blocks); setPres(r.presentation); setVersions(r.versions);
      setItems(r.blocks.map((b) => ({ block_id: b.block_id, position_type: b.position_type })));
      setQs(r.questions.map((q) => ({ type: q.type, max_choices: q.max_choices, text: q.text, options: q.options })));
      setObs(r.objections.map((x) => ({ question: x.question, talking_points: x.talking_points, answer_block_id: x.answer_block_id, boost: x.boost })));
      setDirty({});
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { load(); }, [id]);
  if (!pres) return <><TopBar links={adminLinks} /><main className="page"><Err>{err}</Err></main></>;

  const mark = (k) => setDirty((d) => ({ ...d, [k]: true }));
  const run = async (key, fn, msg) => {
    setErr("");
    try { await fn(); setDirty((d) => ({ ...d, [key]: false })); toast(msg); } catch (e) { setErr(e.message); toast(e.message, true); }
  };
  const anyDirty = Object.values(dirty).some(Boolean);
  const byId = Object.fromEntries(lib.map((b) => [b.id, b]));

  const publish = async () => {
    if (anyDirty) return toast("Save your changes first", true);
    try { const r = await api("pres.publish", { id }); toast("Published version " + r.version); load(); } catch (e) { setErr(e.message); toast(e.message, true); }
  };
  const del = async () => { try { await api("pres.delete", { id }); nav("/admin"); } catch (e) { setErr(e.message); setDelAsk(false); } };

  return (
    <>
      <TopBar links={adminLinks} />
      <main className="page">
        <div className="small"><Link to="/admin">Presentations</Link> / {pres.name}</div>
        <div className="row wrap" style={{ marginTop: 8 }}>
          <div className="grow"><h1>{pres.name}</h1>
            <div className="small muted">{pres.published_version ? `Live version ${pres.published_version}. ` : "Not published yet. "}{anyDirty ? "You have unsaved changes." : "Changes to blocks, quiz or objections go live when you publish."}</div></div>
          <Link className="btn" to={"/admin/preview/" + id}>Preview as prospect</Link>
          <button className="btn primary" onClick={publish}>Publish</button>
        </div>
        <Err>{err}</Err>
        <div className="tabs" role="tablist">
          {[["blocks", "Blocks"], ["quiz", "Quiz"], ["objections", "Objections"], ["settings", "Settings"]].map(([k, l]) => (
            <button key={k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>{l}{dirty[k] ? " •" : ""}</button>
          ))}
        </div>

        {tab === "blocks" && <BlocksTab {...{ items, setItems: (v) => { setItems(v); mark("blocks"); }, lib, byId }} onSave={() => run("blocks", () => api("pres.setBlocks", { id, items }), "Blocks saved")} />}
        {tab === "quiz" && <QuizTab {...{ qs, setQs: (v) => { setQs(v); mark("quiz"); }, items, byId }} onSave={() => run("quiz", () => api("quiz.save", { id, questions: qs }), "Quiz saved")} />}
        {tab === "objections" && <ObjTab {...{ obs, setObs: (v) => { setObs(v); mark("objections"); }, qs, lib }} onSave={() => run("objections", () => api("obj.save", { id, objections: obs }), "Objections saved")} />}
        {tab === "settings" && <SettingsTab pres={pres} setPres={(v) => { setPres(v); mark("settings"); }} versions={versions}
          onSave={() => run("settings", () => api("pres.update", { id, name: pres.name, description: pres.description, languages: pres.languages, branding: pres.branding }), "Settings saved")} onDelete={() => setDelAsk(true)} />}
      </main>
      {delAsk && <Confirm text={`Delete "${pres.name}"? Its quiz and objections go too. Blocks stay in the library.`} yes="Delete" onYes={del} onNo={() => setDelAsk(false)} />}
      {toastNode}
    </>
  );
}

function SaveBar({ onSave, label }) { return <div className="sticky-save"><button className="btn primary" onClick={onSave}>{label}</button></div>; }

function BlocksTab({ items, setItems, lib, byId, onSave }) {
  const used = new Set(items.map((i) => i.block_id));
  const free = lib.filter((b) => !used.has(b.id) && !b.name.startsWith("Answer:"));
  const move = (i, d) => { const a = [...items]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setItems(a); };
  return (
    <div className="col">
      <div className="muted small">Fixed blocks stay where you put them. The quiz reorders the reorderable ones. Blocks come from the <Link to="/admin/blocks">block library</Link>, where you upload their slides.</div>
      <div className="card list" style={{ padding: 0 }}>
        {items.map((it, i) => {
          const b = byId[it.block_id]; if (!b) return null;
          return (
            <div key={it.block_id} className="row wrap" style={{ padding: "10px 16px" }}>
              <b style={{ width: 22 }}>{i + 1}</b>
              <div className="grow"><Link to={"/admin/blocks/" + b.id} style={{ fontWeight: 700, color: "inherit" }}>{b.name}</Link>
                <div className="xs muted">{b.kind === "calculator" ? "Calculator" : Object.entries(b.counts).map(([l, n]) => `${l.toUpperCase()} ${n}`).join(" · ") || "No slides yet"}</div></div>
              <select className="input" style={{ width: 210 }} value={it.position_type} aria-label="Position" onChange={(e) => setItems(items.map((x, j) => (j === i ? { ...x, position_type: e.target.value } : x)))}>
                {POS.map((p) => <option key={p.id} value={p.id}>{p.label}</option>)}
              </select>
              <button className="icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="icon" aria-label="Move down" disabled={i === items.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button className="icon" aria-label="Remove from presentation" onClick={() => setItems(items.filter((_, j) => j !== i))}>✕</button>
            </div>
          );
        })}
        {!items.length && <div className="muted" style={{ padding: 18 }}>No blocks yet. Add one below.</div>}
      </div>
      {!!free.length && (
        <div className="row wrap">
          <select className="input" style={{ maxWidth: 320 }} id="addblock" defaultValue="">
            <option value="" disabled>Add a block from the library</option>
            {free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
          <button className="btn" onClick={() => { const el = document.getElementById("addblock"); if (el.value) { setItems([...items, { block_id: el.value, position_type: "flex" }]); el.value = ""; } }}>Add</button>
        </div>
      )}
      <SaveBar onSave={onSave} label="Save blocks" />
    </div>
  );
}

function QuizTab({ qs, setQs, items, byId, onSave }) {
  const blocks = items.map((i) => byId[i.block_id]).filter(Boolean);
  const upd = (i, patch) => setQs(qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  const updOpt = (i, k, patch) => upd(i, { options: qs[i].options.map((o, j) => (j === k ? { ...o, ...patch } : o)) });
  const move = (i, d) => { const a = [...qs]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j], a[i]]; setQs(a); };
  return (
    <div className="col">
      <div className="muted small">Each answer adds points to blocks. The blocks with the most points come first in the meeting. Aim for 4 to 6 questions. Telugu text is optional and falls back to English.</div>
      {qs.map((q, i) => (
        <div key={i} className="q-card col">
          <div className="row wrap">
            <b>Q{i + 1}</b>
            {q.text?.placeholder && <span className="pill red">PLACEHOLDER</span>}
            <select className="input" style={{ width: 170 }} value={q.type} onChange={(e) => upd(i, { type: e.target.value })}><option value="single">Pick one</option><option value="multi">Pick several</option></select>
            {q.type === "multi" && <label className="row small">Up to <input className="input" style={{ width: 64 }} inputMode="numeric" value={q.max_choices || ""} onChange={(e) => upd(i, { max_choices: Number(e.target.value) || null })} /></label>}
            <span className="right row">
              <button className="icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button className="icon" aria-label="Move down" disabled={i === qs.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button className="icon" aria-label="Delete question" onClick={() => setQs(qs.filter((_, j) => j !== i))}>✕</button>
            </span>
          </div>
          <div className="grid2">
            <input className="input" placeholder="Question (English)" value={q.text?.en || ""} onChange={(e) => upd(i, { text: { ...q.text, en: e.target.value, placeholder: false } })} />
            <input className="input te" placeholder="ప్రశ్న (తెలుగు, optional)" value={q.text?.te || ""} onChange={(e) => upd(i, { text: { ...q.text, te: e.target.value } })} />
          </div>
          <div style={{ overflowX: "auto" }}>
            <table className="t">
              <thead><tr><th>Option (English)</th><th>తెలుగు</th>{blocks.map((b) => <th key={b.id} style={{ maxWidth: 70 }}>{b.name}</th>)}<th></th></tr></thead>
              <tbody>
                {q.options.map((o, k) => (
                  <tr key={o.id}>
                    <td style={{ minWidth: 230 }}><input className="input" value={o.label?.en ?? (typeof o.label === "string" ? o.label : "")} onChange={(e) => updOpt(i, k, { label: { ...(typeof o.label === "object" ? o.label : { en: o.label }), en: e.target.value } })} /></td>
                    <td><input className="input te" style={{ minWidth: 120 }} value={o.label?.te || ""} onChange={(e) => updOpt(i, k, { label: { ...(typeof o.label === "object" ? o.label : { en: o.label }), te: e.target.value } })} /></td>
                    {blocks.map((b) => (
                      <td key={b.id}><input className="input pts" inputMode="numeric" aria-label={`Points for ${b.name}`} value={o.points?.[b.id] ?? ""} placeholder="0"
                        onChange={(e) => { const p = { ...(o.points || {}) }; const n = Number(e.target.value); if (n) p[b.id] = n; else delete p[b.id]; updOpt(i, k, { points: p }); }} /></td>
                    ))}
                    <td><button className="icon" aria-label="Delete option" onClick={() => upd(i, { options: q.options.filter((_, j) => j !== k) })}>✕</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div><button className="btn sm" onClick={() => upd(i, { options: [...q.options, { id: rid(), label: { en: "" }, points: {} }] })}>+ Add option</button></div>
        </div>
      ))}
      <div><button className="btn" onClick={() => setQs([...qs, { type: "single", text: { en: "" }, options: [{ id: rid(), label: { en: "" }, points: {} }, { id: rid(), label: { en: "" }, points: {} }] }])}>+ Add question</button></div>
      <SaveBar onSave={onSave} label="Save quiz" />
    </div>
  );
}

function ObjTab({ obs, setObs, qs, lib, onSave }) {
  const upd = (i, patch) => setObs(obs.map((o, j) => (j === i ? { ...o, ...patch } : o)));
  const choices = qs.flatMap((q, qi) => q.options.map((o) => ({ key: `${qi + 1}|${o.id}`, q: qi + 1, o: o.id, label: `Q${qi + 1}: ${tr(o.label, "en") || "(empty)"}` })));
  const slideBlocks = lib.filter((b) => b.kind === "slides");
  return (
    <div className="col">
      <div className="muted small">Objections the area manager can jump to in one tap. Pick the quiz answers that make an objection likely, and it moves to the top of their list. Each one points to a block with the answer slides. Quiz answers are matched by question number, so save the quiz first if you've changed it.</div>
      {obs.map((o, i) => {
        const on = new Set((o.boost || []).map((b) => `${b.q}|${b.o}`));
        return (
          <div key={i} className="q-card col">
            <div className="row"><b>Objection {i + 1}</b><button className="icon right" aria-label="Delete objection" onClick={() => setObs(obs.filter((_, j) => j !== i))}>✕</button></div>
            <div className="grid2">
              <input className="input" placeholder="What the prospect says (English)" value={o.question?.en || ""} onChange={(e) => upd(i, { question: { ...o.question, en: e.target.value } })} />
              <input className="input te" placeholder="తెలుగు (optional)" value={o.question?.te || ""} onChange={(e) => upd(i, { question: { ...o.question, te: e.target.value } })} />
            </div>
            <textarea className="input" placeholder="Talking points only the area manager sees" value={o.talking_points || ""} onChange={(e) => upd(i, { talking_points: e.target.value })} />
            <label className="field small">Answer slides
              <select value={o.answer_block_id || ""} onChange={(e) => upd(i, { answer_block_id: e.target.value || null })}>
                <option value="">No slides, talking points only</option>
                {slideBlocks.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </label>
            <details><summary className="small" style={{ cursor: "pointer", fontWeight: 600 }}>Likely when the prospect picks ({on.size} selected)</summary>
              <div className="col" style={{ gap: 4, marginTop: 8 }}>
                {choices.map((c) => (
                  <label key={c.key} className="row small"><input type="checkbox" checked={on.has(c.key)} onChange={(e) => {
                    const rest = (o.boost || []).filter((b) => `${b.q}|${b.o}` !== c.key);
                    upd(i, { boost: e.target.checked ? [...rest, { q: c.q, o: c.o }] : rest });
                  }} />{c.label}</label>
                ))}
              </div>
            </details>
          </div>
        );
      })}
      <div><button className="btn" onClick={() => setObs([...obs, { question: { en: "" }, talking_points: "", answer_block_id: null, boost: [] }])}>+ Add objection</button></div>
      <SaveBar onSave={onSave} label="Save objections" />
    </div>
  );
}

function SettingsTab({ pres, setPres, versions, onSave, onDelete }) {
  const b = pres.branding || {};
  const setB = (patch) => setPres({ ...pres, branding: { ...b, ...patch } });
  const hasLang = (l) => (pres.languages || []).includes(l);
  return (
    <div className="col">
      <label className="field">Name<input value={pres.name} onChange={(e) => setPres({ ...pres, name: e.target.value })} /></label>
      <label className="field">Description<input value={pres.description || ""} onChange={(e) => setPres({ ...pres, description: e.target.value })} /></label>
      <div className="card col">
        <h3>Languages the prospect can choose</h3>
        <div className="row">{[["en", "English"], ["te", "తెలుగు (Telugu)"]].map(([l, n]) => (
          <label key={l} className="row"><input type="checkbox" checked={hasLang(l)} onChange={(e) => setPres({ ...pres, languages: e.target.checked ? [...new Set([...(pres.languages || []), l])] : (pres.languages || []).filter((x) => x !== l) })} />{n}</label>
        ))}</div>
      </div>
      <div className="card col">
        <h3>Branding</h3>
        <div className="row wrap">
          <label className="field grow">Main colour<input type="color" value={b.primary || "#01CCA7"} onChange={(e) => setB({ primary: e.target.value })} style={{ padding: 4 }} /></label>
          <label className="field grow">Accent colour<input type="color" value={b.accent || "#ED1C24"} onChange={(e) => setB({ accent: e.target.value })} style={{ padding: 4 }} /></label>
          <label className="field grow" style={{ flexBasis: 300 }}>Logo address<input value={b.logo || ""} onChange={(e) => setB({ logo: e.target.value })} /></label>
        </div>
        <div className="small muted">The app's screens use SuperK's own look. These values are saved with the presentation for other brands later.</div>
      </div>
      <div className="card"><h3>Published versions</h3>
        <div className="small muted" style={{ marginTop: 6 }}>{versions.length ? versions.map((v) => `v${v.version} on ${new Date(v.published_at).toLocaleDateString("en-IN")}`).join(" · ") : "None yet"}</div></div>
      <div className="sticky-save"><button className="btn primary" onClick={onSave}>Save settings</button><button className="btn danger right" onClick={onDelete}>Delete presentation</button></div>
    </div>
  );
}
