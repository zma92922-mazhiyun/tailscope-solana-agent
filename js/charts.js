/* TailScope — dependency-free canvas charts (offline-safe for demos). */
(function (global) {
  "use strict";

  function setupCanvas(canvas) {
    var dpr = global.devicePixelRatio || 1;
    var rect = canvas.getBoundingClientRect();
    var w = Math.max(280, Math.round(rect.width || canvas.width));
    var h = Math.round(w * (canvas.height / canvas.width));
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.height = h + "px";
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx: ctx, w: w, h: h };
  }

  function minMax(series) {
    var min = Infinity, max = -Infinity;
    series.forEach(function (v) { if (v < min) min = v; if (v > max) max = v; });
    if (min === max) { min *= 0.99; max *= 1.01; }
    var pad = (max - min) * 0.08;
    return { min: min - pad, max: max + pad };
  }

  function linePath(ctx, series, x0, y0, w, h, mm) {
    ctx.beginPath();
    series.forEach(function (v, i) {
      var x = x0 + (i / (series.length - 1)) * w;
      var y = y0 + h - ((v - mm.min) / (mm.max - mm.min)) * h;
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
  }

  /** Tiny inline sparkline rendered into a fresh canvas element. */
  function sparkline(series, up) {
    var canvas = document.createElement("canvas");
    canvas.className = "spark";
    canvas.width = 96; canvas.height = 30;
    canvas.style.width = "96px"; canvas.style.height = "30px";
    if (!series || series.length < 2) return canvas;
    var dpr = global.devicePixelRatio || 1;
    canvas.width = 96 * dpr; canvas.height = 30 * dpr;
    var ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var mm = minMax(series);
    var color = up ? "#14f195" : "#f87171";
    linePath(ctx, series, 2, 3, 92, 24, mm);
    ctx.strokeStyle = color; ctx.lineWidth = 1.6; ctx.lineJoin = "round"; ctx.stroke();
    // soft fill
    ctx.lineTo(94, 29); ctx.lineTo(2, 29); ctx.closePath();
    ctx.fillStyle = up ? "rgba(20,241,149,.13)" : "rgba(248,113,113,.13)";
    ctx.fill();
    return canvas;
  }

  function fmtAxisPrice(v) {
    if (v >= 100) return "$" + v.toFixed(0);
    if (v >= 1) return "$" + v.toFixed(2);
    if (v >= 0.01) return "$" + v.toFixed(3);
    return "$" + v.toPrecision(2);
  }

  /** Main 7-day chart with grid, gradient fill and end-point marker. */
  function mainChart(canvas, series, up) {
    if (!canvas || !series || series.length < 2) return;
    var s = setupCanvas(canvas), ctx = s.ctx;
    var padL = 64, padR = 14, padT = 14, padB = 26;
    var w = s.w - padL - padR, h = s.h - padT - padB;
    var mm = minMax(series);
    ctx.clearRect(0, 0, s.w, s.h);

    // grid + y labels
    ctx.font = "11px system-ui, sans-serif";
    ctx.textAlign = "right"; ctx.textBaseline = "middle";
    for (var g = 0; g <= 4; g++) {
      var val = mm.min + ((mm.max - mm.min) * g) / 4;
      var y = padT + h - (g / 4) * h;
      ctx.strokeStyle = "rgba(100,113,154,.18)";
      ctx.beginPath(); ctx.moveTo(padL, y); ctx.lineTo(padL + w, y); ctx.stroke();
      ctx.fillStyle = "#64719a";
      ctx.fillText(fmtAxisPrice(val), padL - 8, y);
    }
    // x labels: -7d … now
    ctx.textAlign = "center"; ctx.textBaseline = "top";
    ["-7d", "-5d", "-3d", "-1d", "now"].forEach(function (lbl, i) {
      ctx.fillText(lbl, padL + (i / 4) * w, padT + h + 7);
    });

    var color = up ? "#14f195" : "#f87171";
    var grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, up ? "rgba(20,241,149,.32)" : "rgba(248,113,113,.32)");
    grad.addColorStop(1, "rgba(20,241,149,0)");

    linePath(ctx, series, padL, padT, w, h, mm);
    ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineJoin = "round"; ctx.stroke();
    ctx.lineTo(padL + w, padT + h); ctx.lineTo(padL, padT + h); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();

    // end point
    var last = series[series.length - 1];
    var ey = padT + h - ((last - mm.min) / (mm.max - mm.min)) * h;
    ctx.beginPath(); ctx.arc(padL + w, ey, 4, 0, Math.PI * 2);
    ctx.fillStyle = color; ctx.fill();
    ctx.strokeStyle = "#0b0e14"; ctx.lineWidth = 2; ctx.stroke();
  }

  /** Paper-portfolio equity curve with $10,000 baseline. */
  function equityChart(canvas, history, startValue) {
    if (!canvas || !history || history.length === 0) return;
    var s = setupCanvas(canvas), ctx = s.ctx;
    var padL = 58, padR = 12, padT = 12, padB = 20;
    var w = s.w - padL - padR, h = s.h - padT - padB;
    var series = history.length === 1 ? [history[0], history[0]] : history;
    var mm = minMax(series.concat([startValue]));
    ctx.clearRect(0, 0, s.w, s.h);
    ctx.font = "11px system-ui, sans-serif";

    // baseline
    var by = padT + h - ((startValue - mm.min) / (mm.max - mm.min)) * h;
    ctx.setLineDash([5, 5]);
    ctx.strokeStyle = "rgba(147,160,189,.55)";
    ctx.beginPath(); ctx.moveTo(padL, by); ctx.lineTo(padL + w, by); ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = "#64719a"; ctx.textAlign = "right"; ctx.textBaseline = "middle";
    ctx.fillText("$" + startValue.toLocaleString(), padL - 7, by);
    ctx.fillText("$" + Math.round(mm.max).toLocaleString(), padL - 7, padT + 6);
    ctx.fillText("$" + Math.round(mm.min).toLocaleString(), padL - 7, padT + h - 6);

    var up = series[series.length - 1] >= startValue;
    var color = up ? "#14f195" : "#f87171";
    var grad = ctx.createLinearGradient(0, padT, 0, padT + h);
    grad.addColorStop(0, up ? "rgba(20,241,149,.30)" : "rgba(248,113,113,.30)");
    grad.addColorStop(1, "rgba(20,241,149,0)");
    linePath(ctx, series, padL, padT, w, h, mm);
    ctx.strokeStyle = color; ctx.lineWidth = 2.2; ctx.lineJoin = "round"; ctx.stroke();
    ctx.lineTo(padL + w, padT + h); ctx.lineTo(padL, padT + h); ctx.closePath();
    ctx.fillStyle = grad; ctx.fill();
  }

  global.TailScopeCharts = {
    sparkline: sparkline,
    mainChart: mainChart,
    equityChart: equityChart
  };
})(window);
