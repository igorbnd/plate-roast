import { useEffect, useRef, useState } from "react";
import { createClient } from "@supabase/supabase-js";
import confetti from "canvas-confetti";
import { QRCodeSVG } from "qrcode.react";
import { renderCard } from "./card";
import Battle from "./Battle";
import "./App.css";

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string;
const supabase = createClient(SUPABASE_URL, import.meta.env.VITE_SUPABASE_KEY as string);

type Point = { date: string; miles: number; flag: null | "typo" | "rollback" };
type Check = {
  reg: string; masked_reg: string; make: string; model: string; colour: string; fuel: string;
  year: number | null; mileage: number | null; tests: number; fails: number; heap_score: number;
  ulez: string; spice: string; image_url: string | null; nickname: string | null;
  roast: { headline: string; lines: string[]; verdict: string; buyer_verdict: string; buyer_reason: string; haggle_script: string };
  analysis: {
    mileage: Point[]; worst: { date: string; text: string; dangerous: boolean }[];
    repeats: { text: string; times: number }[]; typos: number[]; rollbacks: number; majors: number; dangerous: number;
  };
};
type Row = Pick<Check, "reg" | "masked_reg" | "make" | "model" | "colour" | "year" | "heap_score" | "image_url" | "nickname">;

const DEMO = ["CW05HBB", "BF11VXH", "WG16ZYS"];
const SPICES = [
  { id: "mild", label: "🌶 Mild" },
  { id: "spicy", label: "🌶🌶 Spicy" },
  { id: "nuclear", label: "☢️ Nuclear" },
];
const LOADING = ["Consulting the MOT gods…", "Counting the rust…", "Checking the odometer for lies…", "Sharpening the jokes…", "Asking the tyres how they feel…"];

function clientId() {
  try {
    let id = localStorage.getItem("pr-client");
    if (!id) { id = crypto.randomUUID(); localStorage.setItem("pr-client", id); }
    return id;
  } catch { return "no-storage"; }
}

