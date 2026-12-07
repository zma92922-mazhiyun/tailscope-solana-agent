# TailScope — 3-minute demo script

Target: ≤ 3:00. Record at 1080p, browser zoom ~110%, dark room, mic close.
Before recording: open the app, let one scan finish, pre-paste nothing.
Decide live vs demo data: if the CoinGecko key is active and the badge says
`LIVE · COINGECKO`, demo live; otherwise enable **Force demo data** so no
rate-limit surprise interrupts the take. Either way, say which mode it is —
judges respect the honesty, and the badge shows it anyway.

## Narration + shot list

**[0:00–0:20] Hook — full dashboard**
> "Everyone watches SOL and the top twenty. The opportunity — and the traps —
> are in Solana's long tail: hundreds of tokens too small to track by hand.
> TailScope is an autonomous research agent that tracks them for you, using
> CoinGecko data. It never trades real money — it paper-trades, so you judge
> it by its simulated track record."

**[0:20–0:45] Run a scan — click ▶ Run scan, point at the agent log**
> "Watch the agent work. It fetches the Solana-ecosystem universe from
> CoinGecko's markets endpoint, cross-references the trending list, scores
> every token, and flags anomalies. Every step is logged — no black box."
*(Let the log stream; hover the LIVE/DEMO badge.)*
> "The badge always tells you if this is live CoinGecko data or simulated
> demo data."

**[0:45–1:20] Ranked watchlist — scroll, click filters**
> "Tokens are ranked by an Alpha score: forty percent momentum, twenty-five
> liquidity, fifteen volatility quality, twenty inverse risk. Liquidity
> matters because in the long tail, a token you can't exit is a trap."
*(Click 🔥 Trending, then ⚠ Anomalies.)*
> "Filters surface what's trending, what's new and small, and where the
> agent detected shocks or volume spikes."

**[1:20–1:55] Token brief — click the #1 token**
> "Click any token and the agent writes its evidence brief — every sentence
> cites a number: market cap, turnover, trend slope, drawdown. And it calls
> out risk flags in plain English: micro-cap, thin turnover, parabolic run.
> The chart loads full-resolution seven-day data from CoinGecko's
> market-chart endpoint."

**[1:55–2:25] Paper portfolio — scroll to it, click ⟳ Agent rebalance**
> "The agent puts its money where its scores are — a virtual ten thousand
> dollars, allocated across its best risk-capped picks, max twenty percent
> per token, cash buffer when the universe looks dangerous. Equity curve,
> positions, P&L — all simulation, no signing, no real orders, ever."

**[2:25–2:50] Solana wallet — paste a public address, click Inspect**
> "On the Solana side it's read-only: paste any public address and TailScope
> reads balance and token accounts over JSON-RPC, then matches holdings
> against the watchlist so you see the risk of what you already own. It never
> connects a wallet or asks for a signature."

**[2:50–3:00] Close — back to top, agent log visible**
> "TailScope: an autonomous agent that hunts Solana's long tail with
> CoinGecko data, explains itself, and proves itself on paper first. Thanks
> for watching."

## B-roll / screenshot list (for README + submission form)

1. Full dashboard after a scan (badge, KPIs, watchlist, log) → `docs/screenshot-dashboard.png`
2. Token brief with score bars + risk flags
3. Anomaly alerts panel with at least one high-severity alert
4. Paper portfolio equity curve + positions table
5. Wallet inspector with holdings matched to alpha/risk

## Submission checklist (parent + user)

- [ ] Public GitHub repo pushed (this folder), README renders, screenshot added
- [ ] Demo video ≤ 3 min uploaded (YouTube/Loom), link tested in incognito
- [ ] CoinGecko API key form submitted before the Dec 12 cutoff; key tested in-app (badge = LIVE)
- [ ] Superteam Earn submission: project name **TailScope**, AI Agents track,
      repo link, video link, pitch (README top section), CoinGecko API use
      (README table), Solana use (read-only RPC section), team X names
- [ ] Final scan run on the submitted build; no console errors
