"""Ground heights from the Environment Agency's LIDAR terrain model.

The map's own elevation is a 16 x 20 grid of whole metres from Open-Meteo: one height every hundred metres or so.
This reads the 1 m bare-earth terrain model (the same survey tools/lidar_roofs.py measures roofs from) and writes a
10 m grid of the real ground for the whole map.

The game has no bridges, cuttings or embankments: roads and railway lie on the ground. So the railway's corridor is
left out and filled from the land either side, and the surface is smoothed over a few tens of metres, which keeps
the hills and the falls of the streets and drops what a road could not follow.

Writes public/maps/ground.json in the layout of the map's "elev": rows south to north, heights in metres above
Ordnance Datum.   python tools/lidar_ground.py [--plot]
"""
import json, math, os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from lidar_roofs import ROOT, MAP, CACHE, TILE, fetch, wgs_to_osgb

OUT = os.path.join(ROOT, 'public', 'maps', 'ground.json'); ROOFS = os.path.join(ROOT, 'public', 'maps', 'roofs.json')
STEP = 10      # metres between grid points
CELL = 2       # the survey is averaged to this before smoothing
SIGMA = 14.0   # metres
RAIL = 16.0    # the railway is left out this far either side of its lines


def blur(a, sigma):
    r = int(sigma * 3); k = np.exp(-0.5 * (np.arange(-r, r + 1) / sigma) ** 2); k /= k.sum()
    for axis in (0, 1):
        p = np.pad(a, [(r, r) if i == axis else (0, 0) for i in (0, 1)], mode='edge'); out = np.zeros_like(a); n = a.shape[axis]
        for i, w in enumerate(k): out += w * (p[i:i + n] if axis == 0 else p[:, i:i + n])
        a = out
    return a


