import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import confetti from "canvas-confetti";

type Car = { reg: string; masked_reg: string; make: string; model: string; colour: string; year: number | null; heap_score: number; image_url: string | null; nickname: string | null };
type BattleRow = { id: string; reg_a: string; reg_b: string; votes_a: number; votes_b: number; created_at: string };

const title = (s: string) => s?.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export default function Battle({ supabase, roastPlate, clientId, board }: {
  supabase: SupabaseClient;
  roastPlate: (reg: string) => Promise<boolean>;
  clientId: () => string;
  board: { reg: string }[];
}) {
  const [battle, setBattle] = useState<BattleRow | null>(null);
  const [cars, setCars] = useState<Record<string, Car>>({});
  const [a, setA] = useState("");
  const [b, setB] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [myVote, setMyVote] = useState<Record<string, "a" | "b">>(() => {
    try { return JSON.parse(localStorage.getItem("pr-votes") ?? "{}"); } catch { return {}; }
  });

  async function loadCars(regs: string[]) {
    const { data } = await supabase.from("checks")
      .select("reg,masked_reg,make,model,colour,year,heap_score,image_url,nickname").in("reg", regs);
    if (data) setCars((c) => ({ ...c, ...Object.fromEntries(data.map((d) => [d.reg, d as Car])) }));
  }

  // Latest battle + live updates (new battles take over every screen).
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("battle");
    const q = supabase.from("battles").select("*");
    (id ? q.eq("id", id) : q.order("created_at", { ascending: false }).limit(1)).then(({ data }) => {
      if (data?.[0]) { setBattle(data[0]); loadCars([data[0].reg_a, data[0].reg_b]); }
    });
    const ch = supabase.channel("battles")
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "battles" }, (p) => {
        const row = p.new as BattleRow;
        setBattle(row); loadCars([row.reg_a, row.reg_b]);
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "battles" }, (p) => {
        const row = p.new as BattleRow;
        setBattle((cur) => (cur && cur.id === row.id ? row : cur));
      })
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "checks" }, (p) => {
        const row = p.new as Car;
        setCars((c) => (c[row.reg] ? { ...c, [row.reg]: { ...c[row.reg], ...row } } : c));
      })
      .subscribe();
    return () => { supabase.removeChannel(ch); };
  }, []); // eslint-disable-line

  async function start(e?: React.FormEvent, ra = a, rb = b) {
    e?.preventDefault();
    const pa = ra.toUpperCase().replace(/[^A-Z0-9]/g, ""), pb = rb.toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (!pa || !pb) return;
    setBusy(true); setErr("");
    try {
      const [okA, okB] = await Promise.all([roastPlate(pa), roastPlate(pb)]);
      if (!okA || !okB) throw new Error("Couldn't find one of those cars on the MOT database.");
      const { error } = await supabase.rpc("create_battle", { a: pa, b: pb });
      if (error) throw new Error(error.message);
      setA(""); setB("");
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  function random() {
    const regs = board.map((r) => r.reg).sort(() => Math.random() - 0.5);
    if (regs.length >= 2) start(undefined, regs[0], regs[1]);
  }

  async function vote(side: "a" | "b") {
    if (!battle) return;
    const next = { ...myVote, [battle.id]: side };
    setMyVote(next);
    try { localStorage.setItem("pr-votes", JSON.stringify(next)); } catch { /* ignore */ }
    confetti({ particleCount: 40, spread: 50, origin: { x: side === "a" ? 0.3 : 0.7, y: 0.6 } });
    await supabase.rpc("vote_battle", { bid: battle.id, pick: side, voter: clientId() });
  }

  const ca = battle && cars[battle.reg_a], cb = battle && cars[battle.reg_b];
  const total = battle ? battle.votes_a + battle.votes_b : 0;
  const pct = (n: number) => (total ? Math.round((n / total) * 100) : 50);

  return (
    <section className="battle">
      <h2>⚔️ Car Battle <small>live</small></h2>
      <p className="muted">Which is the bigger heap? Vote, and watch the room decide.</p>

      {battle && ca && cb && (
        <div className="arena">
          {([["a", ca, battle.votes_a], ["b", cb, battle.votes_b]] as const).map(([side, car, votes]) => (
            <button key={side} className={`fighter ${myVote[battle.id] === side ? "picked" : ""}`} onClick={() => vote(side)}>
              {car.image_url ? <img src={car.image_url} alt="" /> : <span className="ph">🚗</span>}
              <b>{car.year} {title(car.make)} {title(car.model)}</b>
              <small>{car.masked_reg}{car.nickname ? ` · ${car.nickname}` : ""}</small>
              <span className="hs">Heap {car.heap_score}</span>
              <span className="bar"><i style={{ width: `${pct(votes)}%` }} /></span>
              <span className="vc">{votes} vote{votes === 1 ? "" : "s"} · {pct(votes)}%</span>
              <span className="cta">{myVote[battle.id] === side ? "✅ Your pick" : "Bigger heap 👆"}</span>
            </button>
          ))}
          <div className="vs">VS</div>
        </div>
      )}
      {!battle && <p className="muted">No battle yet. Start one below.</p>}

      <form className="new-battle" onSubmit={start}>
        <input value={a} onChange={(e) => setA(e.target.value.toUpperCase())} placeholder="Plate 1" maxLength={9} aria-label="First plate" />
        <span>vs</span>
        <input value={b} onChange={(e) => setB(e.target.value.toUpperCase())} placeholder="Plate 2" maxLength={9} aria-label="Second plate" />
        <button disabled={busy || !a || !b}>{busy ? "Roasting…" : "Fight!"}</button>
      </form>
      {board.length >= 2 && <button className="random" onClick={random} disabled={busy}>🎲 Random battle from the Hall of Shame</button>}
      {err && <p className="error">{err}</p>}
    </section>
  );
}
