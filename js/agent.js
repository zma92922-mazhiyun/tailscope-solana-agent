/* TailScope — the agent's brain.
 *
 * Pure functions, no DOM: scoring, anomaly detection, evidence-brief
 * generation and paper-portfolio allocation. Keeping the brain separate from
 * the UI makes every number on screen auditable back to a formula here.
 */
(function (global) {
  "use strict";

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  // Squash an unbounded % move into 0..100 with 50 = flat.
  function squashPct(pct, scale) {
    return clamp(50 + 50 * Math.tanh(pct / scale), 0, 100);
  }

  function logScore(value, minLog, maxLog) {
    if (!(value > 0)) return 0;
    return clamp(((Math.log10(value) - minLog) / (maxLog - minLog)) * 100, 0, 100);
  }

  function seriesStats(series) {
    if (!series || series.length < 3) {
      return { slopePctPerDay: 0, volDailyPct: 0, maxDrawdownPct: 0 };
    }
    var returns = [];
    for (var i = 1; i < series.length; i++) {
      if (series[i - 1] > 0) returns.push(Math.log(series[i] / series[i - 1]));
    }
    var mean = returns.reduce(function (a, b) { return a + b; }, 0) / returns.length;
    var variance = returns.reduce(function (a, r) { return a + (r - mean) * (r - mean); }, 0) / returns.length;
    var hourlyVol = Math.sqrt(variance);
    // Series spans ~7 days regardless of point count.
    var pointsPerDay = series.length / 7;
    var volDailyPct = hourlyVol * Math.sqrt(pointsPerDay) * 100;
    var slopePctPerDay = mean * pointsPerDay * 100;
    var peak = series[0], maxDD = 0;
    series.forEach(function (p) {
      if (p > peak) peak = p;
      if (peak > 0) maxDD = Math.max(maxDD, ((peak - p) / peak) * 100);
    });
    return { slopePctPerDay: slopePctPerDay, volDailyPct: volDailyPct, maxDrawdownPct: maxDD };
  }

  /**
   * Score one token. Returns the token enriched with:
   * scores {momentum, liquidity, volatility, risk, alpha}, stats, flags[].
   */
  function scoreToken(t) {
    var stats = seriesStats(t.series7d);
    var volMcap = t.marketCap > 0 ? t.volume24h / t.marketCap : 0;

    // Momentum: 24h + 7d change + trend slope, each squashed.
    var momentum = clamp(
      0.40 * squashPct(t.change24h, 12) +
      0.35 * squashPct(t.change7d, 35) +
      0.25 * squashPct(stats.slopePctPerDay, 6),
      0, 100);

    // Liquidity: turnover ratio (can you exit?) + absolute depth.
    var liquidity = clamp(
      0.60 * clamp((volMcap / 0.35) * 100, 0, 100) +
      0.40 * logScore(t.volume24h, 5, 8.5),
      0, 100);

    // Volatility quality: peak score in a tradable band (~4–9%/day).
    var v = stats.volDailyPct;
    var volatility;
    if (v <= 0) volatility = 20;
    else if (v < 4) volatility = 35 + (v / 4) * 55;          // 35→90
    else if (v <= 9) volatility = 90 + (1 - Math.abs(v - 6.5) / 2.5) * 10; // 90→100→90
    else volatility = clamp(90 - (v - 9) * 6, 5, 90);        // disorderly

    // Risk: small cap, thin liquidity, extreme vol, parabolic run, deep DD.
    var sizeRisk = 100 - logScore(t.marketCap, 6, 9.3);      // $1M→100, $2B→0
    var liqRisk = 100 - liquidity;
    var volRisk = clamp((v - 7) * 9, 0, 100);
    var runRisk = clamp((Math.abs(t.change7d) - 45) * 1.1, 0, 100);
    var ddRisk = clamp(stats.maxDrawdownPct * 1.4, 0, 100);
    var risk = clamp(
      0.32 * sizeRisk + 0.26 * liqRisk + 0.18 * volRisk +
      0.12 * runRisk + 0.12 * ddRisk,
      0, 100);

    var alpha = clamp(
      0.40 * momentum + 0.25 * liquidity + 0.15 * volatility + 0.20 * (100 - risk),
      0, 100);

    var flags = [];
    if (t.marketCap > 0 && t.marketCap < 1e7) flags.push({ level: "high", text: "Micro-cap (<$10M) — a single whale can move this market." });
    else if (t.marketCap > 0 && t.marketCap < 5e7) flags.push({ level: "med", text: "Small-cap (<$50M) — expect slippage on size." });
    if (volMcap < 0.02) flags.push({ level: "high", text: "Thin turnover (vol/mcap < 2%) — exiting may be hard." });
    if (v > 14) flags.push({ level: "high", text: "Extreme volatility (" + v.toFixed(1) + "%/day) — liquidation territory." });
    else if (v > 10) flags.push({ level: "med", text: "Elevated volatility (" + v.toFixed(1) + "%/day)." });
    if (t.change7d > 60) flags.push({ level: "med", text: "Parabolic 7d run (+" + t.change7d.toFixed(0) + "%) — chase risk." });
    if (t.change7d < -40) flags.push({ level: "med", text: "Falling knife: " + t.change7d.toFixed(0) + "% in 7d." });
    if (stats.maxDrawdownPct > 35) flags.push({ level: "med", text: "7d max drawdown " + stats.maxDrawdownPct.toFixed(0) + "%." });
    if (t.athChangePct != null && t.athChangePct < -85) flags.push({ level: "low", text: Math.abs(t.athChangePct).toFixed(0) + "% below all-time high — long-tail graveyard or deep value, verify fundamentals." });
    if (flags.length === 0) flags.push({ level: "ok", text: "No structural red flags detected this cycle." });

    return Object.assign({}, t, {
      volMcap: volMcap,
      stats: stats,
      scores: {
        momentum: momentum, liquidity: liquidity,
        volatility: volatility, risk: risk, alpha: alpha
      },
      flags: flags
    });
  }

  function scoreUniverse(tokens) {
    return tokens.map(scoreToken).sort(function (a, b) {
      return b.scores.alpha - a.scores.alpha;
    });
  }

  /**
   * Anomaly detection across the scored universe.
   * Returns [{token, severity: "high"|"med"|"info", title, detail}].
   */
  function detectAnomalies(scored) {
    var alerts = [];
    scored.forEach(function (t) {
      if (Math.abs(t.change24h) >= 18) {
        alerts.push({
          token: t, severity: Math.abs(t.change24h) >= 30 ? "high" : "med",
          title: t.symbol + " moved " + (t.change24h >= 0 ? "+" : "") + t.change24h.toFixed(1) + "% in 24h",
          detail: "Alpha " + t.scores.alpha.toFixed(0) + " · risk " + t.scores.risk.toFixed(0) +
                  " · vol/mcap " + (t.volMcap * 100).toFixed(1) + "%"
        });
      }
      if (t.volMcap >= 0.55) {
        alerts.push({
          token: t, severity: "med",
          title: t.symbol + " volume spike — turnover " + (t.volMcap * 100).toFixed(0) + "% of market cap",
          detail: "24h volume is unusually large vs. its size; check for news or wash activity before trusting the move."
        });
      }
      if (t.scores.momentum >= 78 && t.scores.risk <= 45) {
        alerts.push({
          token: t, severity: "info",
          title: t.symbol + " strong momentum with contained risk",
          detail: "Momentum " + t.scores.momentum.toFixed(0) + " · risk " + t.scores.risk.toFixed(0) +
                  " — the combination the paper portfolio looks for."
        });
      }
      if (t.scores.risk >= 78) {
        alerts.push({
          token: t, severity: "high",
          title: t.symbol + " risk score " + t.scores.risk.toFixed(0) + "/100",
          detail: t.flags[0] ? t.flags[0].text : "Multiple structural risk factors."
        });
      }
    });
    var order = { high: 0, med: 1, info: 2 };
    return alerts.sort(function (a, b) { return order[a.severity] - order[b.severity]; }).slice(0, 12);
  }

  function fmtPct(p) { return (p >= 0 ? "+" : "") + p.toFixed(1) + "%"; }
  function fmtUsd(v) {
    if (v >= 1e9) return "$" + (v / 1e9).toFixed(2) + "B";
    if (v >= 1e6) return "$" + (v / 1e6).toFixed(1) + "M";
    if (v >= 1e3) return "$" + (v / 1e3).toFixed(1) + "K";
    return "$" + v.toFixed(0);
  }

  /** Evidence-backed brief: every sentence cites a number from the data. */
  function writeBrief(t, rank, universeSize) {
    var s = t.scores;
    var verdict = s.alpha >= 68 ? "Top-tier candidate this cycle."
      : s.alpha >= 55 ? "Worth watching; not yet a clear entry."
      : s.alpha >= 42 ? "Mediocre setup — the agent would wait."
      : "Weak setup — the agent passes.";
    var lines = [];
    lines.push("<strong>#" + rank + " of " + universeSize + " · Alpha " + s.alpha.toFixed(0) +
      "/100.</strong> " + verdict);
    lines.push(t.name + " (" + t.symbol + ") trades at a " + fmtUsd(t.marketCap) +
      " market cap with " + fmtUsd(t.volume24h) + " of 24h volume (" +
      (t.volMcap * 100).toFixed(1) + "% turnover). Price is " + fmtPct(t.change24h) +
      " on the day and " + fmtPct(t.change7d) + " on the week; the 7-day trend slope is " +
      fmtPct(t.stats.slopePctPerDay) + "/day, giving a momentum score of " + s.momentum.toFixed(0) + ".");
    lines.push("Liquidity scores " + s.liquidity.toFixed(0) + " and realised volatility is " +
      t.stats.volDailyPct.toFixed(1) + "%/day (quality " + s.volatility.toFixed(0) +
      "), with a worst 7-day drawdown of " + t.stats.maxDrawdownPct.toFixed(0) + "%.");
    lines.push("Composite risk is " + s.risk.toFixed(0) + "/100. " +
      (s.risk >= 65 ? "Position sizing must be small and exits pre-planned."
        : s.risk >= 45 ? "Normal long-tail caution applies."
        : "Structurally cleaner than most of the long tail."));
    if (t.tags.indexOf("trending") >= 0) {
      lines.push("It is currently on CoinGecko's trending list — attention is arriving; the agent treats that as confirmation, not a reason to chase.");
    }
    return lines.map(function (l) { return "<p>" + l + "</p>"; }).join("");
  }

  /* ---------------- Paper portfolio ----------------
   * Virtual $10,000. Allocation: top-alpha tokens passing a risk cap,
   * weighted by alpha, max 20% each, min 5% to count as a position.
   * Pure simulation — this module cannot place orders or sign anything.
   */
  var PAPER_START = 10000;

  function newPaperPortfolio() {
    return { cash: PAPER_START, positions: {}, equityHistory: [PAPER_START], trades: 0 };
  }

  function portfolioValue(paper, priceById) {
    var total = paper.cash;
    Object.keys(paper.positions).forEach(function (id) {
      var pos = paper.positions[id];
      var price = priceById[id] != null ? priceById[id] : pos.entryPrice;
      total += pos.qty * price;
    });
    return total;
  }

  function agentAllocate(scored) {
    var eligible = scored.filter(function (t) {
      return t.scores.risk <= 68 && t.scores.liquidity >= 30 && t.price > 0;
    }).slice(0, 8);
    if (eligible.length === 0) return [];
    var totalAlpha = eligible.reduce(function (a, t) { return a + t.scores.alpha; }, 0);
    var weights = eligible.map(function (t) {
      return { token: t, weight: Math.min(0.20, t.scores.alpha / totalAlpha) };
    });
    var sum = weights.reduce(function (a, w) { return a + w.weight; }, 0);
    // Keep a cash buffer when the universe looks risky overall.
    var avgRisk = eligible.reduce(function (a, t) { return a + t.scores.risk; }, 0) / eligible.length;
    var invested = avgRisk > 55 ? 0.75 : 0.92;
    return weights
      .map(function (w) { return { token: w.token, weight: (w.weight / sum) * invested }; })
      .filter(function (w) { return w.weight >= 0.04; });
  }

  /** Rebalance the paper portfolio to the agent's target allocation. */
  function rebalance(paper, scored) {
    var priceById = {};
    scored.forEach(function (t) { priceById[t.id] = t.price; });
    var equity = portfolioValue(paper, priceById);
    var targets = agentAllocate(scored);
    var newPositions = {};
    var invested = 0;
    targets.forEach(function (w) {
      var usd = equity * w.weight;
      invested += usd;
      var old = paper.positions[w.token.id];
      newPositions[w.token.id] = {
        id: w.token.id, symbol: w.token.symbol, name: w.token.name,
        qty: usd / w.token.price,
        entryPrice: old ? old.entryPrice : w.token.price,
        targetWeight: w.weight
      };
    });
    paper.positions = newPositions;
    paper.cash = equity - invested;
    paper.trades++;
    return targets;
  }

  global.TailScopeAgent = {
    scoreToken: scoreToken,
    scoreUniverse: scoreUniverse,
    detectAnomalies: detectAnomalies,
    writeBrief: writeBrief,
    fmtPct: fmtPct,
    fmtUsd: fmtUsd,
    PAPER_START: PAPER_START,
    newPaperPortfolio: newPaperPortfolio,
    portfolioValue: portfolioValue,
    agentAllocate: agentAllocate,
    rebalance: rebalance
  };
})(window);
