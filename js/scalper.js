/* v17 Auto scalper: one fixed scalp rule, placed automatically in the DEMO account, then every trade is
   checked afterwards: was the signal right or wrong, and why. Virtual money only — nothing here can reach a broker.
   Educational tool — not financial advice. */
'use strict';

const SCALP = (() => {
  const MIN = 60e3, KEY = 'pulse.scalp.v1', VERSION = 2;
  const fin = v => typeof v === 'number' && isFinite(v);

  /* ---------- the rule ----------
     Trigger: a liquidity sweep (price wicks through a swing high / low, then closes back inside).
     It only becomes a signal when three groups agree with its direction: at least 4 of 6 indicators,
     3 of 5 Smart Money checks and 2 of 3 volume checks. Weekdays 07:00–17:00 UTC.
     Stop 3 × ATR, target 4.5 × ATR, closed after 4 hours at the latest. */
  const RULE = { atr: 14, sl: 3, tp: 4.5, maxMin: 240, from: 7, to: 17, need: [4, 3, 2] };
  const GROUPS = ['Indicators', 'Smart Money', 'Volume'];
  const CHECKS = [['1h trend', 0], ['EMA 50/200', 0], ['SuperTrend', 0], ['VWAP side', 0], ['MACD turning', 0], ['RSI turning', 0], ['1m structure (BOS/CHoCH)', 1], ['15m structure', 1], ['Liquidity sweep', 1], ['Order block touched', 1], ['Discount / premium', 1], ['Volume above average', 2], ['Delta agrees', 2], ['CVD agrees', 2]];
  const TOTAL = [6, 5, 3];
  const RESEARCH = 'Gold 1-minute candles, 11 Dec 2025 – 17 Dec 2026, 0.01% cost per trade. Settings picked from about 125 tested combinations without looking at the last 3 months.';
  const RESEARCH_ROWS = [['Gold, 1 year', 202, 45, 6.9], ['… last 3 months (unseen)', 52, 37, -8.6], ['… only BUY', 107, null, -7.2], ['… only SELL', 95, null, 14.1], ['Sweeps without the checks, 1 year', 2078, 40, -142.2], ['Silver, 6 months', 125, 44, -3.0], ['Bitcoin, 6 months', 82, 38, -10.5], ['Ethereum, 6 months', 121, 36, -17.7]];

  const inHours = t => { const d = new Date(t), h = d.getUTCHours(), w = d.getUTCDay(); return w > 0 && w < 6 && h >= RULE.from && h < RULE.to; };

  // 1h trend at each 1m bar from CLOSED hours only: +1 last closed hour above its 20 EMA, −1 below, 0 unknown
  function trend1h(b) {
    const out = new Int8Array(b.length), k = 2 / 21; let hour = null, close = 0, ema = NaN, dir = 0;
    for (let i = 0; i < b.length; i++) {
      const h = Math.floor(b[i].t / 36e5);
      if (hour !== null && h !== hour) { ema = fin(ema) ? close * k + ema * (1 - k) : close; dir = close > ema ? 1 : -1; }
      hour = h; close = b[i].c; out[i] = dir;
    }
    return out;
  }
  function candles(b, m) { // 1m → m-minute candles
    const out = []; let key = null, c = null;
    for (const x of b) { const k = Math.floor(x.t / (m * MIN)); if (k !== key) { if (c) out.push(c); c = { t: k * m * MIN, o: x.o, h: x.h, l: x.l, c: x.c, v: x.v }; key = k; } else { c.h = Math.max(c.h, x.h); c.l = Math.min(c.l, x.l); c.c = x.c; c.v += x.v; } }
    if (c) out.push(c); return out;
  }
  function structure(smc, N) { const a = new Int8Array(N), e = smc.structure; let k = 0, d = 0; for (let i = 0; i < N; i++) { while (k < e.length && e[k].i1 <= i) d = e[k++].dir; a[i] = d; } return a; }
  // everything below uses only candles that had closed at that moment (no looking ahead)
  function features(b) {
    const N = b.length, c = b.map(x => x.c), atr = TA.atr(b, RULE.atr), S = SMC.compute(b, 5, atr);
    const F = { atr, adx: TA.adx(b, 14).adx, trend: trend1h(b), e50: TA.ema(c, 50), e200: TA.ema(c, 200), st: TA.supertrend(b, 10, 3).dir, vwap: TA.vwap(b).vwap, mh: TA.macd(b, 12, 26, 9).hist, rsi: TA.rsi(b, 14), vs: TA.sma(b.map(x => x.v), 20), cvd: TA.cvd(b) };
    F.s1 = structure(S, N); F.sweep = new Int8Array(N); for (const e of S.sweeps) F.sweep[e.i] = e.dir;
    F.zone = new Int8Array(N); for (const o of S.obs) if (o.mitigated) F.zone[o.end] = o.dir;
    const q = candles(b, 15), d15 = structure(SMC.compute(q, 3, TA.atr(q, 14)), q.length); F.s15 = new Int8Array(N);
    for (let i = 0, k = 0; i < N; i++) { const t = Math.floor(b[i].t / (15 * MIN)) * 15 * MIN; while (k < q.length && q[k].t < t) k++; F.s15[i] = k > 0 ? d15[k - 1] : 0; }
    F.mid = new Float64Array(N); for (let i = 60; i < N; i++) { let hi = -Infinity, lo = Infinity; for (let j = i - 59; j <= i; j++) { if (b[j].h > hi) hi = b[j].h; if (b[j].l < lo) lo = b[j].l; } F.mid[i] = (hi + lo) / 2; }
    return F;
  }
  // the 14 checks for direction d at candle i, in the order of CHECKS
  function checks(b, F, i, d) {
    const c = b[i].c; let swept = false, zone = false, dl = 0;
    for (let j = i - 14; j <= i; j++) if (F.sweep[j] === d) swept = true;
    for (let j = i - 4; j <= i; j++) if (F.zone[j] === d) zone = true;
    for (let j = i - 2; j <= i; j++) dl += b[j].buy - b[j].sell;
    return [F.trend[i] === d, (F.e50[i] - F.e200[i]) * d > 0, F.st[i] === d, (c - F.vwap[i]) * d > 0, (F.mh[i] - F.mh[i - 1]) * d > 0, (F.rsi[i] - F.rsi[i - 1]) * d > 0 && (d > 0 ? F.rsi[i] < 70 : F.rsi[i] > 30),
      F.s1[i] === d, F.s15[i] === d, swept, zone, (F.mid[i] - c) * d > 0, b[i].v > 1.2 * F.vs[i], dl * d > 0, (F.cvd[i] - F.cvd[i - 20]) * d > 0];
  }
  const score = ck => [0, 1, 2].map(g => ck.filter((v, k) => v && CHECKS[k][1] === g).length);
  function signalAt(b, F, i) {
    const d = i > 20 ? F.sweep[i] : 0; if (!d) return 0;
    return score(checks(b, F, i, d)).every((n, g) => n >= RULE.need[g]) ? d : 0;
  }
  /* One trade at a time, entered at the next candle's open. A candle touching stop and target counts as the stop. */
  function backtest(b, costPct, F) {
    F = F || features(b); const list = [], N = b.length; let i = Math.min(300, N);
    while (i < N - 1) {
      const d = inHours(b[i].t) ? signalAt(b, F, i) : 0;
      if (!d || !(F.atr[i] > 0)) { i++; continue; }
      const entry = b[i + 1].o, risk = F.atr[i] * RULE.sl, sl = entry - d * risk, tp = entry + d * F.atr[i] * RULE.tp;
      let j = i + 1, px = NaN, why = 'time limit';
      for (; j < N && j <= i + RULE.maxMin; j++) {
        if (d > 0 ? b[j].l <= sl : b[j].h >= sl) { px = sl; why = 'stop'; break; }
        if (d > 0 ? b[j].h >= tp : b[j].l <= tp) { px = tp; why = 'target'; break; }
      }
      if (!fin(px)) { if (j >= N) { list.push({ t: b[i].t, dir: d, entry, sl, tp, open: true }); break; } px = b[j].c; }
      list.push({ t: b[i].t, dir: d, entry, sl, tp, exit: px, exitT: b[j].t, why, R: ((px - entry) * d - entry * costPct / 100) / risk });
      i = j + 1;
    }
    return list;
  }
  function stats(Rs) {
    const n = Rs.length; if (!n) return { n: 0 };
    const net = Rs.reduce((a, r) => a + r, 0), avg = net / n, sd = n > 1 ? Math.sqrt(Rs.reduce((a, r) => a + (r - avg) ** 2, 0) / (n - 1)) : NaN;
    const gp = Rs.filter(r => r > 0).reduce((a, r) => a + r, 0), gl = net - gp, half = 1.96 * sd / Math.sqrt(n);
    let run = 0, pk = 0, dd = 0; for (const r of Rs) { run += r; pk = Math.max(pk, run); dd = Math.max(dd, pk - run); }
    return { n, win: Rs.filter(r => r > 0).length / n * 100, net, avg, pf: gl < 0 ? -gp / gl : NaN, dd, lo: avg - half, hi: avg + half };
  }
  function verdict(s) {
    if (!s.n) return ['No finished trades yet', 'muted'];
    if (s.n < 30) return [`Too early to judge — ${30 - s.n} more trades to reach 30`, 'muted'];
    if (s.lo > 0) return ['Profitable so far, and probably more than luck', 'up'];
    if (s.hi < 0) return ['Losing — the rule is not working', 'dn'];
    return ['No proof either way — the result is still inside normal luck', 'muted'];
  }

  /* ---------- was the signal right? t: {dir, entry, sl0, tp0, t, exitT, exit, why, R}; bars = 1m candles ---------- */
  function review(t, bars, now) {
    const risk = Math.abs(t.entry - t.sl0), d = t.dir, m0 = Math.floor(t.t / MIN) * MIN, m1 = Math.floor(t.exitT / MIN) * MIN;
    const held = bars.filter(b => b.t >= m0 && b.t < m1), after = bars.filter(b => b.t > m1 && b.t <= m1 + 60 * MIN);
    if (!(risk > 0) || !bars.length || bars[0].t > m0) return null;
    const exR = (t.exit - t.entry) * d / risk;
    let best = Math.max(0, exR), worst = Math.min(0, exR);
    for (const b of held) { best = Math.max(best, ((d > 0 ? b.h : b.l) - t.entry) * d / risk); worst = Math.min(worst, ((d > 0 ? b.l : b.h) - t.entry) * d / risk); }
    const later = after.some(b => (d > 0 ? b.h >= t.tp0 : b.l <= t.tp0)), final = now >= m1 + 61 * MIN;
    let grade, text;
    if (t.why === 'target') { grade = 'right'; text = worst < -0.7 ? `Reached the target, but was first ${Math.abs(worst).toFixed(1)}R under water — close to the stop.` : 'Reached the target.'; }
    else if (t.why === 'stop') {
      grade = 'wrong';
      if (later) { grade = 'early'; text = 'Stopped out, then price went to the target within an hour. Direction right, stop too tight or entry too early.'; }
      else if (best >= 1) text = `Was +${best.toFixed(1)}R ahead, then turned around and hit the stop.`;
      else if (best < 0.3) text = 'Went against the signal almost from the start — wrong direction.';
      else text = `Only got to +${best.toFixed(1)}R before failing — no follow-through.`;
    } else { grade = t.R > 0 ? 'partly' : 'wrong'; text = `Closed at ${t.R >= 0 ? '+' : ''}${t.R.toFixed(1)}R without reaching stop or target (best +${best.toFixed(1)}R).`; }
    return { best: +best.toFixed(2), worst: +worst.toFixed(2), grade, text, final };
  }
  const GRADES = { right: ['✔ Correct', 'up'], partly: ['◐ Partly correct', 'up'], early: ['↺ Right idea, stopped first', 'warn'], wrong: ['✘ Wrong', 'dn'] };

  /* ================================================================== live part */
  class Scalper {
    constructor(app) {
      this.app = app; this.x = app.x; this.demo = app.day.demo; this.owner = false; this.lastBar = 0; this.bars1 = null; this.barsAt = 0; this.bt = null; this.long = null; this.ver = 0;
      let s = null; try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* ignore */ }
      this.s = { on: true, log: [], skips: [], ...(s || {}) };
      window.addEventListener('storage', e => { if (e.key === KEY && e.newValue) { try { this.s = JSON.parse(e.newValue); this.ver++; } catch (err) { /* ignore */ } } });
      // only one open tab may place trades, otherwise every signal would be traded twice
      if (navigator.locks) navigator.locks.request('pulse-scalper', () => { this.owner = true; this.ver++; return new Promise(() => {}); }); else this.owner = true;
      this.mount();
      const draw = app.day.drawChart.bind(app.day);
      app.day.drawChart = (ch, C, hLine, idxOfT) => { draw(ch, C, hLine, idxOfT); try { this.drawChart(ch, C, idxOfT); } catch (e) { /* never break the chart */ } };
      this.timer = setInterval(() => { try { this.tick(Date.now()); } catch (e) { console.error('scalper', e); } }, 1000);
    }
    save() { this.ver++; try { localStorage.setItem(KEY, JSON.stringify(this.s)); } catch (e) { /* full / private */ } }
    open() { return this.demo.s.pos.find(p => this.s.log.some(l => l.id === p.id)); }
    isToday(t) { return new Date(t).toDateString() === new Date().toDateString(); }

    async getBars(now) { // 1-minute candles of the symbol on the chart, whatever timeframe is shown
      const p = this.app.provider; if (!p || !p.series.bars.length || this.app.st.source === 'demo') return null;
      if (this.app.st.tf === '1m') return p.series.bars.filter(b => fin(b.o));
      if (this._p !== p) { this._p = p; this.bars1 = null; this.barsAt = 0; }
      const min = Math.floor(now / MIN);
      if (this.barsAt !== min && !this.loading && now % MIN > 1500) {
        this.loading = true;
        try { const b = await p.historyBars('1m', 3000); if (this.app.provider === p) { this.bars1 = b; this.barsAt = min; } } finally { this.loading = false; }
      }
      return this.bars1;
    }

    async tick(now) {
      if (this.app.sideTab === 'auto' && now - (this._drawn || 0) > 900) { this._drawn = now; this.render(); }
      const b = await this.getBars(now); if (!b || b.length < 400) return;
      const key = this.x.symKey(); if (this.symKey !== key) { this.symKey = key; this.lastBar = 0; this.bt = null; this.F = null; }
      if (this.owner) { this.settle(); this.reviewClosed(b, now); this.timeLimit(now); }
      let i = b.length - 1; while (i > 0 && b[i].t + MIN > now) i--; // last CLOSED candle
      if (b[i].t === this.lastBar) return;
      this.lastBar = b[i].t;
      const c = b.slice(0, i + 1), F = this.F = features(c);
      const side = [1, -1].map(d => { const ck = checks(c, F, i, d), sc = score(ck); return { d, ck, sc, n: sc[0] + sc[1] + sc[2] }; }); this.view = side[1].n > side[0].n ? side[1] : side[0];
      this.bt = backtest(c, +this.app.st.sig.cost || 0, F); this.ver++; this.app.dirty = true;
      const dir = signalAt(c, F, i); if (!dir || now - (b[i].t + MIN) > 90e3) return;
      this.onSignal(dir, F, i, now, c);
    }

    onSignal(dir, F, i, now, c) {
      if (!this.s.on || !this.owner) return;
      const why = this.reasonNot(now);
      if (why) { this.s.skips.push({ t: now, dir, why }); this.s.skips = this.s.skips.slice(-30); return this.save(); }
      const D = this.demo; D.tick(now); if (D.busy) return;
      const q = D.quote(), price = dir > 0 ? q.ask : q.bid, dSl = F.atr[i] * RULE.sl, dTp = F.atr[i] * RULE.tp, units = this.x.unitsPerLot(), S = D.sums();
      const perLot = dSl * units * (DAY.toUsd(this.x.symKey(), price) || 0), pct = Math.min(2, +D.s.set.risk || 1), lots = Math.floor(S.equity * pct / 100 / perLot * 100 + 1e-9) / 100;
      const skip = w => { this.s.skips.push({ t: now, dir, why: w }); this.save(); };
      if (!(lots >= 0.01)) return skip('size below 0.01 lot'); if (D.marginOf(lots, units, price, this.x.symKey()) > S.free) return skip('not enough free margin');
      const id = 'sc' + now.toString(36), p = D.open({ id, sym: this.x.symKey(), label: this.app.symbolLabel(), dec: this.app.priceDec, dir, lots, units, dSl, dTp }, price, now); D.changed();
      this.s.log.push({ id, v: VERSION, sym: p.sym, label: p.label, dec: p.dec, dir, t: now, entry: price, sl0: p.sl, tp0: p.tp, lots, ck: checks(c, F, i, dir).map(v => (v ? 1 : 0)).join(''), adx: +F.adx[i].toFixed(0), cost: +(q.spread / dSl).toFixed(3) });
      this.s.log = this.s.log.slice(-500); this.save();
      this.app.toast(`Auto scalp (demo): ${dir > 0 ? 'BUY' : 'SELL'} ${lots.toFixed(2)} lots at ${this.x.fmt(price)}.`);
    }
    reasonNot(now) {
      if (!inHours(now)) return 'outside trading hours';
      if (this.open()) return 'a scalp trade is already open';
      const bo = this.x.blackout(now); if (bo) return `news blackout (${bo.e.title})`;
      const g = this.app.st.guard, td = this.s.log.filter(l => this.isToday(l.t)), R = this.s.log.filter(l => fin(l.R) && this.isToday(l.exitT)).reduce((a, l) => a + l.R, 0);
      if (g.trades > 0 && td.length >= g.trades) return `daily limit of ${g.trades} trades reached`;
      if (g.lossR > 0 && R <= -g.lossR) return `daily loss limit of ${g.lossR}R reached`;
      return this.demo.blocked() || '';
    }
    timeLimit(now) { // 4 hours at the latest
      const p = this.open(); if (!p || now - p.t < RULE.maxMin * MIN || p.sym !== this.x.symKey() || this.demo.busy || this.demo.force || this.demo.blocked()) return;
      this.demo.say(p, 'time limit', this.demo.close(p, this.demo.mark(p), 'time limit', now));
    }
    settle() { // copy the result from the demo account once a trade has closed
      let ch = false;
      for (const l of this.s.log) if (!fin(l.exitT) && !l.gone && !this.demo.s.pos.some(p => p.id === l.id)) {
        const parts = this.demo.s.hist.filter(h => h.id === l.id), h = parts[parts.length - 1]; ch = true;
        if (!h) { l.gone = true; continue; } // the demo account was reset
        const risk = Math.abs(l.entry - l.sl0) * this.unitsUsd(l, h.exit) * l.lots; l.pl = parts.reduce((a, q) => a + q.pl, 0); l.R = risk > 0 ? l.pl / risk : 0; l.exit = h.exit; l.exitT = h.exitT; l.why = h.why;
      }
      if (ch) this.save();
    }
    unitsUsd(l, px) { const h = this.demo.s.hist.find(q => q.id === l.id), mv = h ? (h.exit - h.entry) * h.dir * h.lots : 0; return mv ? Math.abs(h.pl / mv) : this.x.unitsPerLot() * (DAY.toUsd(l.sym, px) || 0); }
    reviewClosed(b, now) {
      if (now - (this._rev || 0) < 20e3) return; this._rev = now; let ch = false;
      for (const l of this.s.log) if (fin(l.exitT) && l.sym === this.x.symKey() && !(l.rev && l.rev.final)) {
        const r = review(l, b, now); if (r && (!l.rev || JSON.stringify(r) !== JSON.stringify(l.rev))) { l.rev = r; ch = true; }
      }
      if (ch) this.save();
    }

    /* ---------- the Auto tab ---------- */
    mount() {
      const tabs = document.querySelector('#sideTabs'), help = document.querySelector('#side-help'); if (!tabs || document.querySelector('#side-auto')) return;
      const t = document.createElement('button'); t.dataset.tab = 'auto'; t.textContent = 'Auto'; t.title = 'Auto scalper — trades the demo account by itself and checks every signal'; tabs.insertBefore(t, tabs.children[1]);
      const el = document.createElement('div'); el.className = 'side-body hidden'; el.id = 'side-auto'; help.parentNode.insertBefore(el, help);
      el.addEventListener('change', e => { if (e.target.id === 'scOn') { this.s.on = e.target.checked; this.save(); this.render(); } });
      el.addEventListener('click', e => { const a = e.target.closest('[data-sc]'); if (!a) return; if (a.dataset.sc === 'long') this.retest(); if (a.dataset.sc === 'xlsx') this.excel(); });
      t.addEventListener('click', () => setTimeout(() => this.render(), 0));
    }
    async retest() {
      const p = this.app.provider; if (!p || !p.historyBars || (this.long && this.long.busy)) return;
      const key = this.x.symKey(); this.long = { busy: true, key }; this.ver++; this.render();
      try { const b = await p.historyBars('1m', 43200); this.long = { key, days: Math.round(b.length / 1440), list: backtest(b, +this.app.st.sig.cost || 0).filter(x => fin(x.R)) }; }
      catch (e) { this.long = { key, err: String(e.message || e).slice(0, 80) }; }
      this.ver++; this.render();
    }
    when(t) { const a = this.app.chart.dateParts(t); return `${a.D} ${MONTHS[a.M]} ${pad2(a.h)}:${pad2(a.m)}`; }
    status(now) {
      const p = this.open(), v = this.view;
      if (!this.s.on) return ['OFF', 'Automatic demo trading is switched off.'];
      if (!this.owner) return ['OTHER TAB', 'Pulse is open in another tab, and that tab is doing the trading.'];
      if (p) return [`IN A ${p.dir > 0 ? 'BUY' : 'SELL'}`, `${p.lots.toFixed(2)} lots ${esc(p.label)} from ${fmtNum(p.entry, p.dec)} · stop ${fmtNum(p.sl, p.dec)} · target ${fmtNum(p.tp, p.dec)}`];
      const why = this.reasonNot(now); if (why) return ['PAUSED', esc(why[0].toUpperCase() + why.slice(1)) + '.'];
      if (!v) return ['LOADING', 'Waiting for enough 1-minute candles.'];
      const miss = GROUPS.map((g, k) => (v.sc[k] < RULE.need[k] ? `${RULE.need[k] - v.sc[k]} more ${g.toLowerCase()}` : '')).filter(Boolean);
      return ['WAITING', `Closest side: ${v.d > 0 ? 'BUY' : 'SELL'}. Needs ${miss.length ? miss.join(', ') + ' and ' : ''}a new liquidity sweep ${v.d > 0 ? 'below a swing low' : 'above a swing high'}.`];
    }
    render() {
      const el = document.querySelector('#side-auto'); if (!el || el.classList.contains('hidden')) return;
      const now = Date.now(), C = this.app.colors, col = { up: C.upText, dn: C.downText, muted: 'var(--muted)', warn: '#f59e0b' }, r = v => `<b style="color:${v >= 0 ? C.upText : C.downText}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)}R</b>`;
      const board = (ck, sc) => GROUPS.map((g, k) => `<div class="kv"><span>${g}</span><b style="color:${sc[k] >= RULE.need[k] ? C.upText : 'var(--muted)'}">${sc[k]} of ${TOTAL[k]}</b> <i class="muted">needs ${RULE.need[k]}</i></div><div class="small">${CHECKS.map(([n, q], z) => q !== k ? '' : `<span style="color:${ck[z] ? C.upText : 'var(--muted)'};margin-right:8px;white-space:nowrap">${ck[z] ? '✔' : '✘'} ${n}</span>`).join(' ')}</div>`).join('');
      const [st, txt] = this.status(now), sig = st + txt + this.ver; if (sig === this._sig && el.firstChild) return; this._sig = sig;
      const hr = h => { const a = this.app.chart.dateParts(Date.UTC(2026, 11, 16, h)); return `${pad2(a.h)}:${pad2(a.m)}`; };
      const done = this.s.log.filter(l => fin(l.R) && l.v === VERSION), S = stats(done.map(l => l.R)), [vt, vc] = verdict(S);
      const line = list => { const s = stats(list.map(l => l.R)); return s.n ? `${s.n} · ${s.win.toFixed(0)}% win · ${r(s.net)}` : '<i class="muted">none</i>'; };
      const cnt = g => done.filter(l => l.rev && l.rev.grade === g).length, rec = (this.bt || []).filter(x => fin(x.R)), B = stats(rec.map(x => x.R));
      const lg = this.long && this.long.key === this.x.symKey() ? this.long : null, LS = lg && lg.list ? stats(lg.list.map(x => x.R)) : null;
      el.innerHTML = `<div class="dt-note">DEMO ONLY · virtual money. It trades by itself while this page is open and never sends a real order.</div>
        <label class="check small"><input type="checkbox" id="scOn" ${this.s.on ? 'checked' : ''}><span>Trade the scalp signal automatically in the demo account</span></label>
        <h4>Right now</h4><div class="jrow"><div class="jtop"><b>${st}</b></div><div class="small">${txt}</div></div>
        ${this.view ? `<h4>Agreement now for a ${this.view.d > 0 ? 'BUY' : 'SELL'}</h4>${board(this.view.ck, this.view.sc)}` : ''}
        <h4>Were the signals correct?</h4><p><b style="color:${col[vc]}">${vt}</b></p>
        ${S.n ? `<div class="kv"><span>Trades</span>${S.n} · ${S.win.toFixed(0)}% win <i class="muted">(needs about ${(110 / (RULE.tp / RULE.sl + 1)).toFixed(0)}%)</i></div><div class="kv"><span>Net result</span>${r(S.net)} <i class="muted">avg ${S.avg.toFixed(2)}R</i></div>
        ${S.n > 1 ? `<div class="kv"><span>Likely true average</span>${S.lo.toFixed(2)}R to ${S.hi.toFixed(2)}R</div>` : ''}
        ${Object.entries(GRADES).map(([g, [n, c]]) => `<div class="kv"><span style="color:${col[c]}">${n}</span>${cnt(g)}</div>`).join('')}
        <div class="kv"><span>BUY</span>${line(done.filter(l => l.dir > 0))}</div><div class="kv"><span>SELL</span>${line(done.filter(l => l.dir < 0))}</div>
        <div class="kv"><span>Before 13:00 UTC</span>${line(done.filter(l => new Date(l.t).getUTCHours() < 13))}</div><div class="kv"><span>After 13:00 UTC</span>${line(done.filter(l => new Date(l.t).getUTCHours() >= 13))}</div>
        ${this.findings(done)}` : '<p class="muted small">Each finished trade is checked here automatically.</p>'}
        <h4>Trades and analysis</h4>${this.s.log.length ? this.s.log.slice(-20).reverse().map(l => { const g = l.rev && GRADES[l.rev.grade]; return `<div class="jrow"><div class="jtop"><b style="color:${l.dir > 0 ? C.upText : C.downText}">${l.dir > 0 ? 'BUY' : 'SELL'}</b> ${esc(l.label)} <span class="muted">${this.when(l.t)}</span></div>
          <div class="small">${fmtNum(l.entry, l.dec)} → ${fin(l.exit) ? `${fmtNum(l.exit, l.dec)} · ${esc(l.why)} · ${r(l.R)} · ${this.x.money(l.pl)}` : l.gone ? '<i class="muted">removed (demo account was reset)</i>' : '<i class="muted">open</i>'}</div>
          ${g ? `<div class="small"><b style="color:${col[g[1]]}">${g[0]}</b> — ${l.rev.text}${l.rev.final || l.rev.grade === 'right' ? '' : ' <i class="muted">(final check one hour after the exit)</i>'}</div>${l.ck ? `<div class="small muted">Agreed: ${score([...l.ck].map(Number)).map((n, k) => `${GROUPS[k].toLowerCase()} ${n}/${TOTAL[k]}`).join(' · ')}. Missing: ${CHECKS.filter((q, z) => l.ck[z] !== '1').map(q => q[0]).join(', ') || 'nothing'}</div>` : ''}<div class="small muted">Best +${l.rev.best.toFixed(1)}R · worst −${Math.abs(l.rev.worst).toFixed(1)}R · ADX ${l.adx} · spread ${(l.cost * 100).toFixed(0)}% of risk</div>` : ''}</div>`; }).join('') : '<p class="muted small">No automatic trades yet.</p>'}
        ${done.length ? '<button class="sig-btn ghost" data-sc="xlsx">Download Excel (trades + analysis)</button>' : ''}
        ${this.s.skips.length ? `<h4>Signals not traded</h4>${this.s.skips.slice(-5).reverse().map(k => `<div class="kv"><span>${this.when(k.t)}</span>${k.dir > 0 ? 'BUY' : 'SELL'} <i class="muted">${esc(k.why)}</i></div>`).join('')}` : ''}
        <h4>The rule</h4><p class="small">Trigger: a <b>liquidity sweep</b> — price wicks below a swing low and closes back above it (BUY), or the reverse (SELL). It must be backed by at least ${RULE.need[0]} of ${TOTAL[0]} indicators, ${RULE.need[1]} of ${TOTAL[1]} Smart Money checks and ${RULE.need[2]} of ${TOTAL[2]} volume checks. Stop ${RULE.sl} × ATR, target ${RULE.tp} × ATR, out after ${RULE.maxMin / 60} hours. Weekdays ${hr(RULE.from)}–${hr(RULE.to)} on your clock. One trade at a time; your daily limits in the Journal tab apply.</p>
        <h4>How the rule did on past prices</h4><table class="mtf"><thead><tr><th>Test</th><th>Trades</th><th>Win</th><th>Net</th></tr></thead><tbody>${RESEARCH_ROWS.map(x => `<tr><td>${x[0]}</td><td>${x[1]}</td><td>${x[2] == null ? '—' : x[2] + '%'}</td><td>${r(x[3])}</td></tr>`).join('')}
        ${B.n ? `<tr><td>Loaded candles</td><td>${B.n}</td><td>${B.win.toFixed(0)}%</td><td>${r(B.net)}</td></tr>` : ''}${LS && LS.n ? `<tr><td>Last ${lg.days} days, today</td><td>${LS.n}</td><td>${LS.win.toFixed(0)}%</td><td>${r(LS.net)}</td></tr>` : ''}</tbody></table>
        <p class="muted small">${RESEARCH} <b>That is not a proven edge</b> — this demo run is the real test.</p>
        ${lg && lg.err ? `<p class="small muted">Could not load the history: ${esc(lg.err)}</p>` : ''}<button class="sig-btn ghost" data-sc="long" ${lg && lg.busy ? 'disabled' : ''}>${lg && lg.busy ? 'Loading 30 days of candles…' : 'Re-test on the last 30 days'}</button>
        <p class="disclaimer">Saved only in this browser. Signals that appear while the page is closed are not traded. Good demo results do not mean real profits. Not financial advice.</p>`;
    }
    findings(done) { // only speaks when a group is big enough to mean something
      const out = [], stopped = done.filter(l => l.why === 'stop' && l.rev), early = stopped.filter(l => l.rev.grade === 'early').length, gave = stopped.filter(l => l.rev.best >= 1).length;
      if (stopped.length >= 10) { if (early / stopped.length >= 0.3) out.push(`${early} of ${stopped.length} stopped trades later reached the target: the stop may be too tight.`); if (gave / stopped.length >= 0.4) out.push(`${gave} of ${stopped.length} stopped trades were +1R ahead first: test “Breakeven at +1R”.`); }
      for (const [n, f] of [['BUY', l => l.dir > 0], ['SELL', l => l.dir < 0]]) { const s = stats(done.filter(f).map(l => l.R)); if (s.n >= 15 && s.hi < 0) out.push(`${n} signals are losing by more than normal luck.`); }
      CHECKS.forEach(([n], k) => { // does a check really help? compare trades with and without it
        const a = stats(done.filter(l => l.ck && l.ck[k] === '1').map(l => l.R)), z = stats(done.filter(l => l.ck && l.ck[k] !== '1').map(l => l.R));
        if (a.n >= 15 && z.n >= 15 && (a.lo > z.avg || a.hi < z.avg)) out.push(`“${n}”: ${a.avg.toFixed(2)}R per trade when it agreed, ${z.avg.toFixed(2)}R when it did not.`);
      });
      return out.length ? `<h4>What the trades show</h4>${out.map(o => `<p class="small">• ${o}</p>`).join('')}` : '';
    }
    async excel() {
      try {
        const X = await this.x.loadXLSX(), wb = X.utils.book_new(), d = this.s.log.filter(l => fin(l.R)), n = d.length + 1;
        const ws = X.utils.aoa_to_sheet([['Opened', 'Symbol', 'Direction', 'Lots', 'Entry', 'Stop', 'Target', 'Exit', 'Closed', 'Closed by', 'P/L ($)', 'R', 'Verdict', 'Best (R)', 'Worst (R)', 'ADX', 'Indicators (of 6)', 'Smart Money (of 5)', 'Volume (of 3)', 'Why']].concat(d.map(l => [new Date(l.t), l.label, l.dir > 0 ? 'BUY' : 'SELL', l.lots, l.entry, l.sl0, l.tp0, l.exit, new Date(l.exitT), l.why, +l.pl.toFixed(2), +l.R.toFixed(3), l.rev ? GRADES[l.rev.grade][0].slice(2) : '', l.rev ? l.rev.best : '', l.rev ? l.rev.worst : '', l.adx, ...(l.ck ? score([...l.ck].map(Number)) : ['', '', '']), l.rev ? l.rev.text : ''])), { cellDates: true, dateNF: 'yyyy-mm-dd hh:mm' });
        ws['!cols'] = [17, 22, 9, 7, 11, 11, 11, 11, 17, 11, 10, 8, 26, 9, 9, 6, 16, 18, 13, 70].map(w => ({ wch: w }));
        const sm = X.utils.aoa_to_sheet([['Auto scalper (demo money)', ''], ['Trades', ''], ['Wins', ''], ['Win rate', ''], ['Net R', ''], ['Average R', ''], ['Net P/L ($)', ''], ['BUY net R', ''], ['SELL net R', '']]); sm['!cols'] = [{ wch: 28 }, { wch: 14 }];
        [['B2', `COUNT(Trades!L2:L${n})`, '0'], ['B3', `COUNTIF(Trades!L2:L${n},">0")`, '0'], ['B4', 'IF(B2=0,"",B3/B2)', '0%'], ['B5', `SUM(Trades!L2:L${n})`, '0.0'], ['B6', 'IF(B2=0,"",B5/B2)', '0.00'], ['B7', `SUM(Trades!K2:K${n})`, '#,##0.00'], ['B8', `SUMIF(Trades!C2:C${n},"BUY",Trades!L2:L${n})`, '0.0'], ['B9', `SUMIF(Trades!C2:C${n},"SELL",Trades!L2:L${n})`, '0.0']].forEach(([c, f, z]) => { sm[c] = { t: 'n', f, z }; });
        X.utils.book_append_sheet(wb, sm, 'Summary'); X.utils.book_append_sheet(wb, ws, 'Trades'); X.writeFile(wb, `Pulse auto scalper ${new Date().toISOString().slice(0, 10)}.xlsx`);
      } catch (e) { this.app.toast('Could not make the Excel file: ' + e.message); }
    }
    drawChart(ch, C, idxOfT) { // small "S" marks: the rule's signals on the loaded candles
      if (!this.bt || this.app.st.tf !== '1m') return; const ctx = ch.ctx; ctx.save(); ctx.beginPath(); ctx.rect(0, ch.main.y, ch.plotW, ch.main.h); ctx.clip(); ctx.font = 'bold 9px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
      for (const e of this.bt) { const i = idxOfT(e.t); if (i < 0) continue; const x = ch.xOf(i); if (x < 0 || x > ch.plotW) continue; const y = ch.py(e.entry) + e.dir * 26; ctx.fillStyle = e.dir > 0 ? C.up : C.down; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText('S', x, y + 3); }
      ctx.restore();
    }
  }
  function install(app) { if (app && app.day && !app.scalp) app.scalp = new Scalper(app); return app && app.scalp; }
  return { RULE, CHECKS, GROUPS, TOTAL, features, checks, score, signalAt, backtest, stats, verdict, review, inHours, install, Scalper };
})();
// after app.js has created window.app
if (typeof window !== 'undefined') { if (document.readyState === 'loading') window.addEventListener('DOMContentLoaded', () => SCALP.install(window.app)); else SCALP.install(window.app); }
