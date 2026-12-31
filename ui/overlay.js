const ring = document.getElementById('ring'), label = document.getElementById('label');
window.desk.on(m => {
  if (m.type !== 'mark') return;
  ring.style.left = m.x + 'px'; ring.style.top = m.y + 'px';
  label.textContent = m.label || '';
  const right = m.x + 340 < innerWidth;
  label.style.left = right ? m.x + 32 + 'px' : 'auto'; label.style.right = right ? 'auto' : innerWidth - m.x + 32 + 'px';
  label.style.top = Math.max(4, Math.min(innerHeight - 60, m.y - 16)) + 'px';
});
