import React, { useEffect, useState } from "react";
import { Routes, Route, Navigate, useNavigate } from "react-router-dom";
import { api, getUser, getToken, setSession } from "./api.js";
import { LOGO, Err } from "./ui.jsx";
import AdminHome from "./pages/AdminHome.jsx";
import PresentationEditor from "./pages/PresentationEditor.jsx";
import BlockLibrary from "./pages/BlockLibrary.jsx";
import BlockEditor from "./pages/BlockEditor.jsx";
import People from "./pages/People.jsx";
import Preview from "./pages/Preview.jsx";
import AsmHome from "./pages/AsmHome.jsx";
import AsmSession from "./pages/AsmSession.jsx";
import Prospect from "./pages/Prospect.jsx";

function Home() {
  const u = getUser();
  if (!getToken() || !u) return <Navigate to="/login" replace />;
  return <Navigate to={u.role === "admin" ? "/admin" : "/asm"} replace />;
}
function Guard({ admin, children }) {
  const u = getUser();
  if (!getToken() || !u) return <Navigate to="/login" replace />;
  if (admin && u.role !== "admin") return <Navigate to="/asm" replace />;
  return children;
}

function Login() {
  const nav = useNavigate();
  const [setup, setSetup] = useState(null);
  const [f, setF] = useState({ name: "", phone: "", pin: "" });
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api("setupStatus").then((r) => setSetup(r.needsSetup)).catch((e) => setErr(e.message)); }, []);
  const go = async (e) => {
    e.preventDefault(); setErr(""); setBusy(true);
    try {
      const r = await api(setup ? "setup" : "login", f);
      setSession(r.token, r.user);
      nav(r.user.role === "admin" ? "/admin" : "/asm");
    } catch (x) { setErr(x.message); } finally { setBusy(false); }
  };
  return (
    <div className="login">
      <form className="card" onSubmit={go}>
        <img src={LOGO} alt="SuperK" style={{ height: 40, alignSelf: "flex-start" }} />
        <h1>{setup ? "Set up the pitch engine" : "Log in"}</h1>
        {setup && <div className="ok small">First time here. Create the first admin account. You can add the area managers afterwards.</div>}
        {setup && <label className="field">Your name<input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} autoComplete="name" /></label>}
        <label className="field">Phone number<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} autoComplete="username" /></label>
        <label className="field">PIN (4 to 8 digits)<input type="password" inputMode="numeric" value={f.pin} onChange={(e) => setF({ ...f, pin: e.target.value })} autoComplete={setup ? "new-password" : "current-password"} /></label>
        <Err>{err}</Err>
        <button className="btn primary lg" disabled={busy || setup === null}>{busy ? "Please wait" : setup ? "Create admin account" : "Log in"}</button>
      </form>
    </div>
  );
}

export default function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/login" element={<Login />} />
      <Route path="/p/:code" element={<Prospect />} />
      <Route path="/admin" element={<Guard admin><AdminHome /></Guard>} />
      <Route path="/admin/p/:id" element={<Guard admin><PresentationEditor /></Guard>} />
      <Route path="/admin/preview/:id" element={<Guard admin><Preview /></Guard>} />
      <Route path="/admin/blocks" element={<Guard admin><BlockLibrary /></Guard>} />
      <Route path="/admin/blocks/:id" element={<Guard admin><BlockEditor /></Guard>} />
      <Route path="/admin/asms" element={<Guard admin><People /></Guard>} />
      <Route path="/asm" element={<Guard><AsmHome /></Guard>} />
      <Route path="/asm/s/:code" element={<Guard><AsmSession /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
