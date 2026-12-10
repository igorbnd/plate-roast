// Plate Roast: UK reg -> DVSA MOT history -> Heap Score + AI roast + background AI picture.
import { createClient } from "npm:@supabase/supabase-js@2";
import Anthropic from "npm:@anthropic-ai/sdk";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, x-client-id, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "content-type": "application/json" } });

const env = (k: string) => Deno.env.get(k) ?? "";
const db = createClient(env("SUPABASE_URL"), env("SUPABASE_SERVICE_ROLE_KEY"));
const anthropic = new Anthropic({ apiKey: env("ANTHROPIC_API_KEY") });

// ---------- DVSA MOT API ----------
let motToken: { value: string; exp: number } | null = null;
async function getMotToken() {
  if (motToken && motToken.exp > Date.now() + 60_000) return motToken.value;
  const res = await fetch(env("MOT_TOKEN_URL"), {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: env("MOT_CLIENT_ID"),
      client_secret: env("MOT_CLIENT_SECRET"),
      scope: env("MOT_SCOPE") || "https://tapi.dvsa.gov.uk/.default",
    }),
  });
  const t = await res.json();
  if (!t.access_token) throw new Error("MOT auth failed");
  motToken = { value: t.access_token, exp: Date.now() + (t.expires_in ?? 3000) * 1000 };
  return motToken.value;
}