const emoji = (s: number) => (s >= 80 ? "💀" : s >= 60 ? "🗑️" : s >= 40 ? "😬" : s >= 20 ? "🙂" : "✨");
const label = (s: number) => (s >= 80 ? "Absolute heap" : s >= 60 ? "Certified banger" : s >= 40 ? "Tired but trying" : s >= 20 ? "Respectable" : "Suspiciously clean");
const title = (s: string) => s?.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function App() {
  const [reg, setReg] = useState(() => new URLSearchParams(location.search).get("reg") ?? "");
  const [spice, setSpice] = useState("spicy");
  const [loading, setLoading] = useState(false);
  const [msg, setMsg] = useState(0);
  const [error, setError] = useState("");
  const [result, setResult] = useState<Check | null>(null);
  const [board, setBoard] = useState<Row[]>([]);
  const [banner, setBanner] = useState("");
  const [count, setCount] = useState(0);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState(() => { try { return localStorage.getItem("pr-name") ?? ""; } catch { return ""; } });
  const topRef = useRef<string | null>(null);
  const resultRef = useRef<HTMLDivElement>(null);

  // Hall of Shame + live updates
  useEffect(() => {
    const load = async () => {
      const { data } = await supabase.from("checks")
        .select("reg,masked_reg,make,model,colour,year,heap_score,image_url,nickname")
        .order("heap_score", { ascending: false }).limit(10);
      if (!data) return;
      const newTop = data[0]?.reg ?? null;
      if (topRef.current && newTop && newTop !== topRef.current) {
        setBanner(`🚨 NEW WORST CAR: ${title(data[0].make)} ${title(data[0].model)} — ${data[0].heap_score}/100`);
        confetti({ particleCount: 160, spread: 90, origin: { y: 0.3 } });
        setTimeout(() => setBanner(""), 5000);
      }
      topRef.current = newTop;
      setBoard(data);
      const { count: c } = await supabase.from("checks").select("reg", { count: "exact", head: true });
      setCount(c ?? 0);
    };
    load();
    const ch = supabase.channel("checks")
      .on("postgres_changes", { event: "*", schema: "public", table: "checks" }, (p) => {
        load();
        const row = p.new as Check;
        setResult((r) => (r && row?.reg === r.reg ? { ...r, image_url: row.image_url ?? r.image_url, nickname: row.nickname ?? r.nickname } : r));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []);

  useEffect(() => {
    if (!loading) return;
    const t = setInterval(() => setMsg((m) => (m + 1) % LOADING.length), 1600);
    return () => clearInterval(t);
  }, [loading]);

  useEffect(() => { if (reg && new URLSearchParams(location.search).get("reg")) roast(reg); }, []); // eslint-disable-line

  async function roast(plate = reg, s = spice) {
    const clean = plate.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!clean) return;
    setReg(clean); setLoading(true); setError(""); setResult(null);
    try {
      const res = await fetch(`${SUPABASE_URL}/functions/v1/roast`, {
        method: "POST", headers: { "content-type": "application/json", "x-client-id": clientId() },
        body: JSON.stringify({ reg: clean, spice: s, nickname: name.trim() || undefined }),
      });
      const data = await res.json();
      if (!res.ok || data.error) throw new Error(data.error ?? "Something went wrong");
      setResult(data);
      history.replaceState(null, "", `?reg=${clean}`);
      setTimeout(() => resultRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }

  async function ensureRoasted(plate: string) {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/roast`, {
      method: "POST", headers: { "content-type": "application/json", "x-client-id": clientId() },
      body: JSON.stringify({ reg: plate, spice, nickname: name.trim() || undefined }),
    });
    return res.ok;
  }

  async function saveCard() {
    if (!result) return;
    setSaving(true);
    try {
      const blob = await renderCard(result);
      const file = new File([blob], `plate-roast-${result.reg}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: "Plate Roast" }).catch(() => {});
      } else {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = file.name; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      }
    } finally {
      setSaving(false);
    }
  }

  async function share() {
    const url = `${location.origin}/?reg=${result?.reg}`;
    const text = `My ${title(result!.make)} scored ${result!.heap_score}/100 on Plate Roast ${emoji(result!.heap_score)}`;
    if (navigator.share) await navigator.share({ title: "Plate Roast", text, url }).catch(() => {});
    else { await navigator.clipboard.writeText(`${text} ${url}`); setBanner("Link copied 📋"); setTimeout(() => setBanner(""), 2000); }
  }

  return (
    <main>
      {banner && <div className="banner">{banner}</div>}
      <header>
        <h1>Plate Roast <span>🔥</span></h1>
        <p>Type a UK number plate. We read its real MOT history and roast it.</p>
        {count > 0 && <div className="count">🔥 <b>{count}</b> cars roasted tonight</div>}
      </header>
      <aside className="qr">
        <QRCodeSVG value="https://plate-roast-kappa.vercel.app" size={150} marginSize={2} />
        <span>Scan to roast<br />your car</span>
      </aside>

      <form className="search" onSubmit={(e) => { e.preventDefault(); roast(); }}>
        <div className="plate">
          <span className="gb">UK</span>
          <input value={reg} onChange={(e) => setReg(e.target.value.toUpperCase())} placeholder="AB12 CDE" maxLength={9} autoCapitalize="characters" aria-label="Number plate" />
        </div>
        <input className="name" value={name} maxLength={20} placeholder="Your name or nickname (optional)" aria-label="Your nickname"
          onChange={(e) => { setName(e.target.value); try { localStorage.setItem("pr-name", e.target.value); } catch { /* ignore */ } }} />
        <div className="spice" role="radiogroup" aria-label="Roast strength">
          {SPICES.map((s) => (
            <button type="button" key={s.id} className={spice === s.id ? "on" : ""} aria-pressed={spice === s.id}
              onClick={() => { setSpice(s.id); if (result) roast(result.reg, s.id); }}>{s.label}</button>
          ))}
        </div>
        <button className="go" disabled={loading || !reg}>{loading ? LOADING[msg] : "Roast my car 🔥"}</button>
        <div className="demo">Try: {DEMO.map((d) => <button type="button" key={d} onClick={() => roast(d)}>{d}</button>)}</div>
      </form>

      {error && <p className="error">{error}</p>}

      {result && (
        <section className="card" ref={resultRef}>
          <div className="pic">
            {result.image_url ? <img src={result.image_url} alt={`${result.colour} ${result.make} ${result.model}`} />
              : <div className="shimmer">🎨 Painting your {title(result.colour)} {title(result.model)}…</div>}
            <div className={`ulez ${result.ulez.includes("£") ? "bad" : ""}`}>ULEZ: {result.ulez.includes("£") ? `${result.ulez}, mate 💸` : result.ulez}</div>
          </div>
          <div className="head">
            <div>
              <div className="car">{result.year} {title(result.make)} {title(result.model)}</div>
              <div className="sub">{title(result.colour)} · {title(result.fuel)} · {result.mileage?.toLocaleString() ?? "?"} mi</div>
              {result.nickname && <div className="by">roasted by <b>{result.nickname}</b></div>}
            </div>
            <div className="score"><b>{result.heap_score}</b><small>/100 {emoji(result.heap_score)}</small><em>{label(result.heap_score)}</em></div>
          </div>
          <h2>{result.roast.headline}</h2>
          <ul className="lines">{result.roast.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
          <p className="verdict">“{result.roast.verdict}”</p>

          <div className="stats">
            <div><b>{result.tests}</b>MOTs</div>
            <div><b>{result.fails}</b>fails</div>
            <div><b>{result.analysis.majors}</b>majors</div>
            <div><b>{result.analysis.dangerous}</b>dangerous</div>
          </div>

          <Mileage points={result.analysis.mileage} />
          {result.analysis.rollbacks > 0 && <p className="flag bad">🚨 Mileage went backwards. Possible clocking.</p>}
          {result.analysis.typos.length > 0 && <p className="flag">🤡 Odometer once read {result.analysis.typos[0].toLocaleString()} mi. Probably a tester typo, not time travel.</p>}

          {result.analysis.worst.length > 0 && (<>
            <h3>Hall of horrors</h3>
            <ul className="worst">{result.analysis.worst.slice(0, 4).map((w, i) => <li key={i}><span>{w.date.slice(0, 4)}</span>{w.dangerous ? "☠️ " : ""}{w.text.replace(/\s*\(.*?\)\s*$/, "")}</li>)}</ul>
          </>)}

          <div className={`deal ${result.roast.buyer_verdict.replace(" ", "")}`}>
            <h3>Thinking of buying it?</h3>
            <div className="dv">{result.roast.buyer_verdict === "BUY" ? "🟢" : result.roast.buyer_verdict === "HAGGLE" ? "🟡" : "🔴"} {result.roast.buyer_verdict}</div>
            <p>{result.roast.buyer_reason}</p>
            <p className="script">💬 “{result.roast.haggle_script}”</p>
          </div>

          <div className="actions">
            <button className="share" onClick={share}>Share link 📣</button>
            <button className="share alt" onClick={saveCard} disabled={saving}>{saving ? "Drawing…" : "Save roast card 🖼"}</button>
          </div>
        </section>
      )}

      <Battle supabase={supabase} roastPlate={ensureRoasted} clientId={clientId} board={board} />

      <section className="board">
        <h2>🏆 Hall of Shame <small>live</small></h2>
        {board.length === 0 && <p className="muted">No cars roasted yet. Be the first.</p>}
        <ol>
          {board.map((r, i) => (
            <li key={r.reg} onClick={() => roast(r.reg)}>
              <span className="rank">{i + 1}</span>
              {r.image_url ? <img src={r.image_url} alt="" /> : <span className="thumb">🚗</span>}
              <span className="who"><b>{r.year} {title(r.make)} {title(r.model)}</b><small>{r.masked_reg} · {title(r.colour)}{r.nickname ? ` · by ${r.nickname}` : ""}</small></span>
              <span className="pts">{r.heap_score}{emoji(r.heap_score)}</span>
            </li>
          ))}
        </ol>
      </section>
      <footer>Real data from the DVSA MOT history API · Built on Supabase at Builder Day London</footer>
    </main>
  );
}

function Mileage({ points }: { points: Point[] }) {
  if (points.length < 2) return null;
  const W = 320, H = 120, P = 8;
  const clean = points.filter((p) => p.flag !== "typo");
  const max = Math.max(...clean.map((p) => p.miles)) * 1.1;
  const x = (i: number) => P + (i / (points.length - 1)) * (W - 2 * P);
  const y = (m: number) => H - P - (Math.min(m, max) / max) * (H - 2 * P);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i).toFixed(1)},${y(p.miles).toFixed(1)}`).join(" ");
  return (
    <figure className="chart">
      <figcaption>Mileage at each MOT</figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Mileage over time">
        <path d={d} fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinejoin="round" />
        {points.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.miles)} r={p.flag ? 6 : 3}
            className={p.flag ?? ""}><title>{`${p.date}: ${p.miles.toLocaleString()} mi${p.flag ? ` (${p.flag})` : ""}`}</title></circle>
        ))}
      </svg>
      <div className="axis"><span>{points[0].date.slice(0, 4)}</span><span>{points.at(-1)!.date.slice(0, 4)}</span></div>
    </figure>
  );
}
