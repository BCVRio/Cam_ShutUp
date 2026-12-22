"""Nunhead Green, surveyed from the map: writes public/maps/green.json.

The OSM outline of the Green reaches into the carriageways the game draws, so its boundary fence ended up in the road.
This works out what is really lawn once the roads, pavements and paths are drawn, and from that:
  railings    low black railings round the outside of the Green, open where a path comes in
  playground  the play area's outline (its surface) and its mint railing with two gates
  pitch       the biggest small-sided pitch that fits the main lawn, clear of the railings and the trees that stay
  gravel, flagpole, benches

    python tools/green_plan.py            (add --png plan.png for a picture of the result)
"""
import json, math, os, sys
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.dirname(HERE)
MAP = os.path.join(ROOT, 'public', 'maps', 'selondon.json'); OUT = os.path.join(ROOT, 'public', 'maps', 'green.json')
S = 0.25                                   # metres per cell
PAVE = 2.9                                 # streets.js: the slab band ends w/2 + 2.9 m from a road's centreline
FOOT = 1.1                                 # half a footway ribbon
RAIL_IN = 0.3                              # railings stand this far inside the lawn edge
GAP = 1.5                                  # half the opening left where a path crosses the railings
PITCHES = ((28, 13), (26, 13), (26, 12), (24, 12), (24, 11), (22, 11), (20, 10))
CLEAR = 1.6                                # metres between the pitch (goals included) and the nearest railing / path / tree
GOAL_DEPTH = 1.2

w = json.load(open(MAP))
G = next(a for a in w['areas'] if a.get('n') == 'Nunhead Green')
PG = min((p for p in w['pitches'] if p.get('k') == 'playground'), key=lambda p: math.hypot(p['c'][0] - G['c'][0], p['c'][1] - G['c'][1]))
xs_ = [x for x, _ in G['p']]; zs_ = [z for _, z in G['p']]
X0, X1, Z0, Z1 = math.floor(min(xs_)) - 12, math.ceil(max(xs_)) + 12, math.floor(min(zs_)) - 12, math.ceil(max(zs_)) + 12
W_, H_ = int((X1 - X0) / S), int((Z1 - Z0) / S)
XX, ZZ = np.meshgrid(X0 + (np.arange(W_) + 0.5) * S, Z0 + (np.arange(H_) + 0.5) * S)

def inpoly(P):
    r = np.zeros(XX.shape, bool)
    for i in range(len(P)):
        (x1, z1), (x2, z2) = P[i], P[(i + 1) % len(P)]
        if z1 != z2: r ^= ((z1 > ZZ) != (z2 > ZZ)) & (XX < (x2 - x1) * (ZZ - z1) / (z2 - z1) + x1)
    return r
def dist_line(P):
    d = np.full(XX.shape, 1e9)
    for (ax, az), (bx, bz) in zip(P, P[1:]):
        dx, dz = bx - ax, bz - az; l2 = dx * dx + dz * dz or 1e-9
        t = np.clip(((XX - ax) * dx + (ZZ - az) * dz) / l2, 0, 1)
        d = np.minimum(d, np.hypot(XX - ax - t * dx, ZZ - az - t * dz))
    return d
def depth(mask, far=14.0):
    """metres from each cell of the mask to the nearest cell outside it (chamfer, good to a cell or so)"""
    out = np.zeros(mask.shape); cur = mask.copy(); k = 0
    while cur.any() and k * S < far:
        k += 1; out[cur] = k * S
        p = cur[1:-1, 1:-1] & cur[:-2, 1:-1] & cur[2:, 1:-1] & cur[1:-1, :-2] & cur[1:-1, 2:]
        if k % 3 == 0: p &= cur[:-2, :-2] & cur[2:, 2:] & cur[:-2, 2:] & cur[2:, :-2]
        cur = np.zeros_like(cur); cur[1:-1, 1:-1] = p
    out[cur] = far
    return out
def loops(mask):
    """closed outlines of a mask as lists of (x, z), the inside on the right hand"""
    m = np.pad(mask, 1); nxt = {}
    for y, x in zip(*np.nonzero(m)):
        if not m[y - 1, x]: nxt.setdefault((x, y), []).append((x + 1, y))
        if not m[y, x + 1]: nxt.setdefault((x + 1, y), []).append((x + 1, y + 1))
        if not m[y + 1, x]: nxt.setdefault((x + 1, y + 1), []).append((x, y + 1))
        if not m[y, x - 1]: nxt.setdefault((x, y + 1), []).append((x, y))
    out = []
    while nxt:
        a = next(iter(nxt)); loop = [a]; cur = a
        while True:
            ends = nxt[cur]; b = ends.pop()
            if not ends: del nxt[cur]
            if b == a: break
            loop.append(b); cur = b
        out.append([(X0 + (x - 1) * S, Z0 + (y - 1) * S) for x, y in loop])
    return sorted(out, key=len, reverse=True)
