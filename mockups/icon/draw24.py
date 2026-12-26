# The in-between icon (D74): mountain and sun on a 24 x 24 grid, between C (finer) and C2 (16 x 16).
# Usage: python3 draw24.py [out.svg] [scale]; prints the grid. scale < 1 = the maskable copy, kept inside the round cut.
import sys
N = 24
def on(x, y):
    cx, cy = x + 0.5, y + 0.5
    if (cx - 17.5) ** 2 + (cy - 5.5) ** 2 <= 2.6 ** 2: return True       # the sun
    if not (3 <= x <= 20 and y <= 18): return False
    if cy >= 8 + abs(cx - 8.5) * 1.0: return True                       # the big peak
    if cy >= 11 + abs(cx - 17.5) * 1.0: return True                     # the small peak
    return y >= 17                                                     # the ground
rows = [''.join('#' if on(x, y) else '.' for x in range(N)) for y in range(N)]
print('\n'.join(rows))
if len(sys.argv) > 1:
    s = float(sys.argv[2]) if len(sys.argv) > 2 else 1
    off = N / 2 * (1 - s)
    top = min(y for y, r in enumerate(rows) if '#' in r); bot = max(y for y, r in enumerate(rows) if '#' in r) + 1
    rects = ''.join(f'<rect x="{x}" y="{y}" width="1" height="1"/>' for y, r in enumerate(rows) for x, c in enumerate(r) if c == '#')
    g = f'<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="{top}" x2="0" y2="{bot}"><stop offset="0" stop-color="#FFC861"/><stop offset=".55" stop-color="#F5A524"/><stop offset="1" stop-color="#C77C0E"/></linearGradient></defs>'
    open(sys.argv[1], 'w').write(f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {N} {N}" shape-rendering="crispEdges">{g}<rect width="{N}" height="{N}" fill="#18181B"/><g fill="url(#g)" transform="translate({off:g} {off:g}) scale({s:g})">{rects}</g></svg>\n')
