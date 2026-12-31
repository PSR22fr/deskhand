// Runs tool calls one at a time: checks for Stop and takeover, asks when needed, acts, returns a screenshot.
const { check } = require('./policy');
const tools = require('./tools');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const ACTIONS = new Set(['click', 'type', 'key', 'scroll', 'drag', 'open', 'focus']);
const TAKEOVER_PX = 14, TAKEOVER_WINDOW = 15000, STOP_HOLD = 30000;

class Engine {
  /** host: { ask(text), status(text), mark(x,y,label), ownRects(), dodge(), yieldFocus(), open(target), mode(), beforeKey(keys), afterKey() } */
  constructor(worker, host) {
    this.w = worker; this.host = host; this.queue = Promise.resolve();
    this.scale = null; this.last = null; this.stoppedUntil = 0; this.epoch = 0;
  }
  stop() { this.epoch++; this.stoppedUntil = Date.now() + STOP_HOLD; this.last = null; }
  cancel() { this.epoch++; } // drop what's queued, but allow new requests straight away
  resume() { this.stoppedUntil = 0; this.last = null; }

  run(tool, args = {}) {
    const epoch = this.epoch;
    const p = this.queue.then(() => this.exec(tool, args, epoch));
    this.queue = p.catch(() => {});
    return p;
  }
  alive(epoch) {
    if (Date.now() < this.stoppedUntil)
      throw new Error('The user pressed Stop. Do not continue or retry. Wait for a new request.');
    if (epoch !== this.epoch) throw new Error('Cancelled. The user pressed Stop or asked for something else.');
  }

  async shot() {
    const s = await this.w.call('shot', { width: 1280 });
    this.scale = s.screenW / s.w; this.size = [s.w, s.h];
    return { type: 'image', data: s.data, mimeType: 'image/jpeg' };
  }
  px(x, y) {
    if (!this.scale) throw new Error('Call look first.');
    if (!(x >= 0 && y >= 0 && x < this.size[0] && y < this.size[1])) throw new Error(`x,y must be inside the ${this.size.join('x')} screenshot.`);
    return [Math.round(x * this.scale), Math.round(y * this.scale)];
  }
  async checkTakeover() {
    if (!this.last || Date.now() - this.last.t > TAKEOVER_WINDOW) return;
    const c = await this.w.call('cursor');
    if (Math.hypot(c.x - this.last.x, c.y - this.last.y) > TAKEOVER_PX) {
      this.last = null; this.host.status('You took the mouse, so I stopped.');
      throw new Error('The user moved the mouse, so this action did not run. Stop here, say what is left, and wait for them.');
    }
  }
  async remember() { const c = await this.w.call('cursor'); this.last = { x: c.x, y: c.y, t: Date.now() }; }

