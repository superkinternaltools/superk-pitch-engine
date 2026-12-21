import React, { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../api.js";
import { Err, LOGO, BlockView } from "../ui.jsx";
import QuizFlow from "../quiz.jsx";
import { suggestOrder, slidesFor, objectionMatches, tr, why, scoreBlocks } from "../shared.js";

// Admin preview: runs the draft content exactly as a prospect would see it, nothing is saved.
export default function Preview() {
  const { id } = useParams();
  const [snap, setSnap] = useState(null);
  const [err, setErr] = useState("");
  const [done, setDone] = useState(null);
  const [cur, setCur] = useState(0);
  const [si, setSi] = useState(0);
  useEffect(() => { api("pres.preview", { id }).then((r) => setSnap(r.snapshot)).catch((e) => setErr(e.message)); }, [id]);
  if (!snap) return <div className="phone"><Err>{err}</Err></div>;

  const banner = <div style={{ background: "#FEF3C7", padding: "8px 14px", fontSize: 13, fontWeight: 600, display: "flex", gap: 10 }}>Preview of the draft. Nothing is saved.<Link to={"/admin/p/" + id} style={{ marginLeft: "auto" }}>Back to editor</Link></div>;
  const head = <div className="phone-head"><img src={LOGO} alt="SuperK" /></div>;

  if (!done) return (
    <div className="phone">{banner}{head}
      <QuizFlow name="[Prospect name]" questions={snap.questions} languages={snap.presentation.languages}
        onSubmit={async (answers, lang) => { setDone({ answers, lang, order: suggestOrder(snap, answers) }); }} />
    </div>
  );
  const byId = Object.fromEntries(snap.blocks.map((b) => [b.id, b]));
  const score = scoreBlocks(snap, done.answers);
  const block = byId[done.order[cur]];
  const slides = block ? slidesFor(block, done.lang) : [];
  return (
    <div className="phone">{banner}{head}
      <div className="phone-body">
        <div className="card col" style={{ gap: 8 }}>
          <h2>The quiz would set this meeting order</h2>
          {done.order.map((bid, i) => (
            <button key={bid} className="btn sm" style={{ justifyContent: "flex-start", background: i === cur ? "var(--teal-soft)" : "#fff" }} onClick={() => { setCur(i); setSi(0); }}>
              <b>{i + 1}</b> {byId[bid].name}<span className="right muted xs">{score[bid] ? score[bid] + " pts" : byId[bid].position_type === "flex" ? "0 pts" : "fixed"}</span>
            </button>
          ))}
          <div className="xs muted">Likely objections: {snap.objections.map((o) => [objectionMatches(snap, done.answers, o), tr(o.question, "en")]).filter((x) => x[0] > 0).map((x) => x[1]).join(", ") || "none from these answers"}</div>
        </div>
        <div className="small" style={{ fontWeight: 700 }}>{block?.name}{block?.kind === "slides" ? ` · slide ${Math.min(si + 1, slides.length || 1)} of ${slides.length}` : ""}</div>
        <BlockView block={block} lang={done.lang} slideIdx={si} />
        {block?.kind === "slides" && <div className="row">
          <button className="btn" disabled={si === 0} onClick={() => setSi(si - 1)}>Previous</button>
          <button className="btn primary right" disabled={si >= slides.length - 1} onClick={() => setSi(si + 1)}>Next</button>
        </div>}
        <button className="btn" onClick={() => { setDone(null); setCur(0); setSi(0); }}>Try the quiz again</button>
      </div>
    </div>
  );
}
