// RGB and luminance histograms of RGBA pixels; fully transparent pixels are left out.
export function histogram(rgba) {
  const r = new Uint32Array(256), g = new Uint32Array(256), b = new Uint32Array(256), l = new Uint32Array(256);
  for (let i = 0; i < rgba.length; i += 4) {
    if (rgba[i + 3] === 0) continue;
    r[rgba[i]]++; g[rgba[i + 1]]++; b[rgba[i + 2]]++;
    l[Math.round(0.2126 * rgba[i] + 0.7152 * rgba[i + 1] + 0.0722 * rgba[i + 2])]++;
  }
  let max = 0;
  for (const h of [r, g, b]) for (const v of h) if (v > max) max = v;
  return { r, g, b, l, max };
}

// SVG path for one channel, in a 256 x height box.
export function histogramPath(bins, max, height = 80) {
  if (!max) return '';
  let d = `M0 ${height}`;
  for (let i = 0; i < 256; i++) d += ` L${i} ${(height - (bins[i] / max) * height).toFixed(1)}`;
  return `${d} L255 ${height} Z`;
}
