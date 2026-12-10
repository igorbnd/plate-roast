# Plate Roast 🔥

**Type a UK number plate. We read its real MOT history and roast it.**

Live: **https://plate-roast-kappa.vercel.app**

Built solo in 90 minutes at Supabase Builder Day London (10 Dec 2026).

## What it does

- **Heap Score (0–100):** a rule-based score from the car's real DVSA MOT history: failures, major and dangerous defects, advisories that keep coming back, age and mileage.
- **AI roast:** three or four jokes, each based on a real fact from the car's record, at Mild 🌶, Spicy 🌶🌶 or Nuclear ☢️ strength.
- **Mileage chart with an odometer check:** a reading that spikes and then comes back down is flagged as a likely tester typo 🤡. Mileage that really goes backwards is flagged as possible clocking 🚨.
- **London ULEZ estimate:** from fuel type and first-registration date.
- **"Thinking of buying it?":** a Buy / Haggle / Walk away verdict, plus a haggling line that quotes the actual MOT items.
- **AI picture of the car** in its real colour, aged to match the Heap Score. It is drawn in the background and appears through Realtime.
- **🏆 Live Hall of Shame:** the worst cars checked tonight, with confetti when a new worst car takes first place.
- **⚔️ Car Battle:** two cars side by side. The room votes on which is the bigger heap, and the result updates live.
- **Optional nickname per car** (the first person to claim it keeps it). There is also a downloadable roast card and a QR code so people in the room can join.

## How it works

```
Browser (Vite + React, on Vercel)
  │  POST /functions/v1/roast { reg, spice, nickname }
  ▼
Supabase Edge Function `roast`
  ├─ cache check (checks table): repeat plates are instant and cost nothing
  ├─ rate limit (roast_log): per visitor plus a global cap
  ├─ DVSA MOT History API (OAuth): full test history
  ├─ deterministic analysis: Heap Score, typo vs clocking, repeat advisories, ULEZ
  ├─ Tavily: known problems for this make/model (cached per model)
  ├─ Claude Haiku 5.5: roast and buyer verdict as structured JSON
  └─ background: OpenAI gpt-image-2 → Supabase Storage → row update → Realtime
```

### Supabase features used

| Feature | Used for |
|---|---|
| **Edge Functions** | `roast`: holds every API key server-side and calls the MOT API, Tavily, Claude and OpenAI |
| **Database + RLS** | `checks`, `battles` (readable by everyone); `roast_log`, `nickname_claims`, `battle_votes`, `model_issues` (private, service role only) |
| **Database functions** | `create_battle`, `vote_battle` (security definer, one vote per visitor per battle) |
| **Realtime** | Live Hall of Shame, car pictures arriving, Car Battle votes and new battles |
| **Storage** | Public `cars` bucket for the generated pictures |

## Run it yourself

```bash
# Database
supabase link --project-ref <ref>
supabase db push

# Edge Function secrets
supabase secrets set MOT_CLIENT_ID=… MOT_CLIENT_SECRET=… MOT_API_KEY=… MOT_TOKEN_URL=… \
  ANTHROPIC_API_KEY=… TAVILY_API_KEY=… OPENAI_API_KEY=…
supabase functions deploy roast --no-verify-jwt

# Frontend
cd web
echo "VITE_SUPABASE_URL=https://<ref>.supabase.co" >  .env
echo "VITE_SUPABASE_KEY=<publishable key>"        >> .env
npm install && npm run dev
```

## Notes

- MOT data comes from the official [DVSA MOT History API](https://documentation.history.mot.api.gov.uk/). Test details are only available for tests from 2017 onwards.
- Plates are partly hidden on the public leaderboard (`CW05•••`).
- The AI roasts the car, never the owner.
