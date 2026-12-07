/* TailScope — data layer.
 *
 * CoinGecko API usage (the hackathon's core requirement):
 *   GET /coins/markets?category=solana-ecosystem&sparkline=true
 *       -> the long-tail universe: price, market cap, 24h volume,
 *          24h/7d % change and a 7-day sparkline per token.
 *   GET /search/trending
 *       -> cross-referenced against the universe to tag 🔥 Trending.
 *   GET /coins/{id}/market_chart?days=7   (on demand, detail view)
 *       -> full-resolution 7-day series for the selected token.
 *
 * Auth modes:
 *   - No key: public endpoints (low rate limit). Any failure (429, offline,
 *     CORS) falls back to the simulated demo universe, clearly labelled.
 *   - Demo key:  https://api.coingecko.com/api/v3     + x-cg-demo-api-key
 *   - Analyst/Pro key: https://pro-api.coingecko.com/api/v3 + x-cg-pro-api-key
 * Keys live only in localStorage and are sent only to CoinGecko.
 *
 * Solana usage (read-only, no wallet connection, no signing):
 *   JSON-RPC getBalance + getTokenAccountsByOwner against a public endpoint
 *   to inspect a pasted public address. Falls back to a demo wallet view if
 *   the RPC is unreachable.
 */
(function (global) {
  "use strict";

  var LS_KEY = "tailscope.cgKey";
  var LS_PLAN = "tailscope.cgPlan";
  var LS_FORCE_DEMO = "tailscope.forceDemo";
  var SOLANA_RPC = "https://api.mainnet-beta.solana.com";
  var TOKEN_PROGRAM = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";

  function getSettings() {
    try {
      return {
        key: localStorage.getItem(LS_KEY) || "",
        plan: localStorage.getItem(LS_PLAN) || "demo",
        forceDemo: localStorage.getItem(LS_FORCE_DEMO) === "1"
      };
    } catch (e) {
      return { key: "", plan: "demo", forceDemo: false };
    }
  }

  function saveSettings(s) {
    try {
      if (s.key) localStorage.setItem(LS_KEY, s.key); else localStorage.removeItem(LS_KEY);
      localStorage.setItem(LS_PLAN, s.plan || "demo");
      localStorage.setItem(LS_FORCE_DEMO, s.forceDemo ? "1" : "0");
    } catch (e) { /* private mode: settings just won't persist */ }
  }

  function cgBase(plan) {
    return plan === "pro"
      ? "https://pro-api.coingecko.com/api/v3"
      : "https://api.coingecko.com/api/v3";
  }

  function cgFetch(path, settings) {
    var headers = { accept: "application/json" };
    if (settings.key) {
      if (settings.plan === "pro") headers["x-cg-pro-api-key"] = settings.key;
      else headers["x-cg-demo-api-key"] = settings.key;
    }
    var ctrl = ("AbortController" in global) ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 12000) : null;
    return fetch(cgBase(settings.plan) + path, {
      headers: headers,
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      if (timer) clearTimeout(timer);
      if (!res.ok) throw new Error("CoinGecko HTTP " + res.status);
      return res.json();
    }, function (err) {
      if (timer) clearTimeout(timer);
      throw err;
    });
  }

  function downsample(series, target) {
    if (!series || series.length <= target) return series || [];
    var out = [], step = (series.length - 1) / (target - 1);
    for (var i = 0; i < target; i++) out.push(series[Math.round(i * step)]);
    return out;
  }

  function normalizeMarketRow(row, trendingIds) {
    var spark = (row.sparkline_in_7d && row.sparkline_in_7d.price) || [];
    var tags = [];
    if (trendingIds && trendingIds[row.id]) tags.push("trending");
    if ((row.market_cap || 0) > 0 && row.market_cap < 1e8) tags.push("new");
    return {
      id: row.id,
      symbol: (row.symbol || "").toUpperCase(),
      name: row.name || row.id,
      price: row.current_price || 0,
      marketCap: row.market_cap || 0,
      volume24h: row.total_volume || 0,
      change24h: row.price_change_percentage_24h_in_currency != null
        ? row.price_change_percentage_24h_in_currency
        : (row.price_change_percentage_24h || 0),
      change7d: row.price_change_percentage_7d_in_currency || 0,
      series7d: downsample(spark, 169),
      athChangePct: row.ath_change_percentage != null ? row.ath_change_percentage : null,
      image: row.image || null,
      tags: tags,
      simulated: false
    };
  }

  /**
   * Fetch the Solana-ecosystem universe.
   * Resolves to { tokens, source: "live"|"demo", note } — never rejects;
   * the agent degrades to demo data instead of breaking.
   */
  function fetchUniverse(isFirstScan) {
    var settings = getSettings();
    if (settings.forceDemo) {
      return Promise.resolve({
        tokens: isFirstScan ? global.TailScopeMock.init() : global.TailScopeMock.tick(),
        source: "demo",
        note: "Demo mode forced in settings — simulated prices."
      });
    }
    var marketsPath = "/coins/markets?vs_currency=usd&category=solana-ecosystem" +
      "&order=volume_desc&per_page=60&page=1&sparkline=true" +
      "&price_change_percentage=24h,7d";
    return Promise.all([
      cgFetch(marketsPath, settings),
      cgFetch("/search/trending", settings).catch(function () { return null; })
    ]).then(function (results) {
      var rows = results[0], trending = results[1];
      if (!Array.isArray(rows) || rows.length === 0) throw new Error("Empty market response");
      var trendingIds = {};
      if (trending && Array.isArray(trending.coins)) {
        trending.coins.forEach(function (c) {
          if (c && c.item && c.item.id) trendingIds[c.item.id] = true;
        });
      }
      // Long-tail focus: drop the mega-caps (SOL itself, stablecoins, wrapped
      // assets) — the agent hunts below the top of the book.
      var EXCLUDE = {
        "solana": 1, "usd-coin": 1, "tether": 1, "wrapped-solana": 1,
        "jito-staked-sol": 1, "marinade-staked-sol": 1, "binance-staked-sol": 1,
        "wrapped-bitcoin": 1, "wrapped-ether": 1, "coinbase-wrapped-btc": 1
      };
      var tokens = rows
        .filter(function (r) { return !EXCLUDE[r.id] && r.current_price > 0; })
        .slice(0, 40)
        .map(function (r) { return normalizeMarketRow(r, trendingIds); });
      if (tokens.length < 5) throw new Error("Universe too small after filtering");
      return {
        tokens: tokens,
        source: "live",
        note: settings.key
          ? "Live CoinGecko data (" + (settings.plan === "pro" ? "Analyst/Pro" : "Demo") + " key)."
          : "Live CoinGecko public endpoints (no key — rate limits may apply)."
      };
    }).catch(function (err) {
      return {
        tokens: isFirstScan ? global.TailScopeMock.init() : global.TailScopeMock.tick(),
        source: "demo",
        note: "CoinGecko unreachable (" + err.message + ") — showing simulated demo data."
      };
    });
  }

  /** Full 7-day series for one token (detail view). Resolves to number[] | null. */
  function fetchMarketChart(id) {
    var settings = getSettings();
    if (settings.forceDemo) return Promise.resolve(null);
    return cgFetch("/coins/" + encodeURIComponent(id) +
      "/market_chart?vs_currency=usd&days=7", settings)
      .then(function (data) {
        if (!data || !Array.isArray(data.prices)) return null;
        return downsample(data.prices.map(function (p) { return p[1]; }), 337);
      })
      .catch(function () { return null; });
  }

  /* ---------------- Solana read-only RPC ---------------- */

  function isValidSolanaAddress(addr) {
    return typeof addr === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(addr.trim());
  }

  function rpc(method, params) {
    return fetch(SOLANA_RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: method, params: params })
    }).then(function (res) {
      if (!res.ok) throw new Error("RPC HTTP " + res.status);
      return res.json();
    }).then(function (json) {
      if (json.error) throw new Error(json.error.message || "RPC error");
      return json.result;
    });
  }

  /**
   * Inspect a public Solana address. Resolves to
   * { address, sol, tokenAccounts, source: "rpc"|"demo", note }.
   * Read-only: getBalance + getTokenAccountsByOwner. No signing, ever.
   */
  function inspectWallet(address) {
    address = (address || "").trim();
    if (!isValidSolanaAddress(address)) {
      return Promise.resolve({ error: "That doesn't look like a Solana public address (base58, 32–44 characters)." });
    }
    return Promise.all([
      rpc("getBalance", [address]),
      rpc("getTokenAccountsByOwner", [address, { programId: TOKEN_PROGRAM }, { encoding: "jsonParsed" }])
    ]).then(function (results) {
      var lamports = (results[0] && results[0].value) || 0;
      var accounts = ((results[1] && results[1].value) || [])
        .map(function (a) {
          var info = a.account && a.account.data && a.account.data.parsed &&
                     a.account.data.parsed.info;
          if (!info || !info.tokenAmount) return null;
          return {
            mint: info.mint,
            amount: info.tokenAmount.uiAmount || 0,
            decimals: info.tokenAmount.decimals
          };
        })
        .filter(function (a) { return a && a.amount > 0; })
        .sort(function (a, b) { return b.amount - a.amount; });
      return {
        address: address,
        sol: lamports / 1e9,
        tokenAccounts: accounts,
        source: "rpc",
        note: "Live read-only RPC (api.mainnet-beta.solana.com)."
      };
    }).catch(function (err) {
      return {
        address: address,
        sol: 12.483,
        tokenAccounts: [
          { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", amount: 4200, decimals: 6, symbolHint: "JUP" },
          { mint: "KMNo3nJsBXfCPoTVhZcXLW7RmTwTt4GVFE7suUBo9sS", amount: 18500, decimals: 6, symbolHint: "KMNO" },
          { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", amount: 12500000, decimals: 5, symbolHint: "BONK" }
        ],
        source: "demo",
        note: "Public RPC unreachable (" + err.message + ") — showing a demo wallet view."
      };
    });
  }

  /** Labelled demo wallet view (no RPC call) for offline presentations. */
  function demoWallet() {
    return Promise.resolve({
      address: "DemoWa11et1111111111111111111111111111111",
      sol: 12.483,
      tokenAccounts: [
        { mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN", amount: 4200, decimals: 6, symbolHint: "JUP" },
        { mint: "KMNo3nJsBXfCPoTVhZcXLW7RmTwTt4GVFE7suUBo9sS", amount: 18500, decimals: 6, symbolHint: "KMNO" },
        { mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263", amount: 12500000, decimals: 5, symbolHint: "BONK" }
      ],
      source: "demo",
      note: "Demo wallet view (simulated holdings, no RPC call)."
    });
  }

  global.TailScopeAPI = {
    getSettings: getSettings,
    saveSettings: saveSettings,
    fetchUniverse: fetchUniverse,
    fetchMarketChart: fetchMarketChart,
    inspectWallet: inspectWallet,
    demoWallet: demoWallet,
    isValidSolanaAddress: isValidSolanaAddress
  };
})(window);
