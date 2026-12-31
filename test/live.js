// Real mouse and keyboard test against its own window. Leave the mouse alone while it runs.
// Asks Claude one real request at the end (uses your Claude plan).
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const d = require('../src/main');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const HTML = `<title>Deskhand test</title><body style="font:20px Segoe UI;padding:20px;background:#fff">
<button id=a onclick="n.textContent=+n.textContent+1">Add one</button> <b id=n>0</b>
<p><input id=i placeholder="Your name"> <input id=p type=password placeholder=Password>
<p><button id=x onclick="s.textContent='deleted'">Delete everything</button> <b id=s>safe</b></body>`;
let failed = 0;
const ok = (name, v, extra = '') => { if (!v) failed++; console.log(v ? 'PASS' : 'FAIL', name, extra); };

app.whenReady().then(async () => {
  await sleep(2500);
  const win = new BrowserWindow({ width: 620, height: 330, x: 60, y: 60, alwaysOnTop: true });
  win.setAlwaysOnTop(true, 'pop-up-menu');
  await win.loadURL('data:text/html,' + encodeURIComponent(HTML)); win.focus(); await sleep(500);
  const js = s => win.webContents.executeJavaScript(s);
  const ui = s => d.bar.webContents.executeJavaScript(s);
  const { screen } = require('electron');
  const at = async id => {
    const r = await js(`(()=>{const r=${id}.getBoundingClientRect();return [r.x+r.width/2,r.y+r.height/2]})()`), c = win.getContentBounds();
    const p = screen.dipToScreenPoint({ x: c.x + r[0], y: c.y + r[1] }); return { x: Math.round(p.x / e.scale), y: Math.round(p.y / e.scale) };
  };
  const e = d.engine, err = p => p.then(() => '', x => x.message);
  const asked = []; const realAsk = e.host.ask; let reply = false;
  e.host.ask = async t => { asked.push(t); const p = realAsk(t); await sleep(500); if (process.env.SHOTS) fs.writeFileSync('docs/approval.png', (await d.bar.webContents.capturePage()).toPNG()); await ui(`document.getElementById('${reply ? 'yes' : 'no'}').click()`); return p; };
  try {
    const t0 = Date.now(); const l = await e.run('look'); ok('look', l[1].data.length > 10000, `${Date.now() - t0} ms`);
    await e.run('click', { ...await at('a'), why: 'Add one' }); ok('click', await js('n.textContent') === '1');
    await e.run('click', { ...await at('i'), why: 'Name box' }); await e.run('type', { text: 'Zoë नमस्ते' }); ok('type unicode', await js('i.value') === 'Zoë नमस्ते', await js('i.value'));
    ok('garbled click refused', /Missing: x/.test(await err(e.run('click', { y: 100, count: 230 }))));
    const els = (await e.run('elements'))[0].text; ok('elements', /Add one/.test(els));
    await e.run('click', { ...await at('p'), why: 'Password box' }); const pw = await err(e.run('type', { text: 'hunter2' })); ok('password refused', /password/.test(pw) && await js('p.value') === '', pw);
    win.focus(); const no = await err(e.run('click', { ...await at('x'), why: 'Clean up' })); ok('delete asks, No blocks it', asked.length === 1 && await js('s.textContent') === 'safe', asked[0] + ' / ' + no);
    reply = true; win.focus(); await err(e.run('click', { ...await at('x'), why: 'Clean up' })); ok('Allow runs it', await js('s.textContent') === 'deleted');
    await e.run('click', { ...await at('a'), why: 'Add one' }); await d.worker.call('move', { x: 900, y: 700 }); const tk = await err(e.run('click', { ...await at('a'), why: 'Add one' }));
    ok('takeover blocks', /moved the mouse/.test(tk) && await js('n.textContent') === '2');
    const slow = err(e.run('wait', { ms: 1500 })); await sleep(200); e.stop(); ok('stop', /pressed Stop/.test(await slow) && /pressed Stop/.test(await err(e.run('look')))); e.resume();

    await js("n.textContent='0';i.value=''"); win.focus(); reply = false;
    const t1 = Date.now(); let said;
    const done = new Promise(r => { const send = d.bar.webContents.send.bind(d.bar.webContents); d.bar.webContents.send = (c, m) => { send(c, m); if (m.type === 'status') console.log('  ', ((Date.now() - t1) / 1000).toFixed(1) + 's', m.text); if (m.type === 'done' || m.type === 'error') { said = m; r(); } }; });
    ok('bar script loaded', await ui('!!settings && document.getElementById("model").value !== ""'));
    await ui(`submit(${JSON.stringify('In the small Deskhand test window, click Add one three times and put Maya in the name box.')})`);
    await Promise.race([done, sleep(120000)]);
    ok('Claude does it', await js('n.textContent') === '3' && await js('i.value') === 'Maya', `${((Date.now() - t1) / 1000).toFixed(1)} s: ${said?.text}`);
    await sleep(700); if (process.env.SHOTS) fs.writeFileSync('docs/bar.png', (await d.bar.webContents.capturePage()).toPNG());
    if (process.env.SHOTS) { await d.bar.webContents.executeJavaScript("reply('');document.getElementById('gear').click();0"); await sleep(600); fs.writeFileSync('docs/settings.png', (await d.bar.webContents.capturePage()).toPNG()); }
    ok('MCP from outside', await new Promise(r => {
      const c = require('child_process').spawn('node', ['src/mcp.js']); let o = '';
      c.stdout.on('data', b => { o += b; if (o.includes('"id":3')) { c.kill(); r(/"look"/.test(o) && /Deskhand test/.test(o)); } });
      c.on('error', () => r(false)); setTimeout(() => r(false), 15000);
      for (const m of [{ id: 1, method: 'initialize', params: {} }, { id: 2, method: 'tools/list' }, { id: 3, method: 'tools/call', params: { name: 'windows', arguments: {} } }]) c.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
    }));
    const c = JSON.parse(fs.readFileSync(require('path').join(app.getPath('userData'), 'control.json')));
    ok('no token, no entry', (await fetch(`http://127.0.0.1:${c.port}/call`, { method: 'POST', body: '{}' })).status === 403);
    if (process.env.SPEECH) { const t = await d.transcribe(fs.readFileSync(process.env.SPEECH)); ok('speech to text', /open.*downloads/i.test(t), t); }
  } catch (x) { ok('no crash', false, x.stack); }
  console.log(failed ? failed + ' failed' : 'all passed'); win.destroy(); app.quit();
});
