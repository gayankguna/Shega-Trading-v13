/* v20 Simple view: one signal on the chart. A large banner says WAIT, BUY or SELL; arrows mark each signal of the auto rule
   with its entry, stop (SL) and target (TP). Everything else is only hidden, not switched off — one click brings it back. */
'use strict';

const SIMPLE = (() => {
  const MIN = 60e3, KEY = 'pulse.simple.v1', KEEP = ['ema1', 'ema2', 'volume'];
  function install(app) {
    if (!app || !app.scalp || !app.chart || app.simple) return;
    const ch = app.chart, sc = app.scalp, x = app.x, me = app.simple = { on: true, pending: null };
    try { me.on = localStorage.getItem(KEY) !== '0'; } catch (e) { /* private mode */ }

    // a new signal, caught the moment its candle closes
    const onSignal = sc.onSignal.bind(sc);
    sc.onSignal = (dir, F, i, now, c) => {
      const open = (sc.bt || []).some(e => e.open && e.t < c[i].t);
      if (SCALP.inHours(now) && !open && !(me.pending && me.pending.t === c[i].t)) {
        const e = c[i].c, a = F.atr[i]; me.pending = { t: c[i].t, dir, entry: e, sl: e - dir * a * SCALP.RULE.sl, tp: e + dir * a * SCALP.RULE.tp, open: true, key: x.symKey() };
        x.notify(`${proof().ok ? '' : 'TEST (do not place an order): '}${dir > 0 ? 'BUY' : 'SELL'} signal ${app.symbolLabel()} at ${x.fmt(e)} · SL ${x.fmt(me.pending.sl)} · TP ${x.fmt(me.pending.tp)}`, true);
      }
      onSignal(dir, F, i, now, c);
    };
    // the box only says BUY NOW / SELL NOW after the demo has proved the rule: 30+ finished trades and a result better than luck
    const proof = () => { const s = SCALP.stats(sc.s.log.filter(l => typeof l.R === 'number' && l.v === 2).map(l => l.R)); return { ok: s.n >= 30 && s.lo > 0, n: s.n }; };
    const events = () => { const l = (sc.bt || []).slice(), p = me.pending; if (p && p.key === x.symKey() && !l.some(e => e.t === p.t)) l.push(p); return l; };
    const current = () => { const l = events(), e = l[l.length - 1]; return e && e.open ? e : null; };

    // while drawing, only the averages and volume count as "on"; your own settings are never changed
    const predOn = ch.predOn.bind(ch); ch.predOn = () => !me.on && predOn();
    const render = ch.render.bind(ch);
    ch.render = (...a) => {
      if (!me.on) return render(...a);
      const st = app.st, ind = st.ind, show = st.sig.show, clean = {};
      for (const k in ind) clean[k] = KEEP.includes(k) ? ind[k] : { ...ind[k], on: false };
      st.ind = clean; st.sig.show = false;
      try { return render(...a); } finally { st.ind = ind; st.sig.show = show; }
    };
    const scale = ch.computeMainScale.bind(ch); // keep entry, SL and TP of the open signal in view
    ch.computeMainScale = (b, i0, i1) => { scale(b, i0, i1); const e = me.on && !ch.manualY && i1 >= ch.lastIdx - 1 && current(); if (!e) return; const lo = Math.min(e.sl, e.tp), hi = Math.max(e.sl, e.tp), f = Math.min(0.35, 150 / Math.max(1, ch.main.h)); ch.pMin = Math.min(ch.pMin, lo - (hi - lo) * 0.12); ch.pMax = Math.max(ch.pMax, (hi - ch.pMin * f) / (1 - f)); // the banner covers the top
    };
    const marks = sc.drawChart.bind(sc); sc.drawChart = (...a) => { if (!me.on) marks(...a); };

    const bars = () => (ch.series ? ch.series.bars : []);
    const idx = t => { const b = bars(); if (!b.length || t < b[0].t) return -1; let lo = 0, hi = b.length - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (b[m].t <= t) lo = m; else hi = m - 1; } return lo; };
    function draw(ctx, C) {
      const b = bars(), ok = proof().ok, inTrade = app.day.demo.s.pos.some(p => p.sym === x.symKey());
      ctx.save(); ctx.textBaseline = 'middle';
      for (const e of events()) {
        const i = idx(e.t); if (i < 0) continue; const z = e.open ? ch.lastIdx : Math.max(i, idx(e.exitT)), xa = ch.xOf(i), xz = e.open ? ch.plotW : ch.xOf(z); if (xz < 0 || xa > ch.plotW) continue;
        const buy = e.dir > 0, col = !ok ? '#b45309' : buy ? '#16a34a' : '#dc2626';
        if (!(e.open && inTrade)) { // an open demo trade already has its own box
          const row = (v, c, t) => { const y = ch.py(v); ctx.strokeStyle = c; ctx.lineWidth = 1.5; ctx.setLineDash([5, 4]); ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xz, y); ctx.stroke(); ctx.setLineDash([]); ctx.font = '700 11px Inter, system-ui, sans-serif'; ctx.fillStyle = c; ctx.textAlign = 'right'; ctx.fillText(t, xz - 4, y - 8); };
          row(e.tp, '#22c55e', `TP ${x.fmt(e.tp)}`); row(e.entry, '#38bdf8', `Entry ${x.fmt(e.entry)}`); row(e.sl, '#ef4444', `SL ${x.fmt(e.sl)}`);
        }
        // big arrow with the word on it
        const tip = ch.py(buy ? b[i].l : b[i].h) + (buy ? 6 : -6), s = buy ? 1 : -1, w = ok ? 54 : 88, h = 22, top = buy ? tip + 12 : tip - 12 - h;
        ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(xa, tip); ctx.lineTo(xa - 11, tip + s * 13); ctx.lineTo(xa + 11, tip + s * 13); ctx.closePath(); ctx.fill(); ctx.fillRect(xa - w / 2, top, w, h);
        ctx.fillStyle = '#fff'; ctx.font = '800 14px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.fillText((ok ? '' : 'TEST ') + (buy ? 'BUY' : 'SELL'), xa, top + h / 2 + 1);
        if (!e.open) { const win = e.R > 0; ctx.font = '800 12px Inter, system-ui, sans-serif'; ctx.fillStyle = win ? '#22c55e' : '#ef4444'; ctx.fillText(e.why === 'target' ? '✔ hit TP' : e.why === 'stop' ? '✘ hit SL' : `closed ${win ? '+' : '−'}${Math.abs(e.R).toFixed(1)}R`, xz, ch.py(e.exit) + (e.exit > e.entry ? -20 : 20)); }
      }
      ctx.restore();
    }
    const layer = app.draw.render.bind(app.draw);
    app.draw.render = (ctx, C) => { layer(ctx, C); if (me.on) try { draw(ctx, C); } catch (e) { if (!me.err) { me.err = e; console.error('simple view', e); } } };

    // the banner
    const wrap = document.querySelector('.chart-wrap'), box = document.createElement('div'), btn = document.createElement('button');
    box.id = 'simpleBox'; box.style.cssText = `position:absolute;top:8px;right:${ch.axisW + 2}px;z-index:6;width:min(350px,70%);min-height:52px;box-sizing:border-box;border-radius:10px;padding:10px 14px;color:#fff;font-size:12.5px;line-height:1.45;box-shadow:0 4px 16px rgba(0,0,0,.35)`;
    btn.style.cssText = 'position:absolute;bottom:34px;right:' + (ch.axisW + 8) + 'px;z-index:6;padding:7px 12px;border-radius:8px;border:1px solid #f5b83d;background:#1b2030;color:#fff;font:600 12px Inter,system-ui,sans-serif;cursor:pointer';
    wrap.append(box, btn);
    btn.onclick = () => { me.on = !me.on; try { localStorage.setItem(KEY, me.on ? '1' : '0'); } catch (e) { /* ignore */ } me.sig = null; banner(); app.dirty = true; };
    box.onclick = ev => { if (!ev.target.closest('[data-last]')) return; const l = events(), e = l[l.length - 1], i = e ? idx(e.t) : -1; if (i < 0) return; ch.offset = Math.max(0, ch.lastIdx - i - 25); ch.clampOffset(); ch.touched = performance.now() + 20000; app.dirty = true; };
    function banner() {
      btn.textContent = me.on ? 'Show all indicators' : '★ Simple BUY / SELL view'; box.style.display = me.on ? '' : 'none'; if (!me.on) return;
      const now = Date.now(), e = current(), l = events(), last = l[l.length - 1], v = sc.view, big = t => `<div style="font-size:21px;font-weight:800;letter-spacing:.02em">${t}</div>`; let bg = '#334155', html;
      const lv = q => `<div style="font-size:14px;font-weight:700">Entry ${x.fmt(q.entry)} · SL ${x.fmt(q.sl)} · TP ${x.fmt(q.tp)}</div>`;
      const pf = proof();
      if (e && !pf.ok) { bg = '#92400e'; html = big(`TEST ${e.dir > 0 ? 'BUY' : 'SELL'}`) + `<div style="font-size:14px;font-weight:800">Do not place an order</div>` + lv(e) + `<div>The demo is checking this signal: ${pf.n} of 30 trades done.</div>`; }
      else if (e) {
        const min = Math.max(0, Math.floor((now - e.t - MIN) / MIN)), w = e.dir > 0 ? 'BUY' : 'SELL'; bg = e.dir > 0 ? '#15803d' : '#b91c1c';
        html = min < 3 ? big(`${e.dir > 0 ? '▲' : '▼'} ${w} NOW`) + lv(e) + `<div>New signal, ${min ? min + ' min ago' : 'just now'}. Passed the 30-trade demo check; losses are still possible.</div>` : big(`${w} still open`) + lv(e) + `<div>Signal came ${min} min ago. Too late to enter — wait for the next one.</div>`;
      } else if (!SCALP.inHours(now)) { const h = k => { const a = ch.dateParts(Date.UTC(2026, 11, 16, k)); return `${pad2(a.h)}:${pad2(a.m)}`; }; html = big('WAIT') + `<div>Do not buy or sell. Signals come on weekdays ${h(SCALP.RULE.from)}–${h(SCALP.RULE.to)}.</div>`; }
      else html = big('WAIT') + `<div>Do not buy or sell yet.${v ? ` Closest is ${v.d > 0 ? 'BUY' : 'SELL'}: ${v.n} of 14 checks agree.` : ''}</div>`;
      const D = app.day.demo, P = D.s.pos.filter(p => p.sym === x.symKey()); if (P.length) { const m = P.reduce((t, p) => t + D.pl(p, D.mark(p)), 0); html += `<div style="font-weight:700">Demo trade open: ${m >= 0 ? '+' : ''}${x.money(m)}</div>`; }
      if (!e && last) html += `<div style="opacity:.85;margin-top:3px">Last: ${last.dir > 0 ? 'BUY' : 'SELL'} ${sc.when(last.t)} ${last.why === 'target' ? '✔ hit TP' : last.why === 'stop' ? '✘ hit SL' : 'closed'} · <a data-last style="color:#fde68a;cursor:pointer;text-decoration:underline">show it</a></div>`;
      if (html !== me.sig) { me.sig = html; box.innerHTML = html; box.style.background = bg; }
    }
    me.banner = banner; banner(); setInterval(() => { try { banner(); } catch (e) { /* keep going */ } }, 1000); app.dirty = true;
  }
  return { install };
})();
if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => SIMPLE.install(window.app)); else SIMPLE.install(window.app);
