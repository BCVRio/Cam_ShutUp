#!/usr/bin/env python3
"""Measure every building's height and roof from the Environment Agency's open LIDAR, into public/maps/roofs.json.

    python tools/lidar_roofs.py            # downloads what is not cached, measures, writes roofs.json
    python tools/lidar_roofs.py --plot     # also writes tools/.lidar/roofs.png to look at

Source: the National LIDAR Programme 1 m composite (Open Government Licence), fetched from the Defra web coverage
service in 500 m squares and cached in tools/.lidar/ (not committed). Two layers: the surface model (last return, so
roofs rather than the trees over them) and the terrain model (bare ground). Their difference is height above ground.

The map is in local metres about its origin; the survey is on the National Grid. The conversion here is good to a few
metres, which is half a house, so the footprints are first slid over the survey to where they cover the most building
and the least ground, and that shift is used for every measurement.

For each footprint the survey cells well inside it are fitted two ways: a flat roof at one height, and a pitched roof
with a straight ridge along either side of the footprint's rectangle (the same rectangle src/map.js pitchRect makes).
The better fit wins; a pitched roof has to earn it. roofs.json holds, per building in map order,
[eave height, ridge rise (0 = flat), ridge axis (0 along the long side, 1 across), ridge offset from the middle],
or null where the survey has too little to say and the map's guess stays.
"""
import io, json, math, os, sys, time, urllib.request
import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
MAP = os.path.join(ROOT, 'public', 'maps', 'selondon.json'); OUT = os.path.join(ROOT, 'public', 'maps', 'roofs.json')
CACHE = os.path.join(ROOT, 'tools', '.lidar'); os.makedirs(CACHE, exist_ok=True)
WCS = 'https://environment.data.gov.uk/spatialdata/%s/wcs?coverageId=%s&service=WCS&version=2.0.1&request=GetCoverage&format=image/tiff&subset=E(%d,%d)&subset=N(%d,%d)'
LAYERS = {'dsm': ('lidar-composite-digital-surface-model-last-return-dsm-1m', '9ba4d5ac-d596-445a-9056-dae3ddec0178__Lidar_Composite_Elevation_LZ_DSM_1m'),
          'dtm': ('lidar-composite-digital-terrain-model-dtm-1m', '13787b9a-26a4-4775-8523-806d13af58fc__Lidar_Composite_Elevation_DTM_1m')}
TILE = 500


def wgs_to_osgb(lat, lon):
    """WGS84 to the National Grid: a Helmert shift to OSGB36, then its transverse Mercator."""
    a, b = 6378137.0, 6356752.3141; e2 = 1 - b * b / (a * a); la, lo = math.radians(lat), math.radians(lon)
    nu = a / math.sqrt(1 - e2 * math.sin(la) ** 2); x = nu * math.cos(la) * math.cos(lo); y = nu * math.cos(la) * math.sin(lo); z = nu * (1 - e2) * math.sin(la)
    tx, ty, tz, s = -446.448, 125.157, -542.060, 20.4894e-6; rx, ry, rz = (math.radians(v / 3600) for v in (-0.1502, -0.2470, -0.8421))
    x2 = tx + (1 + s) * x - rz * y + ry * z; y2 = ty + rz * x + (1 + s) * y - rx * z; z2 = tz - ry * x + rx * y + (1 + s) * z
    a, b = 6377563.396, 6356256.909; e2 = 1 - b * b / (a * a); p = math.hypot(x2, y2); la = math.atan2(z2, p * (1 - e2))
    for _ in range(10): nu = a / math.sqrt(1 - e2 * math.sin(la) ** 2); la = math.atan2(z2 + e2 * nu * math.sin(la), p)
    lo = math.atan2(y2, x2)
    F0, la0, lo0, N0, E0 = 0.9996012717, math.radians(49), math.radians(-2), -100000, 400000; n = (a - b) / (a + b)
    nu = a * F0 / math.sqrt(1 - e2 * math.sin(la) ** 2); rho = a * F0 * (1 - e2) / (1 - e2 * math.sin(la) ** 2) ** 1.5; eta2 = nu / rho - 1
    M = b * F0 * ((1 + n + 1.25 * n * n + 1.25 * n ** 3) * (la - la0) - (3 * n + 3 * n * n + 2.625 * n ** 3) * math.sin(la - la0) * math.cos(la + la0)
                  + (1.875 * n * n + 1.875 * n ** 3) * math.sin(2 * (la - la0)) * math.cos(2 * (la + la0)) - 35 / 24 * n ** 3 * math.sin(3 * (la - la0)) * math.cos(3 * (la + la0)))
    c, sn, t = math.cos(la), math.sin(la), math.tan(la); dl = lo - lo0
    I = M + N0; II = nu / 2 * sn * c; III = nu / 24 * sn * c ** 3 * (5 - t * t + 9 * eta2); IIIA = nu / 720 * sn * c ** 5 * (61 - 58 * t * t + t ** 4)
    IV = nu * c; V = nu / 6 * c ** 3 * (nu / rho - t * t); VI = nu / 120 * c ** 5 * (5 - 18 * t * t + t ** 4 + 14 * eta2 - 58 * t * t * eta2)
    return E0 + IV * dl + V * dl ** 3 + VI * dl ** 5, I + II * dl * dl + III * dl ** 4 + IIIA * dl ** 6


