// Tool list shared by the MCP server and the engine.
const n = d => ({ type: 'integer', description: d });
const s = d => ({ type: 'string', description: d });
const risky = { type: 'boolean', description: 'Set true if this sends, buys, deletes, installs, changes an account, or is hard to undo. The user is then asked first.' };
const why = s('A few plain words shown to the user, like "Open the first result".');
const t = (name, description, properties = {}, required = []) =>
  ({ name, description, inputSchema: { type: 'object', properties, required, additionalProperties: false } });

module.exports = [
  t('look', 'Take a screenshot of the main screen. All x/y values in other tools are pixels in this image. Actions already return a fresh screenshot, so only call this to start or to check again.'),
  t('elements', 'List buttons, links, fields and other controls in the active window with exact x/y centres. Use it when a target is small or a click missed.'),
  t('click', 'Click at x,y.', { x: n('x'), y: n('y'), button: { type: 'string', enum: ['left', 'right', 'middle'] }, count: n('2 for double-click'), why, risky }, ['x', 'y', 'why']),
  t('type', 'Type text where the cursor is. Click the field first.', { text: s('Text to type'), enter: { type: 'boolean', description: 'Press Enter afterwards' }, why, risky }, ['text']),
  t('key', 'Press a key or combination, like "ctrl+l", "enter", "alt+tab".', { keys: s('Keys joined by +'), why, risky }, ['keys']),
  t('scroll', 'Scroll at x,y. Positive dy scrolls down, in wheel notches (5 is about half a page).', { x: n('x'), y: n('y'), dy: n('notches down'), dx: n('notches right') }, ['x', 'y']),
  t('drag', 'Drag from x,y to x2,y2.', { x: n('x'), y: n('y'), x2: n('x2'), y2: n('y2'), why, risky }, ['x', 'y', 'x2', 'y2', 'why']),
  t('open', 'Open a web address (https://...), an installed app by name, or one of: downloads, documents, desktop, pictures, music, videos. Much faster than clicking through menus.', { target: s('Address, app or folder') }, ['target']),
  t('windows', 'List open windows.'),
  t('focus', 'Bring an open window to the front.', { title: s('Part of its title or app name') }, ['title']),
  t('point', 'Show the user where something is without clicking it. Use for "where is" and "show me how" questions.', { x: n('x'), y: n('y'), label: s('Short label') }, ['x', 'y', 'label']),
  t('wait', 'Wait for something to load, then return a screenshot.', { ms: n('Up to 10000') }, ['ms']),
];
