// tabs: click, or ← → (not while typing in a field); #keys opens the second tab
const tabs = [...document.querySelectorAll('[role=tab]')];
function pick(i, focus) {
  tabs.forEach((t, j) => { t.classList.toggle('on', i === j); t.setAttribute('aria-selected', i === j); t.tabIndex = i === j ? 0 : -1; document.getElementById(t.getAttribute('aria-controls')).hidden = i !== j; });
  if (focus) tabs[i].focus();
}
tabs.forEach((t, i) => t.addEventListener('click', () => pick(i)));
addEventListener('keydown', (e) => {
  if (e.target.matches('input') || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  e.preventDefault(); pick((tabs.findIndex((t) => t.classList.contains('on')) + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length, true);
});
if (location.hash === '#keys') pick(1);