def fetch(layer, e, n):
    """One 500 m square of a layer as a float array, north row first; cached."""
    f = os.path.join(CACHE, '%s_%d_%d.npy' % (layer, e, n))
    if os.path.exists(f): return np.load(f)
    url = WCS % (LAYERS[layer][0], LAYERS[layer][1], e, e + TILE, n, n + TILE)
    for attempt in range(6):   # the service limits how fast it may be asked: wait longer each time it says so
        try:
            data = urllib.request.urlopen(urllib.request.Request(url, headers={'User-Agent': 'map-tool'}), timeout=120).read()
            a = np.array(Image.open(io.BytesIO(data)), dtype=np.float32)
            if a.shape != (TILE, TILE): raise ValueError('got %s' % (a.shape,))
            break
        except Exception as ex:
            if attempt == 5: raise
            print('  waiting, then again:', layer, e, n, ex, flush=True); time.sleep(30 * (attempt + 1))
    np.save(f, a); time.sleep(5); return a


def pitch_rect(p):
    """src/map.js pitchRect: the footprint's rectangle along its longest edge."""
    best, ang = 0, 0
    for i in range(len(p)):
        (ax, az), (bx, bz) = p[i], p[(i + 1) % len(p)]; l = math.hypot(bx - ax, bz - az)
        if l > best: best, ang = l, math.atan2(bz - az, bx - ax)
    ca, sa = math.cos(-ang), math.sin(-ang); us = [x * ca - z * sa for x, z in p]; vs = [x * sa + z * ca for x, z in p]
    cu, cv = (min(us) + max(us)) / 2, (min(vs) + max(vs)) / 2
    return {'x': cu * math.cos(ang) - cv * math.sin(ang), 'z': cu * math.sin(ang) + cv * math.cos(ang), 'ang': ang, 'len': max(us) - min(us), 'wid': max(vs) - min(vs)}


def inside(px, py, poly):
    """Which of the points are inside the polygon, and how far each is from its nearest edge."""
    ins = np.zeros(px.shape, bool); dist = np.full(px.shape, 1e9)
    for i in range(len(poly)):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % len(poly)]
        if (y1 > y2) != (y2 > y1) or y1 != y2:
            with np.errstate(divide='ignore', invalid='ignore'):
                cross = ((y1 > py) != (y2 > py)) & (px < (x2 - x1) * (py - y1) / (y2 - y1 if y2 != y1 else 1e-9) + x1)
            ins ^= cross
        dx, dy = x2 - x1, y2 - y1; L = dx * dx + dy * dy or 1e-9; t = np.clip(((px - x1) * dx + (py - y1) * dy) / L, 0, 1)
        dist = np.minimum(dist, np.hypot(px - x1 - t * dx, py - y1 - t * dy))
    return ins, dist