def simplify(p, eps):
    if len(p) < 3: return list(p)
    (ax, az), (bx, bz) = p[0], p[-1]; dx, dz = bx - ax, bz - az; l = math.hypot(dx, dz) or 1e-9
    best, bi = 0, 0
    for i in range(1, len(p) - 1):
        d = abs((p[i][0] - ax) * dz - (p[i][1] - az) * dx) / l
        if d > best: best, bi = d, i
    if best <= eps: return [p[0], p[-1]]
    return simplify(p[:bi + 1], eps)[:-1] + simplify(p[bi:], eps)
def runs(loop, keep):
    """the stretches of a closed loop where keep(x, z) holds"""
    flags = [keep(x, z) for x, z in loop]
    if all(flags): return [loop + [loop[0]]]
    n = len(loop); start = next(i for i in range(n) if flags[i] and not flags[i - 1]); out = []; run = []
    for k in range(n):
        i = (start + k) % n
        if flags[i]: run.append(loop[i])
        elif run: out.append(run); run = []
    if run: out.append(run)
    return out
def smooth(p, win=1.5, step=0.25):
    """a staircase outline as the line it stands for: resampled, averaged over +-win metres, ends kept"""
    if length(p) < 2 * win: return [p[0], p[-1]]
    q = [p[0]]; acc = 0.0
    for a, b in zip(p, p[1:]):
        l = math.hypot(b[0] - a[0], b[1] - a[1]); t = step - acc
        while t <= l: q.append((a[0] + (b[0] - a[0]) * t / l, a[1] + (b[1] - a[1]) * t / l)); t += step
        acc = (acc + l) % step
    k = int(win / step); out = []
    for i in range(len(q)):
        j = min(k, i, len(q) - 1 - i); seg = q[i - j:i + j + 1]
        out.append((sum(x for x, _ in seg) / len(seg), sum(z for _, z in seg) / len(seg)))
    return out + [p[-1]]
def at(mask_or_field, x, z): return mask_or_field[min(H_ - 1, max(0, int((z - Z0) / S))), min(W_ - 1, max(0, int((x - X0) / S)))]
R1 = lambda v: round(float(v), 1); R2 = lambda v: round(float(v), 2)
def length(p): return sum(math.hypot(b[0] - a[0], b[1] - a[1]) for a, b in zip(p, p[1:]))

green, play = inpoly(G['p']), inpoly(PG['p'])
wide = np.zeros(XX.shape, bool); foot = np.zeros(XX.shape, bool); footd = np.full(XX.shape, 1e9); paths = []
for r in w['roads']:
    if r.get('k') == 'steps' or not any(X0 - 30 < x < X1 + 30 and Z0 - 30 < z < Z1 + 30 for x, z in r['p']): continue
    d = dist_line(r['p'])
    if r['w'] <= 2: foot |= d < FOOT; footd = np.minimum(footd, d); paths.append(r['p'])
    else: wide |= d < r['w'] / 2 + PAVE
block = green & ~wide                       # the Green inside its pavements: lawns, the paths across, the playground
playm = play & ~wide & ~foot
playm = loops(playm) and inpoly(loops(playm)[0])   # the main piece only
lawn = block & ~play & ~foot
trees = [(x, z) for x, z in w['trees'] if X0 < x < X1 and Z0 < z < Z1]

# --- the pitch ---------------------------------------------------------------
edge = depth(lawn)
def fit(L, Wd, drop):
    td = np.full(XX.shape, 1e9)
    for x, z in trees:
        if (x, z) not in drop: td = np.minimum(td, np.hypot(XX - x, ZZ - z))
    us = np.linspace(-L / 2 - GOAL_DEPTH, L / 2 + GOAL_DEPTH, int(L * 3)); vs = np.linspace(-Wd / 2, Wd / 2, int(Wd * 3)); U, V = np.meshgrid(us, vs)
    best = None
    for ang in np.arange(-0.96, -0.70, 0.02):
        ca, sa = math.cos(ang), math.sin(ang)
        for cx in np.arange(G['c'][0] - 4, G['c'][0] + 22, 1.0):
            for cz in np.arange(G['c'][1] - 26, G['c'][1] + 2, 1.0):
                ix = ((cx + U * ca - V * sa - X0) / S).astype(int); iz = ((cz + U * sa + V * ca - Z0) / S).astype(int)
                m = min(float(edge[iz, ix].min()), float(td[iz, ix].min()) - 0.4)
                if not best or m > best[0]: best = (m, float(cx), float(cz), float(ang))
    return best
