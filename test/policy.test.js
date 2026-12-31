const test = require('node:test');
const assert = require('node:assert');
const { check } = require('../src/policy');
const page = { title: 'News - Chrome', process: 'chrome' };

test('ordinary clicks and typing run', () => {
  assert.deepEqual(check('click', {}, { active: page, target: { name: 'Next page' } }), {});
  assert.deepEqual(check('type', { text: 'cats', enter: true }, { active: page, focused: {} }), {});
});
test('risky buttons ask, including the button around a label', () => {
  for (const name of ['Send', 'Buy now', 'Delete file', 'Place order']) assert.ok(check('click', {}, { active: page, target: { name } }).ask, name);
  assert.ok(check('click', {}, { active: page, target: { name: '', parent: 'Pay' } }).ask);
  assert.deepEqual(check('click', {}, { active: page, target: { name: 'Sender details' } }), {});
});
test('password fields are refused', () => assert.ok(check('type', { text: 'x' }, { active: page, focused: { password: true } }).refuse));
test('terminals and the Run box always ask', () => {
  assert.ok(check('type', { text: 'dir' }, { active: { process: 'WindowsTerminal', title: 'x' } }).ask);
  assert.ok(check('type', { text: 'cmd' }, { active: { process: 'explorer', title: 'Run' } }).ask);
  assert.ok(check('key', { keys: 'Win+R' }, { active: page }).ask);
});
test('Enter in a chat asks', () => {
  const chat = { title: 'WhatsApp', process: 'chrome' };
  assert.ok(check('key', { keys: 'enter' }, { active: chat }).ask);
  assert.ok(check('type', { text: 'hi\n' }, { active: chat, focused: {} }).ask);
  assert.deepEqual(check('type', { text: 'hi' }, { active: chat, focused: {} }), {});
});
test('the model can raise risk, and "all" asks every time', () => {
  assert.ok(check('click', { risky: true, why: 'Go' }, { active: page, target: {} }).ask);
  assert.ok(check('click', {}, { active: page, target: { name: 'Next' } }, 'all').ask);
});
