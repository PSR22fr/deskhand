const $ = id => document.getElementById(id);
let settings, live = false, working = false, speaking = false, said = '';

new ResizeObserver(() => desk.send('height', $('card').offsetHeight + 16)).observe($('card'));

function reply(text, error) { $('reply').hidden = !text; $('reply').textContent = text || ''; $('reply').classList.toggle('error', !!error); }
function hint(text) { $('text').placeholder = text; }
function idle() { hint(live || talking ? 'Listening' : 'What should I do?'); }

function speak(text) {
  speechSynthesis.cancel();
  if (!settings.speak || !text) return;
  const u = new SpeechSynthesisUtterance(text);
  u.voice = speechSynthesis.getVoices().find(v => v.name === settings.voice) || null;
  u.rate = 1.08; speaking = true;
  u.onend = u.onerror = () => { speaking = false; };
  speechSynthesis.speak(u);
}
function quiet() { speechSynthesis.cancel(); speaking = false; }

desk.on(m => {
  if (m.type === 'opened') $('text').focus();
  if (m.type === 'closed') { micOff(); liveOff(); quiet(); }
  if (m.type === 'working') { working = m.on; $('card').classList.toggle('working', m.on); $('stop').hidden = !m.on; if (m.on) { said = ''; reply(''); } else { quiet(); setTimeout(() => { if (!working) idle(); }, 2500); } }
  if (m.type === 'live') onLive(m);
  if (m.type === 'audio') play(m.pcm);
  if (m.type === 'hush') hushAudio();
  if (m.type === 'heard') { if (!hearing) { hearing = true; line = ''; } line += m.text; hint(line.trim()); }
  if (m.type === 'said') { if (hearing || turnOver) { hearing = turnOver = false; line = ''; } line += m.text; reply(line.trim()); }
  if (m.type === 'turn') turnOver = true;
  if (m.type === 'status') hint(m.text);
  if (m.type === 'say') { said = m.text; reply(m.text); }
  if (m.type === 'done') { const t = m.text || said || 'Done.'; reply(t); speak(t); }
  if (m.type === 'error') reply(m.text, true);
  if (m.type === 'approval') { $('approval').hidden = !m.text; $('question').textContent = m.text || ''; if (m.text && !talking) speak('Is this okay?'); }
});

function submit(text) { quiet(); desk.send('request', text); }
$('row').onsubmit = e => { e.preventDefault(); const t = $('text').value.trim(); if (t) { $('text').value = ''; submit(t); } };
$('yes').onclick = () => desk.send('answer', true);
$('no').onclick = () => desk.send('answer', false);
$('stop').onclick = () => { quiet(); desk.send('stop'); };
$('hide').onclick = () => desk.send('hide');
$('reset').onclick = () => { reply(''); desk.send('reset'); };
$('gear').onclick = () => { const h = $('settings').hidden = !$('settings').hidden; $('gear').setAttribute('aria-expanded', String(!h)); };
addEventListener('keydown', e => { if (e.key === 'Escape') { if (working || speaking) { quiet(); desk.send('stop'); } else desk.send('hide'); } });

