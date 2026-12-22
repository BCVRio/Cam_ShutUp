"""The street trees, built in Blender: London plane, oak and flowering cherry.

    python tools/make_trees.py            # draws the leaf textures, then runs Blender on this same file
    python tools/make_trees.py --sheet    # also saves the three leaf textures side by side (leaf_sheet.png)

Each tree is a branching trunk (material 'bark') and a crown of leaf sprays: flat cards carrying a painted sprig of
leaves with a cut-out alpha, radiating from the branch ends round a dark core, with normals that follow the crown so
it shades as one soft mass. Each card is modelled front and back, so the material stays single-sided and both the
browser game and Unreal light it the same way. Output: public/models/prop_tree_{plane,oak,cherry}.glb, the heights
src/props.js expects (13, 11 and 6 m).

Needs Pillow for the textures and Blender 4.2 or later (BLENDER=path to blender.exe if it is not in the usual place)."""
import os, sys, math, random, json, struct

HERE = os.path.dirname(os.path.abspath(__file__)); REPO = os.path.dirname(HERE)
OUT = os.path.join(REPO, 'public', 'models'); WORK = os.path.join(REPO, 'tools', '.trees')
STRIP = 0.06   # the bottom of each leaf texture is solid dark leaf: the crown's cores take their colour there

SPECIES = {
    # H height, cb where the crown starts, rx crown radius, r0 trunk radius, targets branch ends asked for, limbs main
    # boughs, blob radius of a spray cluster, card size of one spray, cards how many
    'plane':  dict(seed=11, H=13.0, cb=4.6, rx=4.4, r0=0.33, targets=22, limbs=5, blob=1.35, card=1.75, cards=520, lean=0.25),
    'oak':    dict(seed=23, H=11.0, cb=3.0, rx=5.0, r0=0.37, targets=24, limbs=6, blob=1.30, card=1.6, cards=540, lean=0.35),
    'cherry': dict(seed=37, H=6.0,  cb=1.9, rx=2.7, r0=0.17, targets=16, limbs=5, blob=0.78, card=1.1, cards=380, lean=0.2),
}

try:
    import bpy
except ImportError:
    bpy = None