def main():
    d = json.load(open(MAP)); lat0, lon0 = d['origin']['lat'], d['origin']['lon']
    KX = math.cos(math.radians(lat0)) * 111320.0; KZ = 110574.0
    DE, DN = json.load(open(ROOFS))['shift'] if os.path.exists(ROOFS) else (0, 0)   # how the map sits on the survey
    grid = lambda x, z: tuple(v + s for v, s in zip(wgs_to_osgb(lat0 - z / KZ, lon0 + x / KX), (DE, DN)))
    pts = [q for k in ('roads', 'buildings', 'areas', 'rail') for r in d[k] for q in r['p']]
    x0 = math.floor(min(x for x, _ in pts) / STEP) * STEP; x1 = math.ceil(max(x for x, _ in pts) / STEP) * STEP
    z0 = math.floor(min(z for _, z in pts) / STEP) * STEP; z1 = math.ceil(max(z for _, z in pts) / STEP) * STEP
    corners = [grid(x, z) for x in (x0, x1) for z in (z0, z1)]
    E0 = int(min(e for e, _ in corners) - 60) // TILE * TILE; E1 = (int(max(e for e, _ in corners) + 60) // TILE + 1) * TILE
    N0 = int(min(n for _, n in corners) - 60) // TILE * TILE; N1 = (int(max(n for _, n in corners) + 60) // TILE + 1) * TILE
    W, H = E1 - E0, N1 - N0; print('survey window E %d-%d N %d-%d (%d squares)' % (E0, E1, N0, N1, W * H // TILE ** 2), flush=True)
    dtm = np.zeros((H, W), np.float32)
    for e in range(E0, E1, TILE):
        for n in range(N0, N1, TILE):
            a = fetch('dtm', e, n); r = H - (n - N0) - TILE; dtm[r:r + TILE, e - E0:e - E0 + TILE] = np.where(np.isfinite(a) & (a > -100) & (a < 1000), a, np.nan)
    ok = np.isfinite(dtm); print('cells with no survey: %.2f%%' % (100 * (~ok).mean()))

    # the railway's corridor: cell (row, col) has its centre at (E0 + col + 0.5, N1 - row - 0.5)
    for r in d['rail']:
        q = [grid(x, z) for x, z in r['p']]
        for (ax, ay), (bx, by) in zip(q, q[1:]):
            c0, c1 = max(0, int(min(ax, bx) - E0 - RAIL)), min(W, int(max(ax, bx) - E0 + RAIL) + 1); r0, r1 = max(0, int(N1 - max(ay, by) - RAIL)), min(H, int(N1 - min(ay, by) + RAIL) + 1)
            if c1 <= c0 or r1 <= r0: continue
            cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1)); px = E0 + cc + 0.5; py = N1 - rr - 0.5
            dx, dy = bx - ax, by - ay; t = np.clip(((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy or 1e-9), 0, 1)
            ok[r0:r1, c0:c1] &= np.hypot(px - ax - t * dx, py - ay - t * dy) > RAIL
    print('left out with the railway: %.2f%%' % (100 * (~ok).mean()))

    # average to CELL metres, then a weighted blur: cells left out take their height from the land around them
    w = ok.astype(np.float64); v = np.where(ok, dtm, 0).astype(np.float64); h, wd = H // CELL, W // CELL
    w = w.reshape(h, CELL, wd, CELL).sum((1, 3)); v = v.reshape(h, CELL, wd, CELL).sum((1, 3))
    s = SIGMA / CELL; num, den = blur(v, s), blur(w, s)
    for _ in range(4):   # wide gaps: widen until every cell has an answer
        if (den > 1e-3).all(): break
        s *= 2; n2, d2 = blur(v, s), blur(w, s); hole = den <= 1e-3; num[hole], den[hole] = n2[hole], d2[hole]
    g = num / np.maximum(den, 1e-9)

    def at(e, n):   # bilinear in the CELL grid; cell (row, col) has its centre at (E0 + (col + .5) CELL, N1 - (row + .5) CELL)
        u = np.clip((e - E0) / CELL - 0.5, 0, wd - 1.001); t = np.clip((N1 - n) / CELL - 0.5, 0, h - 1.001); i, j = u.astype(int), t.astype(int); fu, ft = u - i, t - j
        return (g[j, i] * (1 - fu) + g[j, i + 1] * fu) * (1 - ft) + (g[j + 1, i] * (1 - fu) + g[j + 1, i + 1] * fu) * ft

    cols = (x1 - x0) // STEP + 1; rows = (z1 - z0) // STEP + 1; elev = np.zeros((rows, cols))
    for j in range(rows):         # row 0 is the south edge, as in the map's own grid
        z = z1 - j * STEP; en = np.array([grid(x0 + i * STEP, z) for i in range(cols)]); elev[j] = at(en[:, 0], en[:, 1])
    assert np.isfinite(elev).all()
    bend = np.abs(elev[:, 2:] - 2 * elev[:, 1:-1] + elev[:, :-2]) / STEP ** 2
    print('grid %d x %d, heights %.1f to %.1f m; steepest fall %.1f%%; bend 99th centile %.4f /m' % (cols, rows, elev.min(), elev.max(),
          100 * max(np.abs(np.diff(elev, axis=0)).max(), np.abs(np.diff(elev, axis=1)).max()) / STEP, np.percentile(bend, 99)))
    old = d['elev']; oe = np.array(old['elev']).reshape(old['rows'], old['cols'])
    jj = np.clip(np.round((z1 - old['z1'] + np.arange(old['rows']) * (old['z1'] - old['z0']) / (old['rows'] - 1)) / STEP).astype(int), 0, rows - 1)
    ii = np.clip(np.round((old['x0'] - x0 + np.arange(old['cols']) * (old['x1'] - old['x0']) / (old['cols'] - 1)) / STEP).astype(int), 0, cols - 1)
    diff = elev[np.ix_(jj, ii)] - oe; print('against the old grid at its own points: mean %+.1f m, spread %.1f m, worst %.1f m' % (diff.mean(), diff.std(), np.abs(diff - diff.mean()).max()))
    json.dump({'generator': 'tools/lidar_ground.py', 'source': 'Environment Agency National LIDAR Programme 1 m terrain model, Open Government Licence v3.0',
               'rows': rows, 'cols': cols, 'x0': x0, 'z0': z0, 'x1': x1, 'z1': z1, 'elev': [round(float(v), 2) for v in elev.ravel()]},
              open(OUT, 'w'), separators=(',', ':'))
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')
    if '--plot' in sys.argv:
        from PIL import Image
        n = (elev[::-1] - elev.min()) / (elev.max() - elev.min()); Image.fromarray((n * 255).astype(np.uint8)).resize((cols * 3, rows * 3)).save(os.path.join(CACHE, 'ground.png'))


if __name__ == '__main__':
    main()
