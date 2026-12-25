// Fills the fake photos, strips, histograms and the pixel wordmark. Mockup only.
(() => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const ART = ['▄▄▄   ▄▄  ▄▄▄   ▄▄  ▄▄▄▄   ▄▄▄  ▄▄▄  ▄▄▄', '█  █ █  █ █  █ █  █ █ █ █  ▄▄█ █    ▀▄▄ ', '█  █ ▀▄▄▀ █  █ ▀▄▄▀ █ █ █ ▀▄▄█ ▀▄▄▄ ▄▄▄▀'].join('\n');
  const RATIOS = [1.5, 1.5, 1.5, 1.333, 0.667, 0.667, 1.778, 1, 1.5, 0.75];
  const scene = (h) => {
    const ridge = (base, amp, col) => { let d = 'M0 200'; for (let x = 0; x <= 300; x += 25) d += `L${x} ${(base - rnd() * amp).toFixed(0)}`; return `<path d='${d}L300 200Z' fill='${col}'/>`; };
    const svg = `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 300 200'><defs><linearGradient id='g' x2='0' y2='1'><stop offset='0' stop-color='hsl(${h} 40% 24%)'/><stop offset='.55' stop-color='hsl(${(h + 35) % 360} 65% 64%)'/></linearGradient></defs><rect width='300' height='200' fill='url(#g)'/><circle cx='${(60 + rnd() * 180) | 0}' cy='105' r='${(12 + rnd() * 10) | 0}' fill='hsl(${(h + 45) % 360} 90% 82%)'/>${ridge(140, 50, `hsl(${(h + 200) % 360} 24% 34%)`)}${ridge(165, 38, `hsl(${(h + 205) % 360} 26% 26%)`)}${ridge(185, 22, `hsl(${(h + 210) % 360} 28% 17%)`)}</svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  };
  const $$ = (s) => document.querySelectorAll(s);
  $$('[data-art]').forEach((el) => { el.textContent = ART; });
  $$('.rows[data-n]').forEach((row) => {
    const start = +(row.dataset.start || 2053);
    for (let i = 0; i < +row.dataset.n; i++) {
      const b = document.createElement('button'), ar = RATIOS[(rnd() * RATIOS.length) | 0];
      b.type = 'button'; b.className = 't' + (i === +row.dataset.sel ? ' sel' : ''); b.style.setProperty('--ar', ar);
      b.style.backgroundImage = scene((rnd() * 360) | 0); b.innerHTML = `<i>IMG_${start - i}.jpg</i>`; b.setAttribute('aria-label', `IMG_${start - i}.jpg`);
      row.append(b);
    }
  });
  $$('[data-photo]').forEach((el) => { el.style.backgroundImage = scene(+el.dataset.photo); });
  $$('[data-strip]').forEach((el) => {
    for (let i = 0; i < +el.dataset.strip; i++) {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'th' + (i === +el.dataset.cur ? ' now' : ''); b.setAttribute('aria-label', `IMG_${2053 - i}.jpg`);
      b.style.backgroundImage = scene(i === +el.dataset.cur ? +el.dataset.hue : (rnd() * 360) | 0); el.append(b);
    }
  });
  const bumps = () => { const c = [0, 1, 2].map(() => [rnd() * 256, 18 + rnd() * 50, 0.4 + rnd() * 0.6]); return (x) => c.reduce((s, [m, w, a]) => s + a * Math.exp(-((x - m) ** 2) / (2 * w * w)), 0); };
  const curves = ['#EF444466', '#22C55E55', '#3B82F655'].map((fill) => ({ fill, f: bumps() }));
  $$('svg[data-hist]').forEach((svg) => {
    svg.setAttribute('viewBox', '0 0 256 64'); svg.setAttribute('preserveAspectRatio', 'none');
    for (const { fill, f } of curves) {
      let d = 'M0 64'; for (let x = 0; x <= 256; x += 4) d += `L${x} ${(64 - 58 * Math.min(f(x), 1)).toFixed(1)}`;
      svg.insertAdjacentHTML('beforeend', `<path d='${d}L256 64Z' fill='${fill}'/>`);
    }
  });
  $$('[data-ascii]').forEach((el) => { // the histogram as block characters, 3 rows of 8 levels
    const n = +el.dataset.ascii, B = ' ▁▂▃▄▅▆▇█', f = curves[0].f, g = curves[2].f; let out = '';
    for (let r = 0; r < 3; r++) { for (let c = 0; c < n; c++) { const v = Math.min(1, (f(c * 256 / n) + g(c * 256 / n)) / 3.2) * 24; out += B[Math.max(0, Math.min(8, Math.round(v - (2 - r) * 8)))]; } out += '\n'; }
    el.textContent = out;
  });
})();
