// Decides which actions need the user's OK. Pure functions, no I/O.
// This runs in the app, not in the prompt, so the model can't talk its way past it.
const RISKY_NAME = /\b(send|submit|post|publish|share|reply|buy|pay|purchase|order|checkout|subscribe|donate|transfer|withdraw|delete|remove|erase|discard|uninstall|format|reset|empty recycle bin|sign out|log ?out|install|allow|accept|authorize|grant|confirm|overwrite|replace|shut ?down|restart|unfollow|block|move to (bin|trash))\b/i;
const CHAT = /\b(gmail|outlook|mail|whatsapp|messenger|discord|telegram|slack|teams|instagram|viber|messages|chatgpt|claude|gemini)\b/i;
const SHELL = /^(powershell|pwsh|cmd|windowsterminal|openconsole|conhost|wt|bash|mintty|regedit)$/i;

const parts = keys => String(keys).toLowerCase().split('+').map(s => s.trim());

function submits(tool, a) {
  if (tool === 'type') return /[\r\n]/.test(a.text) || !!a.enter;
  if (tool === 'key') return parts(a.keys).some(k => k === 'enter' || k === 'return');
  return false;
}

/** Returns { refuse }, { ask } or {}. ctx = { active, target, focused } */
function check(tool, a, ctx, mode = 'risky') {
  const active = ctx.active || {};
  const where = active.title || active.process || 'the current window';
  const inShell = SHELL.test(active.process || '') || (/^explorer$/i.test(active.process || '') && /^run$/i.test(active.title || ''));

  if (tool === 'type' && ctx.focused?.password)
    return { refuse: 'That is a password field. Ask the user to type it themselves.' };

  if (tool === 'type' && inShell) return { ask: `Type into ${where}: ${a.text}` };
  if (tool === 'key') {
    const k = parts(a.keys);
    if (k.includes('win') && k.includes('r')) return { ask: 'Open the Run box' };
    if (k.includes('delete') || k.includes('del')) return { ask: `Press ${a.keys} in ${where}` };
    if (k.includes('alt') && k.includes('f4')) return { ask: `Close ${where}` };
    if (k.includes('enter') && k.includes('ctrl')) return { ask: `Press ${a.keys} in ${where}. This often sends.` };
  }
  if (submits(tool, a)) {
    if (inShell) return { ask: `Run what's typed in ${where}` };
    if (CHAT.test(`${active.title || ''} ${active.process || ''}`))
      return { ask: tool === 'type' ? `Type and press Enter in ${where}: ${a.text}` : `Press Enter in ${where}. This may send a message.` };
  }
  if (tool === 'click') {
    const name = [ctx.target?.name, ctx.target?.parent].filter(Boolean).find(n => n.length < 120 && RISKY_NAME.test(n));
    if (name) return { ask: `Click "${name}" in ${where}` };
  }
  if (a.risky) return { ask: a.why || `${tool} in ${where}` };
  if (mode === 'all' && !['point', 'scroll'].includes(tool)) {
    const what = tool === 'type' ? `Type "${a.text}"` : tool === 'key' ? `Press ${a.keys}` : tool === 'open' ? `Open ${a.target}`
      : tool === 'click' ? `Click "${ctx.target?.name || 'here'}"` : tool;
    return { ask: `${what} in ${where}` };
  }
  return {};
}
module.exports = { check };