// Microphone: record from the first loud moment until 0.8 s of quiet, then send that clip.
let stream, ctx, timer, rec;
async function micOn() {
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { reply('No microphone. Check Windows Settings, Privacy, Microphone.', true); return; }
  live = true; $('mic').setAttribute('aria-pressed', 'true'); idle();
  ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(an);
  const buf = new Float32Array(an.fftSize); let floor = 0.01, loud = 0, last = 0, began = 0;
  const begin = () => {
    const chunks = []; const r = rec = new MediaRecorder(stream, { mimeType: 'audio/webm;codecs=opus' });
    r.ondataavailable = e => chunks.push(e.data); r.keep = false; r.start(); began = Date.now();
    r.onstop = async () => {
      if (!r.keep) return;
      try {
        const text = await desk.transcribe(new Uint8Array(await new Blob(chunks).arrayBuffer()));
        if (!text || !live) return;
        if (!$('approval').hidden) { // a spoken yes or no can answer the question
          if (/^(yes|yeah|yep|allow|okay|ok|go ahead|do it)\b[.! ]*$/i.test(text)) desk.send('answer', true);
          else if (/^(no|nope|don'?t|stop|cancel)\b/i.test(text)) desk.send('answer', false);
          return;
        }
        if (working) { if (/^(stop|cancel|wait|never ?mind)\b/i.test(text)) desk.send('stop'); return; }
        $('text').value = ''; submit(text); hint(text);
      } catch (e) { reply(e.message.replace(/^Error invoking.*?Error: /, ''), true); }
    };
  };
  begin();
  timer = setInterval(() => {
    an.getFloatTimeDomainData(buf);
    const rms = Math.sqrt(buf.reduce((a, v) => a + v * v, 0) / buf.length), now = Date.now();
    const isLoud = rms > Math.max(0.012, floor * 3);
    if (!isLoud) floor = floor * 0.97 + rms * 0.03;
    $('mic').style.setProperty('--level', Math.min(1, rms * 12));
    if (speaking) { loud = 0; if (now - began > 400) { rec.stop(); begin(); } return; } // don't hear ourselves
    if (isLoud) { loud++; last = now; }
    if (loud >= 4 && (now - last > 800 || now - began > 45000)) { rec.keep = true; rec.stop(); loud = 0; begin(); }
    else if (loud < 4 && now - last > 700 && now - began > 3000) { loud = 0; rec.stop(); begin(); } // drop old silence
  }, 50);
}
function micOff() {
  if (!live) return; live = false; clearInterval(timer);
  if (rec?.state === 'recording') rec.stop();
  stream.getTracks().forEach(t => t.stop()); ctx.close();
  $('mic').setAttribute('aria-pressed', 'false'); $('mic').style.removeProperty('--level'); idle();
}
$('mic').onclick = () => live ? micOff() : micOn();

// Live mode: raw mic audio out, model audio in.
let talking = false, liveMic, inCtx, outCtx, playAt = 0, playing = new Set(), line = '', hearing = false, turnOver = true;
async function liveOn() {
  micOff(); quiet(); reply('');
  try { liveMic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch { reply('No microphone. Check Windows Settings, Privacy, Microphone.', true); return; }
  talking = true; $('live').setAttribute('aria-pressed', 'true'); $('mic').hidden = true; hint('Connecting');
  outCtx = new AudioContext({ sampleRate: 24000 }); inCtx = new AudioContext({ sampleRate: 16000 });
  const tap = inCtx.createScriptProcessor(1024, 1, 1), mute = inCtx.createGain(); mute.gain.value = 0;
  tap.onaudioprocess = e => desk.send('pcm', new Uint8Array(Int16Array.from(e.inputBuffer.getChannelData(0), v => Math.max(-1, Math.min(1, v)) * 32767).buffer));
  inCtx.createMediaStreamSource(liveMic).connect(tap); tap.connect(mute); mute.connect(inCtx.destination);
  desk.send('live', true);
}
function liveOff() {
  if (!talking) return; talking = false; desk.send('live', false);
  hushAudio(); liveMic.getTracks().forEach(t => t.stop()); inCtx.close(); outCtx.close();
  $('live').setAttribute('aria-pressed', 'false'); $('livenote').hidden = true; $('mic').hidden = false; idle();
}
function onLive(m) {
  if (m.state === 'live') { $('livenote').hidden = false; hint('Listening'); }
  if (m.state === 'connecting') hint('Connecting');
  if (m.state === 'off') { liveOff(); if (m.reason) reply(m.reason, !m.fine); }
}
function play(bytes) {
  if (!talking) return;
  const pcm = new Int16Array(bytes.slice().buffer), b = outCtx.createBuffer(1, pcm.length, 24000), d = b.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) d[i] = pcm[i] / 32768;
  const s = outCtx.createBufferSource(); s.buffer = b; s.connect(outCtx.destination);
  playAt = Math.max(playAt, outCtx.currentTime + 0.04); s.start(playAt); playAt += b.duration;
  playing.add(s); s.onended = () => playing.delete(s);
}
function hushAudio() { for (const s of playing) s.stop(); playing.clear(); playAt = 0; }
$('live').onclick = () => talking ? liveOff() : liveOn();

desk.init().then(i => {
  settings = i.settings;
  if (i.hotkey) $('hide').title = `${i.hotkey} brings me back`;
  if (!i.voice) $('mic').title = 'Needs GROQ_API_KEY';
  const save = () => desk.send('settings', settings);
  for (const k of ['model', 'ask']) { $(k).value = settings[k]; $(k).onchange = () => { settings[k] = $(k).value; save(); }; }
  for (const k of ['speak', 'external']) { $(k).checked = settings[k]; $(k).onchange = () => { settings[k] = $(k).checked; save(); }; }
  const voices = () => { $('voice').replaceChildren(new Option('Windows default', ''), ...speechSynthesis.getVoices().map(v => new Option(v.name, v.name))); $('voice').value = settings.voice; };
  voices(); speechSynthesis.onvoiceschanged = voices;
  $('voice').onchange = () => { settings.voice = $('voice').value; save(); speak('This is how I sound.'); };
});
