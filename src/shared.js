// Pure helpers shared by every screen. Nothing here knows about a specific presentation.

export const tr = (obj, lang) => (obj && typeof obj === "object" ? obj[lang] || obj.en || "" : obj || "");

export const slidesFor = (block, lang) => {
  const s = block?.slides || {};
  return (s[lang] && s[lang].length ? s[lang] : s.en) || [];
};

const asArr = (a) => (a == null ? [] : Array.isArray(a) ? a : [a]);

// Adds up the points of the picked options, sorts reorderable blocks, keeps fixed ones in place.
export function scoreBlocks(snap, answers) {
  const score = {};
  for (const q of snap.questions) {
    const picked = asArr(answers?.[q.id]);
    for (const o of q.options) {
      if (!picked.includes(o.id)) continue;
      for (const [bid, pts] of Object.entries(o.points || {})) score[bid] = (score[bid] || 0) + Number(pts);
    }
  }
  return score;
}
export function suggestOrder(snap, answers) {
  const score = scoreBlocks(snap, answers);
  const idx = new Map(snap.blocks.map((b, i) => [b.id, i]));
  const by = (t) => snap.blocks.filter((b) => b.position_type === t);
  const flex = by("flex").sort((a, b) => (score[b.id] || 0) - (score[a.id] || 0) || idx.get(a.id) - idx.get(b.id));
  return [...by("start"), ...flex, ...by("end")].map((b) => b.id);
}
// Which objections the answers point to (boost entries use the question's number in the quiz).
export function objectionMatches(snap, answers, o) {
  let n = 0;
  for (const b of o.boost || []) {
    const q = snap.questions[b.q - 1];
    if (q && asArr(answers?.[q.id]).includes(b.o)) n++;
  }
  return n;
}
export function why(snap, answers, blockId, lang) {
  const parts = [];
  for (const q of snap.questions) {
    const picked = asArr(answers?.[q.id]);
    for (const o of q.options) if (picked.includes(o.id) && Number(o.points?.[blockId] || 0) > 0) parts.push(tr(o.label, lang));
  }
  return parts;
}

// Safe formula evaluation: numbers, names, + - * / and brackets only.
export function evalFormula(src, vars) {
  // Safe evaluator: numbers, ids, + - * / ( ), comparisons (< > <= >= ==) and min(), max(), if(cond,a,b).
  const text = String(src);
  const t = text.match(/\s*([A-Za-z_][A-Za-z0-9_]*|\d+\.?\d*|\.\d+|<=|>=|==|[-+*/()<>,])/g);
  if (!t || t.join("").replace(/\s/g, "") !== text.replace(/\s/g, "")) return NaN;
  const tok = t.map((x) => x.trim());
  let i = 0;
  const cmp = () => { let v = expr(); const o = tok[i]; if (["<", ">", "<=", ">=", "=="].includes(o)) { i++; const r = expr(); return (o === "<" ? v < r : o === ">" ? v > r : o === "<=" ? v <= r : o === ">=" ? v >= r : v === r) ? 1 : 0; } return v; };
  const expr = () => { let v = term(); while (tok[i] === "+" || tok[i] === "-") { const op = tok[i++]; const r = term(); v = op === "+" ? v + r : v - r; } return v; };
  const term = () => { let v = unary(); while (tok[i] === "*" || tok[i] === "/") { const op = tok[i++]; const r = unary(); v = op === "*" ? v * r : v / r; } return v; };
  const unary = () => { if (tok[i] === "-") { i++; return -unary(); } if (tok[i] === "+") { i++; return unary(); } return atom(); };
  const args = () => { const a = []; i++; /* ( */ if (tok[i] === ")") { i++; return a; } for (;;) { a.push(cmp()); if (tok[i] === ",") { i++; continue; } if (tok[i] === ")") { i++; return a; } throw new Error("bad"); } };
  const atom = () => {
    const x = tok[i++];
    if (x === "(") { const v = cmp(); if (tok[i++] !== ")") throw new Error("bad"); return v; }
    if (/^[0-9.]/.test(x)) return parseFloat(x);
    if (x === "min" || x === "max" || x === "if") {
      if (tok[i] !== "(") return NaN;
      const a = args();
      if (x === "if") return a.length === 3 ? (a[0] ? a[1] : a[2]) : NaN;
      return a.length ? Math[x](...a) : NaN;
    }
    if (x && x in vars) return Number(vars[x]) || 0;
    return NaN;
  };
  try { const v = cmp(); return i === tok.length ? v : NaN; } catch { return NaN; }
}
export const fmtInr = (n) => {
  if (!Number.isFinite(n)) return "–";
  const s = n < 0 ? "-" : "", a = Math.abs(Math.round(n));
  if (a >= 1e7) return s + "₹" + (a / 1e7).toFixed(2) + " Cr";
  if (a >= 1e5) return s + "₹" + (a / 1e5).toFixed(2) + " L";
  return s + "₹" + a.toLocaleString("en-IN");
};
export const fmtNum = (n) => (Number.isFinite(n) ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 1 }).format(n) : "–");
export const fmtMins = (s) => (s >= 60 ? Math.round(s / 60) + " min" : s + " s");
export const rid = () => "o" + Math.random().toString(36).slice(2, 8);
// WhatsApp links need the country code; a plain 10-digit number is Indian.
export const waNumber = (p) => { const d = String(p || "").replace(/[^0-9]/g, "").replace(/^0+/, ""); return d.length === 10 ? "91" + d : d; };
