# TailScope — Autonomous Long-Tail Research Agent for Solana

> Built for the **CoinGecko Long Tail Hackathon** (Superteam Earn) — **AI Agents track**.

Everyone watches SOL and the top 20. The money — and the traps — are in the
long tail: hundreds of Solana-ecosystem tokens too small for a human to track
and too volatile to eyeball. **TailScope is an autonomous research agent that
does that watching for you.** Every scan cycle it pulls the Solana-ecosystem
universe from the CoinGecko API, scores every token on momentum, liquidity,
volatility quality and structural risk, flags anomalies, writes an
evidence-backed brief for each token, and paper-trades its own ranked
watchlist with a virtual $10,000 — so you can judge the agent by its
simulated track record, not its promises.

**It never trades real assets.** No wallet connection, no signing, no orders.
The only Solana interaction is read-only RPC inspection of a public address
you paste in.

![Dashboard](docs/screenshot-dashboard.png)
<!-- Screenshot placeholder: capture the dashboard after a scan (see DEMO_SCRIPT.md shot list). -->

## What the agent does each cycle

1. **Fetch** — `GET /coins/markets?category=solana-ecosystem&sparkline=true`
   for the universe (price, market cap, 24h volume, 24h/7d change, 7-day
   sparkline), cross-referenced with `GET /search/trending` to tag 🔥
   trending tokens. Mega-caps, stablecoins and wrapped assets are filtered
   out — this agent hunts below the top of the book.
2. **Score** — every token gets four 0–100 scores and a composite **Alpha**:
   - **Momentum (40%)** — 24h + 7d change + 7-day trend slope, squashed with
     `tanh` so one vertical candle can't dominate.
   - **Liquidity (25%)** — volume/market-cap turnover plus absolute depth.
     Long-tail tokens you can't exit are traps, not opportunities.
   - **Volatility quality (15%)** — rewards tradable movement (~4–9%/day),
     penalises dead-flat and disorderly series.
   - **Risk (20%, inverted)** — small market cap, thin liquidity, extreme
     volatility, parabolic runs and deep drawdowns raise risk.
3. **Detect anomalies** — 24h shocks (≥18%), volume spikes (turnover ≥55% of
   market cap), extreme risk scores, and the rare strong-momentum /
   contained-risk combination.
4. **Brief** — click any token for a plain-English evidence brief where every
   sentence cites a number, plus explicit risk flags ("Micro-cap (<$10M) — a
   single whale can move this market", "Parabolic 7d run — chase risk", …).
   The detail chart loads full-resolution data via
   `GET /coins/{id}/market_chart?days=7`.
5. **Paper-trade** — the agent allocates a virtual $10,000 across its
   highest-alpha picks that pass a risk cap (risk ≤ 68, liquidity ≥ 30),
   alpha-weighted, max 20% per token, with a cash buffer when the universe
   looks risky. Equity curve, positions and P&L update every cycle. You can
   also paper-buy/sell manually to compare your judgement with the agent's.
6. **Log everything** — the activity log streams each reasoning step with
   timestamps, so the agent is auditable, not a black box.

Auto-scan runs every 60 seconds (toggleable). In demo mode the simulated
market drifts each cycle and occasionally injects anomalies, so the whole
loop is alive offline.

## How CoinGecko API is used

| Endpoint | Purpose |
|---|---|
| `GET /coins/markets?vs_currency=usd&category=solana-ecosystem&order=volume_desc&per_page=60&sparkline=true&price_change_percentage=24h,7d` | The long-tail universe + 7d sparklines |
| `GET /search/trending` | Tag trending tokens inside the universe |
| `GET /coins/{id}/market_chart?vs_currency=usd&days=7` | Full-resolution detail chart on selection |

Auth modes (⚙ API key button, stored only in your browser's `localStorage`,
sent only to CoinGecko):

- **No key** — public endpoints; if rate-limited/offline, the app falls back
  to a clearly-labelled simulated universe instead of breaking.
- **Demo key** — `api.coingecko.com` + `x-cg-demo-api-key`.
- **Analyst / Pro key** — `pro-api.coingecko.com` + `x-cg-pro-api-key`
  (the hackathon's free Analyst plan).
- **Force demo data** — offline-safe mode for presentations.

The header badge always shows which mode you're in: `LIVE · COINGECKO` or
`DEMO DATA (SIMULATED)`. Demo prices are generated locally by a seeded
random walk over real Solana-ecosystem token names — never presented as real.

## How Solana is used

Read-only JSON-RPC against a public endpoint (`api.mainnet-beta.solana.com`):

- `getBalance` and `getTokenAccountsByOwner` (Token program) inspect any
  pasted **public** address.
- Holdings are matched against the watchlist so the agent can surface the
  alpha/risk scores of what you already own.
- No wallet connection, no signature requests, no private keys — ever. If
  the RPC is unreachable, a labelled demo wallet view is shown instead.

## Architecture

Zero-build static web app — no framework, no CDN, works offline in demo mode.
Open `index.html` or serve the folder with any static server.

```
index.html          Dashboard layout
css/style.css       Dark Solana-gradient theme, responsive grid
js/api.js           CoinGecko client (demo/pro/public + fallback), Solana RPC
js/mock-data.js     Seeded simulated universe (28 tokens, drifts per scan)
js/agent.js         The brain: scoring, anomalies, briefs, paper allocation
js/charts.js        Dependency-free canvas sparklines / charts / equity curve
js/app.js           Scan-cycle orchestration + rendering + agent log
```

The scoring brain (`js/agent.js`) is pure functions with no DOM access, so
every number on screen traces back to an auditable formula.

## Run it

```bash
# any static server works, e.g.:
python3 -m http.server 8000
# then open http://localhost:8000
```

Or just open `index.html` in a browser (demo mode works from `file://`;
live API calls need http(s) in some browsers).

Optional: click **⚙ API key**, paste a CoinGecko Demo or Analyst/Pro key,
pick the plan, save — the badge flips to `LIVE · COINGECKO`.

## Safety & honesty

- Paper trading only; the codebase contains no order placement, no signing,
  no key handling.
- Simulated data is always labelled; live data is always attributed.
- Scores are a research aid, **not financial advice**. Long-tail tokens can
  go to zero; the risk score exists precisely because of that.

## Roadmap

- Holder-concentration and mint/freeze-authority checks via Solana RPC
  (`getTokenLargestAccounts`, `getAccountInfo`) folded into the risk score.
- DEX liquidity depth (Raydium/Orca pools) alongside CoinGecko CEX volume.
- Alert webhooks (Telegram/Discord) when anomalies fire between scans.
- Backtest mode: replay the agent's allocation rules over historical
  CoinGecko series and publish the full simulated track record.

## License

MIT — see `LICENSE`.