# the clump of four in the middle of the main lawn is the one thing a pitch cannot go round
mid = [t for t in trees if at(lawn, *t) and at(edge, *t) > 3.2]
print('trees on the lawn (depth m):', [(round(x, 1), round(z, 1), round(float(at(edge, x, z)), 1)) for x, z in trees if at(lawn, x, z)])
pitch = None
for L, Wd in PITCHES:
    m, cx, cz, ang = fit(L, Wd, set(mid))
    print('pitch %d x %d: clearance %.2f m at (%.0f, %.0f) angle %.2f' % (L, Wd, m, cx, cz, ang))
    if m >= CLEAR: pitch = {'x': cx, 'z': cz, 'ang': R2(ang), 'len': L, 'wid': Wd}; break
if not pitch: sys.exit('no pitch fits the lawn')
ca, sa = math.cos(pitch['ang']), math.sin(pitch['ang'])
def on_pitch(x, z, pu, pv): u = (x - pitch['x']) * ca + (z - pitch['z']) * sa; v = -(x - pitch['x']) * sa + (z - pitch['z']) * ca; return abs(u) < pitch['len'] / 2 + pu and abs(v) < pitch['wid'] / 2 + pv
felled = [t for t in trees if on_pitch(t[0], t[1], GOAL_DEPTH + 1.2, 1.2)]
print('trees the pitch takes:', [(R1(x), R1(z)) for x, z in felled])

# --- railings ----------------------------------------------------------------
pd = depth(~playm)                           # metres to the playground, from outside it
outer = loops(depth(block) > RAIL_IN)[0]
black = [simplify(smooth(r), 0.12) for r in runs(outer, lambda x, z: at(footd, x, z) > FOOT + GAP - 0.7 and at(pd, x, z) > 1.0) if length(r) > 4.0]
ring = loops(depth(playm) > 0.25)[0]
# gates: one onto the lawn side (north-east), one onto the pavement path (south-east)
pc = (sum(x for x, _ in ring) / len(ring), sum(z for _, z in ring) / len(ring))
def gate(dx, dz):
    return max(ring, key=lambda q: (q[0] - pc[0]) * dx + (q[1] - pc[1]) * dz - 0.35 * abs((q[0] - pc[0]) * dz - (q[1] - pc[1]) * dx))
gates = [gate(ca, sa), gate(-sa, ca)]
mint = [simplify(smooth(r, 0.6), 0.12) for r in runs(ring, lambda x, z: all(math.hypot(x - gx, z - gz) > 1.0 for gx, gz in gates))]
far = max(range(len(ring)), key=lambda i: math.hypot(ring[i][0] - ring[0][0], ring[i][1] - ring[0][1]))
surface = simplify(smooth(ring[:far + 1], 0.6), 0.15)[:-1] + simplify(smooth(ring[far:] + [ring[0]], 0.6), 0.15)[:-1]

# --- furniture ---------------------------------------------------------------
# the gravel circle with the flagpole sits at the north-east corner of the main lawn, where the paths meet
def unit(dx, dz): l = math.hypot(dx, dz) or 1; return dx / l, dz / l
ends = {}
for p in paths:
    for q in p:
        if at(block, *q): ends[(R1(q[0]), R1(q[1]))] = ends.get((R1(q[0]), R1(q[1])), 0) + (2 if q not in (p[0], p[-1]) else 1)
ne = (pitch['x'] + ca * pitch['len'] / 2, pitch['z'] + sa * pitch['len'] / 2)
junction = min((q for q, n in ends.items() if n >= 3 and (q[0] - pitch['x']) * ca + (q[1] - pitch['z']) * sa > 0), key=lambda q: math.hypot(q[0] - ne[0], q[1] - ne[1]), default=None)
out = {'generator': 'tools/green_plan.py', 'pitch': {**pitch, 'x': R1(pitch['x']), 'z': R1(pitch['z'])}, 'felled': [[R1(x), R1(z)] for x, z in felled],
       'railings': [{'k': 'black', 'h': 1.0, 'p': [[R2(x), R2(z)] for x, z in r]} for r in black],
       'playground': {'surface': [[R2(x), R2(z)] for x, z in surface], 'gates': [[R1(x), R1(z)] for x, z in gates], 'railings': [{'k': 'mint', 'h': 1.1, 'p': [[R2(x), R2(z)] for x, z in r]} for r in mint]},
       'benches': []}
