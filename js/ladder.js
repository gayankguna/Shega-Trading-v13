/* v21 Step scalp (demo account only): enters on a liquidity sweep backed by buying / selling pressure, keeps a small stop,
   then walks the stop up one step at a time: TP1 → stop to entry, TP2 → stop to TP1, TP3 → stop to TP2, and so on. */
'use strict';

const LADDER = (() => {
  const KEY = 'pulse.ladder.v1', LOTS = 0.1, SL = 1.5, STEP = 0.5, MAX = 10, HOLD = 240 * 60e3;
  // how many steps the trade has passed, and where its stop belongs
  const level = (gain, step) => Math.max(0, Math.floor(gain / step + 1e-9));
  const stopAt = (p, lv, step) => (lv > 0 ? p.entry + p.dir * (lv - 1) * step : null);
  function install(app) {
    if (!app || !app.scalp || !app.day || app.ladder) return;
    const sc = app.scalp, D = app.day.demo, x = app.x, ch = app.chart, me = app.ladder = { s: { on: true, steps: {} }, bar: 0 };
    try { me.s = { ...me.s, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (e) { /* ignore */ }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(me.s)); } catch (e) { /* ignore */ } };
    const mine = () => D.s.pos.filter(p => /^ld/.test(p.id) && p.sym === x.symKey()), done = () => D.s.hist.filter(h => /^ld/.test(h.id));
    const gold = () => /XAU|PAXG/.test(x.symKey());

    function enter(dir, why) {
      const now = Date.now(), F = sc.F, a = F && F.atr[F.atr.length - 1]; D.tick(now);
      const q = D.quote(), block = D.blocked() || (!gold() ? 'the steps are set for gold only' : D.s.pos.some(p => p.sym === x.symKey()) ? 'a demo trade is already open' : !(a > 0) || !q.live || D.busy ? 'prices are still loading' : '');
      if (block) return app.toast(`No step scalp: ${block}.`);
      D.open({ id: 'ld' + now.toString(36), sym: x.symKey(), label: app.symbolLabel(), dec: app.priceDec, dir, lots: LOTS, units: x.unitsPerLot(), dSl: a * SL }, dir > 0 ? q.ask : q.bid, now); D.changed();
      app.toast(`Step scalp (demo): ${dir > 0 ? 'BUY' : 'SELL'} ${LOTS} lot — ${why}.`); app.dirty = true;
    }
    function manage() {
      for (const p of mine()) {
        const lv = level((D.mark(p) - p.entry) * p.dir, STEP), was = me.s.steps[p.id] || 0;
        if (lv > was) {
          const sl = stopAt(p, lv, STEP); if (p.sl === null || (sl - p.sl) * p.dir > 0) { p.sl = sl; p.modT = Date.now(); D.changed(); }
          me.s.steps = { [p.id]: lv }; save(); app.toast(`TP${lv} passed — SL moved to ${lv === 1 ? 'entry' : 'TP' + (lv - 1)} (${x.fmt(p.sl)}).`); app.dirty = true;
        } else if (Date.now() - p.t > HOLD && !D.busy && !D.blocked()) D.say(p, 'time limit', D.close(p, D.mark(p), 'time limit', Date.now()));
      }
    }
    // the automatic entry, once per closed 1m candle
    function look() {
      const F = sc.F, n = F && F.atr.length - 1; if (!F || sc.lastBar === me.bar) return; const first = !me.bar; me.bar = sc.lastBar;
      if (first || !me.s.on || !sc.owner || app.st.tf !== '1m' || !gold() || !SCALP.inHours(Date.now()) || Date.now() - sc.lastBar - 60e3 > 90e3 || x.blackout(Date.now())) return;
      const dir = F.sweep[n], b = ch.series.bars, i = b.findIndex(k => k.t === sc.lastBar); if (!dir || i < 3 || D.s.pos.length) return;
      let push = 0; for (let j = i - 2; j <= i; j++) push += b[j].buy - b[j].sell;
      if (push * dir > 0 && done().filter(h => sc.isToday(h.t)).length < MAX) enter(dir, 'liquidity sweep with ' + (dir > 0 ? 'buyers' : 'sellers') + ' in control');
    }

    const layer = app.draw.render.bind(app.draw);
    app.draw.render = (ctx, C) => {
      layer(ctx, C);
      for (const p of mine()) {
        const lv = me.s.steps[p.id] || 0, xa = Math.max(0, ch.plotW - 230); ctx.save(); ctx.font = '700 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        for (let k = 1; k <= Math.max(3, lv + 1); k++) { if (k < lv) continue; const y = ch.py(p.entry + p.dir * k * STEP); ctx.strokeStyle = ctx.fillStyle = '#22c55e'; ctx.globalAlpha = k <= lv ? 0.45 : 1; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(xa + 44, y); ctx.lineTo(ch.plotW, y); ctx.stroke(); ctx.fillText(`TP${k}${k <= lv ? ' ✔' : ''}`, xa + 8, y); }
        ctx.restore();
      }
    };
    const box = document.createElement('div'); box.id = 'ladderBox';
    box.style.cssText = 'position:absolute;left:12px;top:48px;z-index:6;width:236px;box-sizing:border-box;border-radius:10px;padding:9px 12px;background:rgba(27,32,48,.95);border:1px solid #3b4460;color:#e5e7eb;font-size:12px;line-height:1.5';
    document.querySelector('.chart-wrap').append(box);
    box.onclick = e => {
      const a = e.target.dataset.ld; if (a === 'on') { me.s.on = !me.s.on; save(); show(); }
      if (a === 'try') { const b = ch.series.bars, c = b.map(k => k.c), up = TA.ema(c, 9)[c.length - 1] > TA.ema(c, 21)[c.length - 1]; enter(up ? 1 : -1, `manual try, chart is moving ${up ? 'up' : 'down'}`); }
    };
    function show() {
      const h = done(), w = h.filter(t => t.pl > 0).length, net = h.reduce((t, k) => t + k.pl, 0), p = mine()[0], lv = p ? me.s.steps[p.id] || 0 : 0;
      const bt = 'border:1px solid #f5b83d;background:transparent;color:#fff;border-radius:6px;padding:4px 8px;font:600 11px Inter,system-ui,sans-serif;cursor:pointer;margin:6px 6px 0 0';
      const html = `<b>Step scalp · demo ${LOTS} lot</b><div>${p ? `${p.dir > 0 ? 'BUY' : 'SELL'} open · ${lv ? `TP${lv} passed, SL at ${lv === 1 ? 'entry' : 'TP' + (lv - 1)}` : 'waiting for TP1'}` : !me.s.on ? 'Automatic entries are off' : SCALP.inHours(Date.now()) ? 'Watching for a sweep' : 'Automatic entries 00–10 only'}</div><div>${h.length ? `${h.length} trades · ${Math.round(w / h.length * 100)}% win · ${net >= 0 ? '+' : ''}${x.money(net)}` : 'No step trades yet'}</div><button data-ld="try" style="${bt}">Try one now</button><button data-ld="on" style="${bt}">Auto: ${me.s.on ? 'ON' : 'OFF'}</button>`;
      if (html !== me.html) { me.html = html; box.innerHTML = html; }
    }
    show(); setInterval(() => { try { manage(); look(); show(); } catch (e) { if (!me.err) { me.err = e; console.error('ladder', e); } } }, 500);
  }
  return { install, level, stopAt, STEP, SL, LOTS };
})();
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => LADDER.install(window.app)); else LADDER.install(window.app);
