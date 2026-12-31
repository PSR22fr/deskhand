// Talks to worker.ps1 over stdin/stdout.
const { spawn } = require('child_process');
const path = require('path');
const readline = require('readline');

class Worker {
  constructor() { this.pending = new Map(); this.next = 1; }

  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      const child = this.child = spawn('powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'worker.ps1')], { windowsHide: true });
      let err = '';
      child.stderr.on('data', d => { err = (err + d).slice(-2000); });
      child.stdin.on('error', () => {});
      readline.createInterface({ input: child.stdout }).on('line', line => {
        let m; try { m = JSON.parse(line); } catch { return; }
        if (m.ready) return resolve();
        const p = this.pending.get(m.id); if (!p) return;
        this.pending.delete(m.id);
        m.error ? p.reject(new Error(m.error)) : p.resolve(m);
      });
      child.on('error', reject);
      child.on('exit', () => {
        const e = new Error('The Windows helper stopped. ' + err.trim());
        reject(e);
        for (const p of this.pending.values()) p.reject(e);
        this.pending.clear();
        this.ready = null;
      });
    });
    return this.ready;
  }

  async call(op, args = {}) {
    await this.start();
    const id = this.next++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.child.stdin.write(JSON.stringify({ ...args, id, op }) + '\n');
    });
  }

  // Closing stdin lets the helper put the normal cursors back before it exits.
  stop() { this.child?.stdin.end(); }
}
module.exports = { Worker };