  async exec(tool, a, epoch) {
    this.alive(epoch);
    const text = t => ({ type: 'text', text: t });
    if (tool === 'look') { this.host.status('Looking at the screen'); return [text(await this.where()), await this.shot()]; }
    if (tool === 'wait') { await sleep(Math.min(10000, Math.max(0, a.ms || 0))); this.alive(epoch); return [await this.shot()]; }
    if (tool === 'windows') {
      const { windows } = await this.w.call('windows');
      return [text(windows.map(w => `${w.title} (${w.process}${w.minimized ? ', minimized' : ''})`).join('\n') || 'No open windows')];
    }
    if (tool === 'elements') {
      if (!this.scale) await this.shot();
      const r = await this.w.call('elements');
      if (!r.elements) return [text('This app does not expose its controls. Use the screenshot.')];
      return [text(r.elements.map(e => `${e.kind} "${e.name}" ${Math.round(e.x / this.scale)},${Math.round(e.y / this.scale)}${e.enabled ? '' : ' (disabled)'}`).join('\n') || 'No controls found')];
    }
    if (tool === 'point') {
      const [x, y] = this.px(a.x, a.y);
      this.host.mark(x, y, a.label, true); this.host.status(a.label);
      return [text('Shown to the user.')];
    }
    if (!ACTIONS.has(tool)) throw new Error('Unknown tool ' + tool);

    const missing = tools.find(t => t.name === tool).inputSchema.required.filter(k => a[k] === undefined && k !== 'why');
    if (missing.length) throw new Error(`Nothing was done. Missing: ${missing.join(', ')}.`);
    await this.checkTakeover();
    await this.host.yieldFocus();
    const pt = 'x' in a ? this.px(a.x, a.y) : null;
    const end = 'x2' in a ? this.px(a.x2, a.y2) : null;
    const covered = () => [pt, end].some(p => p && this.host.ownRects().some(r => p[0] >= r.x && p[0] <= r.x + r.w && p[1] >= r.y && p[1] <= r.y + r.h));
    if (covered()) { await this.host.dodge(); if (covered())
      throw new Error("That spot is under Deskhand's own bar. Ask the user to move the bar."); }

    const inspect = async () => ({
      active: await this.w.call('active'),
      target: tool === 'click' ? await this.w.call('at', { x: pt[0], y: pt[1] }) : null,
      focused: tool === 'type' ? await this.w.call('focused') : null,
    });
    const ctx = await inspect();
    const verdict = check(tool, a, ctx, this.host.mode());
    if (verdict.refuse) throw new Error(verdict.refuse);
    if (verdict.ask) {
      const ok = await this.host.ask(verdict.ask);
      this.alive(epoch);
      if (!ok) throw new Error('The user said no to this action. Do not try it another way.');
      this.last = null; // they just used the mouse to answer
      await this.host.yieldFocus();
      // Answering can leave another window in front, so go back to the one the question was about.
      if ((await this.w.call('active')).hwnd !== ctx.active.hwnd) await this.w.call('raise', { hwnd: ctx.active.hwnd });
      // The screen may have changed while the question was up. Only do what was approved.
      const now = await inspect();
      if (now.active.hwnd !== ctx.active.hwnd || now.active.pid !== ctx.active.pid || now.active.title !== ctx.active.title || now.target?.name !== ctx.target?.name)
        throw new Error('The screen changed while waiting for approval, so nothing was done. Look again.');
    }

    this.host.status(a.why || { type: 'Typing', key: `Pressing ${a.keys}`, scroll: 'Scrolling', open: `Opening ${a.target}`, focus: `Switching to ${a.title}` }[tool] || tool);
    if (pt) this.host.mark(pt[0], pt[1], a.why || '');
    let note = '';
    switch (tool) {
      case 'click': await this.w.call('click', { x: pt[0], y: pt[1], button: a.button || 'left', count: a.count || 1 }); break;
      case 'drag': await this.w.call('drag', { x: pt[0], y: pt[1], x2: end[0], y2: end[1] }); break;
      case 'scroll': await this.w.call('scroll', { x: pt[0], y: pt[1], dy: clamp(a.dy), dx: clamp(a.dx) }); break;
      case 'type': {
        // In pieces, so Stop works in the middle of a long text.
        for (const part of a.text.match(/[\s\S]{1,40}/g) || []) { this.alive(epoch); await this.w.call('type', { text: part }); }
        if (a.enter) { this.alive(epoch); await this.key('enter'); }
        break;
      }
      case 'key': await this.key(a.keys); break;
      case 'focus': await this.w.call('focus', { title: a.title }); break;
      case 'open': note = await this.host.open(a.target); await sleep(1200); break;
    }
    await this.remember();
    await sleep(450);
    this.alive(epoch);
    return [text([note, await this.where()].filter(Boolean).join('\n')), await this.shot()];
  }
  async key(keys) {
    this.host.beforeKey(keys);
    try { await this.w.call('key', { keys }); await sleep(60); } finally { this.host.afterKey(); }
  }
  async where() { const w = await this.w.call('active'); return `Active window: ${w.title || '(none)'} (${w.process})`; }
}
const clamp = v => Math.max(-30, Math.min(30, Math.round(v || 0)));
module.exports = { Engine };
