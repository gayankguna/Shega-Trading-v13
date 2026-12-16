/* v14 extras: equity curve, best-timeframe hint + auto all-timeframe test, position size, Excel export,
   trade journal, news blackout, higher-timeframe trend strip, daily levels + sessions, price alerts + Telegram.
   Everything is saved in this browser only (localStorage / IndexedDB). Educational tool — not financial advice. */
'use strict';

const EXTRAS = (() => {
  const fin = v => typeof v === 'number' && isFinite(v);
  const $q = s => document.querySelector(s);
  const escH = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const MTF_STORE = 'pulse.mtf.v1', JOURNAL_STORE = 'pulse.journal.v1', MTF_MAX_AGE = 6 * 36e5;
  const NON_VOTING = ['volume', 'profile', 'bigtrades', 'imbalance', 'pred', 'news', 'levels', 'sessions', 'fib'];

  /* ---------- time zones (session opens follow each city's daylight-saving rules) ---------- */
  const fmts = {};
  const tzOff = (tz, t) => {
    const f = fmts[tz] || (fmts[tz] = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }));
    const p = {}; for (const x of f.formatToParts(new Date(t))) p[x.type] = +x.value;
    return Date.UTC(p.year, p.month - 1, p.day, p.hour % 24, p.minute, p.second) - t;
  };
  const atZone = (y, m, d, hh, mm, tz) => { const g = Date.UTC(y, m, d, hh, mm); let t = g - tzOff(tz, g); return g - tzOff(tz, t); };
  const SESSIONS = [
    { name: 'Tokyo', tz: 'Asia/Tokyo', h: 9, col: '#a78bfa' },
    { name: 'London', tz: 'Europe/London', h: 8, col: '#38bdf8' },
    { name: 'New York', tz: 'America/New_York', h: 8, col: '#f5b83d' },
  ];

  /* ---------- tiny IndexedDB store for journal screenshots ---------- */
  const idb = (() => {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('pulse-journal', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('shots');
      r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
    }));
    const tx = async (mode, fn) => {
      const db = await open();
      return new Promise((res, rej) => { const t = db.transaction('shots', mode), q = fn(t.objectStore('shots')); t.oncomplete = () => res(q && q.result); t.onerror = () => rej(t.error); });
    };
    return { put: (k, v) => tx('readwrite', s => s.put(v, k)), get: k => tx('readonly', s => s.get(k)), del: k => tx('readwrite', s => s.delete(k)) };
  })();

  class Extras {
    constructor(app) {
      this.app = app; this.htf = null; this.htfAt = -Infinity; this.htfBusy = false; this.daily = null;
      this.lastPx = NaN; this.mtfWant = null; this.mtfWantAt = 0;
      try { this.journal = JSON.parse(localStorage.getItem(JOURNAL_STORE)) || []; } catch (e) { this.journal = []; }
    }

    /* ================= helpers ================= */
    symKey() { const st = this.app.st; return st.source === 'demo' ? 'demo:' + st.demoSymbol : st.source === 'mt5' ? 'mt5:' + st.mt5Symbol : 'binance:' + st.symbol; }
    symName() { const st = this.app.st; return st.source === 'demo' ? st.demoSymbol : st.source === 'mt5' ? st.mt5Symbol : st.symbol; }
    // contract size: units of the asset in 1 lot (gold 100 oz, silver 5000 oz, FX 100,000, crypto 1 coin)
    unitsPerLot() {
      const u = +this.app.st.risk.units; if (u > 0) return u;
      const s = this.symName().toUpperCase();
      if (/XAU|GOLD|^GC|PAXG/.test(s)) return 100;
      if (/XAG|SILVER|^SI/.test(s)) return 5000;
      if (/^[A-Z]{6}[A-Z.]*$/.test(s) && !/USDT|BTC|ETH|SOL|BNB|XRP|DOGE|ADA/.test(s)) return 100000;
      return 1;
    }
    lastPrice() { const b = this.app.provider && this.app.provider.series.bars; return b && b.length ? b[b.length - 1].c : NaN; }
    fmt(v) { return fin(v) ? fmtNum(v, this.app.priceDec) : '—'; }
    money(v) { return fin(v) ? (v < 0 ? '−$' : '$') + Math.abs(v).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—'; }

    /* ================= tick: alerts, HTF refresh, auto all-timeframe test ================= */
    tick(now) {
      const p = this.lastPrice();
      if (fin(p)) { if (fin(this.lastPx) && p !== this.lastPx) { this.checkPriceAlerts(this.lastPx, p); this.stepPaper(p); } this.lastPx = p; }
      if (!this.htfBusy && now - this.htfAt > 60e3 && this.app.provider && this.app.provider.series.bars.length) this.refreshHTF();
      this.autoMtf(now);
    }
    onProviderStart() { this.htf = null; this.daily = null; this.dailyBars = null; this.htfAt = -Infinity; this.lastPx = NaN; this.renderStrip(); }

    /* ================= 1) auto all-timeframe test + best-timeframe hint + equity curve ================= */
    mtfKey() {
      const st = this.app.st, s = st.sig, ind = {};
      for (const [k, v] of Object.entries(st.ind)) if (!NON_VOTING.includes(k)) ind[k] = v;
      return JSON.stringify(['v14b', this.symKey(), st.alignSpot, st.metalOffset, { th: s.th, minVotes: s.minVotes, sl: s.sl, tp: s.tp, minAdx: s.minAdx, trend: s.trend, cost: s.cost, exit: s.exit }, ind]);
    }
    loadMtfCache(key) { // (a saved NaN comes back as null, so turn it into NaN again)
      try { const c = JSON.parse(localStorage.getItem(MTF_STORE)); if (c && c[key] && Date.now() - c[key].at < MTF_MAX_AGE) { for (const r of c[key].rows) if (r.st) for (const k of ['winRate', 'breakEven', 'pf', 'avgR', 'avgCostR']) if (r.st[k] === null) r.st[k] = NaN; return c[key]; } } catch (e) { /* ignore */ }
      return null;
    }
    saveMtfCache(m) {
      try {
        const c = JSON.parse(localStorage.getItem(MTF_STORE)) || {};
        c[m.key] = { key: m.key, at: m.at, rows: m.rows };
        const keys = Object.keys(c).sort((a, z) => c[z].at - c[a].at); for (const k of keys.slice(12)) delete c[k]; // keep the 12 newest
        localStorage.setItem(MTF_STORE, JSON.stringify(c));
      } catch (e) { /* storage full / private mode */ }
    }
    autoMtf(now) {
      const app = this.app, p = app.provider;
      if (!p || typeof p.historyBars !== 'function' || !app.sig || !p.series.bars.length) return;
      const key = this.mtfKey(), m = app.mtf;
      if (m && m.key === key && (m.busy || now - (m.ranAt || 0) < MTF_MAX_AGE)) return;
      if (this.mtfWant !== key) { this.mtfWant = key; this.mtfWantAt = now; }
      if (now - this.mtfWantAt < 5000) return; // wait until settings stop changing
      const c = this.loadMtfCache(key);
      if (c) { app.mtf = { key, busy: false, rows: c.rows, at: c.at, ranAt: now - (Date.now() - c.at) }; app._consAt = 0; return; }
      app.testAllTimeframes();
    }
    bestTf() {
      const m = this.app.mtf; if (!m || m.key !== this.mtfKey()) return null;
      if (m.busy) return { busy: true };
      const ok = m.rows.filter(r => !r.err && r.st.closed >= 15);
      return { busy: false, good: ok.filter(r => r.st.netR > 0).map(r => r.tf.toUpperCase()), tested: ok.length, cur: ok.find(r => r.tf === this.app.st.tf) };
    }
    bestTfLine() {
      const b = this.bestTf(); if (!b) return '';
      if (b.busy) return 'Backtest: testing all timeframes…';
      if (!b.tested) return '';
      if (!b.good.length) return `Backtest: no timeframe was profitable with these settings (${b.tested} tested, after costs).`;
      const here = b.cur ? (b.cur.st.netR > 0 ? ' — including this one.' : ` — not ${this.app.st.tf.toUpperCase()}.`) : '.';
      return `Backtest: profitable after costs only on ${b.good.join(', ')}${here}`;
    }
    drawEquity(canvas, events, cutT) {
      if (!canvas) return;
      const done = events.filter(e => e.result === 'win' || e.result === 'loss');
      const dpr = window.devicePixelRatio || 1, w = canvas.clientWidth || 280, h = 96;
      canvas.width = w * dpr; canvas.height = h * dpr; canvas.style.height = h + 'px';
      const ctx = canvas.getContext('2d'); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const C = this.app.colors; ctx.clearRect(0, 0, w, h);
      if (done.length < 2) { ctx.fillStyle = C.muted; ctx.font = '11px Inter, system-ui, sans-serif'; ctx.fillText('Not enough finished trades for a curve yet.', 6, h / 2); return; }
      const pts = [0]; for (const e of done) pts.push(pts[pts.length - 1] + e.R);
      let lo = Math.min(0, ...pts), hi = Math.max(0, ...pts); if (hi - lo < 1) { hi += 0.5; lo -= 0.5; }
      const X = i => 4 + i / (pts.length - 1) * (w - 8), Y = v => 6 + (hi - v) / (hi - lo) * (h - 18);
      ctx.strokeStyle = C.grid; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(0, Math.round(Y(0)) + 0.5); ctx.lineTo(w, Math.round(Y(0)) + 0.5); ctx.stroke();
      const cut = done.findIndex(e => e.t >= cutT);
      if (cut > 0) {
        const x = Math.round(X(cut)) + 0.5; ctx.strokeStyle = C.mutedHex || '#7d8799'; ctx.setLineDash([3, 3]);
        ctx.beginPath(); ctx.moveTo(x, 2); ctx.lineTo(x, h - 12); ctx.stroke(); ctx.setLineDash([]);
        ctx.fillStyle = C.muted; ctx.font = '9px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.fillText('latest 30%', x + 3, 11);
      }
      const end = pts[pts.length - 1];
      ctx.strokeStyle = end >= 0 ? C.up : C.down; ctx.lineWidth = 1.6; ctx.lineJoin = 'round';
      ctx.beginPath(); pts.forEach((v, i) => i ? ctx.lineTo(X(i), Y(v)) : ctx.moveTo(X(i), Y(v))); ctx.stroke();
      ctx.fillStyle = C.muted; ctx.font = '9px Inter, system-ui, sans-serif'; ctx.textAlign = 'left';
      ctx.fillText(`0R`, 4, Math.min(h - 2, Y(0) - 3)); ctx.textAlign = 'right';
      ctx.fillText(`${end >= 0 ? '+' : ''}${end.toFixed(1)}R after ${done.length} trades`, w - 4, h - 2);
    }

    /* ================= 2) position size ================= */
    riskCalc(entry, sl, tp) {
      const r = this.app.st.risk, units = this.unitsPerLot();
      const riskAmt = (+r.account || 0) * (+r.pct || 0) / 100, dist = Math.abs(entry - sl);
      if (!(riskAmt > 0) || !(dist > 0)) return null;
      const perLot = dist * units, lots = riskAmt / perLot;
      const costPerLot = entry * (+this.app.st.sig.cost || 0) / 100 * units;
      return { riskAmt, dist, units, perLot, lots, lotsR: Math.floor(lots * 100) / 100, costPerLot, costShare: costPerLot / perLot, reward: fin(tp) ? Math.abs(tp - entry) * units * Math.floor(lots * 100) / 100 : NaN };
    }
    riskHtml(plan) {
      const app = this.app, c = app.calc, n = c ? c.atr.length - 1 : -1;
      let entry, sl, tp, hypo = false;
      if (plan) ({ entry, sl, tp } = plan);
      else { entry = this.lastPrice(); const a = c && c.atr[n]; if (!fin(a) || !fin(entry)) return ''; sl = entry - app.st.sig.sl * a; tp = entry + app.st.sig.tp * a; hypo = true; }
      const k = this.riskCalc(entry, sl, tp);
      if (!k) return `<h4>Position size</h4><p class="muted small">Enter your account size and risk % below the signal settings.</p>`;
      const r = app.st.risk;
      return `<h4>Position size ${hypo ? '<i class="muted">(if a signal appears now)</i>' : ''}</h4>
        <div class="kv"><span>Risk</span>${this.money(k.riskAmt)} <i class="muted">(${r.pct}% of ${this.money(+r.account)})</i></div>
        <div class="kv"><span>Stop distance</span>${this.fmt(k.dist)} → ${this.money(k.perLot)} per lot <i class="muted">(1 lot = ${k.units.toLocaleString()} units)</i></div>
        <div class="kv"><span>Lot size</span><b>${k.lotsR.toFixed(2)} lots</b> <i class="muted">(${(k.lotsR * k.units).toLocaleString()} units)</i></div>
        ${fin(k.reward) ? `<div class="kv"><span>At target</span><b class="up">+${this.money(k.reward)}</b></div>` : ''}
        <div class="kv"><span>Spread + fees</span>${this.money(k.costPerLot)} per lot = <b style="color:${k.costShare > 0.15 ? 'var(--dn)' : 'inherit'}">${(k.costShare * 100).toFixed(0)}% of the risk</b></div>
        ${k.costShare > 0.15 ? '<p class="muted small">Costs eat a big part of each trade on this timeframe — wider stops (higher timeframe) make them smaller.</p>' : ''}
        ${k.lots < 0.01 ? '<p class="muted small">The risk is smaller than 0.01 lot — the smallest size most brokers allow.</p>' : ''}`;
    }

    /* ================= 3) Excel export ================= */
    async loadXLSX() {
      if (window.XLSX) return window.XLSX;
      await new Promise((res, rej) => {
        const s = document.createElement('script'); s.src = 'https://cdn.jsdelivr.net/npm/xlsx@0.18.5/dist/xlsx.full.min.js';
        s.onload = res; s.onerror = () => rej(new Error('could not load the Excel library')); document.head.appendChild(s);
      });
      return window.XLSX;
    }
    async exportExcel() {
      const app = this.app, g = app.sig; if (!g) { app.toast('Wait for the data to load first.'); return; }
      const sym = this.symName(), tf = app.st.tf, ms = app.provider.series.ms, s = app.st.sig, r = app.st.risk;
      const d = t => new Date(t), riskAmt = (+r.account || 0) * (+r.pct || 0) / 100;
      const trades = [['Signal time', 'Direction', 'Entry (next open)', 'Stop', 'Target', 'Result', 'Exit time', 'Bars held', 'R (after costs)', 'Cost (R)', `P/L at ${r.pct}% risk ($)`, 'Exit', 'Exit price']];
      for (const e of g.events) {
        const bars = e.exitI != null ? e.exitI - e.i : null;
        trades.push([d(e.t), e.dir > 0 ? 'BUY' : 'SELL', fin(e.entry) ? e.entry : e.price, e.sl, e.tp, e.result, e.exitI != null ? d(e.t + bars * ms) : '', bars, fin(e.R) ? +e.R.toFixed(3) : '', fin(e.costR) ? +e.costR.toFixed(3) : '', fin(e.R) ? +(e.R * riskAmt).toFixed(2) : '', e.exitType || '', fin(e.exitPx) ? e.exitPx : '']);
      }
      const N = trades.length;
      const summary = [
        ['Pulse Terminal — backtest export', ''], ['Symbol', app.symbolLabel()], ['Timeframe', tf], ['Exported', d(Date.now())],
        ['Candles tested', app.provider.series.bars.length], ['', ''],
        ['Agreement needed (%)', s.th], ['Min. indicators voting', s.minVotes], ['Stop-loss (× ATR)', s.sl], ['Take-profit (× ATR)', s.tp],
        ['Min. ADX', s.minAdx], ['Trend filter', s.trend], ['Spread + fees per trade (% of price)', s.cost], ['Exit style', SIGNALS.EXITS[s.exit] || s.exit],
        ['Finished trades', ''], ['Wins', ''], ['Win rate', ''], ['Break-even win rate (incl. avg cost)', ''],
        ['Net result (R)', ''], ['Average R per trade', ''], [`Net P/L at ${r.pct}% of $${(+r.account).toLocaleString()} ($)`, ''],
        ['', ''], ['Note', 'Formulas recalculate if you edit the Trades sheet. Past results do not predict future results.'],
      ];
      // live Excel formulas (rows 15–21), so the summary follows any edits to the Trades sheet
      const F = [
        ['B15', `COUNTIF(Trades!F2:F${N},"win")+COUNTIF(Trades!F2:F${N},"loss")`, '0'],
        ['B16', `COUNTIF(Trades!F2:F${N},"win")`, '0'],
        ['B17', 'IF(B15=0,"",B16/B15)', '0%'],
        ['B18', (s.exit || 'fixed') === 'fixed' ? `IF(B15=0,"",(1+AVERAGEIF(Trades!F2:F${N},"<>open",Trades!J2:J${N}))/(B10/B9+1))` : '"n/a for this exit style"', '0%'],
        ['B19', `SUM(Trades!I2:I${N})`, '0.0'],
        ['B20', 'IF(B15=0,"",B19/B15)', '0.00'],
        ['B21', `SUM(Trades!K2:K${N})`, '#,##0.00'],
      ];
      const tfs = [['Timeframe', 'Candles', 'Finished trades', 'Win rate', 'Break-even', 'Net R', 'Profit factor', 'Worst drawdown (R)']];
      if (app.mtf && app.mtf.key === this.mtfKey()) for (const x of app.mtf.rows) if (!x.err) tfs.push([x.tf.toUpperCase(), x.bars, x.st.closed, fin(x.st.winRate) ? x.st.winRate / 100 : '', x.st.breakEven / 100, +x.st.netR.toFixed(2), fin(x.st.pf) ? +x.st.pf.toFixed(2) : '', +x.st.maxDD.toFixed(2)]);
      const jr = [['Opened', 'Symbol', 'Timeframe', 'Direction', 'Entry', 'Stop', 'Target', 'Exit', 'Closed', 'Lots', 'R', 'P/L ($)', 'Source', 'Notes']];
      for (const j of this.journal) { const m = this.jStats(j); jr.push([d(j.t), j.label || j.sym, j.tf, j.dir > 0 ? 'BUY' : 'SELL', j.entry, j.sl, fin(j.tp) ? j.tp : '', fin(j.exit) ? j.exit : '', j.exitT ? d(j.exitT) : '', j.lots, fin(m.R) ? +m.R.toFixed(2) : '', fin(m.pl) ? +m.pl.toFixed(2) : '', j.src === 'signal' ? 'Signal' : j.src === 'paper' ? 'Paper (auto)' : 'Own idea', j.notes || '']); }
      try {
        const X = await this.loadXLSX(), wb = X.utils.book_new();
        const sh = (rows, widths, name) => {
          const ws = X.utils.aoa_to_sheet(rows, { cellDates: true, dateNF: 'yyyy-mm-dd hh:mm' });
          ws['!cols'] = widths.map(w => ({ wch: w }));
          for (const [ref, c] of Object.entries(ws)) if (ref[0] !== '!' && c.t === 'd') c.z = 'yyyy-mm-dd hh:mm';
          X.utils.book_append_sheet(wb, ws, name);
          return ws;
        };
        const ws = sh(summary, [40, 30], 'Summary');
        for (const [ref, f, z] of F) ws[ref] = { t: 'n', f, z };
        sh(trades, [17, 9, 15, 11, 11, 8, 17, 9, 14, 9, 18, 10, 11], 'Trades');
        const wt = sh(tfs, [11, 9, 15, 10, 11, 9, 13, 19], 'Timeframes');
        for (const [ref, c] of Object.entries(wt)) if (/^[DE]\d+$/.test(ref) && ref !== 'D1' && ref !== 'E1' && c.t === 'n') c.z = '0%';
        sh(jr, [17, 12, 10, 9, 11, 11, 11, 11, 17, 7, 8, 11, 10, 40], 'Journal');
        const demo = this.app.day ? this.app.day.demo.rows() : [];
        sh([['Opened', 'Symbol', 'Direction', 'Lots', 'Entry', 'Stop', 'Target', 'Exit', 'Closed', 'Closed by', 'P/L ($)', 'R', 'Balance ($)', 'Near big news']].concat(demo), [17, 22, 9, 7, 11, 11, 11, 11, 17, 14, 11, 7, 12, 13], 'Demo trades');
        X.writeFile(wb, `Pulse ${sym} ${tf} ${new Date().toISOString().slice(0, 10)}.xlsx`);
      } catch (err) {
        // offline fallback: the trades as CSV
        const csv = trades.map(row => row.map(v => v instanceof Date ? v.toISOString() : String(v).includes(',') ? `"${v}"` : v).join(',')).join('\n');
        const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); a.download = `Pulse ${sym} ${tf} trades.csv`; a.click();
        app.toast(`Excel library unavailable (${err.message}) — downloaded the trades as CSV instead.`);
      }
    }

    /* ================= 4) trade journal ================= */
    saveJournal() { try { localStorage.setItem(JOURNAL_STORE, JSON.stringify(this.journal)); } catch (e) { this.app.toast('Could not save the journal (browser storage full?).'); } }
    jStats(j) {
      const risk0 = fin(j.risk) ? j.risk : Math.abs(j.entry - j.sl);
      if (fin(j.Rfix)) return { R: j.Rfix, pl: j.Rfix * risk0 * (+j.lots || 0) * (+j.units || 1) };
      const ex = fin(j.exit) ? j.exit : NaN, risk = Math.abs(j.entry - j.sl);
      return { R: fin(ex) && risk > 0 ? (ex - j.entry) * j.dir / risk : NaN, pl: fin(ex) ? (ex - j.entry) * j.dir * (+j.lots || 0) * (+j.units || 1) : NaN };
    }
    journalForm() {
      const now = new Date(Date.now() - new Date().getTimezoneOffset() * 60e3).toISOString().slice(0, 16);
      return `<h4>Log a trade</h4>
        <div class="form sig-grid jform">
          <label>Opened<input type="datetime-local" data-j="t" value="${now}"></label>
          <label>Direction<select data-j="dir"><option value="1">BUY</option><option value="-1">SELL</option></select></label>
          <label>Entry<input type="number" step="any" data-j="entry"></label>
          <label>Stop-loss<input type="number" step="any" data-j="sl"></label>
          <label>Target (optional)<input type="number" step="any" data-j="tp"></label>
          <label>Exit (empty = still open)<input type="number" step="any" data-j="exit"></label>
          <label>Lots<input type="number" step="0.01" min="0" data-j="lots" value="0.01"></label>
          <label>Units per lot<input type="number" step="any" min="0" data-j="units" value="${this.unitsPerLot()}"></label>
        </div>
        <label class="jnotes">Notes — why you took it, how you felt<textarea data-j="notes" rows="2"></textarea></label>
        <label class="check small"><input type="checkbox" data-j="shot" checked><span>Save a screenshot of the chart with this trade</span></label>
        <div class="jbtns"><button class="sig-btn ghost" data-jfill>Fill from current signal</button><button class="sig-btn" data-jsave>Save trade</button></div>`;
    }
    renderJournal(el) {
      if (!el.querySelector('.jform')) {
        const st = this.app.st;
        el.innerHTML = `<div id="jStats"></div>
          <h4>Paper trading &amp; daily limit</h4>
          <label class="check small"><input type="checkbox" data-jp="paper" ${st.paper.on ? 'checked' : ''}><span>Paper-trade every new signal automatically (while this page is open)</span></label>
          <div class="form sig-grid">
            <label>Daily loss limit (R, 0 = off)<input type="number" min="0" step="0.5" data-jp="lossR" value="${st.guard.lossR}"></label>
            <label>Max trades per day (0 = off)<input type="number" min="0" step="1" data-jp="trades" value="${st.guard.trades}"></label>
          </div>
          ${this.journalForm()}<h4>Your trades</h4><div id="jList"></div>
          <button class="sig-btn ghost" data-jexport>Download Excel (journal + backtest)</button>
          <div class="jbtns"><button class="sig-btn ghost" data-jbackup>Download backup</button><button class="sig-btn ghost" data-jrestore>Restore backup</button></div>
          <input type="file" id="jRestoreFile" accept=".json,application/json" hidden>
          <p class="disclaimer">The journal is saved only in this browser. Clearing site data deletes it — download the Excel file now and then as a backup.</p>`;
        el.addEventListener('click', ev => this.onJournalClick(ev));
        el.addEventListener('change', ev => {
          const k = ev.target.dataset.jp; if (k) { if (k === 'paper') st.paper.on = ev.target.checked; else { const v = parseFloat(ev.target.value); if (v >= 0) st.guard[k] = v; } this.app.save(); this.renderJournalList(); return; }
          if (ev.target.id === 'jRestoreFile' && ev.target.files[0]) this.restore(ev.target.files[0]).finally(() => { ev.target.value = ''; });
        });
      }
      this.renderJournalList();
    }
    renderJournalList() {
      const el = $q('#jList'), stEl = $q('#jStats'); if (!el) return;
      const up = this.app.colors.upText, dn = this.app.colors.downText;
      const rows = this.journal.slice().sort((a, z) => z.t - a.t);
      el.innerHTML = rows.length ? rows.map(j => {
        const m = this.jStats(j), open = !fin(j.exit), dt = new Date(j.t);
        return `<div class="jrow" data-id="${j.id}">
          <div class="jtop"><b style="color:${j.dir > 0 ? up : dn}">${j.dir > 0 ? 'BUY' : 'SELL'}</b> ${escH(j.label || j.sym)} · ${escH(j.tf || '')} <span class="muted">${dt.toLocaleDateString()} ${dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
            <span class="jtag ${j.src === 'signal' ? 'sig' : j.src === 'paper' ? 'paper' : ''}">${j.src === 'signal' ? 'signal' : j.src === 'paper' ? 'paper' : 'own idea'}</span></div>
          <div class="small">${this.fmt(j.entry)} → ${open ? '<i class="muted">open</i>' : this.fmt(j.exit)} · stop ${this.fmt(j.sl)} · ${j.lots} lots
            ${open ? '' : ` · <b style="color:${m.R >= 0 ? up : dn}">${m.R >= 0 ? '+' : ''}${m.R.toFixed(2)}R · ${this.money(m.pl)}</b>${j.exitType ? ` <i class="muted">${j.exitType}</i>` : ''}`}</div>
          ${j.notes ? `<div class="small muted">${escH(j.notes)}</div>` : ''}
          <div class="jacts">${open ? '<button data-jclose>Close at current price</button>' : ''}${j.shot ? '<button data-jshot>📷 Screenshot</button>' : ''}<button data-jdel>Delete</button></div>
        </div>`;
      }).join('') : '<p class="muted small">No trades yet. Log the trades you actually take — over time this tells you more than any backtest.</p>';
      // stats: your results vs the signal backtest
      const doneAll = this.journal.filter(j => fin(j.exit)).map(j => ({ j, ...this.jStats(j) })).filter(x => fin(x.R));
      const done = doneAll.filter(x => x.j.src !== 'paper'), paper = doneAll.filter(x => x.j.src === 'paper');
      const td = this.today(), openPaper = this.journal.filter(j => j.src === 'paper' && !fin(j.exit)).length;
      const part = list => {
        if (!list.length) return '<i class="muted">no closed trades</i>';
        const w = list.filter(x => x.R > 0).length, netR = list.reduce((s, x) => s + x.R, 0), pl = list.reduce((s, x) => s + x.pl, 0);
        return `${list.length} trade${list.length === 1 ? '' : 's'} · ${(w / list.length * 100).toFixed(0)}% win · <b style="color:${netR >= 0 ? up : dn}">${netR >= 0 ? '+' : ''}${netR.toFixed(1)}R</b> · ${this.money(pl)}`;
      };
      const bt = this.app.sig && this.app.sig.stats;
      stEl.innerHTML = `<h4>Your results</h4>
        <div class="kv"><span>Today</span>${td.count} trade${td.count === 1 ? '' : 's'} · <b style="color:${td.R >= 0 ? up : dn}">${td.R >= 0 ? '+' : ''}${td.R.toFixed(1)}R</b>${this.guardHit() ? ' · <b style="color:var(--dn)">limit reached</b>' : ''}</div>
        <div class="kv"><span>All your trades</span>${part(done)}</div>
        <div class="kv"><span>Following signals</span>${part(done.filter(x => x.j.src === 'signal'))}</div>
        <div class="kv"><span>Own ideas</span>${part(done.filter(x => x.j.src !== 'signal'))}</div>
        <div class="kv"><span>Paper (auto)</span>${part(paper)}${openPaper ? ` <i class="muted">· ${openPaper} open</i>` : ''}</div>
        ${bt && bt.closed ? `<div class="kv"><span>Signal backtest</span><i class="muted">${this.app.st.tf}: ${bt.winRate.toFixed(0)}% win · avg ${bt.avgR.toFixed(2)}R per trade</i></div>` : ''}`;
    }
    async onJournalClick(ev) {
      const b = ev.target.closest('button'); if (!b) return;
      const app = this.app, root = $q('#side-journal'), val = k => root.querySelector(`[data-j="${k}"]`);
      if (b.hasAttribute('data-jexport')) return this.exportExcel();
      if (b.hasAttribute('data-jbackup')) return this.backup();
      if (b.hasAttribute('data-jrestore')) { $q('#jRestoreFile').click(); return; }
      if (b.hasAttribute('data-jfill')) {
        const p = app.sig && app.sig.plan;
        if (!p) { app.toast('No active BUY / SELL signal right now — fill the trade in yourself.'); return; }
        val('dir').value = String(p.dir); val('entry').value = +p.entry.toFixed(app.priceDec); val('sl').value = +p.sl.toFixed(app.priceDec); val('tp').value = +p.tp.toFixed(app.priceDec);
        const k = this.riskCalc(p.entry, p.sl, p.tp); if (k && k.lotsR > 0) val('lots').value = k.lotsR.toFixed(2);
        return;
      }
      if (b.hasAttribute('data-jsave')) {
        const num = k => { const v = parseFloat(val(k).value); return isFinite(v) ? v : NaN; };
        const j = { id: Date.now().toString(36), t: new Date(val('t').value).getTime() || Date.now(), sym: this.symName(), label: app.symbolLabel(), tf: app.st.tf,
          dir: +val('dir').value, entry: num('entry'), sl: num('sl'), tp: num('tp'), exit: num('exit'), lots: num('lots') || 0, units: num('units') || this.unitsPerLot(), notes: val('notes').value.trim() };
        if (!fin(j.entry) || !fin(j.sl) || j.entry === j.sl) { app.toast('Entry and stop-loss are needed (and must differ).'); return; }
        if (fin(j.exit)) j.exitT = Date.now();
        // did a signal in the same direction fire within 5 candles of the entry time?
        const ms = app.provider.series.ms;
        j.src = app.sig && app.sig.events.some(e => e.dir === j.dir && Math.abs(e.t - j.t) <= 5 * ms) ? 'signal' : 'own';
        if (val('shot').checked) { try { await idb.put(j.id, await this.chartShot()); j.shot = true; } catch (e) { j.shot = false; } }
        this.journal.push(j); this.saveJournal();
        for (const k of ['entry', 'sl', 'tp', 'exit', 'notes']) val(k).value = '';
        app.toast(`Trade saved (${j.src === 'signal' ? 'matches a signal' : 'own idea'}).`);
        this.renderJournalList(); return;
      }
      const row = b.closest('.jrow'); if (!row) return;
      const j = this.journal.find(x => x.id === row.dataset.id); if (!j) return;
      if (b.hasAttribute('data-jclose')) {
        const p = this.symName() === j.sym ? this.lastPrice() : NaN;
        const v = fin(p) ? p : parseFloat(prompt('Exit price:', '') || '');
        if (!isFinite(v)) return; j.exit = v; j.exitT = Date.now(); this.saveJournal(); this.renderJournalList();
      } else if (b.hasAttribute('data-jdel')) {
        if (!confirm('Delete this trade from the journal?')) return;
        this.journal = this.journal.filter(x => x !== j); this.saveJournal(); idb.del(j.id).catch(() => {}); this.renderJournalList();
      } else if (b.hasAttribute('data-jshot')) {
        const blob = await idb.get(j.id).catch(() => null);
        if (!blob) { app.toast('Screenshot not found in this browser.'); return; }
        window.open(URL.createObjectURL(blob), '_blank', 'noopener');
      }
    }
    chartShot() {
      const src = this.app.chart.canvas || $q('#chart'), w = Math.min(1100, src.width), h = Math.round(src.height * w / src.width);
      const c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(src, 0, 0, w, h);
      return new Promise(res => c.toBlob(res, 'image/jpeg', 0.75));
    }

    /* ================= 5) news blackout ================= */
    blackout(now) {
      const min = +this.app.st.sig.newsMin || 0, nw = this.app.news; if (!min || !nw || !nw.events) return null;
      now = now || Date.now();
      const e = nw.events.filter(x => x.relevant && x.impact === 'High' && Math.abs(x.t - now) <= min * 60e3).sort((a, z) => Math.abs(a.t - now) - Math.abs(z.t - now))[0];
      return e ? { e, mins: Math.round((e.t - now) / 60e3) } : null;
    }
    nearNews(t) { // was this past signal within the blackout window of a known high-impact release?
      const min = +this.app.st.sig.newsMin || 0, nw = this.app.news; if (!min || !nw || !nw.events) return false;
      return nw.events.some(x => x.relevant && x.impact === 'High' && Math.abs(x.t - t) <= min * 60e3);
    }
    blackoutHtml() {
      const b = this.blackout(); if (!b) return '';
      const when = b.mins > 0 ? `in ${b.mins} min` : b.mins < 0 ? `${-b.mins} min ago` : 'now';
      return `<div class="blackout">⚠ <b>News blackout</b> — ${escH(b.e.country)} ${escH(b.e.title)} ${when}. Spreads widen and price can spike both ways; new signal alerts are paused for ±${this.app.st.sig.newsMin} min.</div>`;
    }

    /* ================= 6) higher-timeframe trend strip + 7) daily levels ================= */
    trendOf(bars) {
      if (!bars || bars.length < 55) return null;
      const c = bars.map(b => b.c), e20 = TA.ema(c, 20), e50 = TA.ema(c, 50), n = c.length - 2; // last CLOSED candle
      const p = c[n], a = e20[n], z = e50[n]; if (!fin(a) || !fin(z)) return null;
      return p > a && a > z ? 1 : p < a && a < z ? -1 : 0;
    }
    aggregate(bars, ms) {
      const out = []; let cur = null;
      for (const b of bars) {
        const t = Math.floor(b.t / ms) * ms;
        if (!cur || cur.t !== t) { cur = { t, o: b.o, h: b.h, l: b.l, c: b.c }; out.push(cur); }
        else { cur.h = Math.max(cur.h, b.h); cur.l = Math.min(cur.l, b.l); cur.c = b.c; }
      }
      return out;
    }
    async refreshHTF() {
      const app = this.app, p = app.provider; this.htfBusy = true; this.htfAt = performance.now();
      const key = this.symKey(), res = {};
      const own = p.series.bars;
      for (const tf of ['15m', '1h', '4h', '1d']) {
        let bars = null;
        try { if (typeof p.historyBars === 'function') bars = await p.historyBars(tf, 150); } catch (e) { bars = null; }
        if (this.app.provider !== p) { this.htfBusy = false; return; }
        if (!bars || !bars.length) bars = TF_MS[tf] >= p.series.ms ? this.aggregate(own, TF_MS[tf]) : null;
        if (this.symKey() !== key) { this.htfBusy = false; return; }
        res[tf] = { dir: this.trendOf(bars), cur: tf === app.st.tf };
        if (tf === '1d') this.dailyBars = bars;
        if (tf === '1d' && bars && bars.length >= 2) { const y = bars[bars.length - 2]; this.daily = { t: y.t, h: y.h, l: y.l, c: y.c }; }
      }
      this.htf = res; this.htfBusy = false; this.renderStrip(); app.dirty = true;
    }
    renderStrip() {
      const el = $q('#htfStrip'); if (!el) return;
      if (!this.htf) { el.innerHTML = '<span class="muted">Trend …</span>'; return; }
      const up = this.app.colors.upText, dn = this.app.colors.downText;
      el.innerHTML = '<span class="muted">Trend</span>' + Object.entries(this.htf).map(([tf, r]) => {
        const d = r.dir, c = d > 0 ? up : d < 0 ? dn : 'var(--muted)';
        return `<span class="htf ${r.cur ? 'cur' : ''}" title="${tf.toUpperCase()}: ${d == null ? 'not enough data' : d > 0 ? 'up — price above EMA 20 above EMA 50' : d < 0 ? 'down — price below EMA 20 below EMA 50' : 'mixed'}" style="--c:${c}">${tf.toUpperCase()} ${d == null ? '·' : d > 0 ? '▲' : d < 0 ? '▼' : '◆'}</span>`;
      }).join('');
    }

    /* ---------- chart overlays: previous-day high / low, Asian range, session opens, price alerts ---------- */
    drawChart(ch, bars, C) {
      const I = this.app.st.ind, ctx = ch.ctx, ms = ch.series.ms, lastT = bars[ch.lastIdx].t;
      const idxOfT = t => {
        if (t >= lastT) return ch.lastIdx + (t - lastT) / ms;
        if (t < bars[0].t) return -1;
        let lo = 0, hi = ch.lastIdx; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].t <= t) lo = m; else hi = m - 1; }
        return lo + (t - bars[lo].t) / ms;
      };
      const hLine = (price, txt, col, dash, x0, x1) => {
        const y = Math.round(ch.py(price)) + 0.5; if (y < ch.main.y + 4 || y > ch.main.y + ch.main.h - 4) return;
        x0 = x0 == null ? 0 : Math.max(0, x0); x1 = x1 == null ? ch.plotW : Math.min(ch.plotW, x1); if (x1 <= x0) return;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash(dash); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
        ctx.font = '600 9px Inter, system-ui, sans-serif'; const tw = ctx.measureText(txt).width + 8, lx = Math.max(x0, x1 - tw - 2);
        ctx.fillStyle = hexA(C.bg, 0.85); ctx.fillRect(lx, y - 7, tw, 13); ctx.fillStyle = col; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, lx + 4, y + 0.5);
      };
      ctx.save();
      const intraday = ms <= 36e5;
      if (I.sessions && I.sessions.on && intraday) {
        const d0 = new Date(bars[Math.max(0, ch.i0)].t - 864e5), d1 = new Date(lastT + 864e5);
        ctx.font = '600 9px Inter, system-ui, sans-serif'; ctx.textBaseline = 'top';
        for (let t = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate()); t <= d1.getTime(); t += 864e5) {
          const d = new Date(t), wd = d.getUTCDay(); if (wd === 0 || wd === 6) continue;
          for (const s of SESSIONS) {
            const ot = atZone(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), s.h, 0, s.tz), idx = idxOfT(ot); if (idx < 0) continue;
            const x = Math.round(ch.xOf(idx)) + 0.5; if (x < 0 || x > ch.plotW) continue;
            ctx.strokeStyle = hexA(s.col, 0.35); ctx.setLineDash([1, 3]); ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(x, ch.main.y + 22); ctx.lineTo(x, ch.main.y + ch.main.h); ctx.stroke(); ctx.setLineDash([]);
            ctx.fillStyle = hexA(s.col, 0.85); ctx.textAlign = 'left'; ctx.fillText(s.name, x + 3, ch.main.y + 24);
          }
        }
      }
      if (I.levels && I.levels.on) {
        if (this.daily) {
          hLine(this.daily.h, `PDH ${this.fmt(this.daily.h)}`, '#94a3b8', [6, 4]);
          hLine(this.daily.l, `PDL ${this.fmt(this.daily.l)}`, '#94a3b8', [6, 4]);
        }
        if (intraday) { // Asian range: Tokyo open → London open of the latest session
          const now = new Date(lastT); let best = null;
          for (let k = 0; k < 3 && !best; k++) {
            const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - k));
            const a = atZone(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 9, 0, 'Asia/Tokyo'), z = atZone(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 8, 0, 'Europe/London');
            if (a <= lastT && z > a) best = { a, z };
          }
          if (best) {
            let hi = -Infinity, lo = Infinity;
            for (const b of bars) if (b.t >= best.a && b.t < best.z) { hi = Math.max(hi, b.h); lo = Math.min(lo, b.l); }
            if (isFinite(hi)) {
              const xa = ch.xOf(idxOfT(best.a)), xz = best.z > lastT ? ch.plotW : ch.xOf(idxOfT(best.z));
              ctx.fillStyle = 'rgba(167,139,250,0.05)'; ctx.fillRect(Math.max(0, xa), ch.py(hi), Math.max(0, xz - Math.max(0, xa)), ch.py(lo) - ch.py(hi));
              hLine(hi, `Asia H ${this.fmt(hi)}`, '#a78bfa', [2, 3], xa, xz);
              hLine(lo, `Asia L ${this.fmt(lo)}`, '#a78bfa', [2, 3], xa, xz);
            }
          }
        }
      }
      for (const a of this.alertsHere()) hLine(a.price, `🔔 ${this.fmt(a.price)}`, '#f5b83d', [5, 3]);
      if (this.app.day) this.app.day.drawChart(ch, C, hLine, idxOfT);
      ctx.restore();
    }

    /* ================= 8) price alerts + Telegram ================= */
    alertsHere() { const k = this.symKey(); return (this.app.st.alerts || []).filter(a => a.sym === k); }
    addAlert(price) {
      const p = this.lastPrice(); if (!fin(price) || !fin(p)) return;
      this.app.st.alerts.push({ id: Date.now().toString(36), sym: this.symKey(), price, above: price > p });
      this.app.save(); this.renderAlerts(); this.app.dirty = true;
    }
    checkPriceAlerts(prev, p) {
      const st = this.app.st, k = this.symKey(), hit = st.alerts.filter(a => a.sym === k && (a.above ? p >= a.price : p <= a.price));
      if (!hit.length) return;
      st.alerts = st.alerts.filter(a => !hit.includes(a)); this.app.save(); this.renderAlerts(); this.app.dirty = true;
      for (const a of hit) this.notify(`🔔 ${this.app.symbolLabel()} ${a.above ? 'rose to' : 'fell to'} ${this.fmt(a.price)} (now ${this.fmt(p)})`, true);
    }
    renderAlerts() {
      const el = $q('#alertList'); if (!el) return;
      const list = this.alertsHere();
      el.innerHTML = list.length ? list.map(a => `<div class="kv"><span>${a.above ? 'Rises to' : 'Falls to'}</span><b>${this.fmt(a.price)}</b> <button class="linkbtn" data-adel="${a.id}">remove</button></div>`).join('')
        : '<p class="muted small">No price alerts for this symbol.</p>';
    }
    // the extra settings under the Signal tab (built once, so typing isn't interrupted by live updates)
    buildForm(box) {
      const st = this.app.st, r = st.risk;
      box.insertAdjacentHTML('beforeend', `
        <h4>Position size</h4>
        <div class="form sig-grid">
          <label>Account size ($)<input type="number" min="0" step="100" data-r="account" value="${r.account}"></label>
          <label>Risk per trade (%)<input type="number" min="0" max="100" step="0.25" data-r="pct" value="${r.pct}"></label>
          <label title="Contract size. 0 = automatic: gold 100 oz, silver 5,000 oz, FX 100,000, crypto 1 coin.">Units per lot (0 = auto)<input type="number" min="0" step="any" data-r="units" value="${r.units}"></label>
        </div>
        <h4>Price alerts</h4>
        <div class="ai-row"><input type="number" step="any" id="alertPrice" placeholder="Price, e.g. ${this.fmt(this.lastPrice()) === '—' ? '3700' : this.fmt(this.lastPrice()).replace(/,/g, '')}"><button class="btn" id="alertAdd">Add alert</button></div>
        <div id="alertList"></div>
        <p class="muted small">Alerts sound, show a notification and — if set up in ⚙ Settings — go to your Telegram.</p>
        <button class="sig-btn ghost" id="xlsBtn">Download Excel (backtest + journal)</button>`);
      box.addEventListener('change', e => {
        const k = e.target.dataset.r; if (!k) return;
        const v = parseFloat(e.target.value); if (!(v >= 0)) return; r[k] = v; this.app.save(); this.app.dirty = true;
      });
      box.addEventListener('click', e => {
        if (e.target.id === 'alertAdd') { const v = parseFloat($q('#alertPrice').value); if (isFinite(v)) { this.addAlert(v); $q('#alertPrice').value = ''; } }
        else if (e.target.dataset.adel) { st.alerts = st.alerts.filter(a => a.id !== e.target.dataset.adel); this.app.save(); this.renderAlerts(); this.app.dirty = true; }
        else if (e.target.id === 'xlsBtn') this.exportExcel();
      });
      this.renderAlerts();
    }
    /* ================= paper trading (forward test of every new signal) ================= */
    openPaper(e) {
      const app = this.app; if (!app.st.paper.on || !e || !fin(e.entry) || !fin(e.risk)) return;
      const id = 'p' + e.t.toString(36) + this.symName();
      if (this.journal.some(j => j.id === id)) return;
      const k = this.riskCalc(e.entry, e.sl, e.tp), mode = app.st.sig.exit || 'fixed';
      const T = SIGNALS.newTrade(e.dir, e.entry, e.risk, (app.st.sig.tp || 3) / (app.st.sig.sl || 1.5), mode);
      this.journal.push({ id, t: e.t + app.provider.series.ms, sym: this.symName(), label: app.symbolLabel(), tf: app.st.tf, dir: e.dir, entry: e.entry, sl: e.sl, tp: mode === 'trail' ? NaN : e.tp,
        exit: NaN, lots: k ? k.lotsR : 0, units: this.unitsPerLot(), risk: e.risk, costR: e.costR || 0, src: 'paper', mode, paperT: T, notes: `Auto paper trade · ${SIGNALS.EXITS[mode]}` });
      this.saveJournal(); this.renderJournalList();
    }
    stepPaper(p) {
      const sym = this.symName(); let changed = false;
      for (const j of this.journal) {
        if (j.src !== 'paper' || fin(j.exit) || j.sym !== sym || !j.paperT) continue;
        const T = j.paperT, before = JSON.stringify(T);
        SIGNALS.stepTrade(T, p, p);
        if (T.done) {
          j.exit = T.exitPx; j.exitT = Date.now(); j.exitType = T.exitType; j.Rfix = T.grossR - (j.costR || 0); changed = true;
          this.notify(`📝 Paper ${j.dir > 0 ? 'BUY' : 'SELL'} ${j.label} closed (${T.exitType}) ${j.Rfix >= 0 ? '+' : ''}${j.Rfix.toFixed(2)}R`, false);
        } else if (JSON.stringify(T) !== before) changed = true;
      }
      if (changed) { this.saveJournal(); this.renderJournalList(); }
    }

    /* ================= daily loss limit ================= */
    today() {
      const d0 = new Date(); d0.setHours(0, 0, 0, 0); const t0 = d0.getTime();
      const mine = this.journal.filter(j => j.src !== 'paper');
      const count = mine.filter(j => j.t >= t0).length;
      const R = mine.filter(j => fin(j.exit) && (j.exitT || j.t) >= t0).reduce((s, j) => s + (fin(this.jStats(j).R) ? this.jStats(j).R : 0), 0);
      return { count, R };
    }
    guardHit() {
      const g = this.app.st.guard; if (!g || !g.on) return null;
      const td = this.today();
      if (g.lossR > 0 && td.R <= -g.lossR) return `daily loss limit reached (${td.R.toFixed(1)}R today, limit −${g.lossR}R)`;
      if (g.trades > 0 && td.count >= g.trades) return `${td.count} trades today (limit ${g.trades})`;
      return null;
    }
    guardHtml() {
      const h = this.guardHit(); if (!h) return '';
      return `<div class="blackout guard">⛔ <b>Stop for today</b> — ${escH(h)}. Signal alerts are paused until tomorrow. Paper trades still run.</div>`;
    }

    /* ================= exit styles compared ================= */
    exitsHtml(st) {
      const c = st.compare; if (!c) return '';
      const up = this.app.colors.upText, dn = this.app.colors.downText;
      const rows = Object.entries(SIGNALS.EXITS).map(([k, name]) => { const x = c[k]; if (!x) return '';
        return `<tr class="${k === st.mode ? 'cur' : ''}"><td>${name}</td><td>${x.closed}</td><td>${fin(x.winRate) ? x.winRate.toFixed(0) + '%' : '—'}</td><td>${fin(x.pf) ? x.pf.toFixed(2) : '—'}</td><td style="color:${x.netR >= 0 ? up : dn};font-weight:700">${x.closed ? (x.netR >= 0 ? '+' : '') + x.netR.toFixed(1) + 'R' : '—'}</td></tr>`; }).join('');
      return `<h4>Exit styles on the same signals</h4><table class="mtf"><thead><tr><th>Exit</th><th>Trades</th><th>Win</th><th>PF</th><th>Net</th></tr></thead><tbody>${rows}</tbody></table>
        <p class="muted small">Highlighted = the one in use (change it under Signal settings → Exit style). Same entries, costs and history.</p>`;
    }

    /* ================= losing-streak & drawdown simulator ================= */
    streak(events) {
      const R = events.filter(e => (e.result === 'win' || e.result === 'loss') && fin(e.R)).map(e => e.R);
      if (R.length < 15) return null;
      const key = R.length + '|' + R.reduce((a, x) => a + x, 0).toFixed(4);
      if (this._mc && this._mc.key === key) return this._mc;
      const RUNS = 2000, N = 100, dd = [], ls = [], fin2 = [];
      let seed = 12345; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; // repeatable
      for (let r = 0; r < RUNS; r++) {
        let run = 0, peak = 0, maxDD = 0, s = 0, maxS = 0;
        for (let k = 0; k < N; k++) {
          const x = R[Math.floor(rnd() * R.length)]; run += x; peak = Math.max(peak, run); maxDD = Math.max(maxDD, peak - run);
          s = x <= 0 ? s + 1 : 0; maxS = Math.max(maxS, s);
        }
        dd.push(maxDD); ls.push(maxS); fin2.push(run);
      }
      const q = (a, p) => { const z = a.slice().sort((x, y) => x - y); return z[Math.min(z.length - 1, Math.floor(p * z.length))]; };
      const wr = R.filter(x => x > 0).length / R.length;
      this._mc = { key, n: R.length, wr, ddMed: q(dd, 0.5), dd95: q(dd, 0.95), lsMed: q(ls, 0.5), ls95: q(ls, 0.95), finMed: q(fin2, 0.5), neg: fin2.filter(x => x < 0).length / RUNS,
        formula: Math.log(N) / Math.log(1 / Math.max(1e-6, 1 - wr)) };
      return this._mc;
    }
    streakHtml(events) {
      const m = this.streak(events); if (!m) return '';
      const pct = +this.app.st.risk.pct || 1, acct = +this.app.st.risk.account || 0;
      const ddPct = x => (1 - Math.pow(1 - pct / 100, x)) * 100; // losing x R in a row-equivalent at pct% per R
      return `<h4>What to expect over the next 100 trades</h4>
        <div class="kv"><span>Longest losing run</span>typically <b>${m.lsMed}</b>, 1 in 20 runs <b>${m.ls95}+</b> <i class="muted">(formula: ln 100 ÷ ln(1/${(1 - m.wr).toFixed(2)}) ≈ ${m.formula.toFixed(1)})</i></div>
        <div class="kv"><span>Worst drawdown</span>typically <b>${m.ddMed.toFixed(1)}R</b> ≈ ${ddPct(m.ddMed).toFixed(0)}% of the account; 1 in 20: <b>${m.dd95.toFixed(1)}R</b> ≈ ${ddPct(m.dd95).toFixed(0)}%${acct ? ` (${this.money(acct * ddPct(m.dd95) / 100)})` : ''} at ${pct}% risk</div>
        <div class="kv"><span>Chance of being down</span><b style="color:${m.neg > 0.5 ? 'var(--dn)' : 'inherit'}">${(m.neg * 100).toFixed(0)}%</b> after 100 trades <i class="muted">(median ${m.finMed >= 0 ? '+' : ''}${m.finMed.toFixed(1)}R)</i></div>
        <p class="muted small">2,000 shuffles of the ${m.n} finished backtest trades. It shows how normal bad runs look — not a forecast.</p>`;
    }

    /* ================= same settings on other markets ================= */
    async testMarkets() {
      const app = this.app;
      if (app.st.source !== 'binance' || typeof BinanceProvider !== 'function') { app.toast('The market comparison uses Binance data — switch the source to Binance first.'); return; }
      const tf = app.st.tf, key = this.mtfKey().replace(this.symKey(), '*') + tf;
      this.markets = { key, busy: true, rows: [] }; app._forceSide = true; app.renderSide();
      for (const sym of ['XAUUSDT', 'XAGUSDT', 'BTCUSDT']) {
        try {
          const p = new BinanceProvider(sym, tf, () => {}, () => {}, { align: false });
          const b = await p.historyBars(tf, 1500);
          this.markets.rows.push({ sym, st: app.analyse(b, tf).sig.stats });
        } catch (e) { this.markets.rows.push({ sym, err: String(e.message || e).slice(0, 60) }); }
        app._forceSide = true; app.renderSide();
      }
      this.markets.busy = false; app._forceSide = true; app.renderSide();
    }
    marketsHtml() {
      const m = this.markets; if (!m) return '';
      if (m.key !== this.mtfKey().replace(this.symKey(), '*') + this.app.st.tf) return '<p class="muted small">Settings changed since the market comparison — run it again.</p>';
      const up = this.app.colors.upText, dn = this.app.colors.downText, names = { XAUUSDT: 'Gold', XAGUSDT: 'Silver', BTCUSDT: 'BTC' };
      const rows = m.rows.map(r => r.err ? `<tr><td>${names[r.sym]}</td><td colspan="3" class="muted">${escH(r.err)}</td></tr>`
        : `<tr><td>${names[r.sym]}</td><td>${r.st.closed}</td><td>${fin(r.st.winRate) ? r.st.winRate.toFixed(0) + '%' : '—'}</td><td style="color:${r.st.netR >= 0 ? up : dn};font-weight:700">${r.st.closed ? (r.st.netR >= 0 ? '+' : '') + r.st.netR.toFixed(1) + 'R' : '—'}</td></tr>`).join('');
      const ok = m.rows.filter(r => !r.err && r.st.closed >= 15), pos = ok.filter(r => r.st.netR > 0).length;
      return `<h4>Same settings on other markets (${this.app.st.tf.toUpperCase()}, 1500 candles)</h4>
        <table class="mtf"><thead><tr><th>Market</th><th>Trades</th><th>Win</th><th>Net</th></tr></thead><tbody>${rows}</tbody></table>
        <p class="muted small">${m.busy ? 'Testing…' : ok.length ? (pos === ok.length ? 'Profitable on every market tested — a good sign the rules are not just fitted to one chart.' : pos ? `Profitable on ${pos} of ${ok.length} markets — treat with caution.` : 'Not profitable on any market tested.') : ''}</p>`;
    }

    /* settings file for the GitHub Action that sends alerts while the site is closed */
    downloadServerConfig() {
      const st = this.app.st, sym = st.source === 'binance' ? st.symbol : 'XAUUSDT';
      const out = { note: 'Settings for the Telegram alerts GitHub Action (scripts/signal-check.mjs). Upload this file to the repo root, replacing the old one.',
        markets: [sym], timeframes: ['4h', '1d'], swingLen: st.swingLen, sig: st.sig, ind: st.ind };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 1) + '\n'], { type: 'application/json' }));
      a.download = 'signals-config.json'; a.click();
      this.app.toast('Downloaded signals-config.json — upload it to the root of your GitHub repo to use these settings for phone alerts.');
    }

    /* ================= backup / restore ================= */
    async backup() {
      const shots = {};
      for (const j of this.journal) if (j.shot) {
        const blob = await idb.get(j.id).catch(() => null);
        if (blob) shots[j.id] = await new Promise(res => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(blob); });
      }
      const st = JSON.parse(JSON.stringify(this.app.st)); if (st.tg) st.tg.token = ''; // never put the bot token in a file
      const data = { app: 'Pulse Terminal', version: 14, saved: new Date().toISOString(), journal: this.journal, shots, settings: st, demo: this.app.day ? this.app.day.demo.s : null };
      const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
      a.download = `Pulse backup ${new Date().toISOString().slice(0, 10)}.json`; a.click();
      this.app.toast(`Backup saved: ${this.journal.length} trades, ${Object.keys(shots).length} screenshots and your settings (without the Telegram token).`);
    }
    async restore(file) {
      let data; try { data = JSON.parse(await file.text()); } catch (e) { this.app.toast('That file is not a Pulse backup.'); return; }
      if (!data || data.app !== 'Pulse Terminal' || !Array.isArray(data.journal)) { this.app.toast('That file is not a Pulse backup.'); return; }
      const have = new Set(this.journal.map(j => j.id)); let added = 0;
      for (const j of data.journal) if (j && j.id && !have.has(j.id)) { this.journal.push(j); added++; }
      for (const [id, url] of Object.entries(data.shots || {})) { try { await idb.put(id, await (await fetch(url)).blob()); } catch (e) { /* skip */ } }
      this.saveJournal(); this.renderJournalList();
      if (data.demo && this.app.day) this.app.day.demo.restore(data.demo);
      if (data.settings && confirm(`Added ${added} trades from the backup. Also restore the settings saved in it (indicators, signal and risk settings, alerts)?`)) {
        const tok = this.app.st.tg && this.app.st.tg.token; const s = data.settings; if (s.tg) s.tg.token = tok || '';
        localStorage.setItem('pulse.settings.v1', JSON.stringify(s)); location.reload(); return;
      }
      this.app.toast(`Restored ${added} trades.`);
    }

    notify(msg, sound) {
      const app = this.app; app.toast(msg);
      if (sound) {
        try {
          const ac = app._ac || (app._ac = new (window.AudioContext || window.webkitAudioContext)());
          [0, 0.16, 0.32].forEach(d => { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = 880; g.gain.value = 0.07; o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + d); o.stop(ac.currentTime + d + 0.1); });
        } catch (e) { /* no audio */ }
      }
      if ('Notification' in window && Notification.permission === 'granted') { try { new Notification(app.st.brand, { body: msg, icon: 'assets/logo.svg' }); } catch (e) { /* ignore */ } }
      this.telegram(msg);
    }
    async telegram(text, force) {
      const t = this.app.st.tg; if (!t || !t.token || !t.chat || (!t.on && !force)) return { ok: false, skipped: true };
      const tok = String(t.token).trim(); if (!/^\d+:[\w-]+$/.test(tok)) return { ok: false, error: 'the bot token should look like 123456789:ABC-def…' };
      const url = `https://api.telegram.org/bot${tok}/sendMessage`, body = new URLSearchParams({ chat_id: t.chat, text: `${this.app.st.brand}: ${text}` });
      try {
        const r = await fetch(url, { method: 'POST', body }); const j = await r.json().catch(() => ({}));
        return { ok: !!j.ok, error: j.description };
      } catch (e) {
        try { await fetch(url, { method: 'POST', body, mode: 'no-cors' }); return { ok: true, unverified: true }; } catch (e2) { return { ok: false, error: e2.message }; }
      }
    }
  }
  return { Extras };
})();