async function fetchVehicle(reg: string) {
  const base = env("MOT_BASE_URL") || "https://history.mot.api.gov.uk";
  const res = await fetch(`${base}/v1/trade/vehicles/registration/${reg}`, {
    headers: { Authorization: `Bearer ${await getMotToken()}`, "X-API-Key": env("MOT_API_KEY") },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`MOT API ${res.status}`);
  return await res.json();
}

// ---------- Analysis (deterministic, no AI) ----------
type Defect = { text: string; type: string; dangerous?: boolean };
type Test = { completedDate: string; testResult: string; odometerValue?: string; odometerUnit?: string; defects?: Defect[] };

const normaliseDefect = (t: string) =>
  t.replace(/\(.*?\)/g, "")
    .replace(/\b(nearside|offside|front|rear|inner|outer|centre|upper|lower|left|right)\b/gi, "")
    .replace(/\s+/g, " ").trim().toLowerCase().slice(0, 60);

function analyse(v: any) {
  const tests: Test[] = [...(v.motTests ?? [])].sort((a, b) => a.completedDate.localeCompare(b.completedDate));
  const fails = tests.filter((t) => t.testResult === "FAILED");
  const all = tests.flatMap((t) => (t.defects ?? []).map((d) => ({ ...d, date: t.completedDate.slice(0, 10) })));
  const dangerous = all.filter((d) => d.dangerous || d.type === "DANGEROUS");
  const majors = all.filter((d) => d.type === "MAJOR" || d.type === "FAIL" || d.type === "PRS");

  // Mileage: one point per day (fail+retest same day = one), miles only.
  const byDay = new Map<string, number>();
  for (const t of tests) {
    const n = Number(t.odometerValue);
    if (!Number.isFinite(n) || n <= 0) continue;
    const miles = t.odometerUnit?.toUpperCase() === "KM" ? Math.round(n * 0.621) : n;
    byDay.set(t.completedDate.slice(0, 10), miles);
  }
  const mileage = [...byDay.entries()].map(([date, miles]) => ({ date, miles, flag: null as null | "typo" | "rollback" }));
  for (let i = 1; i < mileage.length; i++) {
    const prev = mileage[i - 1], cur = mileage[i], next = mileage[i + 1];
    // A spike that comes back down next time = tester typo, not clocking.
    if (next && cur.miles > prev.miles * 2 && next.miles < cur.miles && next.miles >= prev.miles) cur.flag = "typo";
    else if (cur.miles < prev.miles && prev.flag !== "typo") cur.flag = "rollback";
  }
  const rollbacks = mileage.filter((m) => m.flag === "rollback");
  const typos = mileage.filter((m) => m.flag === "typo");

  // Same advisory showing up in 2+ different years.
  const seen = new Map<string, { text: string; years: Set<string> }>();
  for (const d of all.filter((d) => d.type === "ADVISORY")) {
    const k = normaliseDefect(d.text);
    if (!seen.has(k)) seen.set(k, { text: d.text, years: new Set() });
    seen.get(k)!.years.add(d.date.slice(0, 4));
  }
  const repeats = [...seen.values()].filter((r) => r.years.size >= 2)
    .sort((a, b) => b.years.size - a.years.size).slice(0, 5)
    .map((r) => ({ text: r.text, times: r.years.size }));

  const firstUsed = v.firstUsedDate ?? v.registrationDate ?? v.manufactureDate ?? "";
  const year = Number(String(firstUsed).slice(0, 4)) || null;
  const age = year ? new Date().getFullYear() - year : 0;
  const latestMiles = mileage.at(-1)?.miles ?? null;

  // ULEZ estimate (London): petrol ~Euro 4 from 2006, diesel Euro 6 from Sept 2015.
  const fuel = String(v.fuelType ?? "").toLowerCase();
  let ulez = "unknown";
  if (/electric/.test(fuel) && !/hybrid/.test(fuel)) ulez = "compliant";
  else if (/diesel/.test(fuel)) ulez = firstUsed >= "2015-09-01" ? "likely compliant" : "£12.50 a day";
  else if (/petrol|hybrid/.test(fuel)) ulez = firstUsed >= "2006-01-01" ? "likely compliant" : "£12.50 a day";

  const latestTest = tests.at(-1);
  const latestAdvisories = (latestTest?.defects ?? []).filter((d) => d.type === "ADVISORY").length;

  let score = 0;
  score += Math.min(20, age * 1.1);
  score += Math.min(25, (fails.length / Math.max(1, tests.length)) * 60);
  score += Math.min(25, majors.length * 3 + dangerous.length * 8);
  score += Math.min(12, repeats.reduce((s, r) => s + r.times, 0) * 1.5);
  score += Math.min(8, latestAdvisories * 2);
  score += latestMiles ? Math.min(10, Math.max(0, (latestMiles - 60000) / 12000)) : 0;
  score += rollbacks.length ? 20 : 0;
  const heap = Math.max(1, Math.min(100, Math.round(score)));

  const worst = [...dangerous, ...majors].slice(-6).reverse().map((d) => ({ date: d.date, text: d.text, dangerous: !!(d.dangerous || d.type === "DANGEROUS") }));

  return {
    heap, ulez, year, age, latestMiles,
    tests: tests.length, fails: fails.length,
    dangerous: dangerous.length, majors: majors.length,
    mileage, rollbacks: rollbacks.length, typos: typos.map((t) => t.miles),
    repeats, worst,
    status: latestTest ? `${latestTest.testResult} on ${latestTest.completedDate.slice(0, 10)}` : "no tests",
  };
}

// ---------- Known model problems (Tavily, cached per model) ----------
async function knownIssues(make: string, model: string) {
  const key = `${make} ${model}`.toLowerCase();
  const { data } = await db.from("model_issues").select("summary").eq("key", key).maybeSingle();
  if (data) return data.summary as string;
  try {
    const res = await fetch("https://api.tavily.com/search", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("TAVILY_API_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({ query: `${make} ${model} common problems faults UK`, max_results: 3, include_answer: true }),
      signal: AbortSignal.timeout(6000),
    });
    const r = await res.json();
    const summary = (r.answer ?? (r.results ?? []).map((x: any) => x.content).join(" ")).slice(0, 800);
    await db.from("model_issues").upsert({ key, summary });
    return summary;
  } catch {
    return "";
  }
}

// ---------- AI roast (Claude Haiku 5.5) ----------
const SPICE: Record<string, string> = {
  mild: "Gentle, affectionate teasing. Family friendly.",
  spicy: "Cheeky and sharp, like a mate down the pub. No swearing.",
  nuclear: "Absolutely savage stand-up roast of the CAR (never the owner). No swearing, no slurs.",
};

async function writeRoast(v: any, a: ReturnType<typeof analyse>, issues: string, spice: string) {
  const facts = {
    car: `${a.year ?? ""} ${v.make} ${v.model}`, colour: v.primaryColour, fuel: v.fuelType,
    age_years: a.age, latest_mileage: a.latestMiles, mot_tests: a.tests, mot_fails: a.fails,
    major_defects: a.majors, dangerous_defects: a.dangerous, heap_score_out_of_100: a.heap,
    worst_defects: a.worst.map((w) => `${w.date}: ${w.text}`),
    repeated_advisories: a.repeats.map((r) => `${r.text} (flagged in ${r.times} different years)`),
    mileage_rollbacks: a.rollbacks,
    odometer_typos_miles: a.typos,
    london_ulez: a.ulez,
    known_model_problems_from_web: issues || "none found",
  };
  const res: any = await anthropic.messages.create({
    model: "claude-haiku-5-5",
    max_tokens: 1200,
    output_config: {
      effort: "low",
      format: {
        type: "json_schema",
        schema: {
          type: "object",
          additionalProperties: false,
          required: ["headline", "lines", "verdict", "buyer_verdict", "buyer_reason", "haggle_script"],
          properties: {
            headline: { type: "string", description: "Punchy title, max 8 words" },
            lines: { type: "array", items: { type: "string" }, description: "3 or 4 roast jokes, each grounded in a specific fact" },
            verdict: { type: "string", description: "One-line final verdict" },
            buyer_verdict: { type: "string", enum: ["BUY", "HAGGLE", "WALK AWAY"] },
            buyer_reason: { type: "string", description: "One sentence, serious, for someone thinking of buying it" },
            haggle_script: { type: "string", description: "One sentence a buyer could say to the seller, citing real MOT items" },
          },
        },
      },
    },
    messages: [{
      role: "user",
      content: `You roast UK cars based on their real MOT history. Tone: ${SPICE[spice] ?? SPICE.spicy}
British humour. Every joke must reference a real fact below. Odometer typos are funny tester mistakes, NOT fraud; only call it clocking if mileage_rollbacks > 0. Keep each line under 30 words.

Facts:
${JSON.stringify(facts, null, 1)}`,
    }],
  } as any);
  const text = (res.content ?? []).filter((b: any) => b.type === "text").map((b: any) => b.text).join("");
  return JSON.parse(text);
}

// ---------- AI picture (OpenAI gpt-image-2, background) ----------
async function makePicture(reg: string, v: any, a: ReturnType<typeof analyse>) {
  const condition =
    a.heap >= 70 ? "battered, rusty patches, dented panels, mismatched wheel, sagging, parked on a grim rainy British street"
    : a.heap >= 40 ? "slightly tired, a few scuffs, dirty, parked on a British suburban street"
    : "immaculate, gleaming, showroom studio lighting";
  const prompt = `Photo of a ${(v.primaryColour ?? "").toLowerCase()} ${a.year ?? ""} ${v.make} ${v.model}, ${condition}. Three-quarter front view, no number plate text, no people.`;
  try {
    const res = await fetch("https://api.openai.com/v1/images/generations", {
      method: "POST",
      headers: { Authorization: `Bearer ${env("OPENAI_API_KEY")}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "gpt-image-2", prompt, size: "1024x1024", quality: "low", n: 1, output_format: "jpeg" }),
    });
    const r = await res.json();
    const b64 = r.data?.[0]?.b64_json;
    if (!b64) throw new Error(JSON.stringify(r.error ?? r).slice(0, 200));
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const path = `${reg}-${Date.now()}.jpg`;
    const up = await db.storage.from("cars").upload(path, bytes, { contentType: "image/jpeg", upsert: true });
    if (up.error) throw up.error;
    const url = db.storage.from("cars").getPublicUrl(path).data.publicUrl;
    await db.from("checks").update({ image_url: url, updated_at: new Date().toISOString() }).eq("reg", reg);
  } catch (e) {
    console.error("picture failed", e);
  }
}

// ---------- Nicknames: one per car, first claimer keeps it ----------
async function claimNickname(reg: string, client: string, nickname: string | null) {
  if (!nickname) return null;
  const { data: claim } = await db.from("nickname_claims").select("client").eq("reg", reg).maybeSingle();
  if (claim && claim.client !== client) return null; // someone else owns this car's name
  if (!claim) await db.from("nickname_claims").insert({ reg, client });
  await db.from("checks").update({ nickname }).eq("reg", reg);
  return nickname;
}

// ---------- Handler ----------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  try {
    const { reg: raw, spice = "spicy", nickname: rawName } = await req.json();
    const reg = String(raw ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (reg.length < 2 || reg.length > 8) return json({ error: "That doesn't look like a UK number plate." }, 400);
    const nickname = String(rawName ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 20) || null;
    const client = (req.headers.get("x-client-id") ?? "").slice(0, 64) ||
      (req.headers.get("x-forwarded-for") ?? "anon").split(",")[0].trim();

    const { data: cached } = await db.from("checks").select("*").eq("reg", reg).maybeSingle();
    if (cached && cached.spice === spice && cached.roast) {
      return json({ ...cached, nickname: (await claimNickname(reg, client, nickname)) ?? cached.nickname });
    }

    // Rate limit fresh roasts only: per visitor, plus a global cap. Cached plates stay free.
    const since = new Date(Date.now() - 10 * 60_000).toISOString();
    const [mine, everyone] = await Promise.all([
      db.from("roast_log").select("id", { count: "exact", head: true }).eq("client", client).gte("at", since),
      db.from("roast_log").select("id", { count: "exact", head: true }).gte("at", since),
    ]);
    if ((mine.count ?? 0) >= 15) return json({ error: "Easy, tiger 🐯 You've roasted 15 cars in 10 minutes. Give it a breather." }, 429);
    if ((everyone.count ?? 0) >= 200) return json({ error: "The roast oven is overheating 🔥 Try again in a minute." }, 429);
    await db.from("roast_log").insert({ client });

    const v = await fetchVehicle(reg);
    if (!v) return json({ error: "No MOT record for that plate. Typo, or too young to roast 🍼" }, 404);
    if (!v.motTests?.length) return json({ error: `This ${v.make} ${v.model} hasn't had an MOT yet. Too young to roast 🍼` }, 404);

    const a = analyse(v);
    const issues = await knownIssues(v.make, v.model);
    const roast = await writeRoast(v, a, issues, spice);

    const row = {
      reg,
      masked_reg: reg.slice(0, 4) + "•••",
      make: v.make, model: v.model, colour: v.primaryColour, fuel: v.fuelType,
      year: a.year, mileage: a.latestMiles, tests: a.tests, fails: a.fails,
      heap_score: a.heap, ulez: a.ulez, spice, roast, analysis: a,
      image_url: cached?.image_url ?? null,
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from("checks").upsert(row);
    if (error) throw error;
    const claimed = await claimNickname(reg, client, nickname);

    if (!cached?.image_url) {
      // @ts-ignore EdgeRuntime is provided by Supabase
      EdgeRuntime.waitUntil(makePicture(reg, v, a));
    }
    return json({ ...row, nickname: claimed ?? cached?.nickname ?? null });
  } catch (e) {
    console.error(e);
    return json({ error: "The roast machine stalled. Try again in a sec." }, 500);
  }
});