# ---------------------------------------------------------------------------------------------------------------------
# stage 1 (plain Python): the leaf textures, the bark at 512, then Blender, then the materials' alpha settings
if bpy is None:
    from PIL import Image, ImageDraw, ImageFilter
    S = 2048

    def rot(p, a): c, s = math.cos(a), math.sin(a); return (p[0] * c - p[1] * s, p[0] * s + p[1] * c)
    def place(poly, base, ang, size): return [(base[0] + rot((x * size, y * size), ang)[0], base[1] - rot((x * size, y * size), ang)[1]) for x, y in poly]
    def shade(c, k): return tuple(max(0, min(255, int(v * k))) for v in c)

    def plane_leaf(rnd):   # five pointed lobes, the tip up the y axis, the stalk at the origin
        pts = [(0.0, 0.0)]; C = (0.0, 0.42); lobes = [(-118, 0.42), (-62, 0.62), (0, 0.72), (62, 0.62), (118, 0.42)]
        for i, (a, l) in enumerate(lobes):
            a0 = math.radians(a); l *= rnd.uniform(0.92, 1.06)
            for da, k in ((-17, 0.6), (-8, 0.78), (0, 1.0), (8, 0.78), (17, 0.6)):
                t = a0 + math.radians(da); pts.append((C[0] + math.sin(t) * l * k, C[1] + math.cos(t) * l * k))
            if i < len(lobes) - 1:
                t = math.radians((a + lobes[i + 1][0]) / 2); pts.append((C[0] + math.sin(t) * 0.26, C[1] + math.cos(t) * 0.26))
        return pts
    def oak_leaf(rnd):     # long, with rounded lobes down each side
        n = 40; side = []
        for i in range(n + 1):
            t = i / n; w = 0.25 * math.sin(math.pi * t ** 0.75) * (1 + 0.34 * math.cos(t * math.pi * 9)) + 0.012
            side.append((w, t))
        return side + [(-x, y) for x, y in reversed(side)]
    def plain_leaf(rnd, wide=0.2):
        n = 16; side = [(wide * math.sin(math.pi * (i / n)) ** 0.8, i / n) for i in range(n + 1)]
        return side + [(-x, y) for x, y in reversed(side)]

    def leaf(d, shape, base, ang, size, col, rnd):
        c = shade(col, rnd.uniform(0.74, 1.16)); c = (c[0] + rnd.randint(-10, 14), c[1], c[2] + rnd.randint(-8, 8))
        d.polygon(place(shape(rnd), base, ang, size), fill=c + (255,))
        rib = shade(c, 1.28) + (255,); tip = place([(0, 0.02), (0, 0.9)], base, ang, size)
        d.line(tip, fill=rib, width=max(2, int(size * 0.022)))
        for k in (0.28, 0.46, 0.64):
            for sx in (-1, 1): d.line(place([(0, k), (sx * 0.17, k + 0.15)], base, ang, size), fill=rib, width=max(1, int(size * 0.012)))

    def blossom(d, at, r, rnd):
        a0 = rnd.uniform(0, 6.28); col = rnd.choice([(255, 214, 228), (250, 190, 212), (255, 232, 240), (244, 172, 200)])
        for k in range(5):
            a = a0 + k * 1.2566; cx, cy = at[0] + math.cos(a) * r * 0.55, at[1] + math.sin(a) * r * 0.55
            d.ellipse([cx - r * 0.5, cy - r * 0.5, cx + r * 0.5, cy + r * 0.5], fill=shade(col, rnd.uniform(0.93, 1.03)) + (255,))
        d.ellipse([at[0] - r * 0.2, at[1] - r * 0.2, at[0] + r * 0.2, at[1] + r * 0.2], fill=(214, 96, 140, 255))

    def twig(d, a, b, w0, w1, col, rnd, bend=0.0):
        """A tapering line from a to b; returns points along it with the direction there."""
        n = 14; out = []; mx, my = -(b[1] - a[1]), (b[0] - a[0])
        for i in range(n + 1):
            t = i / n; k = math.sin(t * math.pi) * bend
            out.append((a[0] + (b[0] - a[0]) * t + mx * k, a[1] + (b[1] - a[1]) * t + my * k))
        for i in range(n): d.line([out[i], out[i + 1]], fill=col + (255,), width=max(2, int(w0 + (w1 - w0) * i / n)))
        return [(out[i], math.atan2(out[i + 1][0] - out[i][0], -(out[i + 1][1] - out[i][1]))) for i in range(n)]

    def sprig(kind):
        rnd = random.Random({'plane': 5, 'oak': 9, 'cherry': 14}[kind])
        green = {'plane': (98, 142, 58), 'oak': (70, 112, 44), 'cherry': (112, 128, 62)}[kind]
        im = Image.new('RGBA', (S, S), (0, 0, 0, 0)); d = ImageDraw.Draw(im)
        top = S * (1 - STRIP); wood = (74, 58, 42)
        stems = [twig(d, (S * 0.5, top - 4), (S * 0.5 + rnd.uniform(-60, 60), S * 0.13), 26, 8, wood, rnd, 0.05)]
        for t, sx in ((0.2, -1), (0.34, 1), (0.5, -1), (0.62, 1)):   # side shoots fill the corners of the card
            p, a = stems[0][int(t * 14)]; ang = a + sx * rnd.uniform(0.7, 1.0); ln = S * rnd.uniform(0.3, 0.42) * (1.1 - t * 0.5)
            stems.append(twig(d, p, (p[0] + math.sin(ang) * ln, p[1] - math.cos(ang) * ln), 14, 5, wood, rnd, sx * 0.08))
        if kind == 'cherry':
            for st in stems:
                for i, (p, a) in enumerate(st):
                    if i % 5 == 2: leaf(d, lambda r: plain_leaf(r, 0.2), p, a + rnd.choice((-1, 1)) * rnd.uniform(0.7, 1.2), S * rnd.uniform(0.09, 0.13), green, rnd)
            for st in stems:
                for i, (p, a) in enumerate(st):
                    if i < 1: continue
                    for _ in range(4 if st is stems[0] else 3):
                        q = (p[0] + rnd.gauss(0, S * 0.045), p[1] + rnd.gauss(0, S * 0.045))
                        if 30 < q[0] < S - 30 and 30 < q[1] < top - 20: blossom(d, q, S * rnd.uniform(0.026, 0.04), rnd)
        else:
            shape = plane_leaf if kind == 'plane' else oak_leaf; size = (0.2, 0.27) if kind == 'plane' else (0.2, 0.28)
            todo = []
            for st in stems:
                step = 3 if st is stems[0] else 2
                for i, (p, a) in enumerate(st):
                    if i % step == 1 or i == len(st) - 1:
                        end = i == len(st) - 1; sd = 1 if (i // step) % 2 else -1
                        todo.append((p, a + (rnd.uniform(-0.2, 0.2) if end else sd * rnd.uniform(0.6, 1.25)), S * rnd.uniform(*size)))
                        if not end and rnd.random() < 0.55: todo.append((p, a - sd * rnd.uniform(0.6, 1.2), S * rnd.uniform(*size) * 0.85))
            rnd.shuffle(todo)
            for p, a, s in todo:
                # keep the whole leaf on the card, clear of the strip
                tipx, tipy = p[0] + math.sin(a) * s, p[1] - math.cos(a) * s
                if not (s * 0.3 < tipx < S - s * 0.3 and s * 0.2 < tipy < top - 10): s *= 0.7
                leaf(d, shape, p, a, s, green, rnd)
        d.rectangle([0, int(top) + 8, S, S], fill=(shade(green, 0.62) if kind != 'cherry' else (188, 120, 146)) + (255,))
        # colour everywhere (so the cut-out edge never shows a dark fringe), alpha kept apart
        bg = Image.new('RGB', (S, S), shade(green, 0.9) if kind != 'cherry' else (246, 196, 214)); bg.paste(im, mask=im.getchannel('A'))
        soft = bg.filter(ImageFilter.GaussianBlur(10)); soft.paste(im, mask=im.getchannel('A'))
        rgb = soft.resize((1024, 1024), Image.LANCZOS); a = im.getchannel('A').resize((1024, 1024), Image.LANCZOS)
        out = Image.merge('RGBA', (*rgb.split(), a)); cover = a.resize((1, 1), Image.BOX).getpixel((0, 0)) / 255
        return out, cover

    def patch_glb(path):
        """Leaves: cut-out alpha (never blended), single-sided. Blender's exporter picks these from its own node rules."""
        with open(path, 'rb') as f: d = f.read()
        n = struct.unpack_from('<I', d, 12)[0]; j = json.loads(d[20:20 + n]); rest = d[20 + n:]
        for m in j['materials']:
            m['doubleSided'] = False; p = m.setdefault('pbrMetallicRoughness', {}); p['metallicFactor'] = 0.0
            if m['name'].startswith('leaves'): m['alphaMode'] = 'MASK'; m['alphaCutoff'] = 0.42; p['roughnessFactor'] = 0.72
            else: m.pop('alphaMode', None); p['roughnessFactor'] = 0.95
        js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * (-len(js) % 4)
        body = struct.pack('<II', len(js), 0x4E4F534A) + js + rest
        with open(path, 'wb') as f: f.write(d[:8] + struct.pack('<I', 12 + len(body)) + body)
        tris = sum(j['accessors'][pr['indices']]['count'] // 3 for me in j['meshes'] for pr in me['primitives'])
        return tris, [m['name'] for m in j['materials']]

    os.makedirs(WORK, exist_ok=True)
    sheet = []
    for kind in SPECIES:
        im, cover = sprig(kind); im.save(os.path.join(WORK, 'leaves_%s.png' % kind), optimize=True); sheet.append(im)
        print('leaves_%s.png: %d%% covered' % (kind, round(cover * 100)))
    for name in ('bark', 'bark_n'):
        Image.open(os.path.join(REPO, 'public', 'textures', name + '.jpg')).convert('RGB').resize((512, 512), Image.LANCZOS).save(os.path.join(WORK, name + '.jpg'), quality=88)
    if '--sheet' in sys.argv:
        sh = Image.new('RGB', (1024 * 3, 1024), (150, 170, 200))
        for i, im in enumerate(sheet): sh.paste(im, (i * 1024, 0), im)
        sh.save(os.path.join(WORK, 'leaf_sheet.png')); print('sheet:', os.path.join(WORK, 'leaf_sheet.png'))
    import subprocess, glob
    blender = os.environ.get('BLENDER') or next(iter(sorted(glob.glob('C:/Program Files/Blender Foundation/Blender */blender.exe'), reverse=True)), 'blender')
    r = subprocess.run([blender, '-b', '--factory-startup', '-P', os.path.abspath(__file__), '--', OUT, WORK], capture_output=True, text=True)
    lines = [l for l in (r.stdout + r.stderr).splitlines() if l.startswith('tree ') or 'Error' in l or 'Traceback' in l or l.startswith('  File')]
    print('\n'.join(lines))
    if r.returncode != 0 or not any(l.startswith('tree ') for l in lines): print(r.stdout[-3000:], r.stderr[-3000:]); sys.exit('Blender failed')
    for kind in SPECIES:
        p = os.path.join(OUT, 'prop_tree_%s.glb' % kind); tris, mats = patch_glb(p)
        print('%s: %d triangles, %.2f MB, materials %s' % (os.path.basename(p), tris, os.path.getsize(p) / 1e6, mats))
    sys.exit(0)

# ---------------------------------------------------------------------------------------------------------------------
# stage 2 (inside Blender): the trees
import bmesh
from mathutils import Vector

OUT, WORK = sys.argv[sys.argv.index('--') + 1:][:2]

def unit_ball(rnd):
    while True:
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1)))
        if 0.05 < v.length < 1: return v.normalized()

