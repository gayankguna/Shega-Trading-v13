/* v15 day-trader tools: News Reaction panel, daily range meter, demo trading (virtual money).
   Everything is computed in this browser from public prices; demo trades never leave this page.
   Educational tool — not financial advice. */
'use strict';

const DAY = (() => {
  const MIN = 60e3, DAYMS = 864e5;
  const fin = v => typeof v === 'number' && isFinite(v);
  const q$ = s => document.querySelector(s);
  const med = a => { const s = a.filter(fin).sort((x, y) => x - y), n = s.length; return !n ? NaN : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) || d; } catch (e) { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode / full */ } };
  // New York clock time → UTC (follows daylight saving)
  const nyTime = (day, h, m) => {
    const g = Date.parse(`${day}T${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:00Z`);
    const hr = +new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', hour: '2-digit' }).format(new Date(g + 4 * 36e5));
    return g + (hr === h ? 4 : 5) * 36e5;
  };

  /* Official release days (BLS, Census Bureau, Federal Reserve). Later ones are added by the page itself as they pass. */
  const KINDS = {
    retail: { name: 'Retail Sales', at: [8, 30], days: '2026-01-14 2026-02-10 2026-03-06 2026-04-01 2026-04-21 2026-05-14 2026-06-17 2026-07-16 2026-08-14 2026-09-16 2026-10-15 2026-11-17' },
    cpi: { name: 'CPI inflation', at: [8, 30], days: '2026-01-13 2026-02-13 2026-03-11 2026-04-10 2026-05-12 2026-06-10 2026-07-14 2026-08-12 2026-09-11 2026-10-14 2026-11-10 2026-12-10' },
    jobs: { name: 'US jobs report', at: [8, 30], days: '2026-01-09 2026-02-11 2026-03-06 2026-04-03 2026-05-08 2026-06-05 2026-07-02 2026-08-07 2026-09-04 2026-10-02 2026-11-06 2026-12-04' },
    ppi: { name: 'PPI inflation', at: [8, 30], days: '2026-01-14 2026-01-30 2026-02-27 2026-03-18 2026-04-14 2026-05-13 2026-06-11 2026-07-15 2026-08-13 2026-09-10 2026-10-15 2026-11-13 2026-12-15' },
    fomc: { name: 'Fed decision', at: [14, 0], days: '2026-01-28 2026-03-18 2026-04-29 2026-06-17 2026-07-29 2026-09-16 2026-10-28 2026-12-09' },
  };
  function kindOf(title, ccy) {
    const t = String(title).toLowerCase(); if (ccy !== 'USD') return null;
    if (/retail sales/.test(t)) return 'retail';
    if (/\bcpi\b/.test(t)) return 'cpi';
    if (/\bppi\b/.test(t)) return 'ppi';
    if (!/adp/.test(t) && /non-?farm|unemployment rate|average hourly/.test(t)) return 'jobs';
    if (/federal funds rate|fomc statement|fomc economic/.test(t)) return 'fomc';
    return null;
  }

  /* ---------- reading a move (pure functions, also used on the history) ---------- */
  // pre = 1m bars of the 30 min before, post = 1m bars since the release, p0 = last price before it
  function readMove(pre, post, p0) {
    if (!pre.length || !post.length || !fin(p0)) return null;
    const preHi = Math.max(...pre.map(b => b.h)), preLo = Math.min(...pre.map(b => b.l));
    const hi = Math.max(...post.map(b => b.h)), lo = Math.min(...post.map(b => b.l)), c = post[post.length - 1].c;
    const up = hi > preHi, dn = lo < preLo, inside = c <= preHi && c >= preLo;
    let key, dir = Math.sign(c - p0), kept = NaN;
    if (!up && !dn) key = 'quiet';
    else if (up && dn) key = 'fakeout';
    else {
      dir = up ? 1 : -1; const E = up ? hi - p0 : p0 - lo; kept = E > 0 ? (c - p0) * dir / E : 0;
      key = inside ? 'fakeout' : kept >= 0.5 ? 'cont' : 'fade';
    }
    return { key, dir, kept, both: up && dn, preHi, preLo, hi, lo, c, far: Math.max(hi - p0, p0 - lo) };
  }
  const LABEL = { cont: 'CONTINUING', fade: 'FADING', fakeout: 'FAKEOUT', quiet: 'NO BREAKOUT' };
  const cut = (bars, t, a, z) => bars.filter(b => b.t >= t + a * MIN && b.t < t + z * MIN);
  function measure(bars, t) {
    const pre = cut(bars, t, -30, 0), p = k => cut(bars, t, 0, k), all = p(60);
    if (pre.length < 20 || all.length < 45 || all[all.length - 1].t < t + 57 * MIN) return null;
    const p0 = pre[pre.length - 1].c, pc = v => v / p0 * 100, m15 = readMove(pre, p(15), p0), m60 = readMove(pre, all, p0), c5 = p(5);
    return { t, p0, m5: pc(c5[c5.length - 1].c - p0), m15: pc(m15.c - p0), m60: pc(m60.c - p0), far15: pc(m15.far), far60: pc(m60.far), both: m60.both, l15: m15.key, d15: m15.dir };
  }
  function histStats(rows) {
    const r = rows.filter(x => x && fin(x.far15)); if (!r.length) return null;
    const cont = r.filter(x => x.l15 === 'cont');
    return { n: r.length, far15: med(r.map(x => x.far15)), far60: med(r.map(x => x.far60)), max15: Math.max(...r.map(x => x.far15)), max60: Math.max(...r.map(x => x.far60)), norm: med(r.map(x => x.norm)),
      held: r.filter(x => x.m5 && Math.sign(x.m5) === Math.sign(x.m60)).length, both: r.filter(x => x.both).length,
      contN: cont.length, contOk: cont.filter(x => (x.m60 - x.m15) * x.d15 > 0).length };
  }

  /* ================================================================== News Reaction */
  class React {
    constructor(day) {
      this.day = day; this.app = day.app; this.pick = null; this.hist = {}; this.live = null; this.showHist = false;
      this.cache = load('pulse.newshist.v1', {}); this.actuals = load('pulse.newsact.v1', {}); this.learned = load('pulse.newsdates.v1', {});
    }
    evKey(e) { return e.country + '|' + e.title + '|' + e.t; }
    actualOf(e) { return this.actuals[this.evKey(e)] || ''; }
    groups() {
      const nw = this.app.news, m = new Map();
      for (const e of (nw && nw.events) || []) if (e.relevant && e.impact === 'High') { if (!m.has(e.t)) m.set(e.t, []); m.get(e.t).push(e); }
      return [...m].sort((a, z) => a[0] - z[0]).map(([t, items]) => ({ t, items, kind: items.map(e => kindOf(e.title, e.country)).find(Boolean) || null }));
    }
    featured(now) {
      const g = this.groups(); if (!g.length) return null;
      const chosen = this.pick && g.find(x => x.t === this.pick); if (chosen) return chosen;
      return g.filter(x => now >= x.t && now - x.t < 60 * MIN).pop() || g.find(x => x.t > now) || g[g.length - 1];
    }
    name(g) { return g.kind ? KINDS[g.kind].name : g.items[0].title; }
    histSym() {
      const ex = this.app.news && this.app.news.ex, st = this.app.st; if (!ex) return null;
      if (ex.kind === 'metal') return ex.name === 'silver' ? 'XAGUSDT' : 'XAUUSDT';
      if (ex.kind === 'crypto') return st.source === 'binance' ? st.symbol : 'BTCUSDT';
      return null;
    }
    dates(kind) {
      const K = KINDS[kind], base = K.days.split(' ').map(d => nyTime(d, K.at[0], K.at[1]));
      return [...new Set(base.concat(this.learned[kind] || []))].filter(t => t < Date.now() - 62 * MIN).sort((a, z) => a - z).slice(-14);
    }
    learn(now) { // remember releases from the calendar once they are an hour old
      let ch = false;
      for (const g of this.groups()) if (g.kind && now > g.t + 62 * MIN && !this.dates(g.kind).includes(g.t)) { (this.learned[g.kind] = this.learned[g.kind] || []).push(g.t); ch = true; delete this.hist[this.histSym() + g.kind]; }
      if (ch) store('pulse.newsdates.v1', this.learned);
    }
    async loadHist(kind) {
      const sym = this.histSym(); if (!kind || !sym) return;
      const id = sym + kind, old = this.hist[id]; if (old && (old.busy || !old.err || Date.now() - old.at < 60e3)) return;
      const H = this.hist[id] = { busy: true, rows: [], at: Date.now() };
      const shared = new Map(); for (const k of Object.keys(KINDS)) for (const t of this.dates(k)) shared.set(t, (shared.get(t) || []).concat(KINDS[k].name));
      try {
        const p = new BinanceProvider(sym, '1m', () => {}, () => {}, { align: false });
        const bars = async (iv, from, n) => (await p.getJSON(`/api/v3/klines?symbol=${sym}&interval=${iv}&startTime=${from}&limit=${n}`)).map(k => ({ t: k[0], o: +k[1], h: +k[2], l: +k[3], c: +k[4] }));
        for (const t of this.dates(kind)) {
          const ck = sym + '|' + t; let r = this.cache[ck];
          if (r === undefined) {
            r = measure(await bars('1m', t - 30 * MIN, 90), t);
            if (r) { // normal 15 minutes at the same clock time on the 10 days before (weekdays)
              const q = (await bars('15m', t - 10 * DAYMS, 960)).filter(b => b.t < t && (t - b.t) % DAYMS === 0 && ![0, 6].includes(new Date(b.t).getUTCDay()));
              r.norm = med(q.map(b => Math.max(b.h - b.o, b.o - b.l) / b.o * 100));
            }
            this.cache[ck] = r; store('pulse.newshist.v1', this.cache);
          }
          if (r) H.rows.push({ ...r, with: (shared.get(t) || []).filter(n => n !== KINDS[kind].name) });
        }
        H.busy = false; H.stats = histStats(H.rows);
      } catch (e) { H.busy = false; H.err = String(e.message || e).slice(0, 80); H.at = Date.now(); }
      this.app.dirty = true;
    }
    getHist(g) { const s = this.histSym(); return g && g.kind && s ? this.hist[s + g.kind] : null; }

    /* 1-minute bars around the event for the symbol on the chart */
    async refreshLive(g, now) {
      const app = this.app, p = app.provider; if (!p || !p.series.bars.length || app.st.source === 'demo') return;
      if (now < g.t - 30 * MIN || now > g.t + 36 * 36e5) { this.live = null; return; }
      const L = this.live, id = this.day.x.symKey() + g.t, S = p.series.bars;
      if (app.st.tf === '1m' && S[0].t <= g.t - 30 * MIN) { this.live = { id, bars: cut(S, g.t, -30, 60).filter(b => fin(b.o)) }; return; }
      if (L && L.id === id && (L.busy || now - L.at < (now < g.t + 20 * MIN ? 10e3 : 30e3) || (now > g.t + 62 * MIN && L.done))) return;
      const N = this.live = { id, bars: L && L.id === id ? L.bars : [], busy: true, at: now };
      try {
        let b;
        if (p instanceof BinanceProvider) b = (await p.getJSON(`/api/v3/klines?symbol=${p.symbol}&interval=1m&startTime=${g.t - 30 * MIN}&limit=90`)).map(k => ({ t: k[0], o: p.px(k[1]), h: p.px(k[2]), l: p.px(k[3]), c: p.px(k[4]), v: +k[5], buy: +k[9], sell: +k[5] - +k[9] }));
        else b = await p.historyBars('1m', Math.min(3000, Math.ceil((now - g.t) / MIN) + 32));
        N.bars = cut(b, g.t, -30, 60); N.done = now > g.t + 61 * MIN;
      } catch (e) { /* try again on the next round */ }
      N.busy = false;
    }
    tick(now) {
      const g = this.featured(now); if (!g) return;
      if (now - (this._learnAt || 0) > 60e3) { this._learnAt = now; this.learn(now); }
      this.loadHist(g.kind); this.refreshLive(g, now);
    }

    setActual(e, v) {
      v = String(v).trim(); const unit = (String(e.forecast || e.previous).match(/[%KMBT]$/i) || [''])[0];
      if (v && !/^-?\d+([.,]\d+)?\s*[%KMBT]?$/i.test(v)) { this.app.toast('Type just the number, for example 0.3'); return; }
      v = v.replace(',', '.'); if (v && unit && !/[%KMBT]$/i.test(v)) v += unit;
      const k = this.evKey(e); if (v) this.actuals[k] = v; else delete this.actuals[k];
      store('pulse.newsact.v1', this.actuals); this.app.news.refresh(); this.app._consAt = 0;
    }
    // what the typed-in numbers mean: +1 / −1 for the symbol, 0 = as expected, null = not entered, 'mixed'
    surprise(g) {
      const done = g.items.filter(e => e.actual && isFinite(NEWS.num(e.actual)) && isFinite(NEWS.num(e.forecast))); if (!done.length) return null;
      const s = done.map(e => NEWS.num(e.actual) === NEWS.num(e.forecast) ? 0 : Math.sign(e.lean)), up = s.some(x => x > 0), dn = s.some(x => x < 0);
      return up && dn ? 'mixed' : up ? 1 : dn ? -1 : 0;
    }

    html(now) {
      const app = this.app, x = this.day.x, C = app.colors, g = this.featured(now);
      const head = '<h4>⚡ News reaction</h4>';
      if (!g) return head + '<div class="fa-box"><p class="muted">No high-impact release for this symbol in the calendar right now.</p></div>';
      const gs = this.groups(), nm = app.news.ex.name, up = C.upText, dn = C.downText, col = d => d > 0 ? up : d < 0 ? dn : 'var(--muted)';
      const fT = t => { const q = app.chart.dateParts(t); return `${DAYS[q.wd]} ${q.D} ${MONTHS[q.M]} ${pad2(q.h)}:${pad2(q.m)}`; };
      const px = x.lastPrice(), el = now - g.t, $ = pct => x.fmt(px * pct / 100), H = this.getHist(g), S = H && H.stats;
      const left = -el, cd = left > 36e5 ? app.news.fmtIn(left) : `${Math.floor(left / MIN)}:${pad2(Math.floor(left / 1000) % 60)}`;
      let h = head + `<div class="fa-box nr">
        ${gs.length > 1 ? `<select data-nr="pick" aria-label="Choose a release">${gs.map(k => `<option value="${k.t}" ${k.t === g.t ? 'selected' : ''}>${esc(fT(k.t))} — ${esc(this.name(k))}</option>`).join('')}</select>` : ''}
        <div class="nr-top"><b>${esc(g.items[0].country)} ${esc(this.name(g))}</b><b class="cd" style="color:${el < 0 && left < 30 * MIN ? '#f59e0b' : 'var(--text)'}">${el < 0 ? 'in ' + cd : el < 60 * MIN ? Math.floor(el / MIN) + ' min ago' : 'released'}</b></div>
        <p class="muted small">${fT(g.t)} · ${g.items.map(e => `${esc(e.title)}: forecast ${esc(e.forecast || '—')}, previous ${esc(e.previous || '—')}`).join(' · ')}</p>`;

      const L = this.live && this.live.id === x.symKey() + g.t ? this.live.bars : [];
      const pre = cut(L, g.t, -30, 0), post = cut(L, g.t, 0, 60), p0 = pre.length ? pre[pre.length - 1].c : NaN;

      if (el >= 0) { // ---- released: the number + live reading
        h += '<h5>1 · The number</h5>' + g.items.filter(e => isFinite(NEWS.num(e.forecast))).map(e => `<label class="nr-act"><span>${esc(e.title)} <i class="muted">(forecast ${esc(e.forecast)})</i></span><input type="text" inputmode="decimal" data-act="${esc(this.evKey(e))}" value="${esc(e.actual)}" placeholder="actual"></label>`).join('');
        const s = this.surprise(g);
        h += s == null ? '<p class="muted small">Type the actual number when it comes out (the free calendar has no results).</p>'
          : s === 'mixed' ? `<p>The numbers point <b>different ways</b> — reactions are often messy.</p>`
          : s === 0 ? `<p>Exactly as forecast — <b>no surprise</b> in the headline number.</p>`
          : `<p>Surprise usually means <b style="color:${col(s)}">${esc(nm)} ${s > 0 ? '▲' : '▼'}</b>.</p>`;
        const m = post.length ? readMove(pre, post, p0) : null;
        h += '<h5>2 · What price is doing</h5>';
        if (!m) h += `<p class="muted small">${app.st.source === 'demo' ? 'Needs live prices — switch the source to Binance or MT5.' : 'Waiting for the first candle after the release…'}</p>`;
        else {
          const over = el >= 60 * MIN, txt = { cont: `Broke ${m.dir > 0 ? 'above' : 'below'} the pre-news range and kept ${Math.round(m.kept * 100)}% of the move.`, fade: `Broke ${m.dir > 0 ? 'above' : 'below'} the range but has given back ${Math.round((1 - m.kept) * 100)}% of the move.`, fakeout: m.both ? 'Price took out both sides of the pre-news range.' : `Broke ${m.dir > 0 ? 'above' : 'below'} the pre-news range, then came back inside.`, quiet: 'Price is still inside the pre-news range.' }[m.key];
          h += `<div class="nr-badge" style="--c:${m.key === 'cont' ? col(m.dir) : m.key === 'quiet' ? 'var(--muted)' : '#f59e0b'}">${LABEL[m.key]}${m.key === 'cont' ? (m.dir > 0 ? ' ▲' : ' ▼') : ''}</div><p>${txt}${el < 5 * MIN ? ' <b>Very early — this can flip quickly.</b>' : ''}${over ? ' <i class="muted">(after 60 min)</i>' : ''}</p>`;
          const cp = k => { if (el < k * MIN) return '<td class="muted">—</td>'; const b = cut(post, g.t, 0, k), d = b.length ? b[b.length - 1].c - p0 : NaN; return `<td style="color:${col(d)}">${d >= 0 ? '+' : '−'}${x.fmt(Math.abs(d))}</td>`; };
          h += `<table class="mtf"><thead><tr><th>After</th><th>1 min</th><th>5 min</th><th>15 min</th><th>60 min</th></tr></thead><tbody><tr><td>Move</td>${[1, 5, 15, 60].map(cp).join('')}</tr></tbody></table>`;
          if (S) { const ref = el < 15 * MIN ? S.far15 : S.far60, f = m.far / p0 * 100; h += `<div class="kv"><span>Size so far</span>${x.fmt(m.far)} <i class="muted">(${Math.round(f / ref * 100)}% of the usual ${el < 15 * MIN ? '15' : '60'}-min move)</i></div>`; }
          const v = a => a.reduce((q, b) => q + (b.v || 0), 0), vp = v(pre) / pre.length, vr = v(post) / post.length / vp, dl = post.reduce((q, b) => q + (b.buy || 0) - (b.sell || 0), 0) / v(post) * 100;
          if (fin(vr)) h += `<div class="kv"><span>Volume</span>${vr.toFixed(1)}× the 30 min before</div>`;
          if (fin(dl)) h += `<div class="kv"><span>Order flow</span><b style="color:${col(Math.abs(dl) < 3 ? 0 : dl)}">${Math.abs(dl) < 3 ? 'balanced' : dl > 0 ? 'buyers' : 'sellers'} ${dl >= 0 ? '+' : '−'}${Math.abs(dl).toFixed(0)}%</b></div>`;
          if (s === 1 || s === -1) { const d = Math.sign(m.c - p0); h += `<div class="kv"><span>Number vs price</span>${!d ? 'no move yet' : d === s ? '<b>agree</b>' : '<b style="color:#f59e0b">disagree</b> <i class="muted">— price is not following the number</i>'}</div>`; }
          h += `<div class="kv"><span>Pre-news range</span>${x.fmt(m.preLo)} – ${x.fmt(m.preHi)}</div>`;
        }
      } else { // ---- before the release: scenarios
        const it = g.items.find(e => isFinite(NEWS.num(e.forecast)) && NEWS.classify(e.title).good);
        if (it) { const k = NEWS.classify(it.title).good * (app.news.ex.map[it.country] || 0); h += `<h5>If the number is…</h5><div class="nr-sc"><div><span>above ${esc(it.forecast)}</span><b style="color:${col(k)}">${esc(nm)} usually ${k > 0 ? '▲' : '▼'}</b></div><div><span>below ${esc(it.forecast)}</span><b style="color:${col(-k)}">${esc(nm)} usually ${k > 0 ? '▼' : '▲'}</b></div></div>`; }
        if (pre.length) h += `<div class="kv"><span>Range before news</span>${x.fmt(Math.min(...pre.map(b => b.l)))} – ${x.fmt(Math.max(...pre.map(b => b.h)))} <i class="muted">(last 30 min, still forming)</i></div>`;
        else if (left > 30 * MIN) h += '<p class="muted small">The pre-news high and low appear here and on the chart 30 min before the release.</p>';
      }

      // ---- how far it usually moves
      h += '<h5>How far it usually moves</h5>';
      if (!g.kind) h += '<p class="muted small">No saved history for this type of release yet.</p>';
      else if (!this.histSym()) h += '<p class="muted small">History is available for gold, silver and crypto.</p>';
      else if (!H || H.busy) h += `<p class="muted small">Measuring past releases… ${H ? H.rows.length : 0} done</p>`;
      else if (H.err) h += `<p class="muted small">Could not load the history (${esc(H.err)}) — retrying in a minute.</p>`;
      else if (!S) h += '<p class="muted small">No price history for these dates.</p>';
      else {
        h += `<table class="mtf"><thead><tr><th>From the release price</th><th>Typical</th><th>Biggest</th></tr></thead><tbody>
          <tr><td>First 15 min</td><td><b>±${$(S.far15)}</b></td><td>±${$(S.max15)}</td></tr><tr><td>First 60 min</td><td><b>±${$(S.far60)}</b></td><td>±${$(S.max60)}</td></tr>
          ${fin(S.norm) ? `<tr><td class="muted">Normal 15 min, same hour</td><td class="muted">±${$(S.norm)}</td><td></td></tr>` : ''}</tbody></table>
          <div class="kv"><span>First 5-min direction</span>still right after 60 min: <b>${S.held} of ${S.n}</b>${Math.abs(S.held - S.n / 2) < Math.sqrt(S.n) ? ' <i class="muted">— could be chance</i>' : ''}</div>
          <div class="kv"><span>Hit both sides</span><b>${S.both} of ${S.n}</b> <i class="muted">broke the pre-news high and low</i></div>
          ${S.contN ? `<div class="kv"><span>“Continuing” at 15 min</span>went further by 60 min: <b>${S.contOk} of ${S.contN}</b></div>` : ''}
          <button class="linkbtn" data-nr="hist">${this.showHist ? 'Hide' : 'Show'} the ${S.n} past releases</button>`;
        if (this.showHist) h += `<table class="mtf"><thead><tr><th>Date</th><th>5 min</th><th>15 min</th><th>60 min</th><th>At 15 min</th></tr></thead><tbody>${H.rows.slice().reverse().map(r => { const c = v => `<td style="color:${col(v)}">${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(2)}%</td>`; return `<tr><td>${fT(r.t).slice(4, -6)}${r.with.length ? `<span title="Same time as ${esc(r.with.join(', '))}">*</span>` : ''}</td>${c(r.m5)}${c(r.m15)}${c(r.m60)}<td class="muted">${LABEL[r.l15].toLowerCase()}</td></tr>`; }).join('')}</tbody></table><p class="muted small">* another big report came out at the same minute.</p>`;
        h += `<p class="muted small">${S.n} releases, Binance ${this.histSym()} 1-minute prices, shown at today's price. A small sample: it says how far, not which way.</p>`;
      }
      return h + '</div>';
    }
    render(now) {
      const box = q$('#nrBox'); if (!box) return;
      if (box.contains(document.activeElement) && /INPUT|SELECT/.test(document.activeElement.tagName)) return; // don't interrupt typing
      const h = this.html(now); if (h !== this._h || !box.firstChild) { this._h = h; box.innerHTML = h; }
    }
    line(now) { // one line on the Signal tab when a release is close
      const g = this.featured(now); if (!g) return '';
      const el = now - g.t; if (el < -2 * 36e5 || el > 60 * MIN) return '';
      const S = (this.getHist(g) || {}).stats, px = this.day.x.lastPrice();
      return `<button class="cons-row nr-line" data-goto="news"><span>⚡ ${esc(this.name(g))} ${el < 0 ? 'in ' + this.app.news.fmtIn(-el) : Math.floor(el / MIN) + ' min ago'}</span><b>${S && fin(px) ? `usually ±${this.day.x.fmt(px * S.far15 / 100)} in 15 min` : 'open news reaction'}</b></button>`;
    }
    drawChart(ch, C, hLine, idxOfT) {
      const ind = this.app.st.ind.news, now = Date.now(), g = this.featured(now); if (!g || !ind || !ind.on) return;
      const x0 = ch.xOf(idxOfT(g.t)), ms = ch.series.ms; if (idxOfT(g.t) < 0 || ms > 36e5) return;
      const x = this.day.x, L = this.live && this.live.id === x.symKey() + g.t ? this.live.bars : [], pre = cut(L, g.t, -30, 0);
      const xEnd = ch.xOf(idxOfT(g.t + 60 * MIN)), S = (this.getHist(g) || {}).stats, p0 = now >= g.t && pre.length ? pre[pre.length - 1].c : x.lastPrice(), ctx = ch.ctx;
      if (pre.length) {
        hLine(Math.max(...pre.map(b => b.h)), 'Pre-news high', '#f59e0b', [4, 3], ch.xOf(idxOfT(g.t - 30 * MIN)), xEnd);
        hLine(Math.min(...pre.map(b => b.l)), 'Pre-news low', '#f59e0b', [4, 3], ch.xOf(idxOfT(g.t - 30 * MIN)), xEnd);
      }
      if (!S || !fin(p0) || x0 > ch.plotW) return;
      ctx.save(); ctx.beginPath(); ctx.rect(0, ch.main.y, ch.plotW, ch.main.h); ctx.clip();
      for (const [far, k, a] of [[S.far60, 60, 0.07], [S.far15, 15, 0.14]]) {
        const d = p0 * far / 100, w = Math.max(6, ch.xOf(idxOfT(g.t + k * MIN)) - x0);
        ctx.fillStyle = hexA('#f59e0b', a); ctx.fillRect(x0, ch.py(p0 + d), w, ch.py(p0 - d) - ch.py(p0 + d));
      }
      ctx.restore();
    }
  }

  /* ================================================================== daily range meter */
  function rangeCalc(bars, last, weekdaysOnly, now) {
    if (!bars || bars.length < 7) return null;
    const today = bars[bars.length - 1];
    const done = bars.slice(0, -1).filter(b => !weekdaysOnly || ![0, 6].includes(new Date(b.t).getUTCDay())).slice(-14).map(b => b.h - b.l);
    if (done.length < 5) return null;
    const adr = done.reduce((a, v) => a + v, 0) / done.length, h = Math.max(today.h, fin(last) ? last : -Infinity), l = Math.min(today.l, fin(last) ? last : Infinity);
    return { adr, h, l, range: h - l, used: (h - l) / adr, over: done.filter(v => v > adr).length, n: done.length, upTo: l + adr, dnTo: h - adr, dayPart: Math.min(1, Math.max(0, (now - today.t) / DAYMS)), reset: today.t + DAYMS };
  }

  /* ================================================================== demo trading (virtual money) */
  const CCY = /^(USD|EUR|GBP|JPY|AUD|NZD|CAD|CHF)(USD|EUR|GBP|JPY|AUD|NZD|CAD|CHF)/;
  // value of 1 unit of the quote currency in USD (null = can't be converted here)
  function toUsd(symKey, price) {
    const [src, s0] = String(symKey).split(':'), s = String(s0).toUpperCase(), m = s.match(CCY);
    if (m) return m[2] === 'USD' ? 1 : m[1] === 'USD' ? 1 / price : null;
    if (src === 'binance') return /(USDT|USDC|FDUSD|TUSD|USD)$/.test(s) ? 1 : null;
    return 1;
  }
  // does a price path (one trade or one candle) close this position? h = half the spread. A stop always wins a tie.
  function exitCheck(p, b, h) {
    const d = p.dir, o = b.o - d * h, worst = (d > 0 ? b.l : b.h) - d * h, best = (d > 0 ? b.h : b.l) - d * h;
    if (fin(p.sl) && (worst - p.sl) * d <= 0) return { px: d > 0 ? Math.min(p.sl, o) : Math.max(p.sl, o), why: 'stop' };
    if (fin(p.tp) && (best - p.tp) * d >= 0) return { px: d > 0 ? Math.max(p.tp, o) : Math.min(p.tp, o), why: 'target' };
    return null;
  }
  // does it fill this waiting order? limit = better price than now, stop = breakout price
  function fillCheck(q, b, h) {
    const d = q.dir, o = b.o + d * h, hi = b.h + d * h, lo = b.l + d * h;
    if (q.type === 'limit') { if (d > 0 ? lo <= q.price : hi >= q.price) return d > 0 ? Math.min(q.price, o) : Math.max(q.price, o); }
    else if (d > 0 ? hi >= q.price : lo <= q.price) return d > 0 ? Math.max(q.price, o) : Math.min(q.price, o);
    return null;
  }
  const DEMO_KEY = 'pulse.demo.v1';
  const fresh = start => ({ start, balance: start, pos: [], ord: [], hist: [], seen: {}, set: { size: 'risk', risk: 1, lots: 0.1, auto: true, sl: 0, tp: 0, type: 'market', lev: 100, newsMult: 3 } });

  class Demo {
    constructor(day) {
      this.day = day; this.app = day.app; const f = fresh(+this.app.st.risk.account || 5000), s = load(DEMO_KEY, null);
      this.s = s ? { ...f, ...s, set: { ...f.set, ...s.set } } : f; this.lastT = 0; this.busy = null; this.busyAt = 0; this.ver = 0;
      window.addEventListener('storage', e => { if (e.key === DEMO_KEY && e.newValue) { try { this.s = JSON.parse(e.newValue); this.ver++; } catch (err) { /* ignore */ } } });
      window.addEventListener('pagehide', () => { if (this.s.pos.length || this.s.ord.length) this.save(); });
    }
    save() { store(DEMO_KEY, this.s); this._savedAt = Date.now(); }
    get x() { return this.day.x; }
    spread(price, t) {
      const nw = this.app.news, hot = nw && nw.events && nw.events.some(e => e.relevant && e.impact === 'High' && Math.abs(e.t - t) <= 5 * MIN);
      return { v: price * (+this.app.st.sig.cost || 0) / 100 * (hot ? Math.max(1, +this.s.set.newsMult || 1) : 1), hot: !!hot };
    }
    quote() {
      const p = this.x.lastPrice(); if (!fin(p)) return null;
      const s = this.spread(p, Date.now()), tp = this.app.provider.series.tape, last = tp.length ? tp[tp.length - 1].t : 0;
      return { mid: p, bid: p - s.v / 2, ask: p + s.v / 2, spread: s.v, hot: s.hot, live: Date.now() - last < 2 * MIN };
    }
    blocked() {
      if (this.app.st.source === 'demo') return 'Demo trading uses real prices. Switch the source (top left) to Binance or MT5.';
      const q = this.quote(); if (!q) return 'Waiting for live prices…';
      if (toUsd(this.x.symKey(), q.mid) == null) return 'This symbol is not priced in US dollars, so demo trading is not available for it.';
      if (!q.live) return 'Prices are not updating right now (market closed or connection lost).';
      return '';
    }
    pl(p, exit) { return (exit - p.entry) * p.dir * p.units * p.lots * (toUsd(p.sym, exit) || 0); }
    mark(p) { // price this position would close at now
      if (p.sym !== this.x.symKey()) return fin(p.last) ? p.last : p.entry;
      const q = this.quote(); return q ? (p.dir > 0 ? q.bid : q.ask) : fin(p.last) ? p.last : p.entry;
    }
    marginOf(lots, units, price, sym) { return lots * units * price * (toUsd(sym, price) || 0) / (+this.s.set.lev || 100); }
    sums() {
      let open = 0, used = 0; for (const p of this.s.pos) { open += this.pl(p, this.mark(p)); used += this.marginOf(p.lots, p.units, p.entry, p.sym); }
      return { open, used, equity: this.s.balance + open, free: this.s.balance + open - used };
    }
    dists() {
      const z = this.s.set, c = this.app.calc, a = c && c.atr[c.atr.length - 1];
      if (z.auto) return fin(a) ? { sl: a * this.app.st.sig.sl, tp: a * this.app.st.sig.tp } : { sl: NaN, tp: NaN };
      return { sl: z.sl > 0 ? z.sl : NaN, tp: z.tp > 0 ? z.tp : NaN };
    }
    sizing(price) {
      const z = this.s.set, D = this.dists(), units = this.x.unitsPerLot(), k = toUsd(this.x.symKey(), price) || 0;
      const perLot = D.sl * units * k; let lots = z.size === 'lots' ? Math.floor((+z.lots + 1e-9) * 100) / 100 : fin(perLot) && perLot > 0 ? Math.floor(this.sums().equity * z.risk / 100 / perLot * 100 + 1e-9) / 100 : NaN;
      return { ...D, units, lots, risk: fin(perLot) ? perLot * lots : NaN, gain: fin(D.tp) ? D.tp * units * k * lots : NaN };
    }
    place(dir) {
      const why = this.blocked(); if (why || this.busy) return this.app.toast(why || 'Checking missed prices, one moment…');
      this.tick(Date.now()); // bring the other trades up to date first
      const z = this.s.set, q = this.quote(), mkt = z.type === 'market', inp = q$('#dtPrice'), price = mkt ? (dir > 0 ? q.ask : q.bid) : parseFloat(inp && inp.value);
      if (!fin(price) || price <= 0) return this.app.toast('Enter the price for the waiting order.');
      const K = this.sizing(price);
      if (z.size === 'risk' && !fin(K.sl)) return this.app.toast('Sizing by risk % needs a stop distance. Enter one, or size by lots.');
      if (!(K.lots >= 0.01)) return this.app.toast('The size comes out below 0.01 lot. Use a smaller stop distance or more risk.');
      const need = this.marginOf(K.lots, K.units, price, this.x.symKey()), S = this.sums();
      if (need > S.free) return this.app.toast(`Not enough free margin: this needs ${this.x.money(need)}, you have ${this.x.money(Math.max(0, S.free))}.`);
      const o = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 5), sym: this.x.symKey(), label: this.app.symbolLabel(), dec: this.app.priceDec, dir, lots: K.lots, units: K.units, dSl: K.sl, dTp: K.tp };
      if (mkt) { this.open(o, price, Date.now()); this.app.toast(`Demo ${dir > 0 ? 'BUY' : 'SELL'} ${K.lots.toFixed(2)} lots at ${this.x.fmt(price)}.`); }
      else {
        const now = dir > 0 ? q.ask : q.bid; o.type = (now - price) * dir > 0 ? 'limit' : 'stop'; o.price = price; o.t = Date.now();
        this.s.ord.push(o); this.app.toast(`Demo ${dir > 0 ? 'buy' : 'sell'} ${o.type} waiting at ${this.x.fmt(price)}.`);
      }
      this.changed();
    }
    has(sym) { return this.s.pos.concat(this.s.ord).some(p => p.sym === sym); }
    open(o, entry, t) {
      const p = { id: o.id, sym: o.sym, label: o.label, dec: o.dec, dir: o.dir, lots: o.lots, units: o.units, entry, t, modT: t, sl: fin(o.dSl) ? entry - o.dir * o.dSl : null, tp: fin(o.dTp) ? entry + o.dir * o.dTp : null, last: entry, news: !!this.x.nearNews(t) };
      p.risk0 = fin(p.sl) ? Math.abs(this.pl(p, p.sl)) : null; this.s.pos.push(p); return p;
    }
    close(p, px, why, t, lots) {
      const n = lots && lots < p.lots ? lots : p.lots, part = { ...p, lots: n }, pl = this.pl(part, px);
      this.s.balance = Math.round((this.s.balance + pl) * 100) / 100;
      const risk = fin(p.risk0) ? p.risk0 * n / p.lots : null;
      this.s.hist.push({ id: p.id, sym: p.sym, label: p.label, dec: p.dec, dir: p.dir, lots: n, entry: p.entry, exit: px, sl: p.sl, tp: p.tp, t: p.t, exitT: t, pl: Math.round(pl * 100) / 100, R: risk ? pl / risk : null, why, news: p.news, bal: this.s.balance });
      if (this.s.hist.length > 1000) this.s.hist.shift();
      if (n < p.lots) { p.lots = Math.round((p.lots - n) * 100) / 100; if (fin(p.risk0)) p.risk0 -= risk; } else this.s.pos = this.s.pos.filter(z => z !== p);
      this.changed(); return pl;
    }
    changed() { this.ver++; this.save(); this.app.dirty = true; }
    say(p, why, pl) { this.app.toast(`Demo ${p.dir > 0 ? 'BUY' : 'SELL'} ${p.label} closed (${why}) ${pl >= 0 ? '+' : ''}${this.x.money(pl)}`); }

    /* run one trade or candle through the open orders and positions of a symbol */
    step(sym, b, half, bar) {
      for (const o of this.s.ord.slice()) {
        if (o.sym !== sym || (bar && o.t > b.t)) continue;
        const px = fillCheck(o, b, half); if (px == null) continue;
        this.s.ord = this.s.ord.filter(z => z !== o);
        const need = this.marginOf(o.lots, o.units, px, o.sym); if (need > this.sums().free) { this.app.toast(`Demo order on ${o.label} cancelled: not enough free margin.`); this.changed(); continue; }
        const p = this.open(o, px, b.t); this.changed(); this.app.toast(`Demo ${o.dir > 0 ? 'BUY' : 'SELL'} ${o.label} filled at ${fmtNum(px, o.dec)}.`);
        // inside one candle the order of prices is unknown: count a stop hit, never a target hit
        if (bar) { const e = exitCheck({ ...p, tp: null }, { ...b, o: px + p.dir * half }, half); if (e) this.say(p, e.why, this.close(p, e.px, e.why, b.t)); p.modT = b.t + 1; }
      }
      for (const p of this.s.pos.slice()) {
        if (p.sym !== sym || (bar && p.modT > b.t)) continue;
        const e = exitCheck(p, b, half); p.last = b.c - p.dir * half;
        if (e) this.say(p, e.why, this.close(p, e.px, e.why, b.t));
      }
    }
    tick(now) {
      const pr = this.app.provider, sym = this.x.symKey(); if (this.app.st.source === 'demo' || !pr || !pr.series.bars.length) return;
      if (this._pr !== pr) { this._pr = pr; this.lastT = 0; this.force = true; } // new symbol / page load: check what was missed
      if (!this.has(sym)) { this.force = false; this.s.seen[sym] = now; const tp = pr.series.tape; this.lastT = tp.length ? tp[tp.length - 1].t : 0; return; }
      if (this.busy) return;
      const seen = this.s.seen[sym] || now;
      if (this.force || now - seen > 20e3) { if (now - this.busyAt > 15e3) this.catchUp(sym, pr, seen, now); return; }
      const tape = pr.series.tape; let last = this.lastT;
      if (last && tape.length >= 200 && tape[0].t > last) for (const b of pr.series.bars.slice(-2)) this.step(sym, b, this.spread(b.c, b.t).v / 2, true); // more than 200 trades since the last look
      for (const r of tape) if (r.t > last) { this.step(sym, { t: r.t, o: r.price, h: r.price, l: r.price, c: r.price }, this.spread(r.price, r.t).v / 2, false); this.lastT = r.t; }
      if (tape.length && now - tape[tape.length - 1].t < 20e3) this.s.seen[sym] = now;
      const S = this.sums(); if (S.used > 0 && S.equity <= S.used * 0.5) { for (const p of this.s.pos.filter(z => z.sym === sym)) this.say(p, 'margin stop-out', this.close(p, this.mark(p), 'margin stop-out', now)); }
      if (now - (this._savedAt || 0) > 5000) this.save();
    }
    /* the page was closed, asleep or on another symbol: replay the candles it missed */
    async catchUp(sym, pr, from, now) {
      this.busy = sym; this.busyAt = now; this.ver++; const tp = pr.series.tape, tapeT = tp.length ? tp[tp.length - 1].t : 0;
      try {
        const mins = (now - from) / MIN, tf = mins < 2900 ? '1m' : mins < 14500 ? '5m' : mins < 43000 ? '15m' : '1h', ms = TF_MS[tf];
        const bars = (await pr.historyBars(tf, Math.min(3000, Math.ceil((now - from) / ms) + 2))).filter(b => b.t + ms > from);
        if (this.app.provider !== pr) return;
        for (const b of bars) this.step(sym, b, this.spread(b.c, b.t).v / 2, true);
        this.s.seen[sym] = now; this.lastT = Math.max(this.lastT, tapeT); this.force = false; this.save();
      } catch (e) { console.warn('demo catch-up failed', e); } finally { this.busy = null; this.ver++; }
    }

    stats() {
      const h = this.s.hist, n = h.length; if (!n) return null;
      const w = h.filter(t => t.pl > 0), gp = w.reduce((a, t) => a + t.pl, 0), gl = -h.filter(t => t.pl < 0).reduce((a, t) => a + t.pl, 0), R = h.filter(t => fin(t.R));
      let peak = this.s.start, dd = 0; for (const t of h) { peak = Math.max(peak, t.bal); dd = Math.max(dd, (peak - t.bal) / peak * 100); }
      const nw = h.filter(t => t.news);
      return { n, win: w.length / n * 100, net: gp - gl, pf: gl > 0 ? gp / gl : NaN, avgR: R.length ? R.reduce((a, t) => a + t.R, 0) / R.length : NaN, dd, newsN: nw.length, newsNet: nw.reduce((a, t) => a + t.pl, 0) };
    }
    rows() { return this.s.hist.map(t => [new Date(t.t), t.label, t.dir > 0 ? 'BUY' : 'SELL', t.lots, t.entry, fin(t.sl) ? t.sl : '', fin(t.tp) ? t.tp : '', t.exit, new Date(t.exitT), t.why, t.pl, fin(t.R) ? +t.R.toFixed(2) : '', t.bal, t.news ? 'yes' : '']); }
    restore(d) {
      if (!d || !Array.isArray(d.hist) || !Array.isArray(d.pos) || !fin(d.balance)) return;
      if ((this.s.hist.length || this.s.pos.length) && !confirm('The backup also has a demo trading account. Replace the one in this browser with it?')) return;
      const f = fresh(5000); this.s = { ...f, ...d, set: { ...f.set, ...d.set } }; this.changed(); this._built = false;
    }

    /* ---------- the Demo tab ---------- */
    build(el) {
      const z = this.s.set, o = (v, t, c) => `<option value="${v}" ${v === c ? 'selected' : ''}>${t}</option>`;
      el.innerHTML = `<div class="dt-note">DEMO · virtual money, live prices. No real orders are ever sent.</div><div id="dtAcc"></div>
        <div class="dt-btns"><button class="dt-sell" data-dt="sell"><span>SELL</span><b id="dtBid">—</b></button><button class="dt-buy" data-dt="buy"><span>BUY</span><b id="dtAsk">—</b></button></div>
        <p class="small muted" id="dtInfo"></p>
        <div class="form sig-grid">
          <label>Order<select data-ds="type">${o('market', 'Market — now', z.type)}${o('wait', 'Waiting — at a price', z.type)}</select></label>
          <label id="dtPriceL">Order price<input type="number" step="any" id="dtPrice"></label>
          <label>Size by<select data-ds="size">${o('risk', 'Risk %', z.size)}${o('lots', 'Lots', z.size)}</select></label>
          <label id="dtRiskL">Risk per trade (%)<input type="number" min="0.1" max="100" step="0.25" data-ds="risk" value="${z.risk}"></label>
          <label id="dtLotsL">Lots<input type="number" min="0.01" max="100" step="0.01" data-ds="lots" value="${z.lots}"></label>
          <label>Stop distance ($, 0 = none)<input type="number" min="0" step="any" data-ds="sl"></label>
          <label>Target distance ($, 0 = none)<input type="number" min="0" step="any" data-ds="tp"></label>
        </div>
        <label class="check small dt-auto"><input type="checkbox" data-ds="auto" ${z.auto ? 'checked' : ''}><span>Set stop and target from volatility (the ATR multiples in the Signal tab)</span></label>
        <div id="dtPos"></div><div id="dtStats"></div><canvas class="eq" id="dtEq"></canvas><div id="dtHist"></div>
        <h4>Demo account settings</h4><div class="form sig-grid">
          <label>Starting balance ($)<input type="number" min="100" step="100" id="dtStart" value="${this.s.start}"></label>
          <label>Leverage (1 : …)<input type="number" min="1" max="2000" step="1" data-ds="lev" value="${z.lev}"></label>
          <label title="Spreads widen when big news hits. This multiplies the spread within 5 minutes of a high-impact release.">Spread × around big news<input type="number" min="1" max="50" step="0.5" data-ds="newsMult" value="${z.newsMult}"></label>
        </div><button class="sig-btn ghost" data-dt="reset">Start again with this balance</button>
        <p class="disclaimer">Saved only in this browser (included in the Journal backup and Excel file). If the page is closed, stops, targets and waiting orders are checked against the missed candles when you open that symbol again. The spread comes from “Spread + fees” in the Signal tab. Real fills can be worse, especially in news. Good demo results do not mean real profits.</p>`;
      el.onclick = e => this.onClick(e); el.onchange = e => this.onChange(e); this._built = true; this._posV = -1; this.syncForm();
    }
    syncForm() {
      const z = this.s.set, on = (id, v) => { const e = q$(id); if (e) e.classList.toggle('hidden', !v); };
      on('#dtPriceL', z.type !== 'market'); on('#dtRiskL', z.size === 'risk'); on('#dtLotsL', z.size === 'lots');
      const p = q$('#dtPrice'), q = this.quote(); if (p && !p.value && q) p.value = q.mid.toFixed(Math.min(this.app.priceDec, 5));
    }
    onChange(e) {
      const k = e.target.dataset.ds, z = this.s.set; if (!k) return;
      if (k === 'auto') { if (!e.target.checked) { const D = this.dists(); z.sl = fin(D.sl) ? +D.sl.toFixed(this.app.priceDec) : 0; z.tp = fin(D.tp) ? +D.tp.toFixed(this.app.priceDec) : 0; } z.auto = e.target.checked; }
      else if (e.target.tagName === 'SELECT') z[k] = e.target.value;
      else {
        const v = parseFloat(e.target.value); if (!(v >= 0) || (v === 0 && k !== 'sl' && k !== 'tp')) return;
        if ((k === 'sl' || k === 'tp') && z.auto) { const D = this.dists(); z.sl = +D.sl.toFixed(this.app.priceDec) || 0; z.tp = +D.tp.toFixed(this.app.priceDec) || 0; z.auto = false; q$('#side-demo [data-ds="auto"]').checked = false; }
        z[k] = v;
      }
      this.save(); this.syncForm(); this.render();
    }
    onClick(e) {
      const b = e.target.closest('[data-dt]'); if (!b) return; const a = b.dataset.dt, id = b.dataset.id, p = this.s.pos.find(z => z.id === id);
      if (a === 'buy' || a === 'sell') { this.place(a === 'buy' ? 1 : -1); return this.render(); }
      if (a === 'reset') {
        const v = parseFloat(q$('#dtStart').value); if (!(v >= 100)) return this.app.toast('Enter a starting balance of $100 or more.');
        if (!confirm('Start the demo account again? This deletes the demo positions and demo history.')) return;
        const set = this.s.set; this.s = fresh(v); this.s.set = set; this.changed(); return this.render();
      }
      if (a === 'cancel') { this.s.ord = this.s.ord.filter(z => z.id !== id); this.changed(); return this.render(); }
      if (!p) return;
      if (p.sym !== this.x.symKey()) return this.app.toast(`Open ${p.label} on the chart first, so it closes at a live price.`);
      const why = this.blocked(); if (why || this.busy) return this.app.toast(why || 'Checking missed prices, one moment…');
      if (a === 'close') this.close(p, this.mark(p), 'closed by you', Date.now());
      else if (a === 'half') { const h = Math.floor(p.lots * 50 + 1e-9) / 100; if (h < 0.01) return this.app.toast('Too small to split (0.01 lot is the minimum).'); this.close(p, this.mark(p), 'half closed', Date.now(), h); }
      else if (a === 'be') { if ((this.mark(p) - p.entry) * p.dir <= 0) return this.app.toast('The trade must be in profit before the stop can move to the entry price.'); p.sl = p.entry; p.modT = Date.now(); this.changed(); }
      else if (a === 'edit') return this.edit(p);
      this.render();
    }
    edit(p) {
      const v = n => fin(n) ? +n.toFixed(p.dec) : '';
      this.app.openModal(`Stop and target · ${p.dir > 0 ? 'BUY' : 'SELL'} ${p.label}`, `<div class="form"><label>Stop price (empty = none)<input type="number" step="any" id="dmSl" value="${v(p.sl)}"></label><label>Target price (empty = none)<input type="number" step="any" id="dmTp" value="${v(p.tp)}"></label></div><div class="modal-foot"><button class="ghost" data-close>Cancel</button><button id="dmOk">Save</button></div>`, null);
      q$('#dmOk').onclick = () => {
        const g = i => { const n = parseFloat(q$(i).value); return fin(n) ? n : null; }, sl = g('#dmSl'), tp = g('#dmTp'), m = this.mark(p);
        if (!this.s.pos.includes(p)) { this.app.closeModal(); return this.app.toast('That trade has already closed.'); }
        if ((sl != null && (m - sl) * p.dir <= 0) || (tp != null && (tp - m) * p.dir <= 0)) return this.app.toast(`For a ${p.dir > 0 ? 'BUY the stop must be below and the target above' : 'SELL the stop must be above and the target below'} the current price.`);
        p.sl = sl; p.tp = tp; p.modT = Date.now(); this.changed(); this.app.closeModal(); this.render();
      };
    }
    render() {
      const el = q$('#side-demo'); if (!el) return; if (!this._built) this.build(el);
      const x = this.x, C = this.app.colors, col = v => v > 0 ? C.upText : v < 0 ? C.downText : 'var(--muted)', mny = v => `<b style="color:${col(v)}">${v > 0 ? '+' : ''}${x.money(v)}</b>`;
      const S = this.sums(), q = this.quote(), z = this.s.set, why = this.blocked(), f = (v, d) => fin(v) ? fmtNum(v, d) : '—';
      q$('#dtAcc').innerHTML = `<div class="dt-eq"><div><span>Balance</span><b>${x.money(this.s.balance)}</b></div><div><span>Equity</span><b>${x.money(S.equity)}</b></div><div><span>Open P/L</span>${mny(S.open)}</div></div>`;
      q$('#dtBid').textContent = q ? x.fmt(q.bid) : '—'; q$('#dtAsk').textContent = q ? x.fmt(q.ask) : '—';
      el.querySelectorAll('.dt-btns button').forEach(b => b.classList.toggle('off', !!why));
      const K = q ? this.sizing(q.mid) : null, D = this.dists();
      q$('#dtInfo').innerHTML = why ? esc(why) : `<b>${fin(K.lots) ? K.lots.toFixed(2) : '—'} lots</b>${fin(K.risk) ? ` · risk about ${x.money(K.risk)}` : ' · no stop set'}${fin(K.gain) ? ` · target +${x.money(K.gain)}` : ''} · spread ${x.fmt(q.spread)}${q.hot ? ' <b style="color:#f59e0b">(wider: big news)</b>' : ''}`;
      if (z.auto) for (const k of ['sl', 'tp']) { const i = el.querySelector(`[data-ds="${k}"]`); if (document.activeElement !== i) i.value = fin(D[k]) ? D[k].toFixed(this.app.priceDec) : ''; }
      else for (const k of ['sl', 'tp']) { const i = el.querySelector(`[data-ds="${k}"]`); if (document.activeElement !== i) i.value = z[k]; }
      if (this._posV !== this.ver) { // rebuild the lists only when something changed, so clicks are never lost
        this._posV = this.ver; const here = x.symKey(), st = this.stats(), tm = t => { const a = this.app.chart.dateParts(t); return `${a.D} ${MONTHS[a.M]} ${pad2(a.h)}:${pad2(a.m)}`; };
        q$('#dtPos').innerHTML = `<h4>Open trades</h4>${this.busy ? '<p class="small muted">Checking the candles missed while you were away…</p>' : ''}` + (this.s.pos.length ? this.s.pos.map(p => `<div class="jrow"><div class="jtop"><b style="color:${col(p.dir)}">${p.dir > 0 ? 'BUY' : 'SELL'} ${p.lots.toFixed(2)}</b> ${esc(p.label)}<span class="dt-pl" data-pl="${p.id}"></span></div>
            <div class="small">from ${f(p.entry, p.dec)} · stop ${f(p.sl, p.dec)} · target ${f(p.tp, p.dec)}${p.sym !== here ? ' · <i class="muted">paused until you open this symbol</i>' : ''}</div>
            <div class="jacts"><button data-dt="close" data-id="${p.id}">Close</button><button data-dt="half" data-id="${p.id}">Close half</button><button data-dt="be" data-id="${p.id}">Stop to entry</button><button data-dt="edit" data-id="${p.id}">Edit</button></div></div>`).join('') : '<p class="muted small">No open demo trades.</p>')
          + this.s.ord.map(o => `<div class="jrow"><div class="jtop"><b style="color:${col(o.dir)}">${o.dir > 0 ? 'BUY' : 'SELL'} ${o.type.toUpperCase()} ${o.lots.toFixed(2)}</b> ${esc(o.label)} <span class="muted">at ${f(o.price, o.dec)}</span></div><div class="jacts"><button data-dt="cancel" data-id="${o.id}">Cancel order</button></div></div>`).join('');
        q$('#dtStats').innerHTML = st ? `<h4>Demo results</h4><div class="kv"><span>Net result</span>${mny(st.net)} <i class="muted">(${(st.net / this.s.start * 100).toFixed(1)}% of ${x.money(this.s.start)})</i></div><div class="kv"><span>Trades</span>${st.n} · ${st.win.toFixed(0)}% win</div><div class="kv"><span>Profit factor</span>${fin(st.pf) ? st.pf.toFixed(2) : '—'}${fin(st.avgR) ? ` <i class="muted">· avg ${st.avgR >= 0 ? '+' : ''}${st.avgR.toFixed(2)}R</i>` : ''}</div><div class="kv"><span>Worst drawdown</span>${st.dd.toFixed(1)}%</div>${st.newsN ? `<div class="kv"><span>Around big news</span>${st.newsN} trade${st.newsN > 1 ? 's' : ''} · ${mny(st.newsNet)}</div>` : ''}${st.n < 30 ? `<p class="muted small">${30 - st.n} more trades to reach 30 — below that, luck decides most of the result.</p>` : ''}` : '';
        q$('#dtHist').innerHTML = this.s.hist.length ? `<h4>Last demo trades</h4>${this.s.hist.slice(-15).reverse().map(t => `<div class="kv"><span>${tm(t.exitT)}</span><b style="color:${col(t.dir)}">${t.dir > 0 ? 'BUY' : 'SELL'}</b> ${t.lots.toFixed(2)} ${mny(t.pl)} <i class="muted">${esc(t.why)}${fin(t.R) ? ` ${t.R >= 0 ? '+' : ''}${t.R.toFixed(2)}R` : ''}</i>${t.news ? ' <i class="newstag">news</i>' : ''}</div>`).join('')}` : '';
        this.curve(q$('#dtEq'), C);
      }
      for (const p of this.s.pos) { const e = el.querySelector(`[data-pl="${p.id}"]`); if (e) { const v = this.pl(p, this.mark(p)); e.innerHTML = mny(v) + (p.risk0 ? ` <i class="muted small">${(v / p.risk0 >= 0 ? '+' : '') + (v / p.risk0).toFixed(2)}R</i>` : ''); } }
    }
    curve(cv, C) {
      const h = this.s.hist; cv.classList.toggle('hidden', h.length < 2); if (h.length < 2) return;
      const v = [this.s.start].concat(h.map(t => t.bal)), W = cv.clientWidth || 300, Hh = 96, r = window.devicePixelRatio || 1, lo = Math.min(...v), hi = Math.max(...v), k = hi - lo || 1; cv.width = W * r; cv.height = Hh * r;
      const c = cv.getContext('2d'), X = i => 4 + i / (v.length - 1) * (W - 8), Y = a => 8 + (hi - a) / k * (Hh - 22); c.setTransform(r, 0, 0, r, 0, 0); c.clearRect(0, 0, W, Hh);
      c.strokeStyle = C.gridStrong; c.setLineDash([3, 3]); c.beginPath(); c.moveTo(0, Y(this.s.start)); c.lineTo(W, Y(this.s.start)); c.stroke(); c.setLineDash([]);
      c.strokeStyle = v[v.length - 1] >= this.s.start ? C.up : C.down; c.lineWidth = 1.6; c.beginPath(); v.forEach((a, i) => i ? c.lineTo(X(i), Y(a)) : c.moveTo(X(i), Y(a))); c.stroke();
      c.fillStyle = C.muted; c.font = '9px Inter, system-ui, sans-serif'; c.textAlign = 'right'; c.fillText(`balance after ${h.length} trades`, W - 4, Hh - 3);
    }
    drawChart(hLine) {
      const sym = this.x.symKey(), C = this.app.colors;
      for (const p of this.s.pos) if (p.sym === sym) {
        const v = this.pl(p, this.mark(p));
        if (fin(p.sl)) hLine(p.sl, `Demo stop ${fmtNum(p.sl, p.dec)}`, C.down, [3, 3]);
        if (fin(p.tp)) hLine(p.tp, `Demo target ${fmtNum(p.tp, p.dec)}`, C.up, [3, 3]);
        hLine(p.entry, `Demo ${p.dir > 0 ? 'BUY' : 'SELL'} ${p.lots.toFixed(2)} · ${v >= 0 ? '+' : ''}${this.x.money(v)}`, '#38bdf8', []);
      }
      for (const o of this.s.ord) if (o.sym === sym) hLine(o.price, `Demo ${o.dir > 0 ? 'buy' : 'sell'} ${o.type} ${o.lots.toFixed(2)}`, '#38bdf8', [2, 4]);
    }
  }

  /* ================================================================== glue */
  class Day {
    constructor(app) {
      this.app = app; this.x = app.x; this.react = new React(this); this.demo = new Demo(this);
      setInterval(() => { // keeps working while the tab is in the background
        const now = Date.now();
        try { this.demo.tick(now); } catch (e) { console.error(e); }
        if (now - (this._rAt || 0) > 1000) { this._rAt = now; try { this.react.tick(now); } catch (e) { console.error(e); } }
      }, 500);
    }
    renderNews(el, full) {
      if (!q$('#nrBox')) {
        el.innerHTML = '<div id="nrBox"></div><div id="newsBody"></div>'; const box = q$('#nrBox');
        box.onclick = e => { if (e.target.dataset.nr === 'hist') { this.react.showHist = !this.react.showHist; this.react.render(Date.now()); } };
        box.onchange = e => {
          if (e.target.dataset.nr === 'pick') this.react.pick = +e.target.value;
          else if (e.target.dataset.act) { const ev = this.app.news.events.find(v => this.react.evKey(v) === e.target.dataset.act); if (ev) this.react.setActual(ev, e.target.value); }
          e.target.blur(); this.react._h = ''; this.react.tick(Date.now()); this.react.render(Date.now());
        };
        full = true;
      }
      this.react.render(Date.now()); if (full) this.app.news.render(q$('#newsBody'));
    }
    range() { const ex = this.app.news && this.app.news.ex; return rangeCalc(this.x.dailyBars, this.x.lastPrice(), !ex || ex.kind !== 'crypto', Date.now()); }
    signalHtml() {
      const r = this.range(), x = this.x, n = this.react.line(Date.now());
      if (!r) return n;
      const pct = Math.round(r.used * 100), c = r.used >= 1 ? 'var(--dn)' : r.used >= 0.8 ? '#f59e0b' : 'var(--accent)', q = this.app.chart.dateParts(r.reset);
      return `${n}<div class="adr" title="Average high-to-low range of the last ${r.n} full days (UTC days)"><div class="cons-head"><span class="muted small">Daily range used</span><b style="color:${c}">${pct}%</b></div>
        <div class="meter"><div class="meter-fill" style="width:${Math.min(100, pct)}%;background:${c}"></div></div>
        <p class="small">Today ${x.fmt(r.range)} of a normal ${x.fmt(r.adr)} <i class="muted">· day ${Math.round(r.dayPart * 100)}% done, resets ${pad2(q.h)}:${pad2(q.m)}</i></p>
        <p class="small muted">${r.used >= 1 ? 'Today has already moved more than a normal day.' : `A normal day would reach ${x.fmt(r.upTo)} up or ${x.fmt(r.dnTo)} down.`} ${r.over} of the last ${r.n} days went further than the average, so it is a guide, not a wall.</p></div>`;
    }
    drawChart(ch, C, hLine, idxOfT) { this.react.drawChart(ch, C, hLine, idxOfT); this.demo.drawChart(hLine); }
  }
  return { Day, KINDS, kindOf, nyTime, readMove, measure, histStats, rangeCalc, toUsd, exitCheck, fillCheck };
})();
