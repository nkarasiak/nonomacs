// tabs: click, ← →, or the hotkeys in data-keys (not while typing in a field)
const tabs = [...document.querySelectorAll('[role=tab]')], dlg = document.getElementById('help'), dim = document.querySelector('.dim'), toast = document.querySelector('.toast');
function pick(i, focus) {
  tabs.forEach((t, j) => { t.classList.toggle('on', i === j); t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1; document.getElementById(t.getAttribute('aria-controls')).hidden = i !== j; });
  document.body.dataset.tab = tabs[i].id;
  if (focus) tabs[i].focus();
}
function closeHelp() { dlg.hidden = dim.hidden = true; toast.hidden = false; }
document.querySelectorAll('.close, .xc').forEach((b) => b.addEventListener('click', closeHelp));
tabs.forEach((t, i) => t.addEventListener('click', () => pick(i)));
addEventListener('keydown', (e) => {
  if (e.target.matches('input')) return;
  if (dlg.hidden) { if (e.key === '?') { dlg.hidden = dim.hidden = false; toast.hidden = true; } return; }
  if (e.key === 'Escape') return closeHelp();
  if (e.ctrlKey || e.altKey || e.metaKey) return;
  const cur = tabs.findIndex((t) => t.classList.contains('on')), hot = tabs.findIndex((t) => t.dataset.keys.split(' ').includes(e.key.toLowerCase()));
  if (hot >= 0) { e.preventDefault(); pick(hot, e.target.closest('[role=tablist]') != null); }
  else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { e.preventDefault(); pick((cur + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length, true); }
});
if (location.hash === '#keys') pick(1);
