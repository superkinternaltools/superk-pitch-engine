import React, { useEffect, useState, useRef } from "react";
import { Link, useParams, useNavigate } from "react-router-dom";
import { api, supabase } from "../api.js";
import { TopBar, adminLinks, Err, Thumb, useToast, Confirm } from "../ui.jsx";
import { evalFormula, fmtNum } from "../shared.js";

const LANGS = [{ id: "en", label: "English" }, { id: "te", label: "తెలుగు" }];

async function putFile(blockId, file, ext) {
  const s = await api("upload.sign", { block_id: blockId, ext });
  const { error } = await supabase.storage.from("slides").uploadToSignedUrl(s.path, s.token, file, { contentType: file.type || undefined });
  if (error) throw new Error(error.message);
  return s.publicUrl;
}
async function pdfToJpegs(file, onProgress) {
  const pdfjs = await import("pdfjs-dist");
  const worker = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
  pdfjs.GlobalWorkerOptions.workerSrc = worker;
  const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: 1600 / base.width });
    const canvas = document.createElement("canvas");
    canvas.width = viewport.width; canvas.height = viewport.height;
    await page.render({ canvasContext: canvas.getContext("2d"), viewport }).promise;
    out.push(await new Promise((r) => canvas.toBlob(r, "image/jpeg", 0.85)));
    onProgress?.(i, doc.numPages);
  }
  return out;
}

