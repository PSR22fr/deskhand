// Opens web addresses, known folders and Start menu apps. Never runs a command line.
const { execFile } = require('child_process');
const { app, shell } = require('electron');
const FOLDERS = ['downloads', 'documents', 'desktop', 'pictures', 'music', 'videos'];
let apps;

function startApps() {
  return apps ||= new Promise((resolve, reject) => execFile('powershell.exe',
    ['-NoProfile', '-Command', '[Console]::OutputEncoding=[Text.Encoding]::UTF8; Get-StartApps | ConvertTo-Json -Compress'],
    { windowsHide: true, maxBuffer: 4e6 }, (e, out) => { if (e) { apps = null; return reject(e); } resolve([].concat(JSON.parse(out))); }));
}

function pick(list, want) {
  const q = want.toLowerCase().trim();
  const score = a => {
    const n = a.Name.toLowerCase();
    if (/uninstall/.test(n)) return 0;
    return n === q ? 4 : n.startsWith(q) ? 3 : n.split(/\W+/).includes(q) ? 2 : n.includes(q) ? 1 : 0;
  };
  return list.map(a => [score(a), a]).filter(x => x[0]).sort((a, b) => b[0] - a[0] || a[1].Name.length - b[1].Name.length)[0]?.[1];
}

async function open(target) {
  const t = String(target).trim();
  if (/^https?:\/\//i.test(t)) { await shell.openExternal(new URL(t).href); return `Opened ${t}`; }
  if (FOLDERS.includes(t.toLowerCase())) { await shell.openPath(app.getPath(t.toLowerCase())); return `Opened ${t}`; }
  if (/^[\w-]+(\.[\w-]+)+(\/\S*)?$/.test(t) && !/\.(exe|bat|cmd|ps1|lnk|msi|vbs|js)$/i.test(t)) return open('https://' + t);
  const hit = pick(await startApps(), t);
  if (!hit) throw new Error(`No installed app called "${t}".`);
  execFile('explorer.exe', ['shell:AppsFolder\\' + hit.AppID], () => {});
  return `Opened ${hit.Name}`;
}
module.exports = { open, pick };
