// Viewport maths, a port of nomacs' DkBaseViewPort (see docs/FINDINGS.md).
// screen = k * (s * p + o) + t
//   p: image pixel, (s, o): "fit" transform (image -> viewport), (k, t): the user's zoom/pan (nomacs' world matrix).
// State is a plain object {vw, vh, iw, ih, k, tx, ty}; every function returns a new one.

export const KEEP = { ALWAYS: 'always', SAME_SIZE: 'same-size', NEVER: 'never', FIT: 'fit' };
export const MIN_ZOOM = 0.01; // absolute zoom level limits
export const MAX_ZOOM = 100;

export function create(vw, vh, iw = 0, ih = 0) {
  return { vw, vh, iw, ih, k: 1, tx: 0, ty: 0 };
}

// Large images are scaled down to fit and centred; small ones are drawn at 100 % and centred.
export function fit({ vw, vh, iw, ih }) {
  if (!iw || !ih) return { s: 1, ox: 0, oy: 0 };
  const s = iw > vw || ih > vh ? Math.min(vw / iw, vh / ih) : 1;
  return { s, ox: (vw - iw * s) / 2, oy: (vh - ih * s) / 2 };
}

export function zoomLevel(st) {
  return st.k * fit(st).s;
}

// Image rectangle on screen.
export function rect(st) {
  const { s, ox, oy } = fit(st);
  return { x: st.k * ox + st.tx, y: st.k * oy + st.ty, w: st.k * s * st.iw, h: st.k * s * st.ih };
}

export function toImage(st, sx, sy) {
  const { s, ox, oy } = fit(st);
  return { x: ((sx - st.tx) / st.k - ox) / s, y: ((sy - st.ty) / st.k - oy) / s };
}

export function reset(st) {
  return { ...st, k: 1, tx: 0, ty: 0 };
}

// Scale the world around a screen point, with no limits (nomacs' zoomToPoint).
function scaleAt(st, f, cx, cy) {
  return { ...st, k: st.k * f, tx: cx - f * (cx - st.tx), ty: cy - f * (cy - st.ty) };
}

// User zoom: limited, and snaps back to "fit" when zooming out past it (nomacs' mResetWhenZoomPastFit).
export function zoomAt(st, f, cx = st.vw / 2, cy = st.vh / 2) {
  const s = fit(st).s;
  const level = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, st.k * s * f));
  f = level / (st.k * s);
  if (st.k > 1 && st.k * f < 1) return reset(st);
  return clampPan(scaleAt(st, f, cx, cy));
}

export function setZoomLevel(st, level, cx, cy) {
  return zoomAt(st, level / zoomLevel(st), cx, cy);
}

export function pan(st, dx, dy) {
  return clampPan({ ...st, tx: st.tx + dx, ty: st.ty + dy });
}

// nomacs' controlImagePosition: an image larger than the view may not leave more than half the view empty.
export function clampPan(st) {
  const r = rect(st);
  const lb = st.vw / 2, ub = st.vh / 2;
  let dx = 0, dy = 0;
  if (r.w > st.vw) {
    if (r.x > lb) dx = lb - r.x;
    if (r.x + r.w < st.vw - lb) dx = st.vw - lb - (r.x + r.w);
  }
  if (r.h > st.vh) {
    if (r.y > ub) dy = ub - r.y;
    if (r.y + r.h < st.vh - ub) dy = st.vh - ub - (r.y + r.h);
  }
  return { ...st, tx: st.tx + dx, ty: st.ty + dy };
}

// nomacs' centerImage: centre an axis smaller than the view, else close any gap at the edges.
export function centerImage(st) {
  const r = rect(st);
  const axis = (pos, size, view) =>
    size < view ? (view - size) / 2 - pos : pos > 0 ? -pos : pos + size < view ? view - (pos + size) : 0;
  return { ...st, tx: st.tx + axis(r.x, r.w, st.vw), ty: st.ty + axis(r.y, r.h, st.vh) };
}

// Fit to the window, upscaling small images (nomacs' zoomToFit).
export function zoomToFit(st) {
  const r = reset(st);
  const level = Math.min(st.vw / st.iw, st.vh / st.ih);
  return level > 1 ? scaleAt(r, level, st.vw / 2, st.vh / 2) : r;
}

// Double-click: from fit, large images go to 100 % around the click and small ones fill the window;
// from any other view, back to fit.
export function toggleZoom(st, cx, cy) {
  if (st.k !== 1 || st.tx || st.ty) return reset(st);
  return fit(st).s < 1 ? setZoomLevel(st, 1, cx, cy) : zoomToFit(st);
}

// A new image is shown: nomacs' updateImageMatrix(keepZoom).
export function setImage(st, iw, ih, mode = KEEP.SAME_SIZE) {
  const oldZoom = zoomLevel(st);
  const same = st.iw === iw && st.ih === ih;
  let next = { ...st, iw, ih };
  if (!st.iw) {
    next = mode === KEEP.FIT ? zoomToFit(next) : reset(next); // first image: no zoom to keep
  } else if (mode === KEEP.ALWAYS && !same) {
    next = reset(next);
    next = scaleAt(next, oldZoom / zoomLevel(next), st.vw / 2, st.vh / 2);
  } else if (mode === KEEP.SAME_SIZE && !same) {
    next = reset(next);
  } else if (mode === KEEP.NEVER) {
    next = reset(next);
  } else if (mode === KEEP.FIT) {
    next = zoomToFit(next);
  }
  // An image that ends up fully outside the view is brought back.
  const r = rect(next);
  if (r.x >= next.vw || r.y >= next.vh || r.x + r.w <= 0 || r.y + r.h <= 0) {
    next = centerImage({ ...next, tx: 0, ty: 0 });
  }
  return next;
}

// Image point at the view centre, relative to the image size (0..1), plus the zoom level.
// This is what nomacs sends to synced instances; it works across views of different sizes.
export function syncState(st) {
  const p = toImage(st, st.vw / 2, st.vh / 2);
  return { zoom: zoomLevel(st), u: p.x / st.iw, v: p.y / st.ih };
}

export function applySync(st, { zoom, u, v }) {
  const { s, ox, oy } = fit(st);
  const k = zoom / s;
  return {
    ...st,
    k,
    tx: st.vw / 2 - k * (s * u * st.iw + ox),
    ty: st.vh / 2 - k * (s * v * st.ih + oy),
  };
}

// The window was resized: stay at "fit" if there, else keep the zoom level and the centre point.
export function resize(st, vw, vh) {
  if (st.k === 1 && st.tx === 0 && st.ty === 0) return { ...st, vw, vh };
  if (!st.iw) return { ...st, vw, vh };
  return clampPan(applySync({ ...st, vw, vh }, syncState(st)));
}