export default function BlockEditor() {
  const { id } = useParams();
  const nav = useNavigate();
  const [d, setD] = useState(null);
  const [lang, setLang] = useState("en");
  const [name, setName] = useState("");
  const [cfg, setCfg] = useState(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState("");
  const [del, setDel] = useState(false);
  const [toast, toastNode] = useToast();
  const fileRef = useRef(null);

  const load = async () => {
    try {
      const r = await api("block.get", { id });
      setD(r); setName(r.block.name); setCfg(r.block.config);
    } catch (e) { setErr(e.message); }
  };
  useEffect(() => { load(); }, [id]);
  if (!d) return <><TopBar links={adminLinks} /><main className="page"><Err>{err}</Err></main></>;

  const slides = d.slides.filter((s) => s.lang === lang);
  const saveName = async () => { try { await api("block.update", { id, name }); toast("Saved"); } catch (e) { toast(e.message, true); } };

  const upload = async (files) => {
    setErr("");
    try {
      for (const file of files) {
        const ext = (file.name.split(".").pop() || "").toLowerCase();
        if (file.type === "application/pdf" || ext === "pdf") {
          const pages = await pdfToJpegs(file, (i, n) => setBusy(`Converting ${file.name}: page ${i} of ${n}`));
          for (let i = 0; i < pages.length; i++) {
            setBusy(`Uploading page ${i + 1} of ${pages.length}`);
            const url = await putFile(id, pages[i], "jpg");
            await api("slide.add", { block_id: id, lang, type: "image", url });
          }
        } else if (file.type.startsWith("image/")) {
          setBusy("Uploading " + file.name);
          await api("slide.add", { block_id: id, lang, type: "image", url: await putFile(id, file, ext || "jpg") });
        } else if (file.type.startsWith("video/")) {
          setBusy("Uploading " + file.name);
          await api("slide.add", { block_id: id, lang, type: "video", url: await putFile(id, file, ext || "mp4") });
        } else if (/^(ppt|pptx|key)$/.test(ext)) {
          throw new Error("PowerPoint files can't be read here yet. In PowerPoint choose File, Save as, PDF, then upload the PDF.");
        } else throw new Error(file.name + ": use a PDF, an image or a video.");
      }
      await load(); toast("Slides added");
    } catch (e) { setErr(e.message); } finally { setBusy(""); if (fileRef.current) fileRef.current.value = ""; }
  };
  const move = async (i, dlt) => {
    const ids = slides.map((s) => s.id); const j = i + dlt;
    if (j < 0 || j >= ids.length) return;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    try { await api("slide.reorder", { ids }); await load(); } catch (e) { setErr(e.message); }
  };
  const remove = async (sid) => { try { await api("slide.delete", { id: sid }); await load(); } catch (e) { setErr(e.message); } };
  const saveNotes = async (sid, notes) => { try { await api("slide.update", { id: sid, notes }); toast("Notes saved"); } catch (e) { toast(e.message, true); } };
  const saveCfg = async () => { try { await api("block.update", { id, config: cfg }); toast("Saved"); } catch (e) { toast(e.message, true); } };
  const delBlock = async () => { try { await api("block.delete", { id }); nav("/admin/blocks"); } catch (e) { setErr(e.message); setDel(false); } };

  return (
    <>
      <TopBar links={adminLinks} />
      <main className="page col" style={{ gap: 16 }}>
        <div className="small"><Link to="/admin/blocks">Block library</Link> / {d.block.name}</div>
        <div className="row wrap">
          <input className="input" style={{ maxWidth: 420, fontSize: 20, fontWeight: 700, height: 48 }} value={name} onChange={(e) => setName(e.target.value)} aria-label="Block name" />
          <button className="btn" onClick={saveName}>Save name</button>
          <span className="small muted">{d.usedIn ? `Used in ${d.usedIn} presentation${d.usedIn > 1 ? "s" : ""}` : "Not used in any presentation yet"}</span>
          <button className="btn danger right" onClick={() => setDel(true)}>Delete block</button>
        </div>
        <Err>{err}</Err>

        {d.block.kind === "slides" && (
          <>
            <div className="tabs" role="tablist" style={{ margin: 0 }}>
              {LANGS.map((l) => <button key={l.id} className={lang === l.id ? "on" : ""} onClick={() => setLang(l.id)}>{l.label} ({d.slides.filter((s) => s.lang === l.id).length})</button>)}
            </div>
            {lang === "te" && <div className="small muted">Telugu slides are optional. Where this block has none, the prospect sees the English slides.</div>}
            <div className="card" style={{ border: "2px dashed var(--teal)", background: "#F0FDFA", textAlign: "center" }}>
              <input ref={fileRef} type="file" multiple accept="application/pdf,image/*,video/*,.ppt,.pptx" onChange={(e) => upload([...e.target.files])} style={{ display: "none" }} id="up" />
              <label htmlFor="up" className="btn primary" style={{ cursor: "pointer" }}>{busy || "Upload slides (PDF, images or video)"}</label>
              <div className="small muted" style={{ marginTop: 8 }}>Each PDF page becomes one slide. For PowerPoint, save as PDF first.</div>
            </div>
            <div className="card list" style={{ padding: 0 }}>
              {slides.map((s, i) => (
                <div key={s.id} className="row wrap" style={{ padding: "12px 16px", alignItems: "flex-start" }}>
                  <b style={{ width: 22 }}>{i + 1}</b>
                  <Thumb slide={s} />
                  <div className="grow col" style={{ gap: 4, minWidth: 200 }}>
                    <span className="xs muted">{s.type === "video" ? "Video" : s.url.startsWith("placeholder:") ? "Placeholder" : "Image"}. Notes only the area manager sees:</span>
                    <textarea className="input" defaultValue={s.notes || ""} onBlur={(e) => e.target.value !== (s.notes || "") && saveNotes(s.id, e.target.value)} />
                  </div>
                  <button className="icon" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
                  <button className="icon" aria-label="Move down" disabled={i === slides.length - 1} onClick={() => move(i, 1)}>↓</button>
                  <button className="icon" aria-label="Delete slide" onClick={() => remove(s.id)}>✕</button>
                </div>
              ))}
              {!slides.length && <div className="muted" style={{ padding: 18 }}>No {lang === "te" ? "Telugu" : "English"} slides yet.</div>}
            </div>
          </>
        )}

        {d.block.kind === "calculator" && cfg && <CalcEditor cfg={cfg} setCfg={setCfg} onSave={saveCfg} />}
      </main>
      {del && <Confirm text={`Delete "${d.block.name}" and its slides?`} yes="Delete" onYes={delBlock} onNo={() => setDel(false)} />}
      {toastNode}
    </>
  );
}

function CalcEditor({ cfg, setCfg, onSave }) {
  const set = (k, v) => setCfg({ ...cfg, [k]: v });
  const upd = (k, i, patch) => set(k, cfg[k].map((x, j) => (j === i ? { ...x, ...patch } : x)));
  const addRow = (k, row) => set(k, [...(cfg[k] || []), row]);
  const delRow = (k, i) => set(k, cfg[k].filter((_, j) => j !== i));
  const lbl = (x, patch) => ({ ...(x.label || {}), ...patch });
  const vars = { ...Object.fromEntries((cfg.figures || []).map((f) => [f.id, f.value])), ...Object.fromEntries((cfg.inputs || []).map((i) => [i.id, i.default])) };
  return (
    <div className="col" style={{ gap: 16 }}>
      <div className="muted small">The calculator only uses numbers and formulas you enter here. Formulas can use the ids of inputs and figures with + - * / and brackets, plus <code>min(a,b)</code>, <code>max(a,b)</code>, <code>if(a&gt;b,x,y)</code>, for example <code>max(0,daily*30*margin/100-cost)</code>. Give an input a min and max in the saved config to show it as a slider.</div>
      <Section title="Inputs the prospect fills in">
        {(cfg.inputs || []).map((x, i) => (
          <div key={i} className="row wrap">
            <Mini label="Id"><input className="input" value={x.id} onChange={(e) => upd("inputs", i, { id: e.target.value.replace(/\W/g, "") })} /></Mini>
            <Mini label="Label (English)"><input className="input" value={x.label?.en || ""} onChange={(e) => upd("inputs", i, { label: lbl(x, { en: e.target.value }) })} /></Mini>
            <Mini label="Label (Telugu)"><input className="input te" value={x.label?.te || ""} onChange={(e) => upd("inputs", i, { label: lbl(x, { te: e.target.value }) })} /></Mini>
            <Mini label="Unit"><input className="input" style={{ width: 70 }} value={x.unit || ""} onChange={(e) => upd("inputs", i, { unit: e.target.value })} /></Mini>
            <Mini label={'Under "More numbers"'}><input type="checkbox" style={{ width: 22, height: 44 }} checked={!!x.more} onChange={(e) => upd("inputs", i, { more: e.target.checked })} /></Mini>
            <button className="icon" aria-label="Remove" onClick={() => delRow("inputs", i)}>✕</button>
          </div>
        ))}
        <button className="btn sm" onClick={() => addRow("inputs", { id: "input" + ((cfg.inputs || []).length + 1), label: { en: "" }, unit: "", default: 0 })}>+ Add input</button>
      </Section>
      <Section title="Figures (numbers your team provides, hidden from the prospect)">
        {(cfg.figures || []).map((x, i) => (
          <div key={i} className="row wrap">
            <Mini label="Id"><input className="input" value={x.id} onChange={(e) => upd("figures", i, { id: e.target.value.replace(/\W/g, "") })} /></Mini>
            <Mini label="Name"><input className="input" value={x.label?.en || ""} onChange={(e) => upd("figures", i, { label: lbl(x, { en: e.target.value }) })} /></Mini>
            <Mini label="Value"><input className="input" inputMode="decimal" style={{ width: 120 }} value={x.value} onChange={(e) => upd("figures", i, { value: e.target.value === "" ? 0 : Number(e.target.value) || 0 })} /></Mini>
            <button className="icon" aria-label="Remove" onClick={() => delRow("figures", i)}>✕</button>
          </div>
        ))}
        <button className="btn sm" onClick={() => addRow("figures", { id: "figure" + ((cfg.figures || []).length + 1), label: { en: "" }, value: 0 })}>+ Add figure</button>
      </Section>
      <Section title="Results shown to the prospect (the first two stay at the top of the screen)">
        {(cfg.outputs || []).map((x, i) => (
          <div key={i} className="row wrap">
            <Mini label="Label (English)"><input className="input" value={x.label?.en || ""} onChange={(e) => upd("outputs", i, { label: lbl(x, { en: e.target.value }) })} /></Mini>
            <Mini label="Label (Telugu)"><input className="input te" value={x.label?.te || ""} onChange={(e) => upd("outputs", i, { label: lbl(x, { te: e.target.value }) })} /></Mini>
            <Mini label="Formula"><input className="input" value={x.formula} onChange={(e) => upd("outputs", i, { formula: e.target.value })} /></Mini>
            <Mini label="Unit"><input className="input" style={{ width: 70 }} value={x.unit || ""} onChange={(e) => upd("outputs", i, { unit: e.target.value })} /></Mini>
            <Mini label="Check"><b style={{ height: 44, display: "flex", alignItems: "center" }}>{fmtNum(evalFormula(x.formula, vars))}</b></Mini>
            <button className="icon" aria-label="Remove" onClick={() => delRow("outputs", i)}>✕</button>
          </div>
        ))}
        <button className="btn sm" onClick={() => addRow("outputs", { id: "result" + ((cfg.outputs || []).length + 1), label: { en: "" }, unit: "", formula: "" })}>+ Add result</button>
      </Section>
      <Section title="Note under the results">
        <input className="input" placeholder="English" value={cfg.disclaimer?.en || ""} onChange={(e) => set("disclaimer", { ...(cfg.disclaimer || {}), en: e.target.value })} />
        <input className="input te" placeholder="తెలుగు" value={cfg.disclaimer?.te || ""} onChange={(e) => set("disclaimer", { ...(cfg.disclaimer || {}), te: e.target.value })} />
      </Section>
      <div className="sticky-save"><button className="btn primary" onClick={onSave}>Save calculator</button></div>
    </div>
  );
}
const Section = ({ title, children }) => <div className="card col"><h3>{title}</h3>{children}</div>;
const Mini = ({ label, children }) => <label className="field xs" style={{ flex: "1 1 150px" }}>{label}{children}</label>;
