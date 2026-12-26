// The right-click menu (D111): rows, submenus, mouse and keys. What the rows are is up to app.js.
// A row is {label, run, key?, on?} or {label, kids: rows} or '-' (a line).
let back = null, sub = null, timer = 0, before = null;

export function closeMenu() {
  if (!back) return;
  clearTimeout(timer); back.remove(); back = sub = null;
  if (before?.isConnected) before.focus({ preventScroll: true });
}
addEventListener('blur', closeMenu); addEventListener('resize', closeMenu);

export function openMenu(x, y, head, rows) {
  closeMenu();
  before = document.activeElement;
  back = document.createElement('div'); back.className = 'ctx-back'; // over the page: a click outside closes the menu, and only that
  back.onclick = (e) => { if (e.target === back) closeMenu(); };
  back.onpointerdown = (e) => { if (e.target === back && e.button === 2) closeMenu(); }; // the menu of what is under it opens instead
  back.oncontextmenu = (e) => { e.preventDefault(); e.stopPropagation(); };
  back.onkeydown = keys;
  document.body.append(back);
  const m = menu(rows);
  if (head) { const h = document.createElement('div'), s = document.createElement('small'); h.className = 'head'; h.append(head[0]); s.textContent = head[1]; if (head[1]) h.append(s); m.prepend(h); }
  place(m, x, y, x);
  m.focus();
}

function menu(rows) {
  const m = document.createElement('div'); m.className = 'ctx'; m.setAttribute('role', 'menu'); m.tabIndex = -1;
  m.append(...rows.map((r) => {
    if (r === '-') return document.createElement('hr');
    const b = document.createElement('button'), t = document.createElement('span'), k = document.createElement('kbd');
    b.setAttribute('role', r.on === undefined ? 'menuitem' : 'menuitemcheckbox'); if (r.on !== undefined) b.setAttribute('aria-checked', String(!!r.on));
    k.textContent = r.kids ? '▸' : r.key || '';
    if (r.kids) { b.setAttribute('aria-haspopup', 'menu'); b.setAttribute('aria-expanded', 'false'); }
    t.textContent = r.label; b.append(t, k); b.tabIndex = -1; b.row = r;
    b.onpointerenter = (e) => {
      if (e.pointerType !== 'mouse') return;
      clearTimeout(timer); b.focus({ preventScroll: true });
      if (m !== sub) timer = setTimeout(() => openSub(b), sub ? 150 : 0); // time to cross another row on the way to the submenu
    };
    b.onclick = () => { if (r.kids) openSub(b, true); else { closeMenu(); r.run(); } };
    return b;
  }));
  return m;
}

function place(m, x, y, left) { // inside the window; a submenu without room on the right goes to the left of its row
  back.append(m);
  const w = m.offsetWidth, h = m.offsetHeight;
  m.style.left = `${Math.max(4, x + w > innerWidth - 4 ? Math.min(left, innerWidth - 4) - w : x)}px`;
  m.style.top = `${Math.max(4, Math.min(y, innerHeight - h - 4))}px`;
}

function openSub(b, focus) {
  const was = sub?.of;
  if (was !== b) {
    sub?.remove(); sub = null; was?.setAttribute('aria-expanded', 'false');
    if (!b.row.kids) return;
    b.setAttribute('aria-expanded', 'true');
    sub = menu(b.row.kids); sub.of = b; sub.onpointerenter = () => clearTimeout(timer);
    const r = b.getBoundingClientRect(); place(sub, r.right, r.top - 5, r.left);
  }
  if (focus) sub?.querySelector('button').focus();
}

function keys(e) {
  if (e.key === 'F5' || e.ctrlKey || e.metaKey) return; // the browser's
  e.stopPropagation(); // the photo doesn't move under the menu
  const m = e.target.closest('.ctx'), bs = m ? [...m.querySelectorAll('button')] : [], at = bs.indexOf(e.target);
  const go = { ArrowDown: () => bs[(at + 1) % bs.length].focus(), ArrowUp: () => bs.at(at < 0 ? -1 : at - 1).focus(), Home: () => bs[0].focus(), End: () => bs.at(-1).focus(),
    ArrowRight: () => { if (e.target.row?.kids) openSub(e.target, true); }, ArrowLeft: () => { if (m === sub) { const b = sub.of; sub.remove(); sub = null; b.setAttribute('aria-expanded', 'false'); b.focus(); } }, Escape: closeMenu, Tab: closeMenu }[e.key];
  if (go) { e.preventDefault(); go(); }
}
