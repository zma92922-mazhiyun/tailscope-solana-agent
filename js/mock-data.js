/* TailScope — simulated demo universe.
 *
 * Used when no CoinGecko API key is configured, when the public endpoints are
 * rate-limited, or when "Force demo data" is on (offline-safe presentations).
 * Prices are SIMULATED and clearly labelled as such in the UI. Token names are
 * real Solana-ecosystem projects so the demo reads realistically; every number
 * is generated locally by a seeded random walk and drifts a little on each
 * scan cycle so the dashboard stays alive during a demo.
 */
(function (global) {
  "use strict";

  // Deterministic RNG so every fresh load starts from the same universe.
  function mulberry32(seed) {
    return function () {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // id (CoinGecko-style), symbol, name, base price USD, market cap USD,
  // 24h volume USD, daily volatility, 7d drift, tags
  var UNIVERSE = [
    ["jupiter-exchange-solana", "JUP", "Jupiter", 0.82, 2.4e9, 1.8e8, 0.045, 0.06, ["trending"]],
    ["pyth-network", "PYTH", "Pyth Network", 0.19, 1.1e9, 9.5e7, 0.05, 0.03, []],
    ["raydium", "RAY", "Raydium", 2.35, 6.2e8, 7.8e7, 0.055, 0.11, ["trending"]],
    ["orca", "ORCA", "Orca", 3.10, 2.1e8, 1.9e7, 0.04, -0.02, []],
    ["jito-governance-token", "JTO", "Jito", 2.60, 8.4e8, 6.1e7, 0.05, 0.08, []],
    ["kamino", "KMNO", "Kamino", 0.11, 2.6e8, 2.4e7, 0.06, 0.14, ["trending"]],
    ["drift-protocol", "DRIFT", "Drift Protocol", 0.62, 1.9e8, 1.6e7, 0.065, -0.05, []],
    ["bonk", "BONK", "Bonk", 0.000021, 1.5e9, 2.2e8, 0.07, 0.18, ["trending"]],
    ["dogwifcoin", "WIF", "dogwifhat", 1.45, 1.45e9, 1.6e8, 0.075, -0.09, []],
    ["popcat", "POPCAT", "Popcat", 0.48, 4.7e8, 5.2e7, 0.08, 0.22, ["trending"]],
    ["book-of-meme", "BOME", "Book of Meme", 0.0062, 4.3e8, 4.4e7, 0.085, -0.16, []],
    ["cat-in-a-dogs-world", "MEW", "cat in a dogs world", 0.0038, 3.4e8, 2.9e7, 0.07, 0.05, []],
    ["helium", "HNT", "Helium", 3.40, 6.0e8, 1.4e7, 0.04, 0.02, []],
    ["io-net", "IO", "io.net", 0.72, 3.1e8, 2.1e7, 0.065, -0.12, []],
    ["tensor", "TNSR", "Tensor", 0.34, 1.2e8, 8.5e6, 0.06, 0.09, []],
    ["zeus-network", "ZEUS", "Zeus Network", 0.28, 7.5e7, 5.6e6, 0.07, 0.27, ["new"]],
    ["marinade", "MNDE", "Marinade", 0.16, 5.8e7, 3.9e6, 0.045, 0.01, []],
    ["step-finance", "STEP", "Step Finance", 0.045, 3.2e7, 1.8e6, 0.06, -0.04, []],
    ["samoyedcoin", "SAMO", "Samoyedcoin", 0.0045, 2.4e7, 2.6e6, 0.09, 0.31, ["new"]],
    ["bonfida", "FIDA", "Bonfida", 0.38, 1.9e7, 1.1e6, 0.055, -0.07, []],
    ["star-atlas", "ATLAS", "Star Atlas", 0.0016, 1.4e7, 9.0e5, 0.08, 0.12, ["new"]],
    ["polis", "POLIS", "Star Atlas DAO", 0.09, 6.5e6, 4.2e5, 0.085, -0.21, ["new"]],
    ["grape-2", "GRAPE", "Grape", 0.012, 4.8e6, 6.8e5, 0.11, 0.44, ["new"]],
    ["uxd-stablecoin", "UXD", "UXD Protocol", 0.24, 2.9e6, 1.9e5, 0.05, 0.03, ["new"]],
    ["lifinity", "LFNTY", "Lifinity", 0.85, 3.6e6, 2.4e5, 0.06, -0.03, ["new"]],
    ["saros-finance", "SAROS", "Saros", 0.055, 5.4e6, 7.7e5, 0.095, 0.19, ["new"]],
    ["cheems-2", "CHEEMS", "Cheems", 0.0000009, 8.8e6, 3.1e6, 0.13, 0.58, ["new"]],
    ["retardio", "RETARDIO", "Retardio", 0.072, 7.1e7, 9.8e6, 0.10, -0.28, []]
  ];

  var HOURS_7D = 168;

  function buildSeries(rng, endPrice, dailyVol, drift7d) {
    // Random walk backwards from the current price so the series ends "now".
    var hourlyVol = dailyVol / Math.sqrt(24);
    var hourlyDrift = Math.log(1 + drift7d) / HOURS_7D;
    var points = new Array(HOURS_7D + 1);
    points[HOURS_7D] = endPrice;
    for (var i = HOURS_7D; i > 0; i--) {
      var shock = (rng() + rng() + rng() - 1.5) / 1.5; // approx-normal in [-1,1]
      points[i - 1] = points[i] / Math.exp(hourlyDrift + shock * hourlyVol * 1.7);
    }
    return points;
  }

  var state = null;

  function init() {
    var rng = mulberry32(20261207);
    state = UNIVERSE.map(function (u) {
      var series = buildSeries(rng, u[3], u[6], u[7]);
      return {
        id: u[0], symbol: u[1], name: u[2],
        price: u[3], marketCap: u[4], volume24h: u[5],
        dailyVol: u[6], tags: u[8].slice(),
        series7d: series,
        athChangePct: -(35 + rng() * 60),
        simulated: true
      };
    });
    return snapshot();
  }

  function pctChange(series, hoursAgo) {
    var then = series[Math.max(0, series.length - 1 - hoursAgo)];
    return then > 0 ? ((series[series.length - 1] - then) / then) * 100 : 0;
  }

  function snapshot() {
    return state.map(function (t) {
      return {
        id: t.id, symbol: t.symbol, name: t.name,
        price: t.price, marketCap: t.marketCap, volume24h: t.volume24h,
        change24h: pctChange(t.series7d, 24),
        change7d: pctChange(t.series7d, HOURS_7D),
        series7d: t.series7d.slice(),
        athChangePct: t.athChangePct,
        tags: t.tags.slice(),
        simulated: true
      };
    });
  }

  // Advance the simulated market by one "scan tick" (~1h of market time).
  // Occasionally injects a volume/price anomaly so alerts fire in demos.
  var tickCount = 0;
  function tick() {
    if (!state) init();
    tickCount++;
    var rng = mulberry32(987654 + tickCount * 7919);
    state.forEach(function (t) {
      var shock = (rng() + rng() + rng() - 1.5) / 1.5;
      var move = shock * (t.dailyVol / Math.sqrt(24)) * 1.7;
      // Rare anomaly injection: ~1 token every couple of ticks.
      if (rng() < 0.018) {
        move += (rng() > 0.35 ? 1 : -1) * (0.06 + rng() * 0.10);
        t.volume24h *= 1.8 + rng() * 1.6;
      } else {
        t.volume24h *= 0.94 + rng() * 0.12;
      }
      t.price *= Math.exp(move);
      t.marketCap *= Math.exp(move);
      t.series7d.push(t.price);
      t.series7d.shift();
    });
    return snapshot();
  }

  global.TailScopeMock = { init: init, tick: tick, snapshot: snapshot };
})(window);
