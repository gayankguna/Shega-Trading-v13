/* v18 Trade view: shows open demo trades on the chart (entry, SL, TP, live profit), closed auto trades, and a status label. */
'use strict';

const TRADEVIEW = (() => {
  const fin = v => typeof v === 'number' && isFinite(v);
  function install(app) {
    if (!app || !app.day || !app.chart || app.tradeView) return;
    const ch = app.chart, demo = app.day.demo, x = app.x;
    const mine = () => demo.s.pos.filter(p => p.sym === x.symKey());
    const isAuto = p => /^sc/.test(p.id), logs = () => (app.scalp ? app.scalp.s.log : []);
    const idx = t => { const b = ch.series.bars, n = ch.lastIdx; if (!b.length || t < b[0].t) return -1; let lo = 0, hi = n; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b[m].t <= t) lo = m; else hi = m - 1; } return lo; };

    // keep entry, SL and TP of open trades inside the price scale (unless you zoomed the price axis yourself)
    const scale = ch.computeMainScale.bind(ch);
    ch.computeMainScale = (bars, i0, i1) => {
      scale(bars, i0, i1); if (ch.manualY || i1 < ch.lastIdx - 1) return;
      const v = mine().flatMap(p => [p.entry, p.sl, p.tp]).filter(fin); if (!v.length) return;
      const pad = (Math.max(ch.pMax, ...v) - Math.min(ch.pMin, ...v)) * 0.05;
      ch.pMin = Math.min(ch.pMin, Math.min(...v) - pad); ch.pMax = Math.max(ch.pMax, Math.max(...v) + pad);
    };
    // while a trade is open, hide the separate indicator signal's own SL / TP, so only the real levels are shown
    const pred = ch.drawPrediction.bind(ch);
    ch.drawPrediction = (bars, C) => { const f = app.sig.forecast, t = f.trade; if (mine().length) f.trade = null; try { pred(bars, C); } finally { f.trade = t; } };
    // the old thin lines are replaced by the boxes below; waiting orders keep their lines
    const old = demo.drawChart.bind(demo);
    demo.drawChart = h => { const keep = demo.s.pos; demo.s.pos = []; try { old(h); } finally { demo.s.pos = keep; } };

    function draw(ctx, C) {
      const y0 = ch.main.y, y1 = y0 + ch.main.h, W = ch.plotW, money = v => `${v >= 0 ? '+' : ''}${x.money(v)}`;
      const tag = (txt, y, bg, right) => {
        ctx.font = '700 10px Inter, system-ui, sans-serif'; const w = ctx.measureText(txt).width + 12, yy = Math.max(y0 + 54, Math.min(y1 - 10, y)), bx = right - w;
        ctx.fillStyle = bg; ctx.fillRect(bx, yy - 9, w, 18); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + 6, yy + 0.5);
      };
      const off = y => (y < y0 ? ' ↑' : y > y1 ? ' ↓' : '');
      ctx.save();
      // closed automatic trades: entry → exit, with the result
      for (const l of logs().slice(-40)) if (l.sym === x.symKey() && fin(l.exit)) {
        const a = idx(l.t), z = idx(l.exitT); if (a < 0 || z < 0) continue;
        const xa = ch.xOf(a), xz = ch.xOf(z), col = l.R >= 0 ? C.up : C.down; if (xz < 0 || xa > W) continue;
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.setLineDash([4, 3]); ctx.beginPath(); ctx.moveTo(xa, ch.py(l.entry)); ctx.lineTo(xz, ch.py(l.exit)); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = col; for (const [px, p] of [[xa, l.entry], [xz, l.exit]]) { ctx.beginPath(); ctx.arc(px, ch.py(p), 3, 0, 7); ctx.fill(); }
        ctx.font = '700 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText(`${l.R >= 0 ? '✔ +' : '✘ −'}${Math.abs(l.R).toFixed(1)}R`, xz, ch.py(l.exit) + (l.exit >= l.entry ? -12 : 12));
      }
      for (const p of mine()) {
        const xa = Math.max(0, Math.min(W - 170, ch.xOf(Math.max(0, idx(p.t))))), d = p.dir, ye = ch.py(p.entry), U = C.up, D = C.down, pl = demo.pl(p, demo.mark(p)), who = isAuto(p) ? 'AUTO' : 'DEMO';
        const usd = v => money(demo.pl(p, v)), box = (v, c) => { const y = ch.py(v); ctx.fillStyle = hexA(c, 0.14); ctx.fillRect(xa, Math.min(ye, y), W - xa, Math.abs(y - ye)); };
        const line = (v, c, dash) => { const y = Math.round(ch.py(v)) + 0.5; ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(W, y); ctx.stroke(); ctx.setLineDash([]); };
        if (fin(p.tp)) { box(p.tp, U); line(p.tp, U, []); } if (fin(p.sl)) { box(p.sl, D); line(p.sl, D, []); } line(p.entry, '#38bdf8', [5, 3]);
        const ex = ch.xOf(Math.max(0, idx(p.t))); if (ex >= 0 && ex <= W) { ctx.fillStyle = '#38bdf8'; ctx.beginPath(); ctx.moveTo(ex, ye); ctx.lineTo(ex - 6, ye + d * 11); ctx.lineTo(ex + 6, ye + d * 11); ctx.closePath(); ctx.fill(); }
        if (fin(p.tp)) tag(`TP ${fmtNum(p.tp, p.dec)} (${usd(p.tp)})${off(ch.py(p.tp))}`, ch.py(p.tp), hexA(U, 0.95), W - 2);
        if (fin(p.sl)) tag(`SL ${fmtNum(p.sl, p.dec)} (${usd(p.sl)})${off(ch.py(p.sl))}`, ch.py(p.sl), hexA(D, 0.95), W - 2);
        tag(`${who} ${d > 0 ? 'BUY' : 'SELL'} ${p.lots.toFixed(2)} @ ${fmtNum(p.entry, p.dec)} · ${money(pl)}${off(ye)}`, ye, 'rgba(3,105,161,.95)', W - 2);
      }
      // status label, top right: always says whether a trade is open
      const P = mine(), now = Date.now(); let txt, col;
      if (P.length) { const s = P.reduce((a, p) => a + demo.pl(p, demo.mark(p)), 0), p = P[0]; col = s >= 0 ? C.up : C.down; txt = P.length > 1 ? `● ${P.length} TRADES OPEN · ${money(s)}` : `● ${isAuto(p) ? 'AUTO' : 'DEMO'} ${p.dir > 0 ? 'BUY' : 'SELL'} OPEN · ${money(s)}${p.risk0 ? ` (${s >= 0 ? '+' : '−'}${Math.abs(s / p.risk0).toFixed(2)}R)` : ''}`; }
      else if (app.scalp) {
        const [st] = app.scalp.status(now), h = ch.dateParts(Date.UTC(2026, 11, 16, SCALP.RULE.from)); col = C.muted;
        txt = `○ No open trade · auto ${st === 'PAUSED' && !SCALP.inHours(now) ? `starts ${pad2(h.h)}:${pad2(h.m)} weekdays` : st.toLowerCase()}`;
        const v = app.scalp.view; if (v && v.sc) txt += ` · ${v.d > 0 ? 'BUY' : 'SELL'} ${v.n}/14`;
      } else { col = C.muted; txt = '○ No open trade'; }
      ctx.font = '700 11px Inter, system-ui, sans-serif'; const w = ctx.measureText(txt).width + 18, bx = W - w - 6, by = y0 + 22;
      ctx.fillStyle = hexA(C.bg, 0.92); ctx.strokeStyle = col; ctx.lineWidth = 1.2; ctx.beginPath(); if (ctx.roundRect) ctx.roundRect(bx, by, w, 22, 6); else ctx.rect(bx, by, w, 22); ctx.fill(); ctx.stroke();
      ctx.fillStyle = P.length ? col : C.text; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + 9, by + 11.5);
      ctx.restore();
    }
    const render = app.draw.render.bind(app.draw); // last layer inside the price pane, so nothing covers the trade
    app.draw.render = (ctx, C) => { render(ctx, C); try { draw(ctx, C); } catch (e) { if (!app.tradeView.err) { app.tradeView.err = e; console.error('trade view', e); } } };
    app.tradeView = { draw }; app.dirty = true;
  }
  return { install };
})();
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => TRADEVIEW.install(window.app)); else TRADEVIEW.install(window.app);
