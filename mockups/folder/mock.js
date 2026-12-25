// Fills every .rows[data-n] with fake photos: varied proportions, sunset-like gradients (no real images).
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const RATIOS = [1.5, 1.5, 1.5, 1.333, 0.667, 0.667, 1.778, 1, 2.4, 0.75];
for (const row of document.querySelectorAll('.rows[data-n]')) {
  for (let i = 0; i < +row.dataset.n; i++) {
    const t = document.createElement('div');
    const h = Math.floor(rnd() * 360), ar = RATIOS[Math.floor(rnd() * RATIOS.length)];
    t.className = 't'; t.style.setProperty('--ar', ar);
    t.style.background = `linear-gradient(hsl(${h} 45% 32%), hsl(${(h + 40) % 360} 60% 62%) 58%, hsl(${(h + 200) % 360} 25% 22%) 59%, hsl(${(h + 210) % 360} 30% 16%))`;
    t.dataset.name = `IMG_${4120 + i}.jpg`;
    row.append(t);
  }
}
document.querySelector('.rows .t:nth-child(3)')?.classList.add('sel');
