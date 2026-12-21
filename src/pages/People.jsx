import React, { useEffect, useState } from "react";
import { api } from "../api.js";
import { TopBar, adminLinks, Err, useToast } from "../ui.jsx";

export default function People() {
  const [users, setUsers] = useState([]);
  const [f, setF] = useState({ name: "", phone: "", pin: "", role: "asm", area: "" });
  const [err, setErr] = useState("");
  const [toast, toastNode] = useToast();
  const load = () => api("adm.overview").then((r) => setUsers(r.users)).catch((e) => setErr(e.message));
  useEffect(() => { load(); }, []);
  const add = async (e) => {
    e.preventDefault(); setErr("");
    try { await api("user.create", f); setF({ name: "", phone: "", pin: "", role: "asm", area: "" }); toast("Account created"); load(); } catch (x) { setErr(x.message); }
  };
  const resetPin = async (u) => {
    const pin = prompt(`New PIN for ${u.name} (4 to 8 digits)`);
    if (!pin) return;
    try { await api("user.update", { id: u.id, pin }); toast("PIN changed"); } catch (x) { toast(x.message, true); }
  };
  const toggle = async (u) => { try { await api("user.update", { id: u.id, active: !u.active }); load(); } catch (x) { toast(x.message, true); } };
  return (
    <>
      <TopBar links={adminLinks} />
      <main className="page col" style={{ gap: 16 }}>
        <h1>People</h1>
        <form className="card col" onSubmit={add}>
          <h2>Add an area manager or admin</h2>
          <div className="row wrap">
            <label className="field grow">Name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
            <label className="field grow">Phone<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
            <label className="field grow">PIN (4 to 8 digits)<input inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} /></label>
          </div>
          <div className="row wrap">
            <label className="field grow">Area<input value={f.area} onChange={(e) => setF({ ...f, area: e.target.value })} /></label>
            <label className="field grow">Role<select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}><option value="asm">Area manager</option><option value="admin">Admin</option></select></label>
            <button className="btn primary" style={{ alignSelf: "flex-end" }}>Create account</button>
          </div>
          <Err>{err}</Err>
        </form>
        <div className="card list" style={{ padding: 0 }}>
          {users.map((u) => (
            <div key={u.id} className="row wrap" style={{ padding: "12px 18px" }}>
              <div className="grow"><b>{u.name}</b> <span className={"pill " + (u.role === "admin" ? "teal" : "")}>{u.role === "admin" ? "Admin" : "Area manager"}</span>{!u.active && <span className="pill red" style={{ marginLeft: 6 }}>Disabled</span>}
                <div className="small muted">{u.phone}{u.area ? " · " + u.area : ""}</div></div>
              <button className="btn sm" onClick={() => resetPin(u)}>Change PIN</button>
              <button className="btn sm" onClick={() => toggle(u)}>{u.active ? "Disable" : "Enable"}</button>
            </div>
          ))}
        </div>
      </main>
      {toastNode}
    </>
  );
}
