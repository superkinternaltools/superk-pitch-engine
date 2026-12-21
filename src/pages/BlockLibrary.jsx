import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { TopBar, adminLinks, Err } from "../ui.jsx";

const CALC_DEFAULT = {
  inputs: [{ id: "input1", label: { en: "Input" }, unit: "", default: 0 }],
  figures: [],
  outputs: [{ id: "result", label: { en: "Result" }, unit: "", formula: "input1" }],
  disclaimer: { en: "Estimates only." },
};

export default function BlockLibrary() {
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  useEffect(() => { api("adm.overview").then(setData).catch((e) => setErr(e.message)); }, []);
  const create = async (kind) => {
    const name = prompt(kind === "calculator" ? "Name of the calculator block" : "Name of the new block");
    if (!name) return;
    try { const r = await api("block.create", { name, kind, config: kind === "calculator" ? CALC_DEFAULT : {} }); nav("/admin/blocks/" + r.block.id); } catch (e) { setErr(e.message); }
  };
  return (
    <>
      <TopBar links={adminLinks} />
      <main className="page col" style={{ gap: 16 }}>
        <div className="row wrap"><h1>Block library</h1>
          <button className="btn right" onClick={() => create("calculator")}>+ Calculator block</button>
          <button className="btn primary" onClick={() => create("slides")}>+ Slide block</button>
        </div>
        <div className="muted small">A block is one topic with its own slides. The same block can sit in several presentations, and a change to it reaches all of them once each is published again.</div>
        <Err>{err}</Err>
        <div className="card list" style={{ padding: 0 }}>
          {data?.blocks.map((b) => (
            <Link key={b.id} to={"/admin/blocks/" + b.id} className="row" style={{ padding: "14px 18px", textDecoration: "none", color: "inherit" }}>
              <div className="grow"><b>{b.name}</b><div className="xs muted">{b.kind === "calculator" ? "Calculator" : "Slides"}</div></div>
              {b.kind === "slides" && <span className="small muted">{Object.entries(b.counts).map(([l, n]) => l.toUpperCase() + " " + n).join(" · ") || "No slides"}</span>}
              <span aria-hidden="true">›</span>
            </Link>
          ))}
        </div>
      </main>
    </>
  );
}
