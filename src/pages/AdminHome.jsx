import React, { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api.js";
import { TopBar, adminLinks, Err } from "../ui.jsx";

export default function AdminHome() {
  const nav = useNavigate();
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const load = () => api("adm.overview").then(setData).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const create = async () => {
    const name = prompt("Name of the new presentation");
    if (!name) return;
    try { const r = await api("pres.create", { name }); nav("/admin/p/" + r.presentation.id); } catch (e) { setErr(e.message); }
  };
  return (
    <>
      <TopBar links={adminLinks} />
      <main className="page col" style={{ gap: 18 }}>
        <div className="row"><h1>Presentations</h1><button className="btn primary right" onClick={create}>+ New presentation</button></div>
        <Err>{err}</Err>
        <div className="grid2">
          {data?.presentations.map((p) => (
            <Link key={p.id} to={"/admin/p/" + p.id} className="card col" style={{ textDecoration: "none", color: "inherit", gap: 6 }}>
              <h2>{p.name}</h2>
              <div className="small muted">{p.description || "No description"}</div>
              <div className="row small" style={{ marginTop: 6 }}>
                <span className={"pill " + (p.published_version ? "teal" : "")}>{p.published_version ? "Published v" + p.published_version : "Not published"}</span>
                <span className="muted">{(p.languages || []).join(" · ").toUpperCase()}</span>
              </div>
            </Link>
          ))}
        </div>
        {data && !data.presentations.length && <div className="card muted">No presentations yet. Create one to start.</div>}
        <div className="card small muted">
          How it works: upload slides into blocks in the <Link to="/admin/blocks">block library</Link>, put blocks into a presentation, write the quiz that scores them, preview as a prospect, then publish. Area managers can only start meetings from published versions.
        </div>
      </main>
    </>
  );
}