def curve(a, b, bulge, n, rnd, wob):
    c = (a + b) / 2 + Vector((0, 0, bulge)); out = []
    for i in range(n + 1):
        t = i / n; p = a * (1 - t) ** 2 + c * (2 * (1 - t) * t) + b * t * t
        if 0 < i < n: p = p + unit_ball(rnd) * wob
        out.append(p)
    return out

class Mesh:
    def __init__(self): self.v = []; self.f = []; self.uv = []; self.n = []
    def tube(self, pts, r0, r1, sides, flare=0.0):
        """A tapering tube along pts, closed at the tip; u runs round it, v up it (one repeat every 2.2 m)."""
        rings = []; length = 0.0; ref = Vector((1, 0, 0)); wrap = max(1, round(r0 * 3.2))   # bark repeats round the tube
        for i, p in enumerate(pts):
            d = (pts[min(i + 1, len(pts) - 1)] - pts[max(i - 1, 0)]).normalized()
            x = (ref - d * ref.dot(d)); x = x.normalized() if x.length > 1e-4 else d.orthogonal().normalized(); y = d.cross(x); ref = x
            if i: length += (p - pts[i - 1]).length
            t = i / (len(pts) - 1); r = r0 + (r1 - r0) * t
            if flare and i == 0: r *= 1 + flare
            if flare and i == 1: r *= 1 + flare * 0.25
            base = len(self.v)
            for k in range(sides + 1):   # the seam's vertex is doubled so the bark wraps cleanly
                a = k / sides * math.tau; o = x * math.cos(a) + y * math.sin(a)
                self.v.append(p + o * r); self.n.append(o); self.uv.append((k / sides * wrap, length / 2.2))
            rings.append(base)
        for i in range(len(rings) - 1):
            for k in range(sides): a, b = rings[i] + k, rings[i + 1] + k; self.f.append((a, a + 1, b + 1, b))
        tip = len(self.v); self.v.append(pts[-1] + (pts[-1] - pts[-2]).normalized() * r1); self.n.append((pts[-1] - pts[-2]).normalized()); self.uv.append((0.5, length / 2.2))
        for k in range(sides): self.f.append((rings[-1] + k, rings[-1] + k + 1, tip))
    def build(self, name, mat):
        me = bpy.data.meshes.new(name); me.from_pydata([tuple(p) for p in self.v], [], self.f); me.update()
        for p in me.polygons: p.use_smooth = True
        uvl = me.uv_layers.new(name='UVMap')
        for l in me.loops: uvl.data[l.index].uv = self.uv[l.vertex_index]
        me.normals_split_custom_set_from_vertices([tuple(Vector(n).normalized()) for n in self.n])
        me.materials.append(mat); ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob

