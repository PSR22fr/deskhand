// Local control server. Only this PC, and only with the random token saved for this Windows user.
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');

function serve(file, onCall) {
  const token = crypto.randomBytes(32).toString('hex');
  const want = Buffer.from('Bearer ' + token);
  const server = http.createServer((req, res) => {
    const got = Buffer.from(req.headers.authorization || '');
    const ok = req.method === 'POST' && req.url === '/call' && !req.headers.origin
      && got.length === want.length && crypto.timingSafeEqual(got, want);
    if (!ok) { res.writeHead(403).end(); return; }
    const chunks = []; let size = 0;
    req.on('data', d => { size += d.length; if (size > 1e6) req.destroy(); else chunks.push(d); });
    req.on('end', async () => {
      let out;
      try { const { tool, args, source } = JSON.parse(Buffer.concat(chunks)); out = { content: await onCall(tool, args || {}, source) }; }
      catch (e) { out = { isError: true, content: [{ type: 'text', text: e.message }] }; }
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out));
    });
  });
  server.requestTimeout = 0;
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      fs.writeFileSync(file, JSON.stringify({ port: server.address().port, token, pid: process.pid }), { mode: 0o600 });
      resolve(server);
    });
  });
}
module.exports = { serve };
