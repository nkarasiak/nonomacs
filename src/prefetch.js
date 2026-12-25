// Which images to keep decoded around the current one (docs/DECISIONS.md D22).
// Returns list indices by priority: the current image, the next one in the direction of travel,
// the previous one, then further ahead, while the decoded size stays within the memory budget.
export function plan(idx, n, { dir = 1, loop = true, ahead = 4, behind = 1, size = () => 0, budget = Infinity } = {}) {
  const out = [];
  if (!n || idx < 0) return out;
  const seen = new Set();
  let used = 0;
  const add = (i) => {
    if (!loop && (i < 0 || i >= n)) return true;
    i = ((i % n) + n) % n;
    if (seen.has(i)) return true;
    const b = size(i);
    if (out.length && used + b > budget) return false; // the current image is always kept
    seen.add(i); out.push(i); used += b;
    return true;
  };
  add(idx);
  const order = [];
  if (ahead > 0) order.push(idx + dir);
  for (let k = 1; k <= behind; k++) order.push(idx - dir * k);
  for (let k = 2; k <= ahead; k++) order.push(idx + dir * k);
  for (const i of order) if (!add(i)) break;
  return out;
}

// Decoded RGBA size; an unknown size counts as a 24 MP photo.
export const bitmapBytes = (it) => (it.width || 6000) * (it.height || 4000) * 4;

// Budget for decoded images: 1/8 of the device memory, between 256 MB and 1.5 GB.
export function budgetBytes(deviceMemoryGB = 4) {
  return Math.min(1.5 * 2 ** 30, Math.max(256 * 2 ** 20, (deviceMemoryGB * 2 ** 30) / 8));
}