def main():
    d = json.load(open(MAP)); B = d['buildings']; lat0, lon0 = d['origin']['lat'], d['origin']['lon']
    KX = math.cos(math.radians(lat0)) * 111320.0; KZ = 110574.0
    grid = lambda x, z: wgs_to_osgb(lat0 - z / KZ, lon0 + x / KX)
    polys = [[grid(x, z) for x, z in b['p']] for b in B]
    es = [e for p in polys for e, _ in p]; ns = [n for p in polys for _, n in p]
    E0 = int(min(es) - 30) // TILE * TILE; N0 = int(min(ns) - 30) // TILE * TILE; E1 = (int(max(es) + 30) // TILE + 1) * TILE; N1 = (int(max(ns) + 30) // TILE + 1) * TILE
    W, H = E1 - E0, N1 - N0; print('survey window E %d-%d N %d-%d (%d squares a layer)' % (E0, E1, N0, N1, W * H // TILE ** 2))
    ndsm = np.zeros((H, W), np.float32)
    for layer, sign in (('dsm', 1), ('dtm', -1)):
        for e in range(E0, E1, TILE):
            for n in range(N0, N1, TILE):
                a = fetch(layer, e, n); a = np.where(np.isfinite(a) & (a > -100) & (a < 1000), a, np.nan)
                r = H - (n - N0) - TILE; ndsm[r:r + TILE, e - E0:e - E0 + TILE] += sign * a
        print(layer, 'loaded')
    print('cells with no survey: %.1f%%' % (100 * np.isnan(ndsm).mean()))
    # cell (row, col) covers E0+col .. +1, north edge N1-row; its centre is (E0+col+0.5, N1-row-0.5)

    def cells(poly, de=0.0, dn=0.0, margin=0):
        xs = [e + de for e, _ in poly]; ys = [n + dn for _, n in poly]
        c0, c1 = max(0, int(min(xs) - E0) - margin), min(W, int(max(xs) - E0) + 2 + margin); r0, r1 = max(0, int(N1 - max(ys)) - margin), min(H, int(N1 - min(ys)) + 2 + margin)
        if c1 <= c0 or r1 <= r0: return None
        cc, rr = np.meshgrid(np.arange(c0, c1), np.arange(r0, r1)); px = E0 + cc + 0.5; py = N1 - rr - 0.5
        ins, dist = inside(px, py, list(zip(xs, ys))); return rr, cc, px, py, ins, dist

    # --- slide the footprints over the survey -------------------------------------------------------------------
    mask = np.zeros((H, W), bool)
    for p in polys:
        q = cells(p)
        if q is not None: mask[q[0][q[4]], q[1][q[4]]] = True
    tall = np.nan_to_num(ndsm, nan=0.0) > 2.5; low = np.nan_to_num(ndsm, nan=5.0) < 1.0; best = None
    for de in range(-12, 13):
        for dn in range(-12, 13):
            m = np.roll(np.roll(mask, -dn, 0), de, 1); score = int((m & tall).sum()) - int((m & low).sum())
            if best is None or score > best[0]: best = (score, de, dn)
    _, DE, DN = best; print('footprints sit best shifted %+d m east, %+d m north' % (DE, DN))

    # --- measure each building ----------------------------------------------------------------------------------
    out = []; kinds = {'flat': 0, 'pitched': 0, 'none': 0}; diffs = []
    for b, poly in zip(B, polys):
        q = cells(poly, DE, DN)
        if q is None: out.append(None); kinds['none'] += 1; continue
        rr, cc, px, py, ins, dist = q; h = ndsm[rr, cc]
        ok = ins & np.isfinite(h)
        core = ok & (dist > 1.0)
        if core.sum() < 12: core = ok & (dist > 0.5)
        if core.sum() < 6: out.append(None); kinds['none'] += 1; continue
        hv = h[core]; med = float(np.median(hv))
        if med < 1.8: out.append(None); kinds['none'] += 1; continue          # the survey sees no building here (demolished, or a canopy)
        keep = hv > max(1.5, med * 0.45); hv = hv[keep]                          # drop yards and light wells inside the outline
        # the footprint rectangle, in grid coordinates (north up, so the map's z turns over)
        r = pitch_rect([[e, -n] for e, n in poly]); ca, sa = math.cos(r['ang']), math.sin(r['ang'])
        ex, ey = px[core][keep] - DE - r['x'], -(py[core][keep] - DN) - r['z']; u = ex * ca + ey * sa; v = -ex * sa + ey * ca
        flat_h = float(np.median(hv)); flat_err = float(np.sqrt(np.mean((hv - flat_h) ** 2)))
        fit = None
        for axis, t, half in ((0, v, r['wid'] / 2), (1, u, r['len'] / 2)):
            if half < 2.0 or half > 12: continue
            for off in np.linspace(-0.3, 0.3, 7) * half:
                a = np.abs(t - off); A = np.stack([np.ones_like(a), -a], 1); sol, *_ = np.linalg.lstsq(A, hv, rcond=None); top, slope = float(sol[0]), float(sol[1])
                err = float(np.sqrt(np.mean((A @ sol - hv) ** 2)))
                if fit is None or err < fit[0]: fit = (err, axis, float(off), top, slope, half)
        entry = None
        if fit:
            err, axis, off, top, slope, half = fit; rise = slope * half; eave = top - rise
            if 0.25 < slope < 1.5 and rise > 1.0 and err < 0.72 * flat_err and err < 1.1 and eave > 2.0:
                entry = [round(eave, 1), round(min(rise, 7.5), 1), axis, round(off, 1)]; kinds['pitched'] += 1
        if entry is None: entry = [round(flat_h, 1), 0, 0, 0]; kinds['flat'] += 1
        out.append(entry); diffs.append(entry[0] + entry[1] * 0.5 - b['h'])
    print('measured alone: %s' % kinds)
    # --- a terrace is one roof: houses in a row take the roof most of their neighbours have --------------------
    rects = [pitch_rect(b['p']) for b in B]; cell = {}
    for i, (b, o) in enumerate(zip(B, out)):
        if o and b['k'] == 'terrace': cell.setdefault((int(rects[i]['x'] // 10), int(rects[i]['z'] // 10)), []).append(i)
    ridge = lambda i, o: (rects[i]['ang'] + o[2] * math.pi / 2) % math.pi
    apart = lambda a, b: abs((a - b + math.pi / 2) % math.pi - math.pi / 2)
    raw = list(out); changed = 0
    for i, (b, o) in enumerate(zip(B, raw)):
        if not o or b['k'] != 'terrace': continue
        cx, cz = rects[i]['x'], rects[i]['z']
        nb = [j for gx in (-1, 0, 1) for gz in (-1, 0, 1) for j in cell.get((int(cx // 10) + gx, int(cz // 10) + gz), [])
              if math.hypot(rects[j]['x'] - cx, rects[j]['z'] - cz) < 11 and apart(rects[j]['ang'] * 2, rects[i]['ang'] * 2) < 0.5]   # same row: close by and square to this one
        if len(nb) < 3: continue
        pit = [j for j in nb if raw[j][1]]; flat = [j for j in nb if not raw[j][1]]
        if len(pit) * 2 >= len(nb):
            votes = [0, 0]
            for j in pit:
                for ax in (0, 1):
                    if apart(ridge(j, raw[j]), (rects[i]['ang'] + ax * math.pi / 2) % math.pi) < 0.45: votes[ax] += 1
            ax = 0 if votes[0] >= votes[1] else 1; half = (rects[i]['len'] if ax else rects[i]['wid']) / 2
            if half > 12: continue
            same = [j for j in pit if abs(raw[j][0] - np.median([raw[k][0] for k in pit])) < 2.0]
            if not same: same = pit
            new = [round(float(np.median([raw[j][0] for j in same])), 1), round(float(np.median([raw[j][1] for j in same])), 1), ax, o[3] if o[1] and o[2] == ax else 0]
        else:
            new = [round(float(np.median([raw[j][0] for j in flat])), 1), 0, 0, 0]
        if new != o: out[i] = new; changed += 1
    kinds = {'flat': sum(1 for o in out if o and not o[1]), 'pitched': sum(1 for o in out if o and o[1]), 'none': sum(1 for o in out if not o)}
    diffs = [o[0] + o[1] * 0.5 - b['h'] for b, o in zip(B, out) if o]
    print('rows evened out: %d houses changed' % changed)
    print('buildings %d: %s' % (len(B), kinds)); dd = np.array(diffs)
    print('against the map\'s guess: median %+.1f m, a tenth below %+.1f, a tenth above %+.1f' % (np.median(dd), np.percentile(dd, 10), np.percentile(dd, 90)))
    for k in sorted(set(b['k'] for b in B)):
        hs = [o[0] for b, o in zip(B, out) if o and b['k'] == k]; pt = [o for b, o in zip(B, out) if o and b['k'] == k and o[1]]
        if hs: print('  %-11s %5d  eave median %.1f m  pitched %d%%  (map said %.1f)' % (k, len(hs), np.median(hs), 100 * len(pt) / len(hs), np.median([b['h'] for b in B if b['k'] == k])))
    assert all(o is None or all(math.isfinite(v) for v in o) for o in out)
    json.dump({'generator': 'tools/lidar_roofs.py', 'source': 'Environment Agency National LIDAR Programme 1 m composite, Open Government Licence v3.0', 'shift': [DE, DN], 'n': len(B), 'roofs': out},
              open(OUT, 'w'), separators=(',', ':'))
    print('wrote', OUT, os.path.getsize(OUT), 'bytes')
    if '--plot' in sys.argv:
        img = np.clip(np.nan_to_num(ndsm) / 16, 0, 1); rgb = np.stack([img * 255] * 3, -1).astype(np.uint8); im = Image.fromarray(rgb).resize((W * 2, H * 2), Image.NEAREST)
        from PIL import ImageDraw
        dr = ImageDraw.Draw(im)
        for poly, o in zip(polys, out):
            pts = [((e + DE - E0) * 2, (N1 - n - DN) * 2) for e, n in poly]; dr.polygon(pts, outline=(255, 80, 60) if o and o[1] else (80, 200, 255) if o else (255, 255, 0))
        im.save(os.path.join(CACHE, 'roofs.png')); print('plot', os.path.join(CACHE, 'roofs.png'))


if __name__ == '__main__': main()
