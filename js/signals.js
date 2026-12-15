/* Signal engine: every indicator that is switched ON casts a vote (+1 bullish, −1 bearish, 0 neutral)
   on each closed candle. When enough of them agree, a BUY or SELL signal is produced.
   Signals are tested on the loaded history with ATR-based stop-loss / take-profit, so you can see
   how the current indicator combination would have done. Educational only — not financial advice. */
'use strict';

const SIGNALS = (() => {
  const sgn = v => (v > 0 ? 1 : v < 0 ? -1 : 0);
  const fin = v => typeof v === 'number' && isFinite(v);

  // Build per-indicator vote functions for the indicators that are ON
  function voters(b, c, smc, I) {
    const V = [], close = i => b[i].c;
    const add = (id, name, f, idle) => V.push({ id, name, f, idle });

    if (I.ema1.on && I.ema2.on) add('ema', `EMA ${I.ema1.len}/${I.ema2.len} cross`, i => fin(c.ema1[i]) && fin(c.ema2[i]) ? [sgn(c.ema1[i] - c.ema2[i]), c.ema1[i] > c.ema2[i] ? 'fast above slow' : 'fast below slow'] : null);
    else if (I.ema1.on) add('ema1', `EMA ${I.ema1.len}`, i => fin(c.ema1[i]) ? [sgn(close(i) - c.ema1[i]), close(i) > c.ema1[i] ? 'price above' : 'price below'] : null);
    else if (I.ema2.on) add('ema2', `EMA ${I.ema2.len}`, i => fin(c.ema2[i]) ? [sgn(close(i) - c.ema2[i]), close(i) > c.ema2[i] ? 'price above' : 'price below'] : null);
    for (const k of ['sma1', 'sma2']) if (I[k].on) add(k, `SMA ${I[k].len}`, i => fin(c[k][i]) ? [sgn(close(i) - c[k][i]), close(i) > c[k][i] ? 'price above' : 'price below'] : null);
    if (I.vwap.on) add('vwap', 'VWAP', i => fin(c.vwap.vwap[i]) ? [sgn(close(i) - c.vwap.vwap[i]), close(i) > c.vwap.vwap[i] ? 'price above' : 'price below'] : null);
    if (I.bb.on) add('bb', 'Bollinger Bands', i => {
      const u = c.bb.up[i], l = c.bb.lo[i]; if (!fin(u)) return null;
      return close(i) <= l ? [1, 'at lower band (stretched down)'] : close(i) >= u ? [-1, 'at upper band (stretched up)'] : [0, 'inside bands'];
    });
    if (I.keltner.on) add('keltner', 'Keltner Channels', i => {
      const u = c.keltner.up[i], l = c.keltner.lo[i]; if (!fin(u)) return null;
      return close(i) > u ? [1, 'breakout above'] : close(i) < l ? [-1, 'breakdown below'] : [0, 'inside channel'];
    });
    if (I.donchian.on) add('donchian', 'Donchian Channels', i => {
      if (i < 1 || !fin(c.donchian.up[i - 1])) return null;
      return close(i) >= c.donchian.up[i - 1] ? [1, 'new high breakout'] : close(i) <= c.donchian.lo[i - 1] ? [-1, 'new low breakdown'] : [sgn(close(i) - c.donchian.mid[i]), close(i) > c.donchian.mid[i] ? 'upper half' : 'lower half'];
    });
    if (I.dcf.on && c.dcf) add('dcf', 'Donchian Forecast', i => {
      const m = c.dcf.mid; if (i < 5 || !fin(m[i]) || !fin(m[i - 5])) return null;
      const d = sgn(m[i] - m[i - 5]); return [d, d > 0 ? 'channel rising' : d < 0 ? 'channel falling' : 'channel flat'];
    });
    if (I.ichimoku.on) add('ichimoku', 'Ichimoku Cloud', i => {
      const A = c.ichimoku.spanA[i], B = c.ichimoku.spanB[i]; if (!fin(A) || !fin(B)) return null;
      return close(i) > Math.max(A, B) ? [1, 'above cloud'] : close(i) < Math.min(A, B) ? [-1, 'below cloud'] : [0, 'inside cloud'];
    });
    if (I.supertrend.on) add('supertrend', 'SuperTrend', i => fin(c.supertrend.dir[i]) ? [c.supertrend.dir[i], c.supertrend.dir[i] > 0 ? 'up-trend' : 'down-trend'] : null);
    if (I.ast.on && c.ast) add('ast', 'Adaptive SuperTrend', i => fin(c.ast.dir[i]) ? [c.ast.dir[i], c.ast.dir[i] > 0 ? 'up-trend' : 'down-trend'] : null);
    if (I.psar.on) add('psar', 'Parabolic SAR', i => fin(c.psar.dir[i]) ? [c.psar.dir[i], c.psar.dir[i] > 0 ? 'dots below price' : 'dots above price'] : null);
    if (I.rsi.on) add('rsi', `RSI ${I.rsi.len}`, i => {
      const r = c.rsi[i]; if (!fin(r)) return null;
      return r > 55 ? [1, r.toFixed(1) + ' momentum up'] : r < 45 ? [-1, r.toFixed(1) + ' momentum down'] : [0, r.toFixed(1) + ' neutral'];
    });
    if (I.tdi.on) add('tdi', 'TDI', i => {
      const p = c.tdi.price[i], s = c.tdi.signal[i], m = c.tdi.base[i]; if (!fin(p) || !fin(s) || !fin(m)) return null;
      return p > s && p > m ? [1, 'price line over signal & base'] : p < s && p < m ? [-1, 'price line under signal & base'] : [0, 'mixed'];
    });
    if (I.macd.on) add('macd', 'MACD', i => fin(c.macd.hist[i]) ? [sgn(c.macd.hist[i]), c.macd.hist[i] > 0 ? 'above signal' : 'below signal'] : null);
    if (I.stoch.on) add('stoch', 'Stochastic', i => {
      const k = c.stoch.k[i], d = c.stoch.d[i]; if (!fin(k) || !fin(d)) return null;
      return k > d && k < 80 ? [1, '%K rising over %D'] : k < d && k > 20 ? [-1, '%K falling under %D'] : [0, k >= 80 ? 'overbought' : k <= 20 ? 'oversold' : 'flat'];
    });
    if (I.adx.on) add('adx', 'ADX / DMI', i => {
      const a = c.adx.adx[i], p = c.adx.pdi[i], m = c.adx.mdi[i]; if (!fin(a)) return null;
      return a < 20 ? [0, 'weak trend (' + a.toFixed(0) + ')'] : [sgn(p - m), (p > m ? '+DI leads' : '−DI leads') + ', ADX ' + a.toFixed(0)];
    });
    if (I.cci.on) add('cci', 'CCI', i => fin(c.cci[i]) ? [c.cci[i] > 0 ? 1 : -1, c.cci[i].toFixed(0)] : null);
    if (I.mfi.on) add('mfi', 'MFI', i => fin(c.mfi[i]) ? [c.mfi[i] > 55 ? 1 : c.mfi[i] < 45 ? -1 : 0, c.mfi[i].toFixed(1)] : null);
    if (I.willr.on) add('willr', 'Williams %R', i => fin(c.willr[i]) ? [c.willr[i] > -50 ? 1 : -1, c.willr[i].toFixed(1)] : null);
    if (I.obv.on) {
      const os = TA.sma(c.obv, 20);
      add('obv', 'OBV', i => fin(os[i]) ? [sgn(c.obv[i] - os[i]), c.obv[i] > os[i] ? 'above its average' : 'below its average'] : null);
    }
    if (I.delta.on || I.cvd.on) add('flow', 'Order flow (CVD, 5 bars)', i => {
      if (i < 5) return null; const d = c.cvd[i] - c.cvd[i - 5];
      return [sgn(d), d > 0 ? 'buyers more aggressive' : 'sellers more aggressive'];
    });
    // event-type voters: only vote for a few bars after their arrow / divergence appears
    const recent = (arr, k) => i => { for (let j = i; j >= Math.max(0, i - k); j--) if (arr[j]) return j; return -1; };
    if (I.sniper && I.sniper.on && c.sniper) {
      const at = recent(c.sniper.dir, 3);
      add('sniper', '🎯 Sniper', i => { const j = at(i); return j < 0 ? null : [c.sniper.dir[j], (c.sniper.dir[j] > 0 ? 'buy' : 'sell') + ' entry ' + (i - j ? (i - j) + ' bars ago' : 'now')]; }, 'no entry in the last 3 bars');
    }
    if (I.ddiv && I.ddiv.on && c.ddiv) {
      const at = recent(c.ddiv.dir, 5);
      add('ddiv', 'Δ Divergence', i => { const j = at(i); return j < 0 ? null : [c.ddiv.dir[j], (c.ddiv.dir[j] > 0 ? 'bullish' : 'bearish') + ' delta divergence'] ; }, 'no divergence in the last 5 bars');
    }
    if (I.smcStructure.on && smc) {
      const tr = new Array(b.length).fill(0); let k = 0, t = 0;
      const ev = smc.structure.slice().sort((x, y) => x.i1 - y.i1);
      for (let i = 0; i < b.length; i++) { while (k < ev.length && ev[k].i1 <= i) t = ev[k++].dir; tr[i] = t; }
      add('smc', 'SMC structure', i => tr[i] ? [tr[i], tr[i] > 0 ? 'bullish (last BOS/CHoCH up)' : 'bearish (last BOS/CHoCH down)'] : null);
    }
    return V;
  }

  // Higher timeframe used by the trend filter (1m → 15m, 5m → 1h, 15m → 4h, 1h → 4h, 4h → 1D, 1D → 1W)
  const HTF = { 60e3: [15, '15m'], 3e5: [12, '1h'], 9e5: [16, '4h'], 36e5: [4, '4h'], 144e5: [6, '1D'], 864e5: [7, '1W'] };
  const HTF_EMA = 20;

  /* Higher-timeframe trend at each bar, using only HTF candles that had already CLOSED at that bar
     (no look-ahead): +1 when the last closed HTF candle is above its 20 EMA, −1 below, NaN = not enough data. */
  function htfTrend(b, tfMs) {
    const N = b.length, out = new Array(N).fill(NaN), h = HTF[tfMs];
    if (!h) return { dir: out, label: null };
    const ms = tfMs * h[0], k = 2 / (HTF_EMA + 1);
    let bucket = null, close = NaN, count = 0, ema = NaN, sum = 0, dir = NaN;
    for (let i = 0; i < N; i++) {
      const bk = Math.floor(b[i].t / ms);
      if (bucket !== null && bk !== bucket) { // the previous HTF candle just closed
        count++;
        if (count <= HTF_EMA) { sum += close; if (count === HTF_EMA) ema = sum / HTF_EMA; } else ema = close * k + ema * (1 - k);
        if (fin(ema)) dir = close > ema ? 1 : close < ema ? -1 : 0;
      }
      bucket = bk; close = b[i].c; out[i] = dir;
    }
    return { dir: out, label: h[1] };
  }

  /* One trade, stepped candle by candle (backtest) or price by price (paper trading).
     R = profit in units of the starting stop distance. A candle that touches both stop and target counts as
     the stop (conservative). Exit styles:
       fixed   — stop and target stay where they are
       be      — stop moves to the entry once price reaches +1R
       partial — half the position is closed at +1R, the rest runs to the target with the stop at the entry
       trail   — no target; the stop follows the best price at the same distance (never moves back) */
  const EXITS = { fixed: 'Fixed stop + target', be: 'Breakeven at +1R', partial: 'Half off at +1R', trail: 'Trailing stop' };
  function newTrade(dir, entry, risk, rr, mode) {
    return { dir, entry, risk, rr, mode: EXITS[mode] ? mode : 'fixed', stop: entry - dir * risk, tp: mode === 'trail' ? NaN : entry + dir * risk * rr, best: entry, half: false, done: false };
  }
  function closeTrade(T, px, type) {
    T.done = true; T.exitPx = px; T.exitType = type;
    T.grossR = (T.half ? 0.5 : 0) + (T.half ? 0.5 : 1) * (px - T.entry) * T.dir / T.risk;
    return T;
  }
  function stepTrade(T, hi, lo) {
    if (T.done) return T;
    const d = T.dir, fav = d > 0 ? hi : lo;
    if (d > 0 ? lo <= T.stop : hi >= T.stop) return closeTrade(T, T.stop, Math.abs(T.stop - T.entry) < T.risk * 1e-6 ? 'breakeven' : (T.stop - T.entry) * d > 0 ? 'trail' : 'stop');
    const oneR = T.entry + d * T.risk;
    if ((T.mode === 'be' || T.mode === 'partial') && (fav - oneR) * d >= 0) {
      if (T.mode === 'partial' && !T.half) T.half = true;
      if ((T.stop - T.entry) * d < 0) T.stop = T.entry;
    }
    if (isFinite(T.tp) && (fav - T.tp) * d >= 0) return closeTrade(T, T.tp, 'target');
    if (T.mode === 'trail') {
      if ((fav - T.best) * d > 0) T.best = fav;
      const s2 = T.best - d * T.risk; if ((s2 - T.stop) * d > 0) T.stop = s2;
    }
    return T;
  }

  function statsOf(list, slM, tpM, mode) {
    const done = list.filter(e => e.result === 'win' || e.result === 'loss');
    const wins = done.filter(e => e.result === 'win').length, netR = done.reduce((s, e) => s + e.R, 0);
    const avgCost = done.length ? done.reduce((s, e) => s + (e.costR || 0), 0) / done.length : 0;
    let peak = 0, run = 0, maxDD = 0, streak = 0, maxStreak = 0;
    for (const e of done) {
      run += e.R; peak = Math.max(peak, run); maxDD = Math.max(maxDD, peak - run);
      streak = e.result === 'loss' ? streak + 1 : 0; maxStreak = Math.max(maxStreak, streak);
    }
    const grossW = done.filter(e => e.R > 0).reduce((s, e) => s + e.R, 0), grossL = -done.filter(e => e.R < 0).reduce((s, e) => s + e.R, 0);
    return {
      total: list.length, closed: done.length, wins, losses: done.length - wins,
      winRate: done.length ? wins / done.length * 100 : NaN, netR, avgR: done.length ? netR / done.length : NaN,
      // with costs, a win pays (rr − c) and a loss costs (1 + c), so break-even = (1 + c) / (rr + 1)
      breakEven: !mode || mode === 'fixed' ? 100 * (1 + avgCost) / (tpM / slM + 1) : NaN, avgCostR: avgCost,
      pf: grossL > 0 ? grossW / grossL : NaN, maxDD, maxStreak,
      open: list.filter(e => e.result === 'open').length,
    };
  }

  /* cfg: th, minVotes, sl, tp (× ATR), minAdx (0 = off), trend ('htf' | 'ema200' | 'off'),
     cost (spread + fees per round trip, % of price). tfMs = candle length, for the higher-timeframe filter. */
  function compute(b, c, smc, I, cfg, tfMs) {
    const N = b.length, V = voters(b, c, smc, I);
    const th = Math.max(0.1, Math.min(1, (+cfg.th || 60) / 100)), minV = Math.max(1, +cfg.minVotes || 2);
    const minAdx = Math.max(0, +cfg.minAdx || 0), trendMode = cfg.trend || 'off', costPct = Math.max(0, +cfg.cost || 0);
    const adx = c.adx && c.adx.adx, htf = trendMode === 'htf' ? htfTrend(b, tfMs) : null;
    const trendAt = i => trendMode === 'htf' ? htf.dir[i]
      : trendMode === 'ema200' ? (fin(c.ema200 && c.ema200[i]) ? sgn(b[i].c - c.ema200[i]) : NaN) : NaN;
    // why a vote majority was NOT allowed to become a signal (null = allowed)
    const blockedBy = (i, d) => {
      if (minAdx && fin(adx[i]) && adx[i] < minAdx) return `ADX ${adx[i].toFixed(0)} < ${minAdx} (ranging market)`;
      const t = trendAt(i);
      if (fin(t) && t && t !== d) return `against the ${trendMode === 'htf' ? htf.label : 'EMA 200'} trend`;
      return null;
    };
    const score = new Array(N).fill(NaN), raw = new Array(N).fill(0), state = new Array(N).fill(0);
    for (let i = 0; i < N; i++) {
      let s = 0, n = 0;
      for (const v of V) { const r = v.f(i); if (r) { s += r[0]; n++; } }
      if (n >= minV) {
        score[i] = s / n; raw[i] = score[i] >= th ? 1 : score[i] <= -th ? -1 : 0;
        state[i] = raw[i] && !blockedBy(i, raw[i]) ? raw[i] : 0;
      }
    }
    // signal events on CLOSED candles only (the last candle is still forming)
    const events = [], lastClosed = N - 2;
    for (let i = 1; i <= lastClosed; i++) if (state[i] && state[i] !== state[i - 1]) events.push({ i, t: b[i].t, dir: state[i], price: b[i].c });

    // Test each signal. The signal is only known when its candle CLOSES, so the trade is entered at the
    // NEXT candle's open. Stop = slM × ATR, target = tpM × ATR from that entry. Spread + fees are charged
    // on every trade, in R (cost ÷ stop distance).
    const slM = +cfg.sl || 1.5, tpM = +cfg.tp || 3, mode = EXITS[cfg.exit] ? cfg.exit : 'fixed';
    const simulate = m => events.map(e => {
      const a = c.atr[e.i], ei = e.i + 1, r = { i: e.i, t: e.t, dir: e.dir, price: e.price, result: 'n/a' };
      if (!fin(a) || !(a > 0) || !b[ei]) return r;
      r.entry = b[ei].o; r.entryI = ei; r.risk = slM * a;
      const T = newTrade(e.dir, r.entry, r.risk, tpM / slM, m);
      r.sl = T.stop; r.tp = r.entry + e.dir * tpM * a; r.costR = (r.entry * costPct / 100) / r.risk; r.result = 'open';
      for (let j = ei; j < N; j++) { stepTrade(T, b[j].h, b[j].l); if (T.done) { r.exitI = j; break; } }
      if (T.done) { r.R = T.grossR - r.costR; r.exitPx = T.exitPx; r.exitType = T.exitType; r.result = r.R > 0 ? 'win' : 'loss'; }
      return r;
    });
    const compare = {};
    for (const m of Object.keys(EXITS)) {
      const list = simulate(m);
      compare[m] = statsOf(list, slM, tpM, m);
      if (m === mode) list.forEach((r, k) => Object.assign(events[k], r));
    }
    const stats = statsOf(events, slM, tpM, mode);
    stats.compare = compare; stats.mode = mode;
    // earlier 70% of the loaded candles vs the latest 30%: if the edge only shows up in one part, it isn't reliable
    const cut = Math.floor(N * 0.7);
    stats.early = statsOf(events.filter(e => e.i < cut), slM, tpM, mode);
    stats.late = statsOf(events.filter(e => e.i >= cut), slM, tpM, mode);
    stats.cutT = b[cut] && b[cut].t;

    // votes on the last closed candle + the forming candle
    const at = i => V.map(v => { const r = v.f(i); return { id: v.id, name: v.name, v: r ? r[0] : null, txt: r ? r[1] : (v.idle || 'not enough data') }; });
    const i = Math.max(0, lastClosed);
    // a new signal on the last closed candle is entered at the open of the candle that is forming now
    const a = c.atr[i], dir = state[i], entry = b[N - 1] ? b[N - 1].o : NaN;

    /* ---- forecast for the chart ----
       cone: where price is likely to be over the next H bars if it moves like it has recently
       (±1σ ≈ 68%, ±1.645σ ≈ 90% of outcomes; no direction is assumed).
       trade: the active signal's entry / target / stop, with how often such signals hit the target. */
    const H = 20, P = b[N - 1] ? b[N - 1].c : NaN;
    let sr = 0, sr2 = 0, k = 0;
    for (let j = Math.max(1, N - 200); j < N; j++) { const r = Math.log(b[j].c / b[j - 1].c); if (isFinite(r)) { sr += r; sr2 += r * r; k++; } }
    const sd = k > 2 ? Math.sqrt(Math.max(0, (sr2 - sr * sr / k) / (k - 1))) : 0;
    const cone = { up1: [], lo1: [], up2: [], lo2: [] };
    for (let h = 0; h <= H; h++) {
      const s1 = sd * Math.sqrt(h);
      cone.up1.push(P * Math.exp(s1)); cone.lo1.push(P * Math.exp(-s1));
      cone.up2.push(P * Math.exp(1.645 * s1)); cone.lo2.push(P * Math.exp(-1.645 * s1));
    }
    const winsArr = events.filter(e => e.result === 'win');
    const barsToTP = winsArr.length ? Math.max(2, Math.round(winsArr.reduce((s, e) => s + (e.exitI - e.i), 0) / winsArr.length)) : 10;
    const le = events[events.length - 1];
    let trade = null;
    if (dir && le && le.result === 'open' && le.dir === dir) trade = { dir, entry: le.entry, sl: le.sl, tp: le.tp, i: le.i };
    else if (dir && fin(a)) trade = { dir, entry, sl: entry - dir * slM * a, tp: entry + dir * tpM * a, i };
    const forecast = { H, from: N - 1, price: P, cone, trade, barsToTP };

    const le2 = events[events.length - 1] || null;
    return {
      forecast,
      voters: V.length, votes: at(i), score: score[i], dir, i, t: b[i] && b[i].t,
      formingScore: score[N - 1], formingDir: state[N - 1],
      // filters on the last closed candle: the raw vote result and what (if anything) blocked it
      rawDir: raw[i], blocked: raw[i] && !dir ? blockedBy(i, raw[i]) : null,
      filters: { minAdx, adx: adx ? adx[i] : NaN, trend: trendMode, trendDir: trendAt(i), htfLabel: htf && htf.label, costPct },
      // the newest signal is "active" only while its direction still holds and its stop / target hasn't been hit
      activeEvent: le2 && le2.result === 'open' && le2.dir === dir ? le2 : null,
      plan: dir && fin(a) ? (trade && trade.i !== i && le && le.result === 'open'
        ? { dir, entry: le.entry, sl: le.sl, tp: le.tp, atr: a, rr: tpM / slM, since: le.i }
        : { dir, entry, sl: entry - dir * slM * a, tp: entry + dir * tpM * a, atr: a, rr: tpM / slM }) : null,
      lastEvent: events[events.length - 1] || null, events, stats, th, scoreArr: score,
    };
  }

  /* All indicators + SMC + signals for a list of bars. Shared by the website and the GitHub Action
     that sends Telegram alerts (scripts/signal-check.mjs), so both see exactly the same signals. */
  function analyse(b, tfMs, I, cfg, swingLen) {
    const c = b.map(x => x.c);
    const vol = b.map(x => x.v);
    const calc = {
      ema1: TA.ema(c, +I.ema1.len), ema2: TA.ema(c, +I.ema2.len), sma1: TA.sma(c, +I.sma1.len), sma2: TA.sma(c, +I.sma2.len),
      ema50: TA.ema(c, 50), ema200: TA.ema(c, 200),
      bb: TA.bollinger(b, +I.bb.len, +I.bb.mult), keltner: TA.keltner(b, +I.keltner.len, +I.keltner.mult),
      donchian: TA.donchian(b, +I.donchian.len), vwap: TA.vwap(b),
      ichimoku: TA.ichimoku(b, +I.ichimoku.t, +I.ichimoku.k, +I.ichimoku.s),
      psar: TA.psar(b, +I.psar.step, +I.psar.max), supertrend: TA.supertrend(b, +I.supertrend.len, +I.supertrend.mult),
      volSma: TA.sma(vol, 20), delta: TA.delta(b), cvd: TA.cvd(b),
      rsi: TA.rsi(b, +I.rsi.len), macd: TA.macd(b, +I.macd.fast, +I.macd.slow, +I.macd.sig),
      stoch: TA.stoch(b, +I.stoch.k, +I.stoch.d, +I.stoch.smooth), atr: TA.atr(b, +I.atr.len),
      tdi: TA.tdi(b, +I.tdi.rsi, +I.tdi.price, +I.tdi.sig, +I.tdi.band),
      dcf: TA.donchianForecast(b, Math.max(2, +I.dcf.len), Math.max(1, Math.round(+I.dcf.fc))),
      fib: null, // Fibonacci is now a drawing tool (Auto Fib / Fib retracement in the drawing toolbar)
      ast: I.ast.on ? TA.adaptiveSupertrend(b, +I.ast.len, +I.ast.mult, Math.max(20, Math.round(+I.ast.train))) : null,
      sniper: TA.sniper(b, Math.max(2, +I.sniper.trend), Math.max(2, +I.sniper.fast), Math.max(2, +I.sniper.rsi), Math.max(1, +I.sniper.cool)),
      adx: TA.adx(b, +I.adx.len), cci: TA.cci(b, +I.cci.len), obv: TA.obv(b), mfi: TA.mfi(b, +I.mfi.len), willr: TA.willr(b, +I.willr.len),
    };
    calc.ddiv = TA.deltaDivergence(b, calc.cvd, Math.max(2, Math.round(+I.ddiv.left)), Math.max(1, Math.round(+I.ddiv.right)));
    const smc = SMC.compute(b, Math.max(2, +swingLen || 5), calc.atr);
    const sig = compute(b, calc, smc, I, cfg, tfMs);
    return { calc, smc, sig };
  }

  return { compute, analyse, newTrade, stepTrade, EXITS };
})();