def material(name, base, normal=None):
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    tex = nt.nodes.new('ShaderNodeTexImage'); tex.image = bpy.data.images.load(base); nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    if name.startswith('leaves'): nt.links.new(tex.outputs['Alpha'], bsdf.inputs['Alpha'])
    if normal:
        nt2 = nt.nodes.new('ShaderNodeTexImage'); nt2.image = bpy.data.images.load(normal); nt2.image.colorspace_settings.name = 'Non-Color'
        nm = nt.nodes.new('ShaderNodeNormalMap'); nt.links.new(nt2.outputs['Color'], nm.inputs['Color']); nt.links.new(nm.outputs['Normal'], bsdf.inputs['Normal'])
    bsdf.inputs['Roughness'].default_value = 0.9; bsdf.inputs['Metallic'].default_value = 0.0
    return m

def tree(kind, P):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    rnd = random.Random(P['seed']); H, cb, rx, r0 = P['H'], P['cb'], P['rx'], P['r0']
    wood = Mesh(); crown = Mesh()
    # the crown: an ellipsoid over the trunk, its branch ends spread evenly round it
    top = H - P['card'] * 0.45; rz = (top - cb) / 2 * 1.02; centre = Vector((rnd.uniform(-1, 1) * P['lean'], rnd.uniform(-1, 1) * P['lean'], cb + rz * 0.92))
    fork = cb + (top - cb) * 0.2
    trunk = curve(Vector((0, 0, 0)), Vector((centre.x * 0.5, centre.y * 0.5, fork)), 0.0, 6, rnd, r0 * 0.25)
    wood.tube(trunk, r0, r0 * 0.62, 10, flare=0.4)
    targets = []
    for i in range(P['targets']):
        z = 1 - 2 * (i + 0.5) / P['targets']; a = i * 2.39996 + rnd.uniform(-0.25, 0.25); r = math.sqrt(max(0, 1 - z * z))
        if z < -0.42: continue
        k = rnd.uniform(0.74, 0.97); edge = (rx - P['card'] * 0.55) / rx
        targets.append(centre + Vector((math.cos(a) * r * rx * edge * k, math.sin(a) * r * rx * edge * k, z * (rz - P['card'] * 0.4) * k)))
    targets.sort(key=lambda p: math.atan2(p.y - centre.y, p.x - centre.x))
    L = P['limbs']; groups = [targets[i * len(targets) // L:(i + 1) * len(targets) // L] for i in range(L)]
    blobs = [(centre + Vector((0, 0, rz * 0.15)), P['blob'] * 1.25)]
    for g in groups:
        if not g: continue
        mid = sum(g, Vector()) / len(g); t = rnd.uniform(0.55, 1.0); at = trunk[-2] + (trunk[-1] - trunk[-2]) * t
        end = at + (mid - at) * 0.56; limb = curve(at, end, (end - at).length * 0.12, 5, rnd, r0 * 0.3)
        wood.tube(limb, r0 * 0.46, r0 * 0.24, 7)
        blobs.append((end + Vector((0, 0, P['blob'] * 0.3)), P['blob'] * 0.9))
        for p in g:
            src = limb[rnd.choice((3, 4, 5))]; tw = curve(src, p, (p - src).length * rnd.uniform(0.02, 0.14), 4, rnd, r0 * 0.2)
            wood.tube(tw, r0 * 0.2, r0 * 0.05, 5)
            blobs.append((p, P['blob'] * rnd.uniform(0.88, 1.15)))
    # leaves: sprays radiating from each branch end round a dark core
    radii = Vector((rx, rx, rz))
    def crown_normal(p):
        q = p - centre; n = Vector((q.x / radii.x, q.y / radii.y, q.z / radii.z)); n = n.normalized() if n.length > 1e-3 else Vector((0, 0, 1))
        return (n * 0.8 + Vector((0, 0, 0.35))).normalized()
    ico = bmesh.new(); bmesh.ops.create_icosphere(ico, subdivisions=1, radius=1.0)
    iv = [v.co.copy() for v in ico.verts]; ifc = [[v.index for v in f.verts] for f in ico.faces]; ico.free()
    for c, r in blobs:
        base = len(crown.v)
        for q in iv:
            p = c + Vector((q.x, q.y, q.z * 0.8)) * r * 0.36 * rnd.uniform(0.85, 1.1)
            crown.v.append(p); crown.n.append(crown_normal(p)); crown.uv.append((rnd.uniform(0.1, 0.9), STRIP * 0.35))
        for f in ifc: crown.f.append(tuple(base + i for i in f))
    per = P['cards'] / sum(r * r for _, r in blobs)
    for c, r in blobs:
        for _ in range(max(6, round(per * r * r))):
            d = unit_ball(rnd)
            if d.z < -0.35 and rnd.random() < 0.75: d.z = -d.z
            start = c + Vector((d.x, d.y, d.z * 0.8)) * r * rnd.uniform(0.2, 0.55)
            axis = (d + unit_ball(rnd) * 0.45 + Vector((0, 0, -0.22))).normalized(); s = P['card'] * rnd.uniform(0.78, 1.18)
            side = axis.cross(unit_ball(rnd)); side = side.normalized() if side.length > 1e-3 else axis.orthogonal().normalized()
            quad = [start - side * s / 2, start + side * s / 2, start + axis * s + side * s / 2, start + axis * s - side * s / 2]
            u0, u1 = (0.0, 1.0) if rnd.random() < 0.5 else (1.0, 0.0); uvs = [(u0, STRIP + 0.012), (u1, STRIP + 0.012), (u1, 1.0), (u0, 1.0)]
            for order in ((0, 1, 2, 3), (3, 2, 1, 0)):   # front and back, sharing the crown's normal
                base = len(crown.v)
                for i in order: crown.v.append(quad[i]); crown.n.append(crown_normal(quad[i])); crown.uv.append(uvs[i])
                crown.f.append((base, base + 1, base + 2, base + 3))
    wood.build('trunk', material('bark', os.path.join(WORK, 'bark.jpg'), os.path.join(WORK, 'bark_n.jpg')))
    crown.build('crown', material('leaves_' + kind, os.path.join(WORK, 'leaves_%s.png' % kind)))
    lo = min(p.z for p in wood.v); hi = max(p.z for p in crown.v); wide = max(max(abs(p.x), abs(p.y)) for p in crown.v)
    path = os.path.join(OUT, 'prop_tree_%s.glb' % kind)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', export_yup=True, export_apply=True, export_normals=True, export_tangents=False, export_materials='EXPORT', export_image_format='AUTO')
    print('tree %s: %.1f m tall (ground %.2f), crown %.1f m across, %d branch ends, %d faces of bark, %d of leaves' % (kind, hi - lo, lo, wide * 2, len(blobs), len(wood.f), len(crown.f)))

for kind, P in SPECIES.items(): tree(kind, P)
