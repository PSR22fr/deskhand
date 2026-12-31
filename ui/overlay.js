const $ = id => document.getElementById(id), label = $('label'), halo = $('halo'), cv = $('trail'), g = cv.getContext('2d');
const LIFE = 420; let trail = [], drawing = false;

function draw() {
  const now = performance.now(), dpr = devicePixelRatio;
  if (cv.width !== Math.round(innerWidth * dpr)) { cv.width = Math.round(innerWidth * dpr); cv.height = Math.round(innerHeight * dpr); }
  g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, innerWidth, innerHeight);
  trail = trail.filter(p => now - p.t < LIFE); g.lineCap = 'round';
  for (let i = 1; i < trail.length; i++) {
    const a = trail[i - 1], b = trail[i], k = 1 - (now - b.t) / LIFE;
    g.strokeStyle = `rgba(217,119,87,${k * 0.75})`; g.lineWidth = 2 + 12 * k;
    g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
  }
  drawing = trail.length > 0; if (drawing) requestAnimationFrame(draw); // stops when the mouse is still
}
function clear() { label.textContent = ''; for (const r of document.querySelectorAll('.ripple')) r.remove(); }

window.desk.on(m => {
  if (m.type === 'sky') { document.body.classList.toggle('on', m.on); if (!m.on) { trail = []; clear(); } }
  if (m.type === 'cursor') {
    halo.style.transform = `translate(${m.x}px,${m.y}px)`;
    trail.push({ x: m.x, y: m.y, t: performance.now() }); if (!drawing) { drawing = true; requestAnimationFrame(draw); }
  }
  if (m.type === 'unmark') clear();
  if (m.type !== 'mark') return;
  clear();
  const r = document.createElement('div'); r.className = 'ripple' + (m.hold ? ' hold' : '');
  r.style.left = m.x + 'px'; r.style.top = m.y + 'px'; document.body.append(r);
  label.textContent = m.label || '';
  const right = m.x + 340 < innerWidth;
  label.style.left = right ? m.x + 40 + 'px' : 'auto'; label.style.right = right ? 'auto' : innerWidth - m.x + 40 + 'px';
  label.style.top = Math.max(4, Math.min(innerHeight - 60, m.y - 16)) + 'px';
});