if junction:
    gx, gz = junction[0] - ca * 4.6, junction[1] - sa * 4.6
    if at(edge, gx, gz) > 2.0:
        out['gravel'] = {'x': R1(gx), 'z': R1(gz), 'r': 3.4}; out['flagpole'] = [R1(gx), R1(gz)]
        out['benches'].append([R1(gx + sa * 2.5), R1(gz - ca * 2.5), R2(-sa), R2(ca)])
    # benches along the path that runs on from the junction through the far half of the Green, facing the path
    spine = max((p for p in paths if any(math.hypot(q[0] - junction[0], q[1] - junction[1]) < 0.3 for q in p)), key=length)
    seg = max(zip(spine, spine[1:]), key=lambda s: math.hypot(s[1][0] - s[0][0], s[1][1] - s[0][1]))
    (ax, az), (bx, bz) = seg; dx, dz = unit(bx - ax, bz - az); sl = math.hypot(bx - ax, bz - az)
    for t, side in ((0.3, 1), (0.62, -1)):
        x, z = ax + dx * sl * t - dz * side * 2.0, az + dz * sl * t + dx * side * 2.0
        if at(lawn, x, z): out['benches'].append([R1(x), R1(z), R2(dz * side), R2(-dx * side)])
with open(OUT, 'w') as f:
    f.write('{\n' + ',\n'.join('  ' + json.dumps(k) + ': ' + json.dumps(v) for k, v in out.items()) + '\n}\n')
print('black railings: %d runs, %.0f m; mint: %d runs, %.0f m; playground outline %d points; benches %d' % (len(black), sum(map(length, black)), len(mint), sum(map(length, mint)), len(surface), len(out['benches'])))
print('wrote', OUT)

if '--png' in sys.argv:
    from PIL import Image, ImageDraw
    sc = 8; rgb = np.zeros(XX.shape + (3,), np.uint8); rgb[:] = (205, 200, 190)
    rgb[wide] = (150, 150, 150); rgb[block] = (150, 150, 150); rgb[lawn] = (120, 175, 100); rgb[playm] = (90, 92, 98)
    img = Image.fromarray(rgb).resize((W_ * sc // 4, H_ * sc // 4), Image.NEAREST); dr = ImageDraw.Draw(img); P = lambda x, z: ((x - X0) * sc, (z - Z0) * sc)
    for r in w['roads']:
        if r['w'] > 2: dr.line([P(*q) for q in r['p']], fill=(80, 80, 85), width=int(r['w'] * sc))
    for b in w['buildings']: dr.polygon([P(*q) for q in b['p']], outline=(120, 80, 60))
    for x, z in trees: dr.ellipse([P(x - 1.2, z - 1.2), P(x + 1.2, z + 1.2)], outline=(200, 0, 0) if (x, z) in felled else (0, 70, 0), width=2)
    for r in black: dr.line([P(*q) for q in r], fill=(0, 0, 0), width=3)
    for r in mint: dr.line([P(*q) for q in r], fill=(60, 220, 170), width=3)
    cs = [(pitch['x'] + u * ca - v * sa, pitch['z'] + u * sa + v * ca) for u, v in ((-pitch['len'] / 2, -pitch['wid'] / 2), (pitch['len'] / 2, -pitch['wid'] / 2), (pitch['len'] / 2, pitch['wid'] / 2), (-pitch['len'] / 2, pitch['wid'] / 2))]
    dr.polygon([P(*c) for c in cs], outline=(255, 255, 255), width=3)
    if 'gravel' in out: g = out['gravel']; dr.ellipse([P(g['x'] - g['r'], g['z'] - g['r']), P(g['x'] + g['r'], g['z'] + g['r'])], outline=(160, 120, 60), width=3)
    for x, z, fx, fz in out['benches']: dr.line([P(x, z), P(x + fx * 1.5, z + fz * 1.5)], fill=(0, 0, 220), width=4)
    img.save(sys.argv[sys.argv.index('--png') + 1])
