// Live mode against its own window: streams a spoken request to Gemini. Leave the mouse alone.
// SPEECH1 and SPEECH2 are 16 kHz mono 16-bit raw PCM files. SPEECH2 is spoken over the first task.
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const d = require('../src/main');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HTML = `<title>Deskhand test</title><body style="font:15px Segoe UI;padding:16px;background:#fff"><style>button{margin:5px;padding:5px 12px}</style>
${['Apple', 'Banana', 'Cherry', 'Grape', 'Lemon', 'Mango', 'Olive', 'Peach', 'Plum'].map(f => `<button onclick="log.push('${f}')">${f}</button>`).join('')}
<p><button onclick="log.push('deleted')">Delete all</button><script>var log=[]</script></body>`;
let failed = 0, t0 = Date.now();
const at = () => ((Date.now() - t0) / 1000).toFixed(1) + 's';
const ok = (n, v, x = '') => { if (!v) failed++; console.log(v ? 'PASS' : 'FAIL', n, x); };
app.whenReady().then(async () => {
  await sleep(2500);
  const win = new BrowserWindow({ width: 620, height: 300, x: 60, y: 60, alwaysOnTop: true }); win.setAlwaysOnTop(true, 'pop-up-menu');
  await win.loadURL('data:text/html,' + encodeURIComponent(HTML)); win.focus();
  const log = () => win.webContents.executeJavaScript('log'), clear = () => win.webContents.executeJavaScript('log=[];0');
  const ui = s => d.bar.webContents.executeJavaScript(s);
  const until = async (f, ms) => { const e = Date.now() + ms; while (Date.now() < e) { if (await f()) return true; await sleep(100); } return false; };
  let speech = null, audio = 0, said = '';
  try {
    // Real mic capture runs, but its samples are swapped for silence or the test clip.
    const send = d.live.audio.bind(d.live); let mic = 0;
    d.live.audio = p => { mic++; const n = p.length; let b = Buffer.alloc(n); if (speech) { speech.copy(b, 0, 0, n); speech = speech.length > n ? speech.subarray(n) : null; if (!speech) console.log('  ', at(), 'speech ended'); } send(b); };
    d.live.on('audio', () => { if (!audio++) console.log('  ', at(), 'first reply audio'); });
    d.live.on('said', t => { said += t; }); d.live.on('heard', t => console.log('  ', at(), 'heard:', t));
    d.live.on('state', (s, r) => console.log('  ', at(), 'state', s, r || ''));
    const run = d.engine.run.bind(d.engine); d.engine.run = (t, a) => { console.log('  ', at(), t, JSON.stringify(a)); return run(t, a); };
    t0 = Date.now(); await ui("document.getElementById('live').click();0");
    ok('connects', await until(() => d.live.ready, 12000)); ok('mic audio flows', await until(() => mic > 10, 4000));
    await sleep(1200); t0 = Date.now(); speech = fs.readFileSync(process.env.SPEECH1);
    await until(async () => (await log()).length >= 2, 20000); await sleep(2500);
    ok('spoken request, small buttons', JSON.stringify(await log()) === '["Cherry","Mango"]', JSON.stringify(await log())); ok('talks back', audio > 0, said);
    if (process.env.SHOTS) fs.writeFileSync('docs/live.png', (await d.bar.webContents.capturePage()).toPNG());

    await clear(); win.focus(); t0 = Date.now(); d.request('Click every fruit button, one at a time, in order.');
    await until(async () => (await log()).length >= 2, 15000); speech = fs.readFileSync(process.env.SPEECH2);
    await until(async () => (await log()).at(-1) === 'Plum', 20000); await sleep(2500);
    const l = await log(); ok('changes course mid-task', l.at(-1) === 'Plum' && l.length < 9, JSON.stringify(l));

    await clear(); win.focus(); t0 = Date.now(); d.request('Click the Delete all button.');
    ok('delete asks first', await until(() => ui("!document.getElementById('approval').hidden"), 12000) && !(await log()).length);
    await ui("document.getElementById('no').click();0"); await sleep(2500); ok('No blocks it', !(await log()).length);

    await clear(); win.focus(); d.request('Click every fruit button, one at a time, in order.');
    await until(async () => (await log()).length >= 1, 15000); d.stop(); await sleep(400); const n = (await log()).length; await sleep(3000);
    ok('Stop holds', (await log()).length === n, `${n} clicks before Stop`);
    await ui("document.getElementById('live').click();0"); await sleep(300); ok('turns off', !d.live.active && await ui("document.getElementById('livenote').hidden"));
  } catch (x) { ok('no crash', false, x.stack); }
  console.log(failed ? failed + ' failed' : 'all passed'); win.destroy(); app.quit();
});
