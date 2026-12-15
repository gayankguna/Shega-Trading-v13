/* Canvas chart engine: candles, footprint, volume profile, overlays, SMC, sub-panes, crosshair.
   Mouse: wheel = zoom · drag = pan · drag/wheel on price axis = vertical scale · double-click = back to live.
   Touch: one finger pans, two fingers pinch-zoom. */
'use strict';

function hexA(hex, a) {
  if (!hex || hex[0] !== '#') return hex;
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}
function niceStep(range, target) {
  const raw = range / Math.max(1, target), p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
  return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
}
function fmtNum(v, dec) {
  if (!isFinite(v)) return '—';
  return v.toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
}
function fmtVol(v) {
  if (!isFinite(v)) return '—';
  const a = Math.abs(v);
  if (a >= 1e9) return (v / 1e9).toFixed(2) + 'B';
  if (a >= 1e6) return (v / 1e6).toFixed(2) + 'M';
  if (a >= 1e4) return (v / 1e3).toFixed(1) + 'k';
  if (a >= 100) return v.toFixed(0);
  if (a >= 1) return v.toFixed(1);
  if (a === 0) return '0';
  return v.toFixed(3);
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad2 = n => String(n).padStart(2, '0');

class Chart {
  constructor(canvas, app) {
    this.cv = canvas; this.ctx = canvas.getContext('2d'); this.app = app;
    this.spacing = 8; this.offset = 0; this.yZoom = 1; this.yShift = 0; this.manualY = false;
    this.mouse = null; this.pointers = new Map(); this.lastN = 0; this.lastIdx = 0;
    this.axisW = 74; this.timeH = 24; this.main = { y: 0, h: 100 }; this.subs = [];
    this.pMin = 0; this.pMax = 1; this.profileStats = null;
    this.bindEvents();
    new ResizeObserver(() => this.resize()).observe(canvas.parentElement);
    this.resize();
  }
  get series() { return this.app.provider && this.app.provider.series; }
  get plotW() { return this.W - this.axisW; }
  get rightPad() {
    const v = (this.app.st && this.app.st.view) || {}, W = this.plotW || 800;
    // "Chart shift" off → the last candle sits against the price axis
    if (v.shift === false) return Math.max(8, this.spacing * 1.2);
    const base = Math.max(40, Math.min(W * 0.6, W * (+v.shiftPct || 12) / 100));
    // leave room after the last candle for the prediction (20 bars ahead)
    return this.predOn() ? Math.max(base, Math.min(W * 0.32, this.spacing * 22 + 20)) : base;
  }
  predOn() { const a = this.app; return !!(a.st && a.st.ind.pred && a.st.ind.pred.on && a.sig && a.sig.forecast); }
  // offset > 0 = scrolled back into history (bars move right when you drag right)
  xOf(i) { return this.plotW - this.rightPad - (this.lastIdx - i - this.offset) * this.spacing; }
  idxAt(x) { return this.lastIdx - this.offset - (this.plotW - this.rightPad - x) / this.spacing; }
  py(p) { return this.main.y + 10 + (this.pMax - p) / (this.pMax - this.pMin) * (this.main.h - 20); }
  pAt(y) { return this.pMax - (y - this.main.y - 10) / (this.main.h - 20) * (this.pMax - this.pMin); }

  resize() {
    const r = this.cv.parentElement.getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.W = Math.max(200, r.width); this.H = Math.max(200, r.height);
    this.cv.width = Math.round(this.W * this.dpr); this.cv.height = Math.round(this.H * this.dpr);
    this.cv.style.width = this.W + 'px'; this.cv.style.height = this.H + 'px';
    this.axisW = this.W < 600 ? 60 : 74;
    this.app.dirty = true;
  }

  resetView(spacing) {
    this.offset = 0; this.yZoom = 1; this.yShift = 0; this.manualY = false;
    if (spacing) this.spacing = spacing;
    this.app.dirty = true;
  }

  /* ---------------- interaction ---------------- */
  bindEvents() {
    const cv = this.cv;
    const pos = e => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    const dist = () => { const p = [...this.pointers.values()]; return Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) || 1; };
    cv.addEventListener('pointerdown', e => {
      cv.setPointerCapture(e.pointerId);
      const p = pos(e); this.mouse = p;
      const dr = this.app.draw;
      if (this.pointers.size === 0 && e.button === 0 && dr && dr.down(p)) { this.drawPtr = e.pointerId; this.app.dirty = true; return; }
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 1) {
        this.drag = { ...p, offset: this.offset, yShift: this.yShift, yZoom: this.yZoom, onAxis: p.x > this.plotW, inMain: p.y < this.main.y + this.main.h };
      } else if (this.pointers.size === 2) {
        const pts = [...this.pointers.values()];
        this.pinch = { d: dist(), spacing: this.spacing, mx: (pts[0].x + pts[1].x) / 2 }; this.drag = null;
      }
    });
    cv.addEventListener('pointermove', e => {
      const p = pos(e); this.mouse = p;
      const dr = this.app.draw;
      if (dr && (this.drawPtr === e.pointerId || (dr.temp && !this.pointers.size))) { dr.move(p); this.app.dirty = true; return; }
      if (dr && !this.pointers.size) cv.style.cursor = dr.cursorFor(p) || 'crosshair';
      if (this.pointers.has(e.pointerId)) this.pointers.set(e.pointerId, p);
      if (this.pinch && this.pointers.size === 2) {
        this.zoomTo(this.pinch.spacing * dist() / this.pinch.d, this.pinch.mx);
      } else if (this.drag) {
        const dx = p.x - this.drag.x, dy = p.y - this.drag.y;
        if (this.drag.onAxis) {
          this.manualY = true; this.yZoom = Math.min(20, Math.max(0.05, this.drag.yZoom * Math.exp(dy * 0.006)));
        } else {
          this.offset = this.drag.offset + dx / this.spacing; this.clampOffset(); this.touched = performance.now();
          if (this.manualY && this.drag.inMain) this.yShift = this.drag.yShift + dy * (this.pMax - this.pMin) / (this.main.h - 20);
        }
      }
      this.app.dirty = true;
    });
    const up = e => {
      if (this.drawPtr === e.pointerId) { this.drawPtr = null; if (this.app.draw) this.app.draw.up(pos(e)); this.app.dirty = true; return; }
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinch = null;
      if (this.pointers.size === 0) this.drag = null;
    };
    cv.addEventListener('pointerup', up);
    cv.addEventListener('pointercancel', up);
    cv.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { this.mouse = null; this.app.dirty = true; } });
    cv.addEventListener('wheel', e => {
      e.preventDefault();
      const p = pos(e);
      if (p.x > this.plotW) {
        this.manualY = true; this.yZoom = Math.min(20, Math.max(0.05, this.yZoom * Math.exp(e.deltaY * 0.0015)));
      } else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
        this.offset -= (e.deltaX || e.deltaY) / this.spacing; this.clampOffset(); this.touched = performance.now();
      } else {
        this.zoomTo(this.spacing * Math.exp(-e.deltaY * 0.0015), p.x);
      }
      this.app.dirty = true;
    }, { passive: false });
    cv.addEventListener('dblclick', e => { if (this.app.draw && this.app.draw.dblclick(pos(e))) return; this.resetView(); });
    window.addEventListener('keydown', e => {
      if (e.target.closest && e.target.closest('input,select,textarea')) return;
      if (e.key === 'ArrowLeft') { this.offset += 5; this.clampOffset(); this.touched = performance.now(); }
      else if (e.key === 'ArrowRight') { this.offset -= 5; this.clampOffset(); this.touched = performance.now(); }
      else if (e.key === '+' || e.key === '=') this.zoomTo(this.spacing * 1.2, this.plotW - this.rightPad);
      else if (e.key === '-') this.zoomTo(this.spacing / 1.2, this.plotW - this.rightPad);
      else if (e.key === 'Home') this.resetView();
      else return;
      this.app.dirty = true;
    });
  }
  zoomTo(sp, mx) {
    const idx = this.idxAt(mx);
    this.spacing = Math.min(260, Math.max(1.5, sp)); this.touched = performance.now();
    this.offset = (this.lastIdx - idx) - (this.plotW - this.rightPad - mx) / this.spacing;
    this.clampOffset(); this.app.dirty = true;
  }
  clampOffset() {
    const n = this.lastIdx + 1, visible = this.plotW / this.spacing;
    this.offset = Math.min(Math.max(this.offset, -visible * 0.7), Math.max(0, n - 5));
  }

  /* ---------------- layout & scales ---------------- */
  layout(subIds) {
    const avail = this.H - this.timeH;
    let sh = Math.max(60, Math.min(120, avail * 0.15));
    if (subIds.length && sh * subIds.length > avail * 0.5) sh = Math.max(36, avail * 0.5 / subIds.length);
    const mainH = avail - sh * subIds.length;
    this.main = { y: 0, h: mainH };
    this.subs = subIds.map((id, k) => ({ id, y: mainH + k * sh, h: sh }));
  }
  computeMainScale(bars, i0, i1) {
    let lo = Infinity, hi = -Infinity;
    for (let i = i0; i <= i1; i++) { const b = bars[i]; if (b.l < lo) lo = b.l; if (b.h > hi) hi = b.h; }
    if (!isFinite(lo)) { lo = 0; hi = 1; }
    // keep the predicted target / stop and the 68% range in view when looking at the latest bars
    if (this.predOn() && i1 >= this.lastIdx - 1) {
      const f = this.app.sig.forecast, r = hi - lo, add = v => { if (isFinite(v) && v > lo - r && v < hi + r) { lo = Math.min(lo, v); hi = Math.max(hi, v); } };
      if (f.trade) { add(f.trade.tp); add(f.trade.sl); }
      add(f.cone.up1[f.H]); add(f.cone.lo1[f.H]);
    }
    if (hi === lo) { hi += Math.abs(hi) * 0.001 || 1; lo -= Math.abs(lo) * 0.001 || 1; }
    const pad = (hi - lo) * 0.06; lo -= pad; hi += pad;
    const mid = (hi + lo) / 2, half = (hi - lo) / 2 * (this.manualY ? this.yZoom : 1);
    const sh = this.manualY ? this.yShift : 0;
    this.pMin = mid - half + sh; this.pMax = mid + half + sh;
  }
  tzShift(t) { return this.app.st.tz === 'utc' ? 0 : -new Date(t).getTimezoneOffset() * 60000; }
  dateParts(t) { const d = new Date(t + this.tzShift(t)); return { Y: d.getUTCFullYear(), M: d.getUTCMonth(), D: d.getUTCDate(), h: d.getUTCHours(), m: d.getUTCMinutes(), s: d.getUTCSeconds(), wd: d.getUTCDay() }; }
  fmtFull(t) { const p = this.dateParts(t); return `${DAYS[p.wd]} ${p.D} ${MONTHS[p.M]} '${String(p.Y).slice(2)}  ${pad2(p.h)}:${pad2(p.m)}`; }

  timeMarks(bars, i0, i1, ms) {
    const cands = [60e3, 3e5, 9e5, 18e5, 36e5, 72e5, 144e5, 216e5, 432e5, 864e5, 1728e5, 6048e5, 2592e6, 7776e6, 31536e6];
    const iv = cands.find(c => c >= ms && (c / ms) * this.spacing >= 90) || 31536e6;
    const keyOf = t => {
      const p = this.dateParts(t);
      if (iv >= 31536e6) return p.Y;
      if (iv >= 7776e6) return p.Y * 4 + Math.floor(p.M / 3);
      if (iv >= 2592e6) return p.Y * 12 + p.M;
      return Math.floor((t + this.tzShift(t)) / iv);
    };
    const marks = []; let prev = null, prevDay = null;
    for (let i = Math.max(0, i0 - 1); i <= i1; i++) {
      const t = bars[i].t, k = keyOf(t), p = this.dateParts(t), day = p.Y * 400 + p.M * 32 + p.D;
      if (prev !== null && k !== prev && i >= i0) {
        let text;
        if (iv >= 31536e6) text = String(p.Y);
        else if (iv >= 2592e6) text = p.M === 0 ? String(p.Y) : MONTHS[p.M];
        else if (iv >= 864e5 || day !== prevDay) text = (p.D === 1 && iv >= 864e5) ? MONTHS[p.M] : `${p.D} ${MONTHS[p.M]}`;
        else text = `${pad2(p.h)}:${pad2(p.m)}`;
        marks.push({ x: this.xOf(i), text, major: day !== prevDay });
      }
      prev = k; prevDay = day;
    }
    return marks;
  }
  indexOfTime(bars, t) {
    let lo = 0, hi = bars.length - 1;
    while (lo <= hi) { const m = (lo + hi) >> 1; if (bars[m].t === t) return m; if (bars[m].t < t) lo = m + 1; else hi = m - 1; }
    return -1;
  }

  /* ---------------- drawing helpers ---------------- */
  polyline(arr, color, width, i0, i1, dash) {
    const ctx = this.ctx; ctx.beginPath(); let pen = false;
    for (let i = i0; i <= Math.min(i1, arr.length - 1); i++) {
      const v = arr[i]; if (!isFinite(v)) { pen = false; continue; }
      const x = this.xOf(i), y = this.py(v);
      if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; }
    }
    ctx.strokeStyle = color; ctx.lineWidth = width || 1.3; ctx.setLineDash(dash || []); ctx.stroke(); ctx.setLineDash([]);
  }
  fillBetween(a, b, color, i0, i1) {
    const ctx = this.ctx; let start = -1;
    const flush = end => {
      if (start < 0 || end <= start) { start = -1; return; }
      ctx.beginPath();
      for (let i = start; i <= end; i++) ctx.lineTo(this.xOf(i), this.py(a[i]));
      for (let i = end; i >= start; i--) ctx.lineTo(this.xOf(i), this.py(b[i]));
      ctx.closePath(); ctx.fillStyle = color; ctx.fill(); start = -1;
    };
    const last = Math.min(i1, a.length - 1);
    for (let i = i0; i <= last; i++) {
      const ok = isFinite(a[i]) && isFinite(b[i]);
      if (ok && start < 0) start = i;
      if (!ok && start >= 0) flush(i - 1);
    }
    flush(last);
  }
  label(text, x, y, color, opts) {
    const ctx = this.ctx, o = opts || {};
    ctx.font = `${o.bold ? '600 ' : ''}${o.size || 10}px Inter, system-ui, sans-serif`;
    ctx.textAlign = o.align || 'left'; ctx.textBaseline = o.base || 'alphabetic';
    if (o.bg) {
      const w = ctx.measureText(text).width, h = (o.size || 10) + 4;
      let bx = x - 3; if (ctx.textAlign === 'center') bx = x - w / 2 - 3; else if (ctx.textAlign === 'right') bx = x - w - 3;
      const by = o.base === 'middle' ? y - h / 2 : y - h + 3;
      ctx.fillStyle = o.bg; ctx.fillRect(bx, by, w + 6, h);
    }
    ctx.fillStyle = color; ctx.fillText(text, x, y);
  }

  /* ---------------- main render ---------------- */
  render() {
    const ctx = this.ctx, s = this.series, C = this.app.colors, st = this.app.st, I = st.ind;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = C.bg; ctx.fillRect(0, 0, this.W, this.H);
    if (!s || !s.bars.length) {
      this.label(this.app.loadingText || 'Loading market data…', this.W / 2, this.H / 2, C.muted, { align: 'center', size: 13 });
      return;
    }
    const bars = s.bars;
    // Auto-scroll: a new tick / candle brings the chart back to the latest price
    // (waits 6 s after you last dragged, so you can still look back in time)
    const lb = bars[bars.length - 1], tickKey = bars.length + '|' + lb.c + '|' + lb.v;
    const auto = !st.view || st.view.autoScroll !== false;
    const idle = !this.drag && !this.pinch && performance.now() - (this.touched || 0) > 6000;
    if (bars.length !== this.lastN) {
      if (this.lastN && this.offset > 0.5 && !(auto && idle)) this.offset += bars.length - this.lastN;
      this.lastN = bars.length;
    }
    if (auto && idle && tickKey !== this.lastTickKey && this.offset !== 0) this.offset = 0;
    this.lastTickKey = tickKey;
    this.lastIdx = bars.length - 1;
    this.layout(this.app.activeSubPanes());
    const i0 = Math.max(0, Math.floor(this.idxAt(0)) - 1);
    const i1 = Math.min(this.lastIdx, Math.ceil(this.idxAt(this.plotW)) + 1);
    this.i0 = i0; this.i1 = i1;
    if (i1 < i0) { this.offset = 0; this.app.dirty = true; return; }
    this.computeMainScale(bars, i0, i1);
    const calc = this.app.calc, smc = this.app.smc;
    const fpMode = st.mode === 'footprint';
    const futureEnd = Math.ceil(this.idxAt(this.plotW)) + 1;

    // time grid (all panes)
    const marks = this.timeMarks(bars, i0, i1, s.ms);
    ctx.lineWidth = 1;
    for (const m of marks) {
      ctx.strokeStyle = m.major ? C.gridStrong : C.grid;
      ctx.beginPath(); ctx.moveTo(Math.round(m.x) + 0.5, 0); ctx.lineTo(Math.round(m.x) + 0.5, this.H - this.timeH); ctx.stroke();
    }

    /* ---- main pane ---- */
    ctx.save(); ctx.beginPath(); ctx.rect(0, this.main.y, this.plotW, this.main.h); ctx.clip();
    const pStep = niceStep(this.pMax - this.pMin, this.main.h / 55);
    ctx.strokeStyle = C.grid;
    for (let p = Math.ceil(this.pMin / pStep) * pStep; p <= this.pMax; p += pStep) {
      const y = Math.round(this.py(p)) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.plotW, y); ctx.stroke();
    }

    if (smc && I.smcPD.on) this.drawPD(smc, C);
    if (smc && I.smcOB.on) this.drawOB(smc, C);
    if (smc && I.smcFVG.on) this.drawFVG(smc, C);
    if (I.profile.on) this.drawProfile(bars, i0, i1, C); else this.profileStats = null;

    // overlay fills
    if (calc) {
      if (I.ichimoku.on) this.drawCloud(calc.ichimoku, C, i0, futureEnd);
      if (I.bb.on) this.fillBetween(calc.bb.up, calc.bb.lo, hexA(C.ind.bb, 0.06), i0, i1);
      if (I.keltner.on) this.fillBetween(calc.keltner.up, calc.keltner.lo, hexA(C.ind.keltner, 0.05), i0, i1);
    }

    this.drawBars(bars, i0, i1, C, fpMode);

    if (calc) this.drawOverlayLines(calc, C, i0, i1, futureEnd);
    if (smc) this.drawStructure(smc, bars, C);
    if (I.bigtrades.on) this.drawBigTrades(bars, i0, i1, C);
    this.drawSignals(bars, i0, i1, C);
    if (calc && I.sniper && I.sniper.on) this.drawSniper(bars, calc, i0, i1, C);
    if (calc && I.ddiv && I.ddiv.on) this.drawDeltaDiv(bars, calc, i0, i1, C);
    if (I.news && I.news.on) this.drawNews(bars, C);
    if (this.app.x) this.app.x.drawChart(this, bars, C);
    if (this.predOn()) this.drawPrediction(bars, C);
    if (this.app.draw) this.app.draw.render(ctx, C);

    // last price line
    const last = bars[this.lastIdx];
    const lastCol = last.c >= last.o ? C.up : C.down;
    ctx.strokeStyle = lastCol; ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
    const ly = Math.round(this.py(last.c)) + 0.5;
    ctx.beginPath(); ctx.moveTo(0, ly); ctx.lineTo(this.plotW, ly); ctx.stroke(); ctx.setLineDash([]);
    ctx.restore();

    /* ---- sub panes ---- */
    if (calc) for (const p of this.subs) this.drawSub(p, this.subSpec(p.id, calc, bars, C), bars, C);
    else for (const p of this.subs) p.scale = null;

    /* ---- axes ---- */
    ctx.fillStyle = C.bg; ctx.fillRect(this.plotW, 0, this.axisW, this.H);
    ctx.strokeStyle = C.border; ctx.beginPath(); ctx.moveTo(this.plotW + 0.5, 0); ctx.lineTo(this.plotW + 0.5, this.H); ctx.stroke();
    const dec = this.app.priceDec;
    for (let p = Math.ceil(this.pMin / pStep) * pStep; p <= this.pMax; p += pStep) {
      const y = this.py(p); if (y < this.main.y + 6 || y > this.main.y + this.main.h - 6) continue;
      this.label(fmtNum(p, dec), this.plotW + 6, y, C.muted, { base: 'middle' });
    }
    for (const p of this.subs) this.drawSubAxis(p, C);
    // last price tag + bar countdown
    const remain = Math.max(0, last.t + s.ms - Date.now());
    if (ly > this.main.y && ly < this.main.y + this.main.h) {
      ctx.fillStyle = lastCol; ctx.fillRect(this.plotW + 1, ly - 9, this.axisW - 1, remain < s.ms ? 30 : 18);
      this.label(fmtNum(last.c, dec), this.plotW + 6, ly, '#fff', { base: 'middle', bold: true });
      if (remain < s.ms && s.ms <= 864e5) {
        const sec = Math.floor(remain / 1000), txt = sec >= 3600 ? `${Math.floor(sec / 3600)}:${pad2(Math.floor(sec / 60) % 60)}:${pad2(sec % 60)}` : `${pad2(Math.floor(sec / 60))}:${pad2(sec % 60)}`;
        this.label(txt, this.plotW + 6, ly + 13, 'rgba(255,255,255,.85)', { base: 'middle', size: 9 });
      }
    }
    // time axis
    const ty = this.H - this.timeH;
    ctx.fillStyle = C.bg; ctx.fillRect(0, ty, this.W, this.timeH);
    ctx.strokeStyle = C.border; ctx.beginPath(); ctx.moveTo(0, ty + 0.5); ctx.lineTo(this.W, ty + 0.5); ctx.stroke();
    for (const m of marks) if (m.x > 15 && m.x < this.plotW - 15) this.label(m.text, m.x, ty + 15, m.major ? C.text : C.muted, { align: 'center', bold: m.major });

    // separators between panes
    ctx.strokeStyle = C.border;
    for (const p of this.subs) { ctx.beginPath(); ctx.moveTo(0, p.y + 0.5); ctx.lineTo(this.W, p.y + 0.5); ctx.stroke(); }

    this.drawCrosshair(bars, C);
    this.drawHeader(bars, calc, C, fpMode);
    if (this.predOn()) this.drawSignalBox(C);
  }

  /* ---- prediction: expected-range cone + the active signal's target / stop projected forward ---- */
  drawPrediction(bars, C) {
    const ctx = this.ctx, f = this.app.sig.forecast, dec = this.app.priceDec, up = C.up, dn = C.down;
    const x0 = this.xOf(f.from), xs = h => this.xOf(f.from + h);
    ctx.save();
    // cone (90% outer, 68% inner)
    const band = (U, L, col) => {
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x0, this.py(U[0]));
      for (let h = 1; h <= f.H; h++) ctx.lineTo(xs(h), this.py(U[h]));
      for (let h = f.H; h >= 0; h--) ctx.lineTo(xs(h), this.py(L[h]));
      ctx.closePath(); ctx.fill();
    };
    band(f.cone.up2, f.cone.lo2, hexA(C.text, 0.045));
    band(f.cone.up1, f.cone.lo1, hexA(C.text, 0.07));
    ctx.strokeStyle = hexA(C.text, 0.25); ctx.setLineDash([3, 4]); ctx.lineWidth = 1;
    for (const arr of [f.cone.up1, f.cone.lo1]) { ctx.beginPath(); for (let h = 0; h <= f.H; h++) { const x = xs(h), y = this.py(arr[h]); if (h) ctx.lineTo(x, y); else ctx.moveTo(x, y); } ctx.stroke(); }
    ctx.setLineDash([]);
    const xe = xs(f.H);
    ctx.font = '9px Inter, system-ui, sans-serif'; ctx.fillStyle = hexA(C.text, 0.55); ctx.textAlign = 'right';
    ctx.fillText(`68% range ${fmtNum(f.cone.lo1[f.H], dec)} – ${fmtNum(f.cone.up1[f.H], dec)}`, xe - 2, this.py(f.cone.up2[f.H]) - 4);

    // active trade projection
    const t = f.trade;
    if (t) {
      const xa = this.xOf(t.i), ye = this.py(t.entry), yt = this.py(t.tp), ys = this.py(t.sl), w = xe - xa;
      ctx.fillStyle = hexA(up, 0.13); ctx.fillRect(xa, Math.min(ye, t.dir > 0 ? yt : ys), w, Math.abs((t.dir > 0 ? yt : ys) - ye));
      ctx.fillStyle = hexA(dn, 0.13); ctx.fillRect(xa, Math.min(ye, t.dir > 0 ? ys : yt), w, Math.abs((t.dir > 0 ? ys : yt) - ye));
      const hl = (y, col, dash) => { ctx.strokeStyle = col; ctx.setLineDash(dash || []); ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xe, y); ctx.stroke(); ctx.setLineDash([]); };
      hl(yt, up); hl(ys, dn); hl(ye, C.text, [4, 3]);
      // projected path: from now toward the target, ending where past winners typically got there
      const xNow = this.xOf(f.from), yNow = this.py(f.price), xT = Math.min(xe, this.xOf(Math.max(f.from + 2, t.i + f.barsToTP)));
      const col = t.dir > 0 ? up : dn;
      ctx.strokeStyle = col; ctx.lineWidth = 2; ctx.setLineDash([6, 4]);
      ctx.beginPath(); ctx.moveTo(xNow, yNow); ctx.quadraticCurveTo((xNow + xT) / 2, yNow, xT, yt); ctx.stroke(); ctx.setLineDash([]);
      const ang = Math.atan2(yt - yNow, (xT - (xNow + xT) / 2) || 1);
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(xT, yt);
      ctx.lineTo(xT - 10 * Math.cos(ang - 0.45), yt - 10 * Math.sin(ang - 0.45)); ctx.lineTo(xT - 10 * Math.cos(ang + 0.45), yt - 10 * Math.sin(ang + 0.45)); ctx.fill();
      // labels on the right edge of the projection
      const tag = (txt, y, bg) => {
        ctx.font = '600 10px Inter, system-ui, sans-serif'; const tw = ctx.measureText(txt).width + 10;
        const bx = Math.min(xe, this.plotW - 2) - tw;
        ctx.fillStyle = bg; ctx.fillRect(bx, y - 8, tw, 16); ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle'; ctx.fillText(txt, bx + 5, y + 0.5);
        ctx.textBaseline = 'alphabetic';
      };
      const diff = v => fmtNum(Math.abs(v - t.entry), dec);
      tag(`TP ${fmtNum(t.tp, dec)}  (${t.dir > 0 ? '+' : '−'}${diff(t.tp)})`, yt, hexA(up, 0.92));
      tag(`SL ${fmtNum(t.sl, dec)}  (${t.dir > 0 ? '−' : '+'}${diff(t.sl)})`, ys, hexA(dn, 0.92));
      tag(`${t.dir > 0 ? 'BUY' : 'SELL'} ${fmtNum(t.entry, dec)}`, ye, 'rgba(30,41,59,.92)');
    }
    ctx.restore();
  }
  drawSignalBox(C) {
    const ctx = this.ctx, g = this.app.sig, f = g.forecast, st = g.stats, dec = this.app.priceDec;
    const dir = g.dir, col = dir > 0 ? C.upText : dir < 0 ? C.downText : C.muted;
    const pct = isFinite(g.score) ? Math.round(Math.abs(g.score) * 100) : 0;
    const voted = g.votes.filter(v => v.v != null).length, agree = g.votes.filter(v => dir && v.v === dir).length;
    const lines = [];
    if (dir) {
      lines.push([`${dir > 0 ? '▲ BUY' : '▼ SELL'} signal`, col, 13]);
      lines.push([`Strength ${pct}% · ${agree} of ${voted} indicators agree`, C.text, 11]);
      if (f.trade) lines.push([`Target ${fmtNum(f.trade.tp, dec)} · Stop ${fmtNum(f.trade.sl, dec)} · R:R 1:${(this.app.st.sig.tp / this.app.st.sig.sl).toFixed(1)}`, C.text, 11]);
    } else {
      const lean = g.formingDir > 0 ? 'leaning BUY on this candle' : g.formingDir < 0 ? 'leaning SELL on this candle' : 'no clear direction';
      lines.push(['● WAIT', C.muted, 13]);
      lines.push([`${voted} indicators voting · ${lean}`, C.text, 11]);
    }
    if (st.closed) lines.push(isFinite(st.breakEven)
      ? [`History: ${st.winRate.toFixed(0)}% of ${st.closed} signals hit target (break-even ${st.breakEven.toFixed(0)}%)`, st.winRate >= st.breakEven ? C.upText : C.downText, 10]
      : [`History: ${st.closed} signals, ${st.winRate.toFixed(0)}% won, net ${st.netR >= 0 ? '+' : ''}${st.netR.toFixed(1)}R`, st.netR >= 0 ? C.upText : C.downText, 10]);
    lines.push([`Next ${f.H} bars, 68% range: ${fmtNum(f.cone.lo1[f.H], dec)} – ${fmtNum(f.cone.up1[f.H], dec)}`, C.muted, 10]);
    ctx.save(); ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    let w = 0; for (const [t, , s] of lines) { ctx.font = `${s >= 13 ? 700 : 500} ${s}px Inter, system-ui, sans-serif`; w = Math.max(w, ctx.measureText(t).width); }
    w += 20; const h = lines.reduce((s, l) => s + l[2] + 6, 0) + 10;
    const x = 10, y = this.main.y + 44; // top-left under the legend, clear of the projection on the right
    ctx.fillStyle = hexA(C.bg, 0.88); ctx.strokeStyle = hexA(col, 0.7); ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x, y, w, h, 8) : ctx.rect(x, y, w, h); ctx.fill(); ctx.stroke();
    ctx.fillStyle = col; ctx.fillRect(x, y + 6, 3, h - 12);
    let yy = y + 8;
    for (const [t, c, s] of lines) { yy += s + 6; ctx.font = `${s >= 13 ? 700 : 500} ${s}px Inter, system-ui, sans-serif`; ctx.fillStyle = c; ctx.fillText(t, x + 11, yy - 4); }
    ctx.restore();
  }

  /* ---------------- bars & footprint ---------------- */
  fpRowMult() {
    const s = this.series, pxPer = (this.main.h - 20) / (this.pMax - this.pMin);
    const need = Math.max(1, (15 / pxPer) / s.tick);
    const mag = Math.pow(10, Math.floor(Math.log10(need)));
    const m = [1, 2, 5, 10].find(x => x * mag >= need) * mag;
    return Math.max(1, Math.round(m));
  }
  drawBars(bars, i0, i1, C, fpMode) {
    const ctx = this.ctx, sp = this.spacing;
    const w = Math.max(1, Math.min(sp * 0.7, sp - 1));
    const rowMult = fpMode ? this.fpRowMult() : 1;
    this.rowMult = rowMult;
    for (let i = i0; i <= i1; i++) {
      const b = bars[i]; if (!isFinite(b.o)) continue;
      const x = Math.round(this.xOf(i));
      if (fpMode && b.fp && b.fp.size && sp >= 18) { this.drawFootprint(b, x, rowMult, C); continue; }
      const up = b.c >= b.o, col = up ? C.up : C.down;
      const yh = this.py(b.h), yl = this.py(b.l), yo = this.py(b.o), yc = this.py(b.c);
      ctx.fillStyle = col;
      ctx.fillRect(x - 0.5, Math.round(yh), 1, Math.max(1, Math.round(yl - yh)));
      if (w > 2) {
        const top = Math.round(Math.min(yo, yc)), h = Math.max(1, Math.round(Math.abs(yc - yo)));
        ctx.fillRect(Math.round(x - w / 2), top, Math.round(w), h);
      }
    }
  }
  drawFootprint(b, x, m, C) {
    const ctx = this.ctx, s = this.series, tick = s.tick, st = this.app.st;
    const rows = new Map();
    for (const [k, r] of b.fp) {
      const rk = Math.floor(k / m); let a = rows.get(rk);
      if (!a) { a = { bid: 0, ask: 0 }; rows.set(rk, a); }
      a.bid += r.bid; a.ask += r.ask;
    }
    let kmin = Infinity, kmax = -Infinity;
    for (const k of rows.keys()) { if (k < kmin) kmin = k; if (k > kmax) kmax = k; }
    if (kmax - kmin > 400) kmin = kmax - 400;
    const list = []; let maxV = 0, pocI = 0, pocV = -1;
    for (let k = kmin; k <= kmax; k++) {
      const r = rows.get(k) || { bid: 0, ask: 0 };
      list.push({ k, bid: r.bid, ask: r.ask });
      maxV = Math.max(maxV, r.bid, r.ask);
      if (r.bid + r.ask > pocV) { pocV = r.bid + r.ask; pocI = list.length - 1; }
    }
    const half = Math.floor(this.spacing * 0.44), xL = x - half;
    const ratio = st.imbRatio, eps = maxV * 0.03, showImb = st.ind.imbalance.on;
    const buyImb = [], sellImb = [];
    for (let i = 0; i < list.length; i++) {
      const r = list[i];
      buyImb[i] = showImb && i > 0 && r.ask > 0 && r.ask >= ratio * Math.max(list[i - 1].bid, eps);
      sellImb[i] = showImb && i < list.length - 1 && r.bid > 0 && r.bid >= ratio * Math.max(list[i + 1].ask, eps);
    }
    const yOfK = k => this.py(k * m * tick);
    const rowH = Math.abs(yOfK(kmin) - yOfK(kmin + 1));
    const showText = rowH >= 9 && half >= 20;
    const fs = Math.min(11, Math.floor(rowH - 2));
    ctx.font = `${fs}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
    ctx.textBaseline = 'middle';
    for (let i = 0; i < list.length; i++) {
      const r = list[i], yTop = Math.round(yOfK(r.k + 1)), yBot = Math.round(yOfK(r.k)), h = Math.max(1, yBot - yTop - 1);
      ctx.fillStyle = hexA(C.down, 0.07 + 0.55 * r.bid / (maxV || 1)); ctx.fillRect(xL, yTop, half, h);
      ctx.fillStyle = hexA(C.up, 0.07 + 0.55 * r.ask / (maxV || 1)); ctx.fillRect(x, yTop, half, h);
      if (showText) {
        const cy = yTop + h / 2 + 0.5;
        ctx.font = `${sellImb[i] ? '700 ' : ''}${fs}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
        ctx.textAlign = 'right'; ctx.fillStyle = sellImb[i] ? C.downText : C.text; ctx.fillText(fmtVol(r.bid), x - 3, cy);
        ctx.font = `${buyImb[i] ? '700 ' : ''}${fs}px "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace`;
        ctx.textAlign = 'left'; ctx.fillStyle = buyImb[i] ? C.upText : C.text; ctx.fillText(fmtVol(r.ask), x + 3, cy);
      } else if (showImb && (buyImb[i] || sellImb[i])) {
        ctx.fillStyle = buyImb[i] ? C.up : C.down;
        ctx.fillRect(buyImb[i] ? x + half - 3 : xL, yTop, 3, h);
      }
    }
    // POC of the bar
    const pr = list[pocI];
    if (pr) {
      ctx.strokeStyle = C.accent; ctx.lineWidth = 1.2;
      const yT = Math.round(yOfK(pr.k + 1)) + 0.5, yB = Math.round(yOfK(pr.k)) - 0.5;
      ctx.strokeRect(xL + 0.5, yT, half * 2 - 1, Math.max(1, yB - yT - 1));
    }
    // stacked imbalances (3+ in a row)
    const stack = (flags, xPos, col) => {
      let run = 0;
      for (let i = 0; i <= flags.length; i++) {
        if (i < flags.length && flags[i]) { run++; continue; }
        if (run >= 3) {
          const yT = yOfK(list[i - 1].k + 1), yB = yOfK(list[i - run].k);
          ctx.fillStyle = col; ctx.fillRect(xPos, yT, 3, yB - yT);
        }
        run = 0;
      }
    };
    if (showImb) { stack(buyImb, x + half + 2, C.up); stack(sellImb, xL - 5, C.down); }
    // open/close marker on the left edge
    const up = b.c >= b.o, col = up ? C.up : C.down;
    ctx.fillStyle = col;
    ctx.fillRect(xL - 2, Math.round(this.py(b.h)), 1, Math.max(1, Math.round(this.py(b.l) - this.py(b.h))));
    const yo = this.py(b.o), yc = this.py(b.c);
    ctx.fillRect(xL - 3, Math.round(Math.min(yo, yc)), 3, Math.max(1, Math.round(Math.abs(yc - yo))));
  }

  /* ---------------- volume profile ---------------- */
  drawProfile(bars, i0, i1, C) {
    const ctx = this.ctx, s = this.series;
    const nb = Math.max(24, Math.floor(this.main.h / 6)), lo = this.pMin, hi = this.pMax, bs = (hi - lo) / nb;
    const buy = new Float64Array(nb), sell = new Float64Array(nb);
    for (let i = i0; i <= i1; i++) {
      const b = bars[i]; if (!isFinite(b.o)) continue;
      if (b.fp && b.fp.size && (b.fpV || 0) >= 0.95 * b.v) {
        for (const [k, r] of b.fp) {
          const j = Math.floor((k * s.tick - lo) / bs);
          if (j >= 0 && j < nb) { buy[j] += r.ask; sell[j] += r.bid; }
        }
      } else {
        const j0 = Math.max(0, Math.floor((b.l - lo) / bs)), j1 = Math.min(nb - 1, Math.floor((b.h - lo) / bs));
        if (j1 < j0) continue;
        const cnt = j1 - j0 + 1, bv = (b.buy || b.v / 2) / cnt, sv = (b.sell || b.v / 2) / cnt;
        for (let j = j0; j <= j1; j++) { buy[j] += bv; sell[j] += sv; }
      }
    }
    let tot = 0, poc = 0, maxv = 0;
    for (let j = 0; j < nb; j++) { const v = buy[j] + sell[j]; tot += v; if (v > maxv) { maxv = v; poc = j; } }
    if (!tot) { this.profileStats = null; return; }
    let a = poc, z = poc, acc = buy[poc] + sell[poc];
    while (acc < tot * 0.7 && (a > 0 || z < nb - 1)) {
      const dn = a > 0 ? buy[a - 1] + sell[a - 1] : -1, upv = z < nb - 1 ? buy[z + 1] + sell[z + 1] : -1;
      if (upv >= dn) { z++; acc += upv; } else { a--; acc += dn; }
    }
    const maxW = this.plotW * 0.2, R = this.plotW;
    for (let j = 0; j < nb; j++) {
      const v = buy[j] + sell[j]; if (!v) continue;
      const y0 = this.py(lo + (j + 1) * bs), y1 = this.py(lo + j * bs), h = Math.max(1, y1 - y0 - 1);
      const inVA = j >= a && j <= z, wB = buy[j] / maxv * maxW, wS = sell[j] / maxv * maxW;
      ctx.fillStyle = hexA(C.down, inVA ? 0.42 : 0.2); ctx.fillRect(R - wB - wS, y0, wS, h);
      ctx.fillStyle = hexA(C.up, inVA ? 0.42 : 0.2); ctx.fillRect(R - wB, y0, wB, h);
    }
    const pocP = lo + (poc + 0.5) * bs, vah = lo + (z + 1) * bs, val = lo + a * bs;
    this.profileStats = { poc: pocP, vah, val };
    const hl = (p, col, txt, dash) => {
      const y = Math.round(this.py(p)) + 0.5;
      ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash(dash);
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(R, y); ctx.stroke(); ctx.setLineDash([]);
      this.label(txt, R - 4, y - 3, col, { align: 'right', size: 9, bold: true });
    };
    hl(vah, C.muted, 'VAH', [2, 4]); hl(val, C.muted, 'VAL', [2, 4]); hl(pocP, C.accent, 'POC', [6, 3]);
  }

  /* ---------------- overlays ---------------- */
  drawCloud(ich, C, i0, iEnd) {
    const ctx = this.ctx, A = ich.spanA, B = ich.spanB;
    const end = Math.min(iEnd, A.length - 1);
    for (let i = Math.max(1, i0); i <= end; i++) {
      if (![A[i], B[i], A[i - 1], B[i - 1]].every(isFinite)) continue;
      const x0 = this.xOf(i - 1), x1 = this.xOf(i);
      ctx.beginPath(); ctx.moveTo(x0, this.py(A[i - 1])); ctx.lineTo(x1, this.py(A[i])); ctx.lineTo(x1, this.py(B[i])); ctx.lineTo(x0, this.py(B[i - 1])); ctx.closePath();
      ctx.fillStyle = A[i] >= B[i] ? hexA(C.up, 0.12) : hexA(C.down, 0.12); ctx.fill();
    }
    this.polyline(A, hexA(C.up, 0.7), 1, i0, iEnd);
    this.polyline(B, hexA(C.down, 0.7), 1, i0, iEnd);
  }
  drawOverlayLines(calc, C, i0, i1, futureEnd) {
    const I = this.app.st.ind, ctx = this.ctx, K = C.ind;
    if (I.bb.on) { this.polyline(calc.bb.up, K.bb, 1, i0, i1); this.polyline(calc.bb.lo, K.bb, 1, i0, i1); this.polyline(calc.bb.mid, K.bb, 1, i0, i1, [4, 3]); }
    if (I.keltner.on) { this.polyline(calc.keltner.up, K.keltner, 1, i0, i1); this.polyline(calc.keltner.lo, K.keltner, 1, i0, i1); this.polyline(calc.keltner.mid, K.keltner, 1, i0, i1, [4, 3]); }
    if (I.donchian.on) { this.polyline(calc.donchian.up, K.donchian, 1, i0, i1); this.polyline(calc.donchian.lo, K.donchian, 1, i0, i1); this.polyline(calc.donchian.mid, K.donchian, 1, i0, i1, [2, 3]); }
    if (I.ichimoku.on) { this.polyline(calc.ichimoku.tenkan, K.tenkan, 1.2, i0, i1); this.polyline(calc.ichimoku.kijun, K.kijun, 1.2, i0, i1); }
    if (I.vwap.on) { this.polyline(calc.vwap.vwap, K.vwap, 1.6, i0, i1); this.polyline(calc.vwap.up, hexA(K.vwap, 0.45), 1, i0, i1, [3, 3]); this.polyline(calc.vwap.lo, hexA(K.vwap, 0.45), 1, i0, i1, [3, 3]); }
    for (const id of ['sma2', 'sma1', 'ema2', 'ema1']) if (I[id].on) this.polyline(calc[id], K[id], 1.5, i0, i1);
    if (I.supertrend.on) {
      const { line, dir } = calc.supertrend; ctx.lineWidth = 1.8;
      for (let i = Math.max(1, i0); i <= i1; i++) {
        if (!isFinite(line[i]) || !isFinite(line[i - 1]) || dir[i] !== dir[i - 1]) continue;
        ctx.strokeStyle = dir[i] === 1 ? C.up : C.down;
        ctx.beginPath(); ctx.moveTo(this.xOf(i - 1), this.py(line[i - 1])); ctx.lineTo(this.xOf(i), this.py(line[i])); ctx.stroke();
      }
    }
    if (I.dcf.on && calc.dcf) {
      const f = calc.dcf, col = K.dcf;
      this.polyline(f.up, col, 1.2, i0, i1); this.polyline(f.lo, col, 1.2, i0, i1); this.polyline(f.mid, hexA(col, 0.6), 1, i0, i1, [2, 3]);
      this.fillBetween(f.proj.up, f.proj.lo, hexA(col, 0.08), f.start, futureEnd);
      this.polyline(f.proj.up, col, 1.4, f.start, futureEnd, [6, 4]);
      this.polyline(f.proj.lo, col, 1.4, f.start, futureEnd, [6, 4]);
      this.polyline(f.proj.mid, hexA(col, 0.7), 1, f.start, futureEnd, [2, 4]);
      const e = Math.min(futureEnd, f.proj.mid.length - 1);
      if (isFinite(f.proj.up[e])) this.label('Forecast', this.xOf(e) - 4, this.py(f.proj.up[e]) - 5, col, { align: 'right', size: 9, bold: true });
    }
    if (I.ast.on && calc.ast) {
      const { line, dir } = calc.ast;
      ctx.lineWidth = 2.4;
      for (let i = Math.max(1, i0); i <= i1; i++) {
        if (!isFinite(line[i]) || !isFinite(line[i - 1])) continue;
        if (dir[i] !== dir[i - 1]) { // trend flip marker
          const y = this.py(line[i]), x = this.xOf(i), up = dir[i] === 1;
          ctx.fillStyle = up ? C.up : C.down; ctx.beginPath();
          if (up) { ctx.moveTo(x, y + 2); ctx.lineTo(x - 5, y + 10); ctx.lineTo(x + 5, y + 10); }
          else { ctx.moveTo(x, y - 2); ctx.lineTo(x - 5, y - 10); ctx.lineTo(x + 5, y - 10); }
          ctx.fill(); continue;
        }
        ctx.strokeStyle = hexA(dir[i] === 1 ? C.up : C.down, 0.85); ctx.setLineDash([]);
        ctx.beginPath(); ctx.moveTo(this.xOf(i - 1), this.py(line[i - 1])); ctx.lineTo(this.xOf(i), this.py(line[i])); ctx.stroke();
      }
    }
    if (I.fib.on && calc.fib) this.drawFib(calc.fib, C);
    if (I.psar.on) {
      const { sar, dir } = calc.psar, r = Math.max(1.2, Math.min(3, this.spacing * 0.18));
      for (let i = i0; i <= i1; i++) {
        if (!isFinite(sar[i])) continue;
        ctx.fillStyle = dir[i] === 1 ? C.up : C.down;
        ctx.beginPath(); ctx.arc(this.xOf(i), this.py(sar[i]), r, 0, 7); ctx.fill();
      }
    }
  }

  drawFib(f, C) {
    const ctx = this.ctx, x0 = Math.max(0, this.xOf(f.from)), R = this.plotW, dec = this.app.priceDec;
    const cols = { 0: '#94a3b8', 0.236: '#ef4444', 0.382: '#f59e0b', 0.5: '#22c55e', 0.618: '#14b8a6', 0.786: '#3b82f6', 1: '#94a3b8', 1.272: '#a855f7', 1.618: '#ec4899' };
    const p5 = f.levels.find(l => l.r === 0.5), p6 = f.levels.find(l => l.r === 0.618);
    if (p5 && p6) { // golden zone
      const ya = this.py(p5.price), yb = this.py(p6.price);
      ctx.fillStyle = hexA('#f5b83d', 0.08); ctx.fillRect(x0, Math.min(ya, yb), R - x0, Math.abs(yb - ya));
    }
    // swing being measured
    ctx.strokeStyle = hexA('#94a3b8', 0.6); ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
    const a = f.upMove ? [f.loIdx, f.low, f.hiIdx, f.high] : [f.hiIdx, f.high, f.loIdx, f.low];
    ctx.beginPath(); ctx.moveTo(this.xOf(a[0]), this.py(a[1])); ctx.lineTo(this.xOf(a[2]), this.py(a[3])); ctx.stroke(); ctx.setLineDash([]);
    for (const l of f.levels) {
      const y = Math.round(this.py(l.price)) + 0.5; if (y < this.main.y || y > this.main.y + this.main.h) continue;
      const col = cols[l.r] || C.muted;
      ctx.strokeStyle = hexA(col, l.r > 1 ? 0.55 : 0.85); ctx.lineWidth = l.r === 0.618 || l.r === 0.5 ? 1.4 : 1;
      ctx.setLineDash(l.r > 1 ? [5, 4] : []);
      ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(R, y); ctx.stroke(); ctx.setLineDash([]);
      this.label(`${l.r} (${fmtNum(l.price, dec)})`, x0 + 4, y - 3, col, { size: 9, bold: l.r === 0.618 });
    }
  }

  /* ---------------- SMC ---------------- */
  visibleSpan(xa, xb) { return xb >= 0 && xa <= this.plotW; }
  drawPD(smc, C) {
    const r = smc.range; if (!r) return;
    const ctx = this.ctx, x0 = Math.max(0, this.xOf(r.start)), R = this.plotW;
    const yH = this.py(r.hi), yE = this.py(r.eq), yL = this.py(r.lo);
    ctx.fillStyle = hexA(C.down, 0.06); ctx.fillRect(x0, yH, R - x0, yE - yH);
    ctx.fillStyle = hexA(C.up, 0.06); ctx.fillRect(x0, yE, R - x0, yL - yE);
    ctx.strokeStyle = C.muted; ctx.setLineDash([4, 4]); ctx.beginPath(); ctx.moveTo(x0, yE); ctx.lineTo(R, yE); ctx.stroke(); ctx.setLineDash([]);
    const lx = Math.max(x0 + 4, 6);
    this.label('Premium', lx, yH + 12, hexA(C.down, 0.9), { size: 9, bold: true });
    this.label('Equilibrium', lx, yE - 3, C.muted, { size: 9 });
    this.label('Discount', lx, yL - 4, hexA(C.up, 0.9), { size: 9, bold: true });
  }
  pickZones(list, isDone, i0) {
    const open = list.filter(z => !isDone(z));
    const recentOpen = [...open.filter(z => z.dir === 1).slice(-5), ...open.filter(z => z.dir === -1).slice(-5)];
    const done = list.filter(z => isDone(z) && z.end >= i0).slice(-8);
    return [...done, ...recentOpen];
  }
  drawZone(z, xa, xb, col, txt, C, faded) {
    const ctx = this.ctx, yT = this.py(z.top), yB = this.py(z.bot);
    if (!this.visibleSpan(xa, xb)) return;
    ctx.fillStyle = faded ? hexA(C.mutedHex, 0.1) : hexA(col, 0.16); ctx.fillRect(xa, yT, xb - xa, yB - yT);
    ctx.strokeStyle = faded ? hexA(C.mutedHex, 0.35) : hexA(col, 0.6); ctx.lineWidth = 1; ctx.strokeRect(xa + 0.5, yT + 0.5, xb - xa - 1, yB - yT - 1);
    if (yB - yT > 9 && xb - xa > 30) this.label(txt, Math.max(xa, 0) + 4, (yT + yB) / 2, faded ? C.muted : col, { base: 'middle', size: 9, bold: true });
  }
  drawOB(smc, C) {
    for (const ob of this.pickZones(smc.obs, z => z.mitigated, this.i0)) {
      const xa = this.xOf(ob.i) - this.spacing / 2, xb = ob.end != null ? this.xOf(ob.end) : this.plotW;
      this.drawZone(ob, xa, xb, ob.dir === 1 ? C.up : C.down, ob.dir === 1 ? 'Bull OB' : 'Bear OB', C, ob.mitigated);
    }
  }
  drawFVG(smc, C) {
    for (const g of this.pickZones(smc.fvgs, z => z.filled, this.i0)) {
      const xa = this.xOf(g.i - 1), xb = g.end != null ? this.xOf(g.end) : this.plotW;
      this.drawZone(g, xa, xb, g.dir === 1 ? C.fvgUp : C.fvgDown, 'FVG', C, g.filled);
    }
  }
  drawStructure(smc, bars, C) {
    const ctx = this.ctx, I = this.app.st.ind, i0 = this.i0, i1 = this.i1;
    if (I.smcStructure.on) {
      for (const e of smc.structure) {
        if (e.i1 < i0 || e.i0 > i1) continue;
        const xa = this.xOf(e.i0), xb = this.xOf(e.i1), y = this.py(e.price), col = e.dir === 1 ? C.up : C.down;
        ctx.strokeStyle = col; ctx.lineWidth = 1; ctx.setLineDash(e.type === 'CHoCH' ? [5, 3] : []);
        ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke(); ctx.setLineDash([]);
        this.label(e.type, (xa + xb) / 2, e.dir === 1 ? y - 4 : y + 11, col, { align: 'center', size: 9, bold: true });
      }
    }
    if (I.smcSwings.on) {
      for (const sw of smc.swings) {
        if (sw.i < i0 || sw.i > i1) continue;
        const x = this.xOf(sw.i), hi = sw.type === 'H';
        this.label(sw.label, x, hi ? this.py(sw.price) - 6 : this.py(sw.price) + 14, hi ? hexA(C.down, 0.9) : hexA(C.up, 0.9), { align: 'center', size: 9 });
      }
    }
    if (I.smcLiq.on) {
      for (const q of smc.eqs) {
        if (q.i1 < i0 || q.i0 > i1) continue;
        const xa = this.xOf(q.i0), xb = this.xOf(q.i1), y = this.py(q.price);
        ctx.strokeStyle = C.accent; ctx.setLineDash([1, 3]); ctx.beginPath(); ctx.moveTo(xa, y); ctx.lineTo(xb, y); ctx.stroke(); ctx.setLineDash([]);
        this.label(q.type, xb + 3, y + 3, C.accent, { size: 9, bold: true });
      }
      for (const w of smc.sweeps) {
        if (w.i < i0 || w.i > i1) continue;
        const x = this.xOf(w.i), y = this.py(w.price), col = w.dir === 1 ? C.up : C.down;
        ctx.strokeStyle = col; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x - 4, y - 4); ctx.lineTo(x + 4, y + 4); ctx.moveTo(x + 4, y - 4); ctx.lineTo(x - 4, y + 4); ctx.stroke();
        ctx.setLineDash([1, 2]); ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(this.xOf(w.from), y); ctx.lineTo(x, y); ctx.stroke(); ctx.setLineDash([]);
        this.label('Sweep', x, w.dir === 1 ? y + 15 : y - 8, col, { align: 'center', size: 9 });
      }
    }
  }

  drawSignals(bars, i0, i1, C) {
    const g = this.app.sig; if (!g || !this.app.st.sig.show || !g.events.length) return;
    const ctx = this.ctx, up = this.app.colors.up, dn = this.app.colors.down;
    ctx.save(); ctx.font = '700 10px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const e of g.events) {
      if (e.i < i0 || e.i > i1 || !bars[e.i]) continue;
      const x = this.xOf(e.i), buy = e.dir > 0, col = buy ? up : dn;
      // only the signal that is still active is drawn at full strength; finished / expired ones are faded
      ctx.globalAlpha = e === g.activeEvent ? 1 : 0.38;
      const y = buy ? this.py(bars[e.i].l) + 14 : this.py(bars[e.i].h) - 14, s = buy ? 1 : -1;
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - 7 * s); ctx.lineTo(x - 6, y + 2 * s); ctx.lineTo(x + 6, y + 2 * s); ctx.closePath(); ctx.fill();
      const ty = y + 12 * s, w = buy ? 28 : 30;
      ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - w / 2, ty - 7, w, 14, 3) : ctx.rect(x - w / 2, ty - 7, w, 14); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillText(buy ? 'BUY' : 'SELL', x, ty + 0.5);
      if (e.exitI != null && e.exitI <= i1) { // dotted line to where the stop / target was hit
        const ex = this.xOf(e.exitI), ey = this.py(e.exitPx != null ? e.exitPx : e.result === 'win' ? e.tp : e.sl);
        ctx.strokeStyle = hexA(e.result === 'win' ? up : dn, 0.55); ctx.setLineDash([2, 3]); ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(x, this.py(e.entry != null ? e.entry : e.price)); ctx.lineTo(ex, ey); ctx.stroke(); ctx.setLineDash([]);
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }
  /* 🎯 Sniper arrows + their stop / target ticks */
  drawSniper(bars, calc, i0, i1, C) {
    const sn = calc.sniper; if (!sn || !sn.marks.length) return;
    const ctx = this.ctx, w = Math.max(6, Math.min(this.spacing * 4, 40));
    ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    for (const m of sn.marks) {
      if (m.i < i0 || m.i > i1) continue;
      const x = this.xOf(m.i), buy = m.dir > 0, col = buy ? '#22d3ee' : '#f472b6';
      const y = buy ? this.py(bars[m.i].l) + 30 : this.py(bars[m.i].h) - 30;
      // crosshair "scope" mark
      ctx.strokeStyle = col; ctx.lineWidth = 1.6;
      ctx.beginPath(); ctx.arc(x, y, 6, 0, Math.PI * 2); ctx.moveTo(x - 9, y); ctx.lineTo(x + 9, y); ctx.moveTo(x, y - 9); ctx.lineTo(x, y + 9); ctx.stroke();
      ctx.font = '700 9px Inter, system-ui, sans-serif'; ctx.fillStyle = col;
      ctx.fillText(buy ? 'SNIPER BUY' : 'SNIPER SELL', x, y + (buy ? 16 : -16));
      if (this.spacing >= 4) { // stop / target ticks
        for (const [p, c] of [[m.sl, C.down], [m.tp, C.up]]) {
          const yy = Math.round(this.py(p)) + 0.5; ctx.strokeStyle = hexA(c, 0.8); ctx.setLineDash([3, 2]); ctx.lineWidth = 1;
          ctx.beginPath(); ctx.moveTo(x, yy); ctx.lineTo(x + w, yy); ctx.stroke(); ctx.setLineDash([]);
        }
      }
    }
    ctx.restore();
  }
  /* Δ divergence on price: line between the two swings + label, and absorption-bar dots */
  drawDeltaDiv(bars, calc, i0, i1, C) {
    const dv = calc.ddiv; if (!dv) return;
    const ctx = this.ctx; ctx.save();
    for (const s of dv.swings) {
      if (s.i2 < i0 || s.i1 > i1) continue;
      const col = s.dir > 0 ? '#2dd4bf' : '#fb923c', x1 = this.xOf(s.i1), x2 = this.xOf(s.i2);
      const off = s.dir > 0 ? 6 : -6, y1 = this.py(s.p1) + off, y2 = this.py(s.p2) + off;
      ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      for (const [x, y] of [[x1, y1], [x2, y2]]) { ctx.fillStyle = col; ctx.beginPath(); ctx.arc(x, y, 2.5, 0, Math.PI * 2); ctx.fill(); }
      this.label(s.dir > 0 ? 'Δ Bull div' : 'Δ Bear div', x2 + 4, y2 + (s.dir > 0 ? 12 : -4), col, { size: 9, bold: true, bg: hexA(C.bg, 0.75) });
    }
    if (this.spacing >= 3) for (const m of dv.bars) {
      if (m.i < i0 || m.i > i1) continue;
      const x = this.xOf(m.i), y = this.py(m.price) + (m.dir > 0 ? 9 : -9), col = m.dir > 0 ? '#2dd4bf' : '#fb923c';
      ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(x, y - 3.5); ctx.lineTo(x + 3.5, y); ctx.lineTo(x, y + 3.5); ctx.lineTo(x - 3.5, y); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }
  /* divergence lines inside the CVD pane, absorption marks inside the Delta pane */
  drawDivSub(pane, calc, y, C) {
    const dv = calc.ddiv; if (!dv || !this.app.st.ind.ddiv || !this.app.st.ind.ddiv.on) return;
    const ctx = this.ctx, i0 = this.i0, i1 = this.i1;
    if (pane === 'cvd') {
      for (const s of dv.swings) {
        if (s.i2 < i0 || s.i1 > i1) continue;
        const col = s.dir > 0 ? '#2dd4bf' : '#fb923c';
        ctx.strokeStyle = col; ctx.lineWidth = 1.6; ctx.beginPath(); ctx.moveTo(this.xOf(s.i1), y(s.c1)); ctx.lineTo(this.xOf(s.i2), y(s.c2)); ctx.stroke();
      }
    } else {
      for (const m of dv.bars) {
        if (m.i < i0 || m.i > i1) continue;
        const v = calc.delta[m.i], col = m.dir > 0 ? '#2dd4bf' : '#fb923c';
        ctx.strokeStyle = col; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.arc(this.xOf(m.i), y(v), 4, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }
  /* 📅 upcoming / recent economic news as vertical lines (time-aligned, also in the empty space on the right) */
  drawNews(bars, C) {
    const nw = this.app.news; if (!nw || !nw.events || !nw.events.length) return;
    const ctx = this.ctx, ms = this.series.ms, lastT = bars[this.lastIdx].t, now = Date.now();
    const idxOfT = t => {
      if (t >= lastT) return this.lastIdx + (t - lastT) / ms;
      let lo = 0, hi = this.lastIdx; if (t < bars[0].t) return -1;
      while (lo < hi) { const m = (lo + hi + 1) >> 1; if (bars[m].t <= t) lo = m; else hi = m - 1; }
      return lo + (t - bars[lo].t) / ms;
    };
    ctx.save(); ctx.font = '600 9px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
    let row = 0, lastX = -1e9;
    const list = nw.events.filter(e => e.relevant && (e.impact === 'High' || e.impact === 'Medium')).sort((a, z) => a.t - z.t);
    for (const e of list) {
      const idx = idxOfT(e.t); if (idx < 0) continue;
      const x = this.xOf(idx); if (x < 0 || x > this.plotW) continue;
      const col = e.impact === 'High' ? '#ef4444' : '#f59e0b', past = e.t < now;
      ctx.strokeStyle = hexA(col, past ? 0.3 : 0.7); ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(Math.round(x) + 0.5, this.main.y + 40); ctx.lineTo(Math.round(x) + 0.5, this.main.y + this.main.h); ctx.stroke(); ctx.setLineDash([]);
      row = x - lastX < 120 ? (row + 1) % 4 : 0; lastX = x;
      const txt = `${e.country} ${e.title.length > 22 ? e.title.slice(0, 21) + '…' : e.title}`;
      const tw = ctx.measureText(txt).width + 10, ty = this.main.y + this.main.h - 14 - row * 16;
      ctx.fillStyle = hexA(col, past ? 0.35 : 0.9); ctx.fillRect(x - 1, ty - 7, tw, 14);
      ctx.fillStyle = '#fff'; ctx.textAlign = 'left'; ctx.fillText(txt, x + 4, ty + 0.5);
    }
    ctx.restore();
  }
  drawBigTrades(bars, i0, i1, C) {
    const ctx = this.ctx, s = this.series, thr = s.bigThr; if (!isFinite(thr) || thr <= 0) return;
    let cacheT = null, cacheI = -1;
    for (const t of s.bigTrades) {
      if (t.bt !== cacheT) { cacheT = t.bt; cacheI = this.indexOfTime(bars, t.bt); }
      if (cacheI < i0 || cacheI > i1) continue;
      const x = this.xOf(cacheI) + (this.app.st.mode === 'footprint' && this.spacing > 40 ? (t.isBuy ? 1 : -1) * this.spacing * 0.22 : 0);
      const y = this.py(t.price), r = Math.min(26, 3 + 5 * Math.sqrt(t.qty / thr));
      const col = t.isBuy ? C.up : C.down;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fillStyle = hexA(col, this.app.st.mode === 'footprint' ? 0.1 : 0.28); ctx.fill(); ctx.strokeStyle = hexA(col, 0.9); ctx.lineWidth = 1; ctx.stroke();
    }
  }

  /* ---------------- sub panes ---------------- */
  subSpec(id, calc, bars, C) {
    const I = this.app.st.ind, K = C.ind;
    const upDown = (i, v) => v >= 0 ? hexA(C.up, 0.7) : hexA(C.down, 0.7);
    switch (id) {
      case 'volume': return { title: 'Volume', items: [
        { type: 'hist', data: bars.map(b => b.v), color: i => bars[i].c >= bars[i].o ? hexA(C.up, 0.55) : hexA(C.down, 0.55), name: 'Vol', fmt: fmtVol },
        { type: 'line', data: calc.volSma, color: K.vwap, name: 'MA20', fmt: fmtVol }], zeroBase: true };
      case 'delta': return { title: 'Delta (buy − sell)', items: [{ type: 'hist', data: calc.delta, color: upDown, name: 'Δ', fmt: fmtVol, text: true }], zeroLine: true, after: y => this.drawDivSub('delta', calc, y, C) };
      case 'cvd': return { title: 'CVD (cumulative delta)', items: [{ type: 'line', data: calc.cvd, color: K.cvd, name: 'CVD', fmt: fmtVol }], after: y => this.drawDivSub('cvd', calc, y, C) };
      case 'rsi': return { title: `RSI ${I.rsi.len}`, fixed: [0, 100], levels: [30, 50, 70], band: [30, 70], items: [{ type: 'line', data: calc.rsi, color: K.rsi, name: 'RSI', fmt: v => v.toFixed(1) }] };
      case 'macd': return { title: `MACD ${I.macd.fast} ${I.macd.slow} ${I.macd.sig}`, zeroLine: true, items: [
        { type: 'hist', data: calc.macd.hist, color: upDown, name: 'Hist', fmt: v => v.toFixed(this.app.priceDec + 1) },
        { type: 'line', data: calc.macd.macd, color: K.ema2, name: 'MACD', fmt: v => v.toFixed(this.app.priceDec + 1) },
        { type: 'line', data: calc.macd.signal, color: K.vwap, name: 'Signal', fmt: v => v.toFixed(this.app.priceDec + 1) }] };
      case 'stoch': return { title: `Stoch ${I.stoch.k} ${I.stoch.d} ${I.stoch.smooth}`, fixed: [0, 100], levels: [20, 80], band: [20, 80], items: [
        { type: 'line', data: calc.stoch.k, color: K.ema2, name: '%K', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.stoch.d, color: K.vwap, name: '%D', fmt: v => v.toFixed(1) }] };
      case 'atr': return { title: `ATR ${I.atr.len}`, items: [{ type: 'line', data: calc.atr, color: K.atr, name: 'ATR', fmt: v => v.toFixed(this.app.priceDec) }] };
      case 'adx': return { title: `ADX / DMI ${I.adx.len}`, levels: [25], items: [
        { type: 'line', data: calc.adx.adx, color: K.atr, name: 'ADX', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.adx.pdi, color: C.up, name: '+DI', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.adx.mdi, color: C.down, name: '−DI', fmt: v => v.toFixed(1) }] };
      case 'tdi': return { title: `TDI ${I.tdi.rsi} ${I.tdi.price} ${I.tdi.sig} ${I.tdi.band}`, fixed: [0, 100], levels: [32, 50, 68], items: [
        { type: 'line', data: calc.tdi.up, color: '#3b82f6', name: 'VB up', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.tdi.lo, color: '#3b82f6', name: 'VB low', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.tdi.base, color: '#f5b83d', name: 'Base', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.tdi.price, color: '#22c55e', name: 'Price', fmt: v => v.toFixed(1) },
        { type: 'line', data: calc.tdi.signal, color: '#ef4444', name: 'Signal', fmt: v => v.toFixed(1) }] };
      case 'cci': return { title: `CCI ${I.cci.len}`, levels: [-100, 0, 100], band: [-100, 100], items: [{ type: 'line', data: calc.cci, color: K.rsi, name: 'CCI', fmt: v => v.toFixed(0) }] };
      case 'obv': return { title: 'OBV', items: [{ type: 'line', data: calc.obv, color: K.cvd, name: 'OBV', fmt: fmtVol }] };
      case 'mfi': return { title: `MFI ${I.mfi.len}`, fixed: [0, 100], levels: [20, 80], band: [20, 80], items: [{ type: 'line', data: calc.mfi, color: K.ema1, name: 'MFI', fmt: v => v.toFixed(1) }] };
      case 'willr': return { title: `Williams %R ${I.willr.len}`, fixed: [-100, 0], levels: [-80, -20], band: [-80, -20], items: [{ type: 'line', data: calc.willr, color: K.sma1, name: '%R', fmt: v => v.toFixed(1) }] };
    }
    return { title: id, items: [] };
  }
  drawSub(p, spec, bars, C) {
    const ctx = this.ctx, i0 = this.i0, i1 = this.i1;
    let lo = Infinity, hi = -Infinity;
    if (spec.fixed) [lo, hi] = spec.fixed;
    else {
      for (const it of spec.items) for (let i = i0; i <= i1; i++) { const v = it.data[i]; if (isFinite(v)) { if (v < lo) lo = v; if (v > hi) hi = v; } }
      if (spec.items.some(it => it.type === 'hist') || spec.zeroLine) { lo = Math.min(lo, 0); hi = Math.max(hi, 0); }
      if (spec.zeroBase) lo = 0;
      if (spec.levels) for (const l of spec.levels) { lo = Math.min(lo, l); hi = Math.max(hi, l); }
      if (!isFinite(lo)) { lo = 0; hi = 1; }
      if (hi === lo) { hi += 1; lo -= 1; }
      const pad = (hi - lo) * 0.08; hi += pad; if (!spec.zeroBase) lo -= pad;
    }
    const top = p.y + 16, h = p.h - 20;
    const y = v => top + (hi - v) / (hi - lo) * h;
    p.scale = { lo, hi, y, inv: yy => hi - (yy - top) / h * (hi - lo), fmt: spec.items[0] ? spec.items[0].fmt : (v => v.toFixed(2)) };
    ctx.save(); ctx.beginPath(); ctx.rect(0, p.y, this.plotW, p.h); ctx.clip();
    if (spec.band) { ctx.fillStyle = hexA(C.accentHex, 0.05); ctx.fillRect(0, y(spec.band[1]), this.plotW, y(spec.band[0]) - y(spec.band[1])); }
    ctx.lineWidth = 1;
    for (const l of (spec.levels || [])) { ctx.strokeStyle = C.gridStrong; ctx.setLineDash([3, 3]); ctx.beginPath(); ctx.moveTo(0, Math.round(y(l)) + 0.5); ctx.lineTo(this.plotW, Math.round(y(l)) + 0.5); ctx.stroke(); }
    ctx.setLineDash([]);
    if (spec.zeroLine) { ctx.strokeStyle = C.gridStrong; ctx.beginPath(); ctx.moveTo(0, Math.round(y(0)) + 0.5); ctx.lineTo(this.plotW, Math.round(y(0)) + 0.5); ctx.stroke(); }
    const w = Math.max(1, Math.min(this.spacing * 0.7, this.spacing - 1));
    for (const it of spec.items) {
      if (it.type === 'hist') {
        const y0 = y(0);
        for (let i = i0; i <= i1; i++) {
          const v = it.data[i]; if (!isFinite(v)) continue;
          const x = this.xOf(i), yv = y(v);
          ctx.fillStyle = it.color(i, v); ctx.fillRect(Math.round(x - w / 2), Math.min(y0, yv), Math.max(1, Math.round(w)), Math.max(1, Math.abs(yv - y0)));
          if (it.text && this.spacing >= 44) this.label(fmtVol(v), x, v >= 0 ? yv - 2 : yv + 9, v >= 0 ? C.upText : C.downText, { align: 'center', size: 9 });
        }
      } else {
        ctx.beginPath(); let pen = false;
        for (let i = i0; i <= i1; i++) {
          const v = it.data[i]; if (!isFinite(v)) { pen = false; continue; }
          const x = this.xOf(i), yy = y(v);
          if (pen) ctx.lineTo(x, yy); else { ctx.moveTo(x, yy); pen = true; }
        }
        ctx.strokeStyle = it.color; ctx.lineWidth = 1.4; ctx.stroke();
      }
    }
    if (spec.after) spec.after(y);
    ctx.restore();
    // title + values at hovered bar
    const hi_ = this.hoverIdx != null ? this.hoverIdx : this.lastIdx;
    let x = 8; ctx.font = '600 10px Inter, system-ui, sans-serif'; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
    ctx.fillStyle = C.muted; ctx.fillText(spec.title, x, p.y + 12); x += ctx.measureText(spec.title).width + 10;
    ctx.font = '10px Inter, system-ui, sans-serif';
    for (const it of spec.items) {
      const v = it.data[hi_]; const txt = isFinite(v) ? it.fmt(v) : '—';
      const col = typeof it.color === 'function' ? (isFinite(v) ? it.color(hi_, v) : C.muted) : it.color;
      ctx.fillStyle = col; ctx.fillText(txt, x, p.y + 12); x += ctx.measureText(txt).width + 10;
    }
  }
  drawSubAxis(p, C) {
    if (!p.scale) return;
    const { lo, hi, y, fmt } = p.scale;
    const step = niceStep(hi - lo, Math.max(1, (p.h - 20) / 28));
    for (let v = Math.ceil(lo / step) * step; v <= hi; v += step) {
      const yy = y(v); if (yy < p.y + 10 || yy > p.y + p.h - 6) continue;
      this.label(fmt(v), this.plotW + 6, yy, C.muted, { base: 'middle', size: 9 });
    }
  }

  /* ---------------- crosshair & header ---------------- */
  drawCrosshair(bars, C) {
    this.hoverIdx = null;
    const m = this.mouse; if (!m || m.x > this.plotW || m.y > this.H - this.timeH || m.x < 0 || m.y < 0) return;
    const ctx = this.ctx, s = this.series;
    const idx = Math.round(this.idxAt(m.x)), x = Math.round(this.xOf(idx)) + 0.5;
    if (idx >= 0 && idx <= this.lastIdx) this.hoverIdx = idx;
    ctx.strokeStyle = C.cross; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.H - this.timeH); ctx.moveTo(0, Math.round(m.y) + 0.5); ctx.lineTo(this.plotW, Math.round(m.y) + 0.5); ctx.stroke();
    ctx.setLineDash([]);
    let valTxt;
    if (m.y < this.main.y + this.main.h) valTxt = fmtNum(this.pAt(m.y), this.app.priceDec);
    else { const p = this.subs.find(q => m.y >= q.y && m.y < q.y + q.h); if (p && p.scale) valTxt = p.scale.fmt(p.scale.inv(m.y)); }
    if (valTxt) {
      ctx.fillStyle = C.crossBg; ctx.fillRect(this.plotW + 1, m.y - 9, this.axisW - 1, 18);
      this.label(valTxt, this.plotW + 6, m.y, C.crossText, { base: 'middle' });
    }
    const t = bars[Math.min(this.lastIdx, Math.max(0, idx))].t + (idx - Math.min(this.lastIdx, Math.max(0, idx))) * s.ms;
    const txt = this.fmtFull(t);
    ctx.font = '10px Inter, system-ui, sans-serif'; const tw = ctx.measureText(txt).width + 12;
    const tx = Math.min(Math.max(x - tw / 2, 0), this.plotW - tw);
    ctx.fillStyle = C.crossBg; ctx.fillRect(tx, this.H - this.timeH + 1, tw, this.timeH - 2);
    this.label(txt, tx + tw / 2, this.H - this.timeH + 15, C.crossText, { align: 'center' });
  }
  drawHeader(bars, calc, C, fpMode) {
    const ctx = this.ctx, st = this.app.st, I = st.ind, dec = this.app.priceDec;
    const idx = this.hoverIdx != null ? this.hoverIdx : this.lastIdx, b = bars[idx];
    const prev = bars[idx - 1];
    let x = 10, y = 18;
    const put = (txt, col, bold) => { ctx.font = `${bold ? '600 ' : ''}11px Inter, system-ui, sans-serif`; ctx.fillStyle = col; ctx.fillText(txt, x, y); x += ctx.measureText(txt).width + 8; };
    ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
    put(this.app.symbolLabel(), C.text, true); put('·', C.muted); put(st.tf, C.text, true);
    const chg = prev ? (b.c - prev.c) / prev.c * 100 : 0, col = b.c >= b.o ? C.upText : C.downText;
    put('O', C.muted); put(fmtNum(b.o, dec), col);
    put('H', C.muted); put(fmtNum(b.h, dec), col);
    put('L', C.muted); put(fmtNum(b.l, dec), col);
    put('C', C.muted); put(fmtNum(b.c, dec), col);
    put((chg >= 0 ? '+' : '') + chg.toFixed(2) + '%', chg >= 0 ? C.upText : C.downText);
    put('Vol', C.muted); put(fmtVol(b.v), C.text);
    const d = (b.buy || 0) - (b.sell || 0);
    put('Δ', C.muted); put((d >= 0 ? '+' : '') + fmtVol(d), d >= 0 ? C.upText : C.downText);
    if (fpMode) { put('·', C.muted); put(`row ${fmtNum(this.rowMult * this.series.tick, Math.max(0, dec - 1))} · imbalance ${st.imbRatio}:1`, C.muted); }
    // legend
    if (!calc) return;
    const K = C.ind; y += 16; x = 10;
    const leg = (on, name, val, colr) => { if (!on) return; put(name, colr, true); put(isFinite(val) ? fmtNum(val, dec) : '—', colr); };
    leg(I.ema1.on, `EMA ${I.ema1.len}`, calc.ema1[idx], K.ema1);
    leg(I.ema2.on, `EMA ${I.ema2.len}`, calc.ema2[idx], K.ema2);
    leg(I.sma1.on, `SMA ${I.sma1.len}`, calc.sma1[idx], K.sma1);
    leg(I.sma2.on, `SMA ${I.sma2.len}`, calc.sma2[idx], K.sma2);
    leg(I.vwap.on, 'VWAP', calc.vwap.vwap[idx], K.vwap);
    leg(I.bb.on, `BB ${I.bb.len}`, calc.bb.mid[idx], K.bb);
    leg(I.keltner.on, `KC ${I.keltner.len}`, calc.keltner.mid[idx], K.keltner);
    leg(I.donchian.on, `DC ${I.donchian.len}`, calc.donchian.mid[idx], K.donchian);
    leg(I.supertrend.on, 'SuperTrend', calc.supertrend.line[idx], calc.supertrend.dir[idx] === 1 ? C.upText : C.downText);
    leg(I.psar.on, 'PSAR', calc.psar.sar[idx], K.psar);
    leg(I.ichimoku.on, 'Ichimoku', calc.ichimoku.kijun[idx], K.kijun);
    if (I.ast.on && calc.ast) {
      const cl = calc.ast.cluster[idx];
      leg(true, 'Adaptive ST' + (isFinite(cl) ? ` (${['high', 'mid', 'low'][cl]} vol)` : ''), calc.ast.line[idx], calc.ast.dir[idx] === 1 ? C.upText : C.downText);
    }
    leg(I.dcf.on, `DC Forecast ${I.dcf.len}`, calc.dcf && calc.dcf.mid[idx], K.dcf);
    if (I.fib.on && calc.fib) put(`Fib ${I.fib.lookback} bars`, '#f5b83d', true);
  }
}
