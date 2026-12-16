/* Economic calendar + rule-based fundamental analysis for the symbol on the chart.

   Data: the weekly ForexFactory calendar feed. Browsers can't read that feed directly (no CORS), so a
   GitHub Action (.github/workflows/calendar.yml) copies it into data/calendar.json in this repo every
   few hours; the site reads that copy (same origin), or the raw GitHub copy as a fallback. */
'use strict';

const NEWS = (() => {
  const SOURCES = ['data/calendar.json', 'https://raw.githubusercontent.com/gayankguna/Shega-Trading/main/data/calendar.json'];
  const FLAG = { USD: '🇺🇸', EUR: '🇪🇺', GBP: '🇬🇧', JPY: '🇯🇵', AUD: '🇦🇺', NZD: '🇳🇿', CAD: '🇨🇦', CHF: '🇨🇭', CNY: '🇨🇳', ALL: '🌐' };

  /* Which currencies move this symbol, and which way: +1 = symbol rises when the currency strengthens */
  function exposure(sym) {
    const s = String(sym || '').toUpperCase();
    if (/XAU|GOLD|^GC|PAXG|XAG|SILVER|^SI/.test(s)) return { kind: 'metal', map: { USD: -1 }, name: /XAG|SILVER|^SI/.test(s) ? 'silver' : 'gold' };
    if (/BTC|ETH|SOL|BNB|XRP|DOGE|ADA|USDT$/.test(s)) return { kind: 'crypto', map: { USD: -1 }, name: 'crypto' };
    if (/^(NQ|ES|US30|US500|NAS|SPX)/.test(s)) return { kind: 'index', map: { USD: -1 }, name: 'US stocks' };
    const m = s.match(/^([A-Z]{3})([A-Z]{3})/);
    if (m && FLAG[m[1]] && FLAG[m[2]]) return { kind: 'fx', map: { [m[1]]: 1, [m[2]]: -1 }, name: m[1] + m[2] };
    return { kind: 'other', map: { USD: -1 }, name: s };
  }

  /* what kind of release it is, and whether a higher number is good for the currency */
  function classify(title) {
    const t = title.toLowerCase();
    if (/speaks|testifies|testimony|minutes|statement|remarks/.test(t)) return { cat: 'speech', good: 0 };
    if (/fomc|rate decision|policy rate|cash rate|interest rate|monetary policy|press conference|bank rate|refinancing/.test(t)) return { cat: 'rates', good: 1 };
    if (/cpi|pce|ppi|inflation|price index|hicp/.test(t)) return { cat: 'inflation', good: 1 };
    if (/unemployment|jobless|claims/.test(t)) return { cat: 'jobs', good: -1 };
    if (/non-farm|nonfarm|employment|payroll|jobs|jolts|earnings|wages/.test(t)) return { cat: 'jobs', good: 1 };
    if (/gdp|retail|pmi|ism|industrial|manufacturing|services|empire|philly|business|production|durable|sentiment|confidence|housing|home sales|building|orders|trade balance|spending|income/.test(t)) return { cat: 'growth', good: 1 };
    return { cat: 'other', good: 1 };
  }
  const num = v => {
    if (v == null || v === '') return NaN;
    const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/); if (!m) return NaN;
    const k = /K/i.test(v) ? 1e3 : /M/i.test(v) ? 1e6 : /B/i.test(v) ? 1e9 : /T/i.test(v) ? 1e12 : 1;
    return parseFloat(m[0]) * k;
  };
  const WHY = {
    rates: (c, ex) => `Central-bank decision for ${c}. A hike or a hawkish tone (fewer cuts ahead) strengthens ${c}; a cut or dovish tone weakens it.` + (ex.kind === 'metal' && c === 'USD' ? ' Gold usually moves opposite to the dollar and to real yields.' : ''),
    speech: c => `Speech / minutes for ${c}: no number to beat — the market reacts to hints about future rates. Hawkish words = ${c} up, dovish = ${c} down.`,
    inflation: (c, ex) => `Inflation data. Hotter than forecast → rates stay high for longer → ${c} up` + (ex.kind === 'metal' && c === 'USD' ? ', yields up, usually pressure on gold.' : '.'),
    jobs: c => `Labour-market data. A stronger job market lets the central bank keep rates high → ${c} up; a weak one raises rate-cut bets → ${c} down.`,
    growth: c => `Growth / activity data. Better than forecast → stronger economy → ${c} up.`,
    other: c => `Data for ${c}: better than forecast normally helps ${c}.`,
  };

  class News {
    constructor(app) {
      this.app = app; this.events = []; this.updated = null; this.error = null; this.filter = 'mine';
      this.load(); setInterval(() => this.load(), 30 * 60 * 1000);
    }
    async load() {
      // read every copy of the calendar and use the newest one
      const got = await Promise.all(SOURCES.map(async url => {
        try {
          const r = await fetch(url + '?t=' + Math.floor(Date.now() / 6e5), { cache: 'no-store' });
          if (!r.ok) throw new Error('HTTP ' + r.status);
          const j = await r.json(), list = Array.isArray(j) ? j : j.events || [];
          if (!list.length) throw new Error('empty');
          return { list, updated: j.updated || null };
        } catch (err) { this.error = String(err.message || err); return null; }
      }));
      const best = got.filter(Boolean).sort((a, z) => (Date.parse(z.updated) || 0) - (Date.parse(a.updated) || 0))[0];
      if (best) {
        this.updated = best.updated; this.error = null;
        const seen = new Set();
        this.raw = best.list.filter(e => { const k = e.title + e.country + e.date; if (seen.has(k)) return false; seen.add(k); return true; })
          .map(e => ({ title: e.title, country: e.country, t: Date.parse(e.date), impact: e.impact, forecast: e.forecast || '', previous: e.previous || '', actual: e.actual || '' }))
          .filter(e => isFinite(e.t)).sort((a, z) => a.t - z.t);
        this.refresh(); return;
      }
      this.app.dirty = true;
    }
    /* re-tag events for the symbol now on the chart (call after a symbol change) */
    refresh() {
      const ex = this.ex = exposure(this.symbolKey());
      const day = this.app.day;
      this.events = (this.raw || []).map(r => (day && !r.actual ? { ...r, actual: day.react.actualOf(r) } : r)).map(e => ({ ...e, relevant: e.country in ex.map, ...this.analyse(e, ex) }));
      this.app.dirty = true; this.app._newsAt = 0; // redraw the News tab now
    }
    symbolKey() { const st = this.app.st; return st.source === 'demo' ? st.demoSymbol : st.source === 'mt5' ? st.mt5Symbol : st.symbol; }

    analyse(e, ex) {
      const rel = ex.map[e.country]; if (!rel) return { fa: '', lean: 0 };
      const k = classify(e.title), f = num(e.forecast), p = num(e.previous), a = num(e.actual);
      const sym = ex.name, c = e.country, symUp = s => s > 0 ? `${sym} ▲` : `${sym} ▼`;
      let fa = WHY[k.cat](c, ex), lean = 0;
      if (k.good && isFinite(a) && isFinite(f) && a !== f) {
        const cur = Math.sign(a - f) * k.good; lean = cur * rel;
        fa += ` Released ${e.actual} vs ${e.forecast} forecast → ${c} ${cur > 0 ? 'stronger' : 'weaker'} → ${symUp(lean)} bias.`;
      } else if (k.good) {
        if (isFinite(f) && isFinite(p) && f !== p) {
          const exp = Math.sign(f - p) * k.good; lean = exp * rel * 0.5;
          fa += ` Forecast ${e.forecast} vs previous ${e.previous}: economists expect ${exp > 0 ? 'a better' : 'a weaker'} reading for ${c}.`;
        }
        fa += ` If actual > forecast → ${c} ${k.good > 0 ? '▲' : '▼'} → ${symUp(k.good * rel)}; if actual < forecast → ${symUp(-k.good * rel)}.`;
      }
      return { fa, lean, cat: k.cat };
    }

    /* overall picture for the next 24 h / rest of the week */
    summary() {
      const now = Date.now(), ex = this.ex || exposure(this.symbolKey());
      const mine = this.events.filter(e => e.relevant && e.t > now - 3600e3);
      const next24 = mine.filter(e => e.t >= now && e.t < now + 864e5);
      const high24 = next24.filter(e => e.impact === 'High');
      const next = mine.filter(e => e.t >= now && (e.impact === 'High' || e.impact === 'Medium'))[0] || null;
      const lean = mine.filter(e => e.impact === 'High' || e.impact === 'Medium').reduce((s, e) => s + e.lean * (e.impact === 'High' ? 1 : 0.5), 0);
      const soon = mine.find(e => e.impact === 'High' && Math.abs(e.t - now) < 30 * 60e3);
      const risk = soon ? 'EXTREME' : high24.length >= 3 ? 'HIGH' : high24.length ? 'ELEVATED' : next24.length ? 'NORMAL' : 'LOW';
      const ccy = Object.keys(ex.map).join(' / ');
      const lines = [];
      if (soon) lines.push(`⚠ ${soon.country} ${soon.title} is ${soon.t > now ? 'due in ' + this.fmtIn(soon.t - now) : 'just out'} — spreads widen and price can spike both ways. Most traders avoid new entries 15 min before and after.`);
      lines.push(high24.length
        ? `${high24.length} high-impact ${ccy} release${high24.length > 1 ? 's' : ''} in the next 24 h (${high24.map(e => e.title).slice(0, 4).join(', ')}). Expect bigger candles around those times.`
        : `No high-impact ${ccy} news in the next 24 h — price is more likely to follow technicals and order flow.`);
      if (ex.kind === 'metal') lines.push(`${ex.name[0].toUpperCase() + ex.name.slice(1)} is priced in US dollars: a stronger dollar or higher US yields usually push it down; weaker data, rate-cut hopes and risk-off fear usually push it up.`);
      else if (ex.kind === 'crypto') lines.push('Crypto trades like a risk asset: dovish Fed / weaker dollar tends to help, hawkish surprises tend to hurt.');
      if (Math.abs(lean) >= 0.5) lines.push(`Forecasts on this week's calendar lean slightly ${lean > 0 ? 'bullish' : 'bearish'} for ${ex.name} (score ${lean > 0 ? '+' : ''}${lean.toFixed(1)}) — but the real move comes from the surprise vs forecast, so treat this as context, not a signal.`);
      return { risk, next, lines, lean, ex, ccy, count: mine.filter(e => e.t >= now).length };
    }
    fmtIn(ms) {
      const m = Math.round(ms / 60e3); if (m < 60) return m + ' min';
      const h = Math.floor(m / 60); if (h < 48) return h + ' h ' + (m % 60) + ' min';
      return Math.floor(h / 24) + ' days';
    }

    render(el) {
      const app = this.app, now = Date.now();
      if (!this.raw) {
        el.innerHTML = this.error
          ? `<p class="muted">Couldn't load the economic calendar (${esc(this.error)}). It is refreshed by the GitHub Action every few hours — try again later.</p><p><a href="https://www.forexfactory.com/calendar" target="_blank" rel="noopener">Open ForexFactory calendar ↗</a></p>`
          : '<p class="muted pad">Loading the economic calendar…</p>';
        return;
      }
      const S = this.summary(), up = app.colors.upText, dn = app.colors.downText;
      const riskCol = { EXTREME: '#ef4444', HIGH: '#ef4444', ELEVATED: '#f59e0b', NORMAL: 'var(--accent)', LOW: 'var(--muted)' }[S.risk];
      const list = this.events.filter(e => e.t > now - 6 * 3600e3 && (
        this.filter === 'all' ? true : this.filter === 'high' ? e.relevant && e.impact === 'High' : e.relevant && e.impact !== 'Holiday'));
      const fmtT = t => { const q = app.chart.dateParts(t); return `${DAYS[q.wd]} ${q.D} ${MONTHS[q.M]} ${pad2(q.h)}:${pad2(q.m)}`; };
      const impCol = i => i === 'High' ? '#ef4444' : i === 'Medium' ? '#f59e0b' : i === 'Low' ? '#eab308' : 'var(--muted)';
      el.innerHTML = `
        <h4>Fundamental analysis · ${esc(app.symbolLabel())}</h4>
        <div class="fa-box">
          <div class="kv"><span>News risk</span><b style="color:${riskCol}">${S.risk}</b></div>
          <div class="kv"><span>Moved by</span>${esc(S.ccy)} news ${S.ex.kind === 'fx' ? '' : '(opposite to the dollar)'}</div>
          ${S.next ? `<div class="kv"><span>Next big release</span><b>${FLAG[S.next.country] || ''} ${esc(S.next.title)}</b></div>
          <div class="kv"><span>In</span><b class="cd" style="color:${impCol(S.next.impact)}">${this.fmtIn(S.next.t - now)}</b> <i class="muted">${fmtT(S.next.t)}</i></div>` : ''}
          <div class="kv"><span>Calendar lean</span><b style="color:${S.lean > 0.4 ? up : S.lean < -0.4 ? dn : 'var(--muted)'}">${S.lean > 0.4 ? '▲ slightly bullish' : S.lean < -0.4 ? '▼ slightly bearish' : '• neutral'}</b></div>
          ${S.lines.map(l => `<p>${esc(l)}</p>`).join('')}
        </div>
        <div class="news-filter">
          <button data-f="mine" class="${this.filter === 'mine' ? 'on' : ''}">For this symbol</button>
          <button data-f="high" class="${this.filter === 'high' ? 'on' : ''}">High impact only</button>
          <button data-f="all" class="${this.filter === 'all' ? 'on' : ''}">All currencies</button>
        </div>
        ${list.length ? list.slice(0, 80).map(e => `
          <div class="ev ${e.t < now ? 'past' : ''}" style="--imp:${impCol(e.impact)}">
            <div class="ev-top"><span>${fmtT(e.t)}</span><span>${e.t > now ? 'in ' + this.fmtIn(e.t - now) : 'released'} · <b style="color:${impCol(e.impact)}">${e.impact}</b></span></div>
            <div class="ev-title">${FLAG[e.country] || ''} ${esc(e.country)} — ${esc(e.title)}</div>
            <div class="ev-nums">${e.actual ? `Actual <b>${esc(e.actual)}</b> · ` : ''}Forecast <b>${esc(e.forecast || '—')}</b> · Previous <b>${esc(e.previous || '—')}</b></div>
            ${e.fa ? `<div class="ev-fa">${esc(e.fa)}</div>` : ''}
          </div>`).join('') : '<p class="muted">No events for this filter this week.</p>'}
        ${this.updated && now - Date.parse(this.updated) > 864e5 ? `<p class="blackout">⚠ This calendar copy is ${Math.floor((now - Date.parse(this.updated)) / 36e5)} hours old, so new or moved events may be missing.</p>` : ''}
        <p class="muted small">Calendar: ForexFactory weekly feed${this.updated ? ', copied ' + fmtT(Date.parse(this.updated)) : ''}. Times in ${app.st.tz === 'utc' ? 'UTC' : 'your local time'}. Red / orange lines on the chart mark high / medium events (📅 News button).</p>
        <p class="disclaimer">The fundamental notes are general rules of thumb about how these releases usually move markets — not a forecast and not financial advice.</p>`;
      el.querySelector('.news-filter').onclick = ev => { const b = ev.target.closest('button'); if (!b) return; this.filter = b.dataset.f; this.render(el); };
    }
  }
  return { News, exposure, classify, num };
})();
