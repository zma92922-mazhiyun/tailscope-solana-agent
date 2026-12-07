/* TailScope — UI orchestration.
 * Scan cycle: fetch universe (CoinGecko or demo) → score → detect anomalies
 * → rank → brief → mark paper portfolio. Every step is written to the agent
 * activity log so judges can watch the agent reason, not just see results.
 */
(function () {
  "use strict";

  var API = window.TailScopeAPI;
  var Agent = window.TailScopeAgent;
  var Charts = window.TailScopeCharts;

  var state = {
    cycle: 0,
    scored: [],
    alerts: [],
    selectedId: null,
    filter: "all",
    source: "demo",
    scanning: false,
    paper: Agent.newPaperPortfolio(),
    autoTimer: null
  };

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function fmtPrice(p) {
    if (!(p > 0)) return "—";
    if (p >= 100) return "$" + p.toFixed(2);
    if (p >= 1) return "$" + p.toFixed(3);
    if (p >= 0.01) return "$" + p.toFixed(4);
    return "$" + p.toPrecision(3);
  }
  function pctCell(p) {
    var cls = p > 0.05 ? "pos" : p < -0.05 ? "neg" : "flat";
    return '<span class="' + cls + '">' + Agent.fmtPct(p) + "</span>";
  }
  function iconColor(symbol) {
    var hues = [160, 265, 200, 25, 330, 45, 190, 290];
    var h = 0;
    for (var i = 0; i < symbol.length; i++) h = (h * 31 + symbol.charCodeAt(i)) % hues.length;
    return "hsl(" + hues[h] + ",85%,68%)";
  }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  /* ---------------- agent log ---------------- */
  function log(step, text, kind) {
    var li = document.createElement("li");
    if (kind) li.className = kind;
    var time = document.createElement("time");
    time.textContent = new Date().toLocaleTimeString([], { hour12: false });
    var s = document.createElement("span");
    s.className = "step"; s.textContent = step;
    var body = document.createElement("span");
    body.textContent = text;
    li.appendChild(time); li.appendChild(s); li.appendChild(body);
    var list = $("agentLog");
    list.insertBefore(li, list.firstChild);
    while (list.children.length > 60) list.removeChild(list.lastChild);
  }

  /* ---------------- rendering ---------------- */
  function renderMode() {
    var badge = $("modeBadge");
    if (state.source === "live") {
      badge.textContent = "● LIVE · COINGECKO";
      badge.className = "badge badge-live";
      $("statSource").textContent = "CoinGecko API";
    } else {
      badge.textContent = "● DEMO DATA (SIMULATED)";
      badge.className = "badge badge-mock";
      $("statSource").textContent = "Simulated universe";
    }
  }

  function tagHtml(t) {
    var out = "";
    if (t.tags.indexOf("trending") >= 0) out += '<span class="tag tag-trending">🔥 trending</span>';
    if (t.tags.indexOf("new") >= 0) out += '<span class="tag tag-new">✦ small-cap</span>';
    if (state.alerts.some(function (a) { return a.token.id === t.id && a.severity !== "info"; })) {
      out += '<span class="tag tag-anomaly">⚠ anomaly</span>';
    }
    if (t.scores.risk <= 35) out += '<span class="tag tag-safe">🛡 lower risk</span>';
    return out;
  }

  function visibleTokens() {
    switch (state.filter) {
      case "trending": return state.scored.filter(function (t) { return t.tags.indexOf("trending") >= 0; });
      case "new": return state.scored.filter(function (t) { return t.tags.indexOf("new") >= 0; });
      case "anomaly": {
        var ids = {};
        state.alerts.forEach(function (a) { if (a.severity !== "info") ids[a.token.id] = true; });
        return state.scored.filter(function (t) { return ids[t.id]; });
      }
      case "safe": return state.scored.filter(function (t) { return t.scores.risk <= 40; });
      default: return state.scored;
    }
  }

  function renderWatchlist() {
    var body = $("watchBody");
    body.innerHTML = "";
    var rows = visibleTokens();
    if (rows.length === 0) {
      body.innerHTML = '<tr><td colspan="9" class="empty-note">No tokens match this filter this cycle.</td></tr>';
      return;
    }
    rows.forEach(function (t) {
      var rank = state.scored.indexOf(t) + 1;
      var tr = document.createElement("tr");
      if (t.id === state.selectedId) tr.className = "selected";
      tr.tabIndex = 0;
      tr.setAttribute("aria-label", t.name + ", alpha score " + Math.round(t.scores.alpha));
      tr.innerHTML =
        "<td>" + rank + "</td>" +
        '<td><div class="token-cell">' +
          '<span class="token-icon" style="background:' + iconColor(t.symbol) + '">' + esc(t.symbol.slice(0, 4)) + "</span>" +
          "<span><span class=\"token-name\">" + esc(t.name) + "</span> " +
          '<span class="token-sym">' + esc(t.symbol) + "</span>" + tagHtml(t) + "</span>" +
        "</div></td>" +
        "<td>" + fmtPrice(t.price) + "</td>" +
        "<td>" + pctCell(t.change24h) + "</td>" +
        "<td>" + pctCell(t.change7d) + "</td>" +
        "<td>" + Agent.fmtUsd(t.marketCap) + "</td>" +
        "<td>" + (t.volMcap * 100).toFixed(1) + "%</td>" +
        '<td class="spark-cell"></td>' +
        '<td class="alpha-cell"><span class="alpha-num">' + t.scores.alpha.toFixed(0) + "</span>" +
          '<div class="alpha-bar"><div class="alpha-fill" style="width:' + t.scores.alpha.toFixed(0) + '%"></div></div></td>';
      tr.querySelector(".spark-cell").appendChild(
        Charts.sparkline(t.series7d, t.change7d >= 0));
      tr.addEventListener("click", function () { selectToken(t.id, true); });
      tr.addEventListener("keydown", function (e) {
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); selectToken(t.id, true); }
      });
      body.appendChild(tr);
    });
  }

  function scoreBar(label, value, color) {
    return '<div class="score-row"><span class="lbl">' + label + "</span>" +
      '<span class="score-track"><span class="score-fill" style="display:block;width:' +
      value.toFixed(0) + "%;background:" + color + '"></span></span>' +
      '<span class="score-val">' + value.toFixed(0) + "</span></div>";
  }

  function renderDetail() {
    var t = state.scored.filter(function (x) { return x.id === state.selectedId; })[0] || state.scored[0];
    if (!t) return;
    state.selectedId = t.id;
    var rank = state.scored.indexOf(t) + 1;
    $("detailTitle").textContent = t.name + " (" + t.symbol + ") — agent brief";
    $("detailBadges").innerHTML = tagHtml(t);
    $("detailPrice").textContent = fmtPrice(t.price);
    $("detailChange").innerHTML = pctCell(t.change24h) + " 24h · " + pctCell(t.change7d) + " 7d";
    Charts.mainChart($("detailChart"), t.series7d, t.change7d >= 0);
    $("scoreBars").innerHTML =
      scoreBar("Alpha (composite)", t.scores.alpha, "linear-gradient(90deg,#9945ff,#38bdf8,#14f195)") +
      scoreBar("Momentum", t.scores.momentum, "#38bdf8") +
      scoreBar("Liquidity", t.scores.liquidity, "#14f195") +
      scoreBar("Volatility quality", t.scores.volatility, "#fbbf24") +
      scoreBar("Risk (lower=safer)", t.scores.risk, "#f87171");
    $("detailBrief").innerHTML = Agent.writeBrief(
      Object.assign({}, t, { name: esc(t.name), symbol: esc(t.symbol) }),
      rank, state.scored.length);
    $("detailRisks").innerHTML = t.flags.map(function (f) {
      return '<li class="' + (f.level === "ok" ? "ok" : "") + '">' + esc(f.text) + "</li>";
    }).join("");
  }

  function renderAlerts() {
    var list = $("alertsList");
    $("alertsHint").textContent = state.alerts.length + " this cycle";
    if (state.alerts.length === 0) {
      list.innerHTML = '<li class="empty-note">No anomalies detected. The long tail is quiet — for now.</li>';
      return;
    }
    list.innerHTML = state.alerts.map(function (a) {
      var cls = a.severity === "high" ? "alert high" : a.severity === "info" ? "alert info" : "alert";
      return '<li class="' + cls + '"><strong>' + esc(a.title) + "</strong><span>" + esc(a.detail) + "</span></li>";
    }).join("");
  }

  function priceById() {
    var map = {};
    state.scored.forEach(function (t) { map[t.id] = t.price; });
    return map;
  }

  function renderPaper() {
    var prices = priceById();
    var equity = Agent.portfolioValue(state.paper, prices);
    var pnl = equity - Agent.PAPER_START;
    var pnlPct = (pnl / Agent.PAPER_START) * 100;
    $("kpiPaper").textContent = "$" + equity.toLocaleString(undefined, { maximumFractionDigits: 0 });
    $("kpiPaperSub").innerHTML = "virtual $10,000 start · " + pctCell(pnlPct) + " (" +
      (pnl >= 0 ? "+" : "−") + "$" + Math.abs(pnl).toFixed(0) + ")";
    Charts.equityChart($("equityChart"), state.paper.equityHistory, Agent.PAPER_START);
    $("paperSummary").innerHTML =
      "<span>Equity <strong>$" + equity.toLocaleString(undefined, { maximumFractionDigits: 0 }) + "</strong></span>" +
      "<span>Cash <strong>$" + state.paper.cash.toLocaleString(undefined, { maximumFractionDigits: 0 }) + "</strong></span>" +
      "<span>Positions <strong>" + Object.keys(state.paper.positions).length + "</strong></span>" +
      "<span>Rebalances <strong>" + state.paper.trades + "</strong></span>";
    var body = $("paperBody");
    var ids = Object.keys(state.paper.positions);
    if (ids.length === 0) {
      body.innerHTML = '<tr><td colspan="5" class="empty-note">No positions yet — run a scan and the agent allocates automatically.</td></tr>';
      return;
    }
    body.innerHTML = ids.map(function (id) {
      var pos = state.paper.positions[id];
      var now = prices[id] != null ? prices[id] : pos.entryPrice;
      var value = pos.qty * now;
      var posPnl = ((now - pos.entryPrice) / pos.entryPrice) * 100;
      return "<tr><td><strong>" + esc(pos.symbol) + '</strong> <span class="token-sym">' + esc(pos.name) + "</span></td>" +
        "<td>" + (equity > 0 ? ((value / equity) * 100).toFixed(1) : "0") + "%</td>" +
        "<td>" + fmtPrice(pos.entryPrice) + "</td>" +
        "<td>" + fmtPrice(now) + "</td>" +
        "<td>" + pctCell(posPnl) + "</td></tr>";
    }).join("");
  }

  function renderKpis() {
    $("kpiUniverse").textContent = state.scored.length;
    if (state.scored.length) {
      var momenta = state.scored.map(function (t) { return t.scores.momentum; })
        .sort(function (a, b) { return a - b; });
      $("kpiMomentum").textContent = momenta[Math.floor(momenta.length / 2)].toFixed(0);
    }
    $("kpiAlerts").textContent = state.alerts.length;
    $("statCycle").textContent = state.cycle;
    $("statScanned").textContent = state.scored.length;
    $("statAnomalies").textContent = state.alerts.length;
  }

  function renderAll() {
    renderMode(); renderKpis(); renderWatchlist(); renderDetail(); renderAlerts(); renderPaper();
  }

  function selectToken(id, fetchChart) {
    state.selectedId = id;
    renderWatchlist(); renderDetail();
    if (fetchChart && state.source === "live") {
      API.fetchMarketChart(id).then(function (series) {
        if (!series || state.selectedId !== id) return;
        var t = state.scored.filter(function (x) { return x.id === id; })[0];
        if (t) { t.series7d = series; renderDetail(); }
      });
    }
  }

  /* ---------------- scan cycle ---------------- */
  function runScan(reason) {
    if (state.scanning) return Promise.resolve();
    state.scanning = true;
    $("scanBtn").disabled = true;
    $("agentPulse").classList.add("busy");
    $("agentState").textContent = "scanning the long tail…";
    var first = state.cycle === 0;
    state.cycle++;

    log("SCAN", "Cycle " + state.cycle + " started (" + reason + "). Checking data source…");
    return API.fetchUniverse(first).then(function (result) {
      state.source = result.source;
      log("DATA", result.note, result.source === "live" ? "good" : "warn");
      return sleep(180).then(function () { return result; });
    }).then(function (result) {
      log("SCORE", "Scoring " + result.tokens.length +
        " Solana-ecosystem tokens: momentum, liquidity, volatility quality, risk.");
      state.scored = Agent.scoreUniverse(result.tokens);
      return sleep(220);
    }).then(function () {
      state.alerts = Agent.detectAnomalies(state.scored);
      log("ALERT", state.alerts.length + " anomalies flagged (price shocks, volume spikes, extreme risk).",
        state.alerts.length ? "warn" : "good");
      var top = state.scored[0];
      if (top) {
        log("RANK", "Top alpha: " + top.symbol + " (" + top.scores.alpha.toFixed(0) +
          ") — momentum " + top.scores.momentum.toFixed(0) +
          ", liquidity " + top.scores.liquidity.toFixed(0) +
          ", risk " + top.scores.risk.toFixed(0) + ".", "good");
      }
      if (!state.selectedId && top) state.selectedId = top.id;
      return sleep(160);
    }).then(function () {
      // Mark paper portfolio; auto-allocate on first scan.
      if (Object.keys(state.paper.positions).length === 0 && state.paper.cash > 0) {
        var targets = Agent.rebalance(state.paper, state.scored);
        log("PAPER", "Initial allocation: " + targets.map(function (w) {
          return w.token.symbol + " " + (w.weight * 100).toFixed(0) + "%";
        }).join(", ") + " (risk-capped, simulation only).", "good");
      }
      var equity = Agent.portfolioValue(state.paper, priceById());
      state.paper.equityHistory.push(equity);
      if (state.paper.equityHistory.length > 120) state.paper.equityHistory.shift();
      log("DONE", "Cycle " + state.cycle + " complete. Paper equity $" +
        equity.toLocaleString(undefined, { maximumFractionDigits: 0 }) + ".");
      renderAll();
    }).catch(function (err) {
      log("ERROR", "Scan failed: " + err.message, "warn");
    }).then(function () {
      state.scanning = false;
      $("scanBtn").disabled = false;
      $("agentPulse").classList.remove("busy");
      $("agentState").textContent = "watching · next auto-scan in 60s";
    });
  }

  /* ---------------- paper actions ---------------- */
  function paperBuy() {
    var t = state.scored.filter(function (x) { return x.id === state.selectedId; })[0];
    if (!t) return;
    var usd = Math.min(500, state.paper.cash);
    if (usd <= 0) { log("PAPER", "No virtual cash left — rebalance or reset first.", "warn"); return; }
    var pos = state.paper.positions[t.id];
    if (pos) {
      var totalQty = pos.qty + usd / t.price;
      pos.entryPrice = ((pos.qty * pos.entryPrice) + usd) / totalQty;
      pos.qty = totalQty;
    } else {
      state.paper.positions[t.id] = {
        id: t.id, symbol: t.symbol, name: t.name,
        qty: usd / t.price, entryPrice: t.price, targetWeight: 0
      };
    }
    state.paper.cash -= usd;
    log("PAPER", "Manual paper-buy: $" + usd.toFixed(0) + " of " + t.symbol + " at " + fmtPrice(t.price) + ".");
    renderPaper();
  }

  function paperSell() {
    var t = state.scored.filter(function (x) { return x.id === state.selectedId; })[0];
    if (!t || !state.paper.positions[t.id]) {
      log("PAPER", "No paper position in the selected token.", "warn"); return;
    }
    var pos = state.paper.positions[t.id];
    var proceeds = pos.qty * t.price;
    state.paper.cash += proceeds;
    delete state.paper.positions[t.id];
    log("PAPER", "Paper-sold " + t.symbol + " for $" + proceeds.toFixed(0) + " virtual.", "good");
    renderPaper();
  }

  /* ---------------- wallet inspector ---------------- */
  function renderWallet(result) {
    var box = $("walletResult");
    if (result.error) { box.textContent = result.error; return; }
    var bySymbol = {};
    state.scored.forEach(function (t) { bySymbol[t.symbol] = t; });
    var html = '<p class="sol-line"><strong>' + result.sol.toFixed(4) + " SOL</strong> · " +
      result.tokenAccounts.length + " token account(s) with balance</p>" +
      '<p class="hint">' + esc(result.note) + " Address: <code>" + esc(result.address) + "</code></p>";
    if (result.tokenAccounts.length) {
      html += '<div class="holdings">' + result.tokenAccounts.slice(0, 12).map(function (a) {
        var known = a.symbolHint && bySymbol[a.symbolHint];
        var label = a.symbolHint || (a.mint.slice(0, 4) + "…" + a.mint.slice(-4));
        var extra = known
          ? " · alpha " + known.scores.alpha.toFixed(0) + " · risk " + known.scores.risk.toFixed(0)
          : "";
        return '<span class="holding"><strong>' + esc(label) + "</strong> " +
          a.amount.toLocaleString(undefined, { maximumFractionDigits: 2 }) + esc(extra) + "</span>";
      }).join("") + "</div>";
    }
    html += '<p class="hint">Read-only inspection. TailScope never connects a wallet, requests a signature, or moves funds.</p>';
    box.innerHTML = html;
    log("WALLET", "Inspected public address " + result.address.slice(0, 6) + "…" +
      result.address.slice(-4) + " (" + result.source + "): " + result.sol.toFixed(3) +
      " SOL, " + result.tokenAccounts.length + " token accounts.");
  }

  /* ---------------- wiring ---------------- */
  function init() {
    $("scanBtn").addEventListener("click", function () { runScan("manual"); });
    document.querySelectorAll(".chip").forEach(function (chip) {
      chip.addEventListener("click", function () {
        document.querySelectorAll(".chip").forEach(function (c) { c.classList.remove("chip-active"); });
        chip.classList.add("chip-active");
        state.filter = chip.getAttribute("data-filter");
        renderWatchlist();
      });
    });
    $("paperBuyBtn").addEventListener("click", paperBuy);
    $("paperSellBtn").addEventListener("click", paperSell);
    $("rebalanceBtn").addEventListener("click", function () {
      var targets = Agent.rebalance(state.paper, state.scored);
      log("PAPER", "Agent rebalanced to " + targets.map(function (w) {
        return w.token.symbol + " " + (w.weight * 100).toFixed(0) + "%";
      }).join(", ") + ".", "good");
      renderPaper();
    });
    $("resetPaperBtn").addEventListener("click", function () {
      state.paper = Agent.newPaperPortfolio();
      log("PAPER", "Paper portfolio reset to $10,000 virtual.");
      runScan("paper reset");
    });
    $("walletForm").addEventListener("submit", function (e) {
      e.preventDefault();
      var addr = $("walletInput").value;
      $("walletResult").textContent = "Querying Solana RPC (read-only)…";
      API.inspectWallet(addr).then(renderWallet);
    });
    $("walletDemoBtn").addEventListener("click", function () {
      $("walletResult").textContent = "Loading demo wallet view…";
      API.demoWallet().then(renderWallet);
    });

    // Settings modal
    var modal = $("settingsModal");
    function openSettings() {
      var s = API.getSettings();
      $("apiKeyInput").value = s.key;
      $("apiPlanSelect").value = s.plan;
      $("forceDemoCheck").checked = s.forceDemo;
      modal.hidden = false;
    }
    $("settingsBtn").addEventListener("click", openSettings);
    $("settingsClose").addEventListener("click", function () { modal.hidden = true; });
    modal.addEventListener("click", function (e) { if (e.target === modal) modal.hidden = true; });
    $("settingsSave").addEventListener("click", function () {
      API.saveSettings({
        key: $("apiKeyInput").value.trim(),
        plan: $("apiPlanSelect").value,
        forceDemo: $("forceDemoCheck").checked
      });
      modal.hidden = true;
      log("CONFIG", "API settings saved locally. Rescanning…");
      state.cycle = 0;
      runScan("settings change");
    });
    $("settingsClear").addEventListener("click", function () {
      $("apiKeyInput").value = "";
      API.saveSettings({ key: "", plan: $("apiPlanSelect").value, forceDemo: $("forceDemoCheck").checked });
      log("CONFIG", "API key cleared from this browser.");
    });

    // Clock + auto-scan
    function tickClock() {
      $("clock").textContent = new Date().toLocaleTimeString([], { hour12: false });
    }
    tickClock(); setInterval(tickClock, 1000);
    state.autoTimer = setInterval(function () {
      if ($("autoScan").checked && !document.hidden) runScan("auto");
    }, 60000);

    window.addEventListener("resize", function () {
      if (state.scored.length) { renderDetail(); renderPaper(); }
    });

    log("BOOT", "TailScope agent online. Universe: Solana-ecosystem long tail via CoinGecko.");
    log("SAFE", "Paper trading only. No wallet connection, no signing, no real orders — by design.");
    runScan("startup");
  }

  document.addEventListener("DOMContentLoaded", init);
})();
