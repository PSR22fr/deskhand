const test = require('node:test');
const assert = require('node:assert');
const { Engine } = require('../src/engine');

// A pretend PC: approving puts another window in front, as the real bar does.
function setup({ closed = false, renamed = false, answer = true } = {}) {
  const dialog = { hwnd: 7, pid: 1, title: 'Pick a folder', process: 'chrome' }, other = { hwnd: 9, pid: 1, title: 'Extensions', process: 'chrome' };
  let front = dialog, button = 'Select Folder'; const calls = [];
  const worker = { call: async (op, a) => {
    calls.push(op);
    if (op === 'active') return front;
    if (op === 'raise') { if (!closed && a.hwnd === 7) front = dialog; return front; }
    if (op === 'at') return { name: button };
    if (op === 'cursor') return { x: 0, y: 0 };
    return {};
  } };
  const host = { ask: async () => { front = other; if (renamed) button = 'Delete'; return answer; }, status() {}, mark() {}, ownRects: () => [], dodge: async () => {}, yieldFocus: async () => {}, mode: () => 'risky' };
  const e = new Engine(worker, host); e.scale = 1; e.size = [100, 100]; e.shot = async () => ({}); e.checkTakeover = async () => {}; e.remember = async () => {};
  return { e, calls };
}
const click = e => e.run('click', { x: 5, y: 5, why: 'Install', risky: true });

test('an approved click goes back to its window and happens', async () => { const { e, calls } = setup(); await click(e); assert.ok(calls.indexOf('raise') < calls.indexOf('click') && calls.includes('raise')); });
test('no click if that window closed', async () => { const { e, calls } = setup({ closed: true }); await assert.rejects(click(e), /screen changed/); assert.ok(!calls.includes('click')); });
test('no click if the button changed', async () => { const { e, calls } = setup({ renamed: true }); await assert.rejects(click(e), /screen changed/); assert.ok(!calls.includes('click')); });
test('no click if the user says no', async () => { const { e, calls } = setup({ answer: false }); await assert.rejects(click(e), /said no/); assert.ok(!calls.includes('click')); });
