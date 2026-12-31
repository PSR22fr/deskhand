const { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, screen, session, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');
const { Worker } = require('./worker');
const { Engine } = require('./engine');
const { Brain } = require('./brain');
const { Live } = require('./live');
const { serve } = require('./server');
const { open } = require('./opener');

app.setName('Deskhand');
app.setPath('userData', path.join(app.getPath('appData'), 'Deskhand'));
if (!app.requestSingleInstanceLock()) app.exit(0);

const DATA = app.getPath('userData');
const SETTINGS = path.join(DATA, 'settings.json');
const CONTROL = path.join(DATA, 'control.json');
const settings = { model: 'sonnet', ask: 'risky', speak: true, voice: '', external: true };
try { Object.assign(settings, JSON.parse(fs.readFileSync(SETTINGS, 'utf8'))); } catch {}

let bar, overlay, tray, engine, brain, live, approval, hotkey = '', markTimer, working = false, skyTimer, fadeTimer, parked;
const worker = new Worker();
const ui = (type, data = {}) => { if (bar && !bar.isDestroyed()) bar.webContents.send('event', { type, ...data }); };

function windows() {
  const wa = screen.getPrimaryDisplay().workArea, b = screen.getPrimaryDisplay().bounds;
  const web = { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true };
  bar = new BrowserWindow({ width: 540, height: 76, x: Math.round(wa.x + wa.width / 2 - 270), y: wa.y + wa.height - 92, frame: false, transparent: true,
    resizable: false, maximizable: false, alwaysOnTop: true, skipTaskbar: true, show: false, title: 'Deskhand', webPreferences: { ...web, backgroundThrottling: false } });
  overlay = new BrowserWindow({ ...b, frame: false, transparent: true, resizable: false, focusable: false, alwaysOnTop: true, skipTaskbar: true, show: false, hasShadow: false, webPreferences: web });
  overlay.setIgnoreMouseEvents(true);
  for (const w of [bar, overlay]) {
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setContentProtection(true); // keeps our own windows out of the screenshots Claude sees
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    w.webContents.on('will-navigate', e => e.preventDefault());
  }
  bar.loadFile(path.join(__dirname, '../ui/bar.html'));
  overlay.loadFile(path.join(__dirname, '../ui/overlay.html'));
  bar.on('close', e => { if (!app.quitting) { e.preventDefault(); hide(); } });
}

function show() { bar.show(); bar.focus(); ui('opened'); }
function hide() { stop(true); live.end(); ui('closed'); bar.hide(); overlay.hide(); }

// While Deskhand works: its own cursor, a glow around the screen, and a trail that follows the mouse.
function sky(on) {
  if (on === !!skyTimer) return;
  worker.call('skin', { on }).catch(() => {});
  clearTimeout(fadeTimer); clearInterval(skyTimer); skyTimer = null;
  overlay.webContents.send('event', { type: 'sky', on });
  if (!on) { fadeTimer = setTimeout(() => overlay.hide(), 450); return; }
  overlay.showInactive();
  let was = '';
  skyTimer = setInterval(() => {
    const p = screen.getCursorScreenPoint(), b = overlay.getBounds(), now = p.x + ',' + p.y;
    if (now !== was) { was = now; overlay.webContents.send('event', { type: 'cursor', x: p.x - b.x, y: p.y - b.y }); }
  }, 16);
}
function setWorking(on) {
  working = on; sky(on);
  if (!on && parked) { const b = bar.getBounds(); bar.setBounds({ ...b, x: parked.x, y: parked.bottom - b.height }); parked = null; }
  ui('working', { on });
  if (on) globalShortcut.register('Escape', () => stop()); else globalShortcut.unregister('Escape');
}
function stop(quiet) {
  const was = working || !!approval || live.active;
  if (was) engine.stop();
  if (live.active) live.hush();
  answer(false); brain.interrupt(); setWorking(false);
  if (was && !quiet) ui('status', { text: live.active ? 'Stopped. Still listening' : 'Stopped' });
}
function answer(ok) { const a = approval; approval = null; if (a) { ui('approval', { text: null }); a(ok); } }

const host = {
  mode: () => settings.ask,
  status: text => ui('status', { text }),
  ask: text => new Promise(resolve => { bar.showInactive(); approval = resolve; ui('approval', { text }); }),
  ownRects: () => {
    if (!bar.isVisible()) return [];
    const r = screen.dipToScreenRect(bar, bar.getBounds());
    return [{ x: r.x, y: r.y, w: r.width, h: r.height }];
  },
  // The bar covers the spot, so slide it to the other end of the screen until the work is done.
  dodge: async () => {
    const b = bar.getBounds(), wa = screen.getPrimaryDisplay().workArea, low = b.y + b.height / 2 > wa.y + wa.height / 2;
    if (!parked) parked = { x: b.x, bottom: b.y + b.height };
    bar.setBounds({ ...b, y: low ? wa.y + 16 : wa.y + wa.height - b.height - 16 });
    await new Promise(r => setTimeout(r, 80));
  },
  // If our bar has focus, typing would land in it. Hiding it hands focus back to the last app.
  yieldFocus: async () => { if (bar.isFocused()) { bar.hide(); bar.showInactive(); await new Promise(r => setTimeout(r, 120)); } },
  mark: (x, y, label, hold) => {
    const p = screen.screenToDipPoint({ x, y }), b = overlay.getBounds();
    clearTimeout(fadeTimer); overlay.showInactive(); overlay.webContents.send('event', { type: 'mark', x: p.x - b.x, y: p.y - b.y, label, hold });
    clearTimeout(markTimer); markTimer = setTimeout(() => { overlay.webContents.send('event', { type: 'unmark' }); if (!working) overlay.hide(); }, hold ? 7000 : 1800);
  },
  open,
  beforeKey: k => { if (/esc/i.test(k)) globalShortcut.unregister('Escape'); },
  afterKey: () => { if (working) globalShortcut.register('Escape', () => stop()); },
};

let extTimer;
async function onCall(tool, args, source) {
  if (source !== 'brain') {
    if (!settings.external) throw new Error('The user turned off outside control in Deskhand settings.');
    if (!bar.isVisible()) bar.showInactive();
    if (!working) { setWorking(true); ui('status', { text: 'Claude Code is using your PC' }); }
    clearTimeout(extTimer);
  }
  try { return await engine.run(tool, args); }
  finally { if (source !== 'brain') extTimer = setTimeout(() => { if (!brain.busy && !live.calls?.size) { setWorking(false); ui('status', { text: 'Claude Code is done' }); } }, 20000); }
}

function request(text) {
  text = String(text || '').trim().slice(0, 8000); if (!text) return;
  if (/^(stop|cancel|never ?mind)[.!]?$/i.test(text)) return stop();
  if (live.active) return live.text(text);
  if (brain.busy) { ui('status', { text: 'Still working. Say or press Stop first.' }); return; }
  clearTimeout(extTimer); engine.resume(); setWorking(true); ui('status', { text: 'Thinking' });
  try { brain.ask(text); } catch (e) { setWorking(false); ui('error', { text: e.message }); }
}

async function transcribe(bytes) {
  const key = process.env.GROQ_API_KEY;
  if (!key) throw new Error('Voice needs a free Groq key. Set GROQ_API_KEY and restart, or type instead.');
  const form = new FormData();
  form.append('file', new Blob([bytes], { type: 'audio/webm' }), 'speech.webm');
  form.append('model', 'whisper-large-v3-turbo'); form.append('response_format', 'verbose_json'); form.append('temperature', '0');
  const r = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', { method: 'POST', headers: { authorization: 'Bearer ' + key }, body: form, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(r.status === 429 ? 'Groq limit reached. Try again in a minute, or type.' : `Speech service error ${r.status}`);
  const j = await r.json();
  // Whisper invents words for silence; drop those.
  return (j.segments || []).filter(s => s.no_speech_prob < 0.6).map(s => s.text).join(' ').trim();
}

app.on('second-instance', show);
app.on('window-all-closed', () => {});
app.on('will-quit', () => { globalShortcut.unregisterAll(); live?.end(); worker.stop(); brain?.reset(); try { fs.unlinkSync(CONTROL); } catch {} });
app.on('before-quit', () => { app.quitting = true; });

app.whenReady().then(async () => {
  fs.mkdirSync(DATA, { recursive: true });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === 'media' && wc === bar.webContents));
  windows();
  engine = new Engine(worker, host);
  brain = new Brain({ control: CONTROL, model: () => settings.model, cwd: DATA });
  brain.on('text', text => ui('say', { text }));
  brain.on('done', text => { setWorking(false); ui('done', { text }); });
  brain.on('fail', text => { setWorking(false); ui('error', { text }); });

  // The mic and screen pause while a question is up, so only a click can answer it.
  live = new Live({ engine, key: () => process.env.GEMINI_API_KEY, paused: () => !!approval });
  live.on('state', (state, reason, fine) => { if (state === 'off' && !brain.busy) setWorking(false); ui('live', { state, reason, fine }); });
  live.on('working', on => { if (on !== working && !brain.busy) setWorking(on); });
  live.on('audio', pcm => ui('audio', { pcm }));
  live.on('interrupted', () => ui('hush'));
  live.on('said', text => ui('said', { text }));
  live.on('heard', text => ui('heard', { text }));
  live.on('turn', () => ui('turn'));
  ipcMain.on('live', (e, on) => { if (!on) return live.end(); stop(true); engine.resume(); try { live.start(); } catch (x) { ui('live', { state: 'off', reason: x.message }); } });
  ipcMain.on('pcm', (e, pcm) => { if (live.active) live.audio(pcm); });

  ipcMain.handle('init', () => ({ settings, hotkey, voice: !!process.env.GROQ_API_KEY }));
  ipcMain.handle('transcribe', (e, bytes) => transcribe(bytes));
  ipcMain.on('request', (e, t) => request(t));
  ipcMain.on('stop', () => stop());
  ipcMain.on('hide', hide);
  ipcMain.on('reset', () => { stop(true); brain.reset(); ui('status', { text: 'New conversation' }); });
  ipcMain.on('answer', (e, ok) => answer(ok === true));
  ipcMain.on('settings', (e, s) => {
    const model = settings.model;
    for (const k of Object.keys(settings)) if (typeof s?.[k] === typeof settings[k]) settings[k] = s[k];
    if (!['haiku', 'sonnet', 'opus'].includes(settings.model)) settings.model = 'sonnet';
    if (model !== settings.model && !brain.busy) brain.reset();
    fs.writeFileSync(SETTINGS, JSON.stringify(settings, null, 2));
  });
  ipcMain.on('height', (e, h) => {
    const b = bar.getBounds(), H = Math.max(60, Math.min(520, Math.round(h)));
    if (H !== b.height) bar.setBounds({ x: b.x, y: b.y + b.height - H, width: 540, height: H }); // grow upwards
  });

  for (const k of ['Control+Alt+Space', 'Control+Shift+Space']) if (globalShortcut.register(k, () => bar.isVisible() && bar.isFocused() ? hide() : show())) { hotkey = k.replace('Control', 'Ctrl'); break; }
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, '../ui/icon.png')));
  tray.setToolTip('Deskhand'); tray.on('click', show);
  tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Open Deskhand', click: show }, { label: 'Stop', click: () => stop() }, { type: 'separator' }, { label: 'Quit', click: () => app.quit() }]));

  await serve(CONTROL, onCall);
  worker.start().catch(e => ui('error', { text: e.message }));
  bar.webContents.once('did-finish-load', () => { if (!process.argv.includes('--hidden')) show(); });
}).catch(e => { console.error(e); app.exit(1); });

module.exports = { get bar() { return bar; }, get overlay() { return overlay; }, get engine() { return engine; }, get live() { return live; }, worker, request, answer, stop, transcribe };
