/* AI chart analyst.
   1) Built-in analyst — free, runs in the browser: reads every indicator, SMC structure, order flow,
      delta divergence, the sniper, the forecast and the news calendar, and writes a report with key
      levels and bull / bear scenarios.
   2) "Ask Claude" — optional: sends a compact summary of the chart to Claude (Anthropic API) with
      YOUR OWN API key, straight from your browser to api.anthropic.com. */
'use strict';

const AI = (() => {
  const SYSTEM = `You are a professional technical and order-flow analyst writing for a retail trader.
You get a JSON snapshot of one chart: recent candles with volume delta, indicator values, market-structure (SMC) events, key levels, a rule-based signal with its backtest, a volatility forecast and upcoming economic news.
Write a clear, practical analysis in plain English (short sentences; the reader is not a native speaker) with these sections:
1. Bias — bullish / bearish / neutral and how confident, in one or two lines.
2. What the chart shows — trend, structure, momentum, order flow (delta, CVD, divergences).
3. Key levels — support and resistance with prices.
4. Scenarios — bullish case and bearish case, each with a trigger, a target and an invalidation price.
5. News risk — how the upcoming releases could move this symbol.
6. Plan — what a careful trader would wait for. Mention risk management.
Use only the numbers in the snapshot; don't invent prices. Keep it under 450 words. End with one line saying this is educational, not financial advice.`;

  class Analyst {
    constructor(app) { this.app = app; this.claudeText = ''; this.busy = false; this.sessionKey = ''; }

    /* ---------- facts shared by both analysts ---------- */
    facts() {
      const app = this.app, s = app.provider && app.provider.series, c = app.calc, smc = app.smc, g = app.sig;
      if (!s || !s.bars.length || !c) return null;
      const b = s.bars, n = b.length - 1, last = b[n], dec = app.priceDec, f = v => isFinite(v) ? +v.toFixed(dec) : null;
      const atr = c.atr[n];
      // swing levels from the last 120 bars
      const look = b.slice(Math.max(0, n - 120));
      const hi = Math.max(...look.map(x => x.h)), lo = Math.min(...look.map(x => x.l));
      const res = [], sup = [];
      if (smc && smc.swings) for (const w of smc.swings.slice(-30)) (w.price > last.c ? res : sup).push(w.price);
      res.push(hi); sup.push(lo);
      const ps = app.chart.profileStats;
      if (ps) for (const v of [ps.poc, ps.vah, ps.val]) if (isFinite(v)) (v > last.c ? res : sup).push(v);
      if (isFinite(c.vwap.vwap[n])) (c.vwap.vwap[n] > last.c ? res : sup).push(c.vwap.vwap[n]);
      const uniq = (arr, dirUp) => {
        const out = []; arr.sort((a, z) => dirUp ? a - z : z - a);
        for (const v of arr) if (Math.abs(v - last.c) >= atr * 0.5 && !out.some(o => Math.abs(o - v) < atr)) out.push(v);
        return out.slice(0, 3);
      };
      const R = uniq(res.filter(v => v > last.c), true), S = uniq(sup.filter(v => v < last.c), false);
      const e1 = c.ema1[n], e2 = c.ema2[n], e200 = c.ema200[n], rsi = c.rsi[n], adx = c.adx.adx[n], mh = c.macd.hist[n], mh1 = c.macd.hist[n - 3];
      const cvd20 = n > 20 ? c.cvd[n] - c.cvd[n - 20] : 0;
      const dv = c.ddiv || { swings: [], bars: [] };
      const lastDiv = dv.swings.filter(x => x.conf <= n).slice(-1)[0] || null;
      const lastAbs = dv.bars.slice(-1)[0] || null;
      const lastSn = c.sniper && c.sniper.marks.slice(-1)[0] || null;
      const obs = smc ? smc.obs.filter(o => !o.mitigated) : [], fvgs = smc ? smc.fvgs.filter(x => !x.filled) : [];
      const nearZone = (list, d) => list.filter(z => z.dir === d).sort((a, z) => Math.abs((a.top + a.bot) / 2 - last.c) - Math.abs((z.top + z.bot) / 2 - last.c))[0] || null;
      const news = app.news && app.news.raw ? app.news.summary() : null;
      return { app, b, n, last, dec, f, atr, R, S, e1, e2, e200, rsi, adx, mh, mh1, cvd20, lastDiv, lastAbs, lastSn, smc, g,
        bullOB: nearZone(obs, 1), bearOB: nearZone(obs, -1), bullFVG: nearZone(fvgs, 1), bearFVG: nearZone(fvgs, -1), news, ps };
    }

    /* ---------- 1) built-in analyst ---------- */
    report() {
      const F = this.facts(); if (!F) return null;
      const { app, n, last, f, atr, R, S, g, smc } = F, fmt = v => fmtNum(v, F.dec);
      let score = 0; const why = [];
      const add = (v, t) => { score += v; why.push([v, t]); };
      if (isFinite(F.e1) && isFinite(F.e2)) add(F.e1 > F.e2 ? 1 : -1, `Fast EMA ${F.e1 > F.e2 ? 'above' : 'below'} slow EMA`);
      if (isFinite(F.e200)) add(last.c > F.e200 ? 1 : -1, `Price ${last.c > F.e200 ? 'above' : 'below'} EMA 200 (${fmt(F.e200)})`);
      if (smc && smc.trend) add(smc.trend, `Market structure ${smc.trend > 0 ? 'bullish' : 'bearish'}${smc.lastEvent ? ` — last ${smc.lastEvent.type} ${smc.lastEvent.dir > 0 ? 'up' : 'down'} at ${fmt(smc.lastEvent.price)}` : ''}`);
      if (isFinite(F.mh)) add(F.mh > 0 ? 0.5 : -0.5, `MACD histogram ${F.mh > 0 ? 'positive' : 'negative'} and ${F.mh > F.mh1 ? 'rising' : 'falling'}`);
      if (isFinite(F.rsi)) add(F.rsi > 70 ? -0.5 : F.rsi < 30 ? 0.5 : F.rsi > 50 ? 0.5 : -0.5, `RSI ${F.rsi.toFixed(0)}${F.rsi > 70 ? ' — overbought, chasing longs is risky' : F.rsi < 30 ? ' — oversold, chasing shorts is risky' : ''}`);
      if (F.cvd20) add(F.cvd20 > 0 ? 0.5 : -0.5, `CVD over 20 bars ${F.cvd20 > 0 ? 'rising — buyers more aggressive' : 'falling — sellers more aggressive'}`);
      if (F.lastDiv && n - F.lastDiv.conf <= 15) add(F.lastDiv.dir, `${F.lastDiv.dir > 0 ? 'Bullish' : 'Bearish'} delta divergence ${n - F.lastDiv.conf} bars ago (price ${F.lastDiv.dir > 0 ? 'lower low' : 'higher high'}, CVD did not confirm)`);
      if (F.lastAbs && n - F.lastAbs.i <= 5) add(F.lastAbs.dir * 0.5, `Absorption bar ${n - F.lastAbs.i} bars ago (${F.lastAbs.dir > 0 ? 'buyers soaking up selling at a low' : 'sellers soaking up buying at a high'})`);
      if (F.lastSn && n - F.lastSn.i <= 5) add(F.lastSn.dir, `🎯 Sniper ${F.lastSn.dir > 0 ? 'BUY' : 'SELL'} ${n - F.lastSn.i ? (n - F.lastSn.i) + ' bars ago' : 'on the forming candle (can still change)'} at ${fmt(F.lastSn.price)}`);
      if (g && g.dir) add(g.dir, `Signal tab: ${g.dir > 0 ? 'BUY' : 'SELL'} (${Math.round(Math.abs(g.score) * 100)}% agreement)`);
      const max = why.reduce((s, x) => s + Math.abs(x[0]), 0) || 1, conf = Math.abs(score) / max;
      const bias = conf < 0.2 ? 0 : Math.sign(score);
      const trending = isFinite(F.adx) && F.adx > 25;
      const r1 = R[0], s1 = S[0], r2 = R[1] || (r1 != null ? r1 + atr * 1.5 : null), s2 = S[1] || (s1 != null ? s1 - atr * 1.5 : null);
      const fc = g && g.forecast;
      const scen = {
        bull: r1 != null ? `Break and close above <b>${fmt(r1)}</b> → next target <b>${fmt(r2)}</b>. Invalid below <b>${fmt(s1 != null ? s1 : last.c - atr * 1.5)}</b>.` : `No resistance in the loaded history — trail a stop below <b>${fmt(last.c - 1.5 * atr)}</b>.`,
        bear: s1 != null ? `Break and close below <b>${fmt(s1)}</b> → next target <b>${fmt(s2)}</b>. Invalid above <b>${fmt(r1 != null ? r1 : last.c + atr * 1.5)}</b>.` : `No support in the loaded history — trail a stop above <b>${fmt(last.c + 1.5 * atr)}</b>.`,
      };
      const zone = (z, name) => z ? `<li>${name}: ${fmt(z.bot)} – ${fmt(z.top)}</li>` : '';
      let plan;
      if (F.news && F.news.risk === 'EXTREME') plan = 'High-impact news is minutes away — the careful move is to wait until the release candle closes, then trade the reaction at the levels above.';
      else if (g && g.plan) plan = `Signal plan: ${g.plan.dir > 0 ? 'BUY' : 'SELL'} around ${fmt(g.plan.entry)}, stop ${fmt(g.plan.sl)}, target ${fmt(g.plan.tp)} (1 : ${g.plan.rr.toFixed(1)}). Its history win rate is ${g.stats && isFinite(g.stats.winRate) ? g.stats.winRate.toFixed(0) + '%' : 'n/a'} vs ${g.stats && isFinite(g.stats.breakEven) ? g.stats.breakEven.toFixed(0) : '—'}% needed to break even — size the trade so the stop costs ≤ 1% of the account.`;
      else if (bias > 0) plan = `Lean is up but there is no confirmed signal. Wait for a pullback toward ${s1 != null ? fmt(s1) : 'support'} that holds (a 🎯 Sniper BUY or bullish delta there is a good trigger), or a clean break above ${r1 != null ? fmt(r1) : 'resistance'}.`;
      else if (bias < 0) plan = `Lean is down but there is no confirmed signal. Wait for a rally into ${r1 != null ? fmt(r1) : 'resistance'} that fails (a 🎯 Sniper SELL or bearish delta there is a good trigger), or a clean break below ${s1 != null ? fmt(s1) : 'support'}.`;
      else plan = `Mixed picture${trending ? '' : ' in a range'} — best to wait. Fade the edges (${s1 != null ? fmt(s1) : '—'} / ${r1 != null ? fmt(r1) : '—'}) only with order-flow confirmation, or trade the breakout.`;
      return { bias, conf, why, R, S, scen, plan, trending, fc, zone, F, fmt };
    }

    renderReport() {
      const rp = this.report(); if (!rp) return '<p class="muted pad">Loading…</p>';
      const { app, last, n, atr } = rp.F, up = app.colors.upText, dn = app.colors.downText, fmt = rp.fmt;
      const col = d => d > 0 ? up : d < 0 ? dn : 'var(--muted)';
      const fc = rp.fc;
      return `
        <div class="sig-badge" style="--c:${col(rp.bias)}">${rp.bias > 0 ? 'BULLISH' : rp.bias < 0 ? 'BEARISH' : 'NEUTRAL'}</div>
        <div class="kv"><span>Confidence</span><b>${rp.conf >= 0.6 ? 'High' : rp.conf >= 0.35 ? 'Medium' : 'Low'}</b> <i class="muted">(${Math.round(rp.conf * 100)}% of the evidence points one way)</i></div>
        <div class="kv"><span>Market type</span>${rp.trending ? 'Trending (ADX > 25)' : 'Ranging / weak trend'} · ATR ${fmt(atr)}</div>
        <div class="ai-report">
          <h5>What the chart shows</h5>
          <ul>${rp.why.map(([v, t]) => `<li><b style="color:${col(v)}">${v > 0 ? '▲' : v < 0 ? '▼' : '•'}</b> ${esc(t)}</li>`).join('')}</ul>
          <h5>Key levels</h5>
          <ul>
            <li>Resistance: ${rp.R.length ? rp.R.map(v => `<b style="color:${dn}">${fmt(v)}</b>`).join(' · ') : '—'}</li>
            <li>Price now: <b>${fmt(last.c)}</b></li>
            <li>Support: ${rp.S.length ? rp.S.map(v => `<b style="color:${up}">${fmt(v)}</b>`).join(' · ') : '—'}</li>
            ${rp.zone(rp.F.bullOB, 'Nearest bullish order block')}${rp.zone(rp.F.bearOB, 'Nearest bearish order block')}
            ${rp.zone(rp.F.bullFVG, 'Nearest bullish FVG')}${rp.zone(rp.F.bearFVG, 'Nearest bearish FVG')}
            ${fc ? `<li>Likely range next ${fc.H} bars (68%): ${fmt(fc.cone.lo1[fc.H])} – ${fmt(fc.cone.up1[fc.H])}</li>` : ''}
          </ul>
          <h5>Scenarios</h5>
          <p><b style="color:${up}">Bullish:</b> ${rp.scen.bull}</p>
          <p><b style="color:${dn}">Bearish:</b> ${rp.scen.bear}</p>
          ${rp.F.news ? `<h5>News risk: ${rp.F.news.risk}</h5><p>${esc(rp.F.news.lines[0])}</p>` : ''}
          <h5>Plan</h5><p>${esc(rp.plan)}</p>
        </div>
        <button class="sig-btn" id="aiMark">Mark these levels on the chart</button>`;
    }

    /* ---------- 2) Ask Claude ---------- */
    snapshot() {
      const F = this.facts(); if (!F) return null;
      const { app, b, n, f, g } = F, c = app.calc;
      const candles = b.slice(-60).map(x => [new Date(x.t).toISOString().slice(5, 16), f(x.o), f(x.h), f(x.l), f(x.c), Math.round((x.buy || 0) - (x.sell || 0))]);
      const r = this.report();
      return {
        symbol: app.symbolLabel(), timeframe: app.st.tf, time_utc: new Date().toISOString(),
        price: f(F.last.c), candles_format: '[time UTC, open, high, low, close, delta]', candles,
        indicators: {
          ema_fast: f(F.e1), ema_slow: f(F.e2), ema200: f(F.e200), vwap: f(c.vwap.vwap[n]), rsi: F.rsi && +F.rsi.toFixed(1),
          macd_hist: F.mh && +F.mh.toFixed(F.dec + 1), adx: F.adx && +F.adx.toFixed(1), atr: f(F.atr), supertrend_dir: c.supertrend.dir[n],
          cvd_change_20_bars: Math.round(F.cvd20),
        },
        structure: F.smc ? { trend: F.smc.trend, last_event: F.smc.lastEvent && { type: F.smc.lastEvent.type, dir: F.smc.lastEvent.dir, price: f(F.smc.lastEvent.price) } } : null,
        delta_divergence: F.lastDiv && { dir: F.lastDiv.dir > 0 ? 'bullish' : 'bearish', bars_ago: n - F.lastDiv.conf, price_swings: [f(F.lastDiv.p1), f(F.lastDiv.p2)] },
        sniper_last: F.lastSn && { dir: F.lastSn.dir > 0 ? 'buy' : 'sell', bars_ago: n - F.lastSn.i, price: f(F.lastSn.price), sl: f(F.lastSn.sl), tp: f(F.lastSn.tp) },
        levels: { resistance: F.R.map(f), support: F.S.map(f), volume_profile: F.ps ? { poc: f(F.ps.poc), vah: f(F.ps.vah), val: f(F.ps.val) } : null,
          bull_order_block: F.bullOB && [f(F.bullOB.bot), f(F.bullOB.top)], bear_order_block: F.bearOB && [f(F.bearOB.bot), f(F.bearOB.top)] },
        signal: g ? { now: g.dir > 0 ? 'BUY' : g.dir < 0 ? 'SELL' : 'WAIT', score: isFinite(g.score) ? +g.score.toFixed(2) : null, plan: g.plan && { entry: f(g.plan.entry), sl: f(g.plan.sl), tp: f(g.plan.tp) },
          backtest: g.stats && { signals: g.stats.total, win_rate: isFinite(g.stats.winRate) ? +g.stats.winRate.toFixed(0) : null, break_even: isFinite(g.stats.breakEven) ? +g.stats.breakEven.toFixed(0) : null, exit_style: g.stats.mode, net_R: +g.stats.netR.toFixed(1) } } : null,
        forecast_68pct_range_next_20_bars: g && g.forecast ? [f(g.forecast.cone.lo1[g.forecast.H]), f(g.forecast.cone.up1[g.forecast.H])] : null,
        builtin_analyst_bias: r ? (r.bias > 0 ? 'bullish' : r.bias < 0 ? 'bearish' : 'neutral') : null,
        news: app.news && app.news.raw ? app.news.events.filter(e => e.relevant && e.t > Date.now() - 3600e3 && e.t < Date.now() + 3 * 864e5 && e.impact !== 'Low')
          .slice(0, 12).map(e => ({ time_utc: new Date(e.t).toISOString().slice(0, 16), currency: e.country, event: e.title, impact: e.impact, forecast: e.forecast, previous: e.previous, actual: e.actual || undefined })) : [],
      };
    }
    key() { return this.app.st.ai.key || this.sessionKey; }
    async askClaude(question) {
      const key = this.key(); if (!key) throw new Error('Add your Anthropic API key first.');
      const snap = this.snapshot(); if (!snap) throw new Error('Chart data not loaded yet.');
      const { default: Anthropic } = await import('https://esm.sh/@anthropic-ai/sdk');
      const client = new Anthropic({ apiKey: key, dangerouslyAllowBrowser: true });
      const msg = await client.beta.messages.create({
        model: this.app.st.ai.model || 'claude-opus-5-5',
        max_tokens: 16000,
        output_config: { effort: 'medium' },
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        system: SYSTEM,
        messages: [{ role: 'user', content: `Chart snapshot (JSON):\n${JSON.stringify(snap)}\n\n${question ? 'Trader\'s question: ' + question : 'Analyse this chart.'}` }],
      });
      if (msg.stop_reason === 'refusal') throw new Error('Claude declined this request.');
      return msg.content.filter(x => x.type === 'text').map(x => x.text).join('\n').trim();
    }

    render(el) {
      const st = this.app.st, hasKey = !!this.key();
      if (!el.querySelector('#aiBuiltin')) {
        el.innerHTML = `
          <h4>AI chart analyst · built-in (free)</h4>
          <div id="aiBuiltin"></div>
          <h4>Ask Claude (your own API key)</h4>
          <div id="aiClaudeBox"></div>
          <p class="disclaimer">AI analysis reads the same indicators you see; it can be wrong and it can't see the future. Educational only — not financial advice.</p>`;
      }
      el.querySelector('#aiBuiltin').innerHTML = this.renderReport();
      const mk = el.querySelector('#aiMark'); if (mk) mk.onclick = () => this.markLevels();
      const box = el.querySelector('#aiClaudeBox');
      const sig = (hasKey ? 'k' : 'n') + this.busy + this.claudeText.length + (this.err || '');
      if (box.dataset.sig === sig) return; // don't wipe what the user is typing
      box.dataset.sig = sig;
      box.innerHTML = hasKey ? `
          <div class="ai-row"><input id="aiQ" placeholder="Optional question, e.g. is this a good place to buy?" maxlength="300"><button class="sig-btn" id="aiAsk" style="width:auto;margin:0" ${this.busy ? 'disabled' : ''}>${this.busy ? 'Thinking…' : 'Ask Claude'}</button></div>
          <p class="muted small">Sends a summary of this chart (last 60 candles, indicators, levels, news) to Anthropic with your key. Model ${esc(st.ai.model)}. <a href="#" id="aiForget">Forget my key</a></p>
          ${this.err ? `<p class="dn">${esc(this.err)}</p>` : ''}
          ${this.claudeText ? `<div class="ai-claude">${esc(this.claudeText)}</div>` : ''}`
        : `
          <p class="muted small">For a deeper written analysis by Claude, paste an Anthropic API key (from console.anthropic.com → API keys — set a monthly spend limit there). It goes only from this browser to api.anthropic.com; each analysis costs a few cents.</p>
          <div class="ai-row"><input id="aiKey" type="password" placeholder="sk-ant-…" autocomplete="off"><button class="sig-btn" id="aiSave" style="width:auto;margin:0">Use key</button></div>
          <label class="check"><input type="checkbox" id="aiRemember"><span>Remember on this computer (saved in this browser)</span></label>`;
      const ask = box.querySelector('#aiAsk');
      if (ask) ask.onclick = async () => {
        this.busy = true; this.err = ''; this.render(el);
        try { this.claudeText = await this.askClaude((box.querySelector('#aiQ') || {}).value || ''); }
        catch (e) { this.err = 'Claude: ' + (e.message || e); }
        this.busy = false; this.render(el);
      };
      const save = box.querySelector('#aiSave');
      if (save) save.onclick = () => {
        const k = box.querySelector('#aiKey').value.trim(); if (!/^sk-ant-/.test(k)) { this.app.toast('That doesn\'t look like an Anthropic API key (it starts with sk-ant-).'); return; }
        if (box.querySelector('#aiRemember').checked) { st.ai.key = k; this.app.save(); } else this.sessionKey = k;
        this.render(el);
      };
      const forget = box.querySelector('#aiForget');
      if (forget) forget.onclick = e => { e.preventDefault(); st.ai.key = ''; this.sessionKey = ''; this.claudeText = ''; this.app.save(); this.render(el); };
    }

    markLevels() {
      const rp = this.report(); if (!rp) return;
      const d = this.app.draw, t = rp.F.last.t;
      for (const [list, col] of [[rp.R, '#ef4444'], [rp.S, '#22c55e']]) for (const p of list) {
        const it = d.newItem('hline', [{ t, p }]); it.color = col; d.add(it);
      }
      d.setTool('cursor'); this.app.dirty = true;
      this.app.toast(`Marked ${rp.R.length} resistance and ${rp.S.length} support levels. Select a line and press Delete to remove it.`);
    }
  }
  return { Analyst };
})();
