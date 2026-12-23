// Map renderer: builds the SE London open world from public/maps/selondon.json (OpenStreetMap + elevation).
import { THREE, CFG, Q, scene, MAT, TEX, seededRandom, clamp, QU, setupMaterial, cutouts } from './core.js';
import { circleSegmentPush } from './ball.js';
import { buildStreets, ROAD_LIFT, PAVE_LIFT } from './streets.js';

export const world = { data: null, grid: null, surface: null, flat: [], signs: [], lamps: [], bounds: { x0: -940, x1: 940, z0: -780, z1: 780 } };
const CELL = 24;
export const segGrid = new Map(), polyGrid = new Map(), circleGrid = new Map();
const key = (cx, cz) => cx * 100000 + cz;
const cellOf = (v) => Math.floor(v / CELL);
export function gridAdd(grid, minx, minz, maxx, maxz, item) {
  for (let cx = cellOf(minx); cx <= cellOf(maxx); cx++) for (let cz = cellOf(minz); cz <= cellOf(maxz); cz++) { const k = key(cx, cz); let a = grid.get(k); if (!a) grid.set(k, (a = [])); a.push(item); }
}
export const segments = [];   // {ax,az,bx,bz, h, kind}
export const circles = [];    // {x,z,r, h}
export const polys = [];      // building footprints {p, minx.., h, y}

// ---------------------------------------------------------------------------
// Elevation (bilinear) + flattened zones + surface raster
// ---------------------------------------------------------------------------
let E = null;
export function terrainRaw(x, z) {
  if (!E) return 0;
  const u = clamp((x - E.x0) / (E.x1 - E.x0), 0, 1) * (E.cols - 1), v = clamp((z - E.z0) / (E.z1 - E.z0), 0, 1) * (E.rows - 1);
  const i = Math.min(E.cols - 2, Math.floor(u)), j = Math.min(E.rows - 2, Math.floor(v)), fu = u - i, fv = v - j;
  // rows are south→north in the source (row 0 = lat0 = south); z0 is the north edge, so flip
  const row = (jj) => E.rows - 1 - jj;
  const h00 = E.elev[row(j) * E.cols + i], h10 = E.elev[row(j) * E.cols + i + 1], h01 = E.elev[row(j + 1) * E.cols + i], h11 = E.elev[row(j + 1) * E.cols + i + 1];
  return (h00 * (1 - fu) + h10 * fu) * (1 - fv) + (h01 * (1 - fu) + h11 * fu) * fv - E.base;
}
export function terrainHeight(x, z) {
  let y = terrainRaw(x, z);
  for (const f of world.flat) {
    const d = Math.hypot(x - f.x, z - f.z);
    if (d < f.r + f.blend) { const t = d < f.r ? 1 : 1 - (d - f.r) / f.blend; const s = t * t * (3 - 2 * t); y = y * (1 - s) + f.y * s; }
  }
  return y;
}
export function addFlatZone(x, z, r, blend = 18) { const y = terrainRaw(x, z); world.flat.push({ x, z, r, blend, y }); return y; }

export const SURF = { urban: 0, park: 1, road: 2, pavement: 3, astro: 4, court: 5, cemetery: 6, water: 7, school: 8, rail: 9 };
const SURF_NAME = ['grass', 'grass', 'hard', 'hard', 'astro', 'hard', 'grass', 'water', 'hard', 'hard'];
const RASTER = 2;   // metres per cell
let RW = 0, RH = 0, raster = null;
function rasterIndex(x, z) { const i = Math.floor((x - world.bounds.x0) / RASTER), j = Math.floor((z - world.bounds.z0) / RASTER); if (i < 0 || j < 0 || i >= RW || j >= RH) return -1; return j * RW + i; }
export function surfaceAt(x, z) { const i = rasterIndex(x, z); return i < 0 ? 0 : raster[i]; }
export function groundAt(x, z) {
  const s = surfaceAt(x, z);
  const raise = s === SURF.road ? ROAD_LIFT : s === SURF.pavement ? PAVE_LIFT : s === SURF.astro || s === SURF.court ? 0.08 : world.hard && world.hard(x, z) ? 0.07 : 0;
  return { y: terrainHeight(x, z) + raise, surface: SURF_NAME[s] };
}
function pointInPoly(x, z, p) {
  let inside = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; }
  return inside;
}
function rasterPoly(p, code) {
  let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9;
  for (const [x, z] of p) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
  for (let z = minz; z <= maxz; z += RASTER) for (let x = minx; x <= maxx; x += RASTER) if (pointInPoly(x, z, p)) { const i = rasterIndex(x, z); if (i >= 0) raster[i] = code; }
}
function rasterLine(p, w, code) {
  const hw = w / 2;
  for (let s = 0; s < p.length - 1; s++) {
    const [ax, az] = p[s], [bx, bz] = p[s + 1];
    const minx = Math.min(ax, bx) - hw, maxx = Math.max(ax, bx) + hw, minz = Math.min(az, bz) - hw, maxz = Math.max(az, bz) + hw;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    for (let z = minz; z <= maxz; z += RASTER) for (let x = minx; x <= maxx; x += RASTER) {
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1); const cx = ax + dx * t, cz = az + dz * t;
      if (Math.hypot(x - cx, z - cz) <= hw) { const i = rasterIndex(x, z); if (i >= 0) raster[i] = code; }
    }
  }
}

// ---------------------------------------------------------------------------
// Geometry helpers
// ---------------------------------------------------------------------------
function mergeGeometries(list) {
  // minimal merge (positions, normals, uvs, colors optional)
  let vcount = 0, icount = 0, hasColor = false;
  for (const g of list) { vcount += g.attributes.position.count; icount += g.index ? g.index.count : g.attributes.position.count; if (g.attributes.color) hasColor = true; }
  const pos = new Float32Array(vcount * 3), nor = new Float32Array(vcount * 3), uv = new Float32Array(vcount * 2), col = hasColor ? new Float32Array(vcount * 3) : null, idx = new Uint32Array(icount);
  let vo = 0, io = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, vo * 3); nor.set(g.attributes.normal.array, vo * 3); uv.set(g.attributes.uv.array, vo * 2);
    if (col) { if (g.attributes.color) col.set(g.attributes.color.array, vo * 3); else col.fill(1, vo * 3, (vo + n) * 3); }
    if (g.index) for (let i = 0; i < g.index.count; i++) idx[io + i] = g.index.array[i] + vo; else for (let i = 0; i < n; i++) idx[io + i] = i + vo;
    io += g.index ? g.index.count : n; vo += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (col) out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
export function addMerged(list, mat, shadow = true, receive = true) {
  if (!list.length) return null;
  const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = shadow; m.receiveShadow = receive; m.frustumCulled = true; scene.add(m); return m;
}
// a polyline with no stretch longer than `max`: what lies on the ground follows it between the map's own points
export function dense(p, max = 4) {
  const o = [p[0]];
  for (let i = 1; i < p.length; i++) { const [ax, az] = p[i - 1], [bx, bz] = p[i]; const n = Math.ceil(Math.hypot(bx - ax, bz - az) / max) || 1; for (let k = 1; k < n; k++) o.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); o.push(p[i]); }
  return o;
}
// quad strip ribbon along a polyline at terrain height + lift; uv u along length/uvLen, v 0..1
export function ribbon(p, w, lift, uvLen = 4, yFn = null, flatY = null) {
  if (flatY === null && p.length > 1) p = dense(p);
  const hw = w / 2; const positions = [], normals = [], uvs = [], index = [];
  let dist = 0;
  for (let i = 0; i < p.length; i++) {
    const [x, z] = p[i];
    let dx, dz;
    if (i === 0) { dx = p[1][0] - x; dz = p[1][1] - z; } else if (i === p.length - 1) { dx = x - p[i - 1][0]; dz = z - p[i - 1][1]; }
    else { const ax = x - p[i - 1][0], az = z - p[i - 1][1], bx = p[i + 1][0] - x, bz = p[i + 1][1] - z; const la = Math.hypot(ax, az) || 1, lb = Math.hypot(bx, bz) || 1; dx = ax / la + bx / lb; dz = az / la + bz / lb; }
    const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
    const nx = -dz, nz = dx;
    if (i > 0) dist += Math.hypot(x - p[i - 1][0], z - p[i - 1][1]);
    for (const s of [-1, 1]) {
      const vx = x + nx * hw * s, vz = z + nz * hw * s;
      const y = flatY !== null ? flatY : (yFn ? yFn(vx, vz) : terrainHeight(vx, vz)) + lift;
      positions.push(vx, y, vz); normals.push(0, 1, 0); uvs.push(dist / uvLen, s < 0 ? 0 : 1);
    }
    if (i > 0) { const b = i * 2; index.push(b - 2, b - 1, b, b - 1, b + 1, b); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(index);
  return g;
}
export function disc(x, z, r, lift, segs = 10) {
  const g = new THREE.CircleGeometry(r, segs); g.rotateX(-Math.PI / 2);
  const pos = g.attributes.position; for (let i = 0; i < pos.count; i++) pos.setY(i, terrainHeight(x + pos.getX(i), z + pos.getZ(i)) + lift);
  g.translate(x, 0, z);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * r / 2, uv.getY(i) * r / 2);
  return g;
}
function polygonFlat(p, y, uvScale = 0.25) {
  const shape = new THREE.Shape(p.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape); g.rotateX(-Math.PI / 2); g.translate(0, y, 0);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * uvScale, uv.getY(i) * uvScale);
  return g;
}
function boxBetween(ax, ay, az, bx, by, bz, w, h) {
  const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz) || 0.01;
  const g = new THREE.BoxGeometry(len, h, w);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len / 2, uv.getY(i) * h / 2);
  g.rotateY(-Math.atan2(dz, dx)); g.translate((ax + bx) / 2, (ay + by) / 2 + h / 2, (az + bz) / 2);
  return g;
}

// ---------------------------------------------------------------------------
// Builders
// ---------------------------------------------------------------------------
function buildTerrain() {
  const b = world.bounds; const W = b.x1 - b.x0, H = b.z1 - b.z0;
  const step = 4; const sx = Math.round(W / step), sz = Math.round(H / step);
  const geo = new THREE.PlaneGeometry(W, H, sx, sz); geo.rotateX(-Math.PI / 2); geo.translate((b.x0 + b.x1) / 2, 0, (b.z0 + b.z1) / 2);
  const pos = geo.attributes.position, col = new Float32Array(pos.count * 3);
  const cUrban = new THREE.Color(0x8fb06a), cPark = new THREE.Color(0x7fc25a), cRoad = new THREE.Color(0x56585c), cPave = new THREE.Color(0x9b9c9e), cAstro = new THREE.Color(0x3fbf4a), cCourt = new THREE.Color(0x6d7378), cCem = new THREE.Color(0x5f8f55), cWater = new THREE.Color(0x3e7fcf), cSchool = new THREE.Color(0x9a9a92), cRail = new THREE.Color(0x7d7668);
  const table = [cUrban, cPark, cRoad, cPave, cAstro, cCourt, cCem, cWater, cSchool, cRail];
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    pos.setY(i, terrainHeight(x, z));
    c.copy(table[surfaceAt(x, z)]);
    const n = 0.94 + ((Math.sin(x * 0.37) * Math.cos(z * 0.29)) * 0.5 + 0.5) * 0.1; c.multiplyScalar(n);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * W / 3, uv.getY(i) * H / 3);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3)); geo.computeVertexNormals();
  const m = new THREE.Mesh(geo, MAT.ground); m.receiveShadow = true; scene.add(m);
  // outer skirt so the edge of the map doesn't show the void
  const skirt = new THREE.Mesh(new THREE.PlaneGeometry(W * 4, H * 4), new THREE.MeshStandardMaterial({ color: 0x86a862, roughness: 1 }));
  let minY = 1e9; const pa = geo.attributes.position; for (let i = 0; i < pa.count; i++) minY = Math.min(minY, pa.getY(i));
  skirt.rotation.x = -Math.PI / 2; skirt.position.y = minY - 0.6; skirt.receiveShadow = true; scene.add(skirt);
}

function buildRail(d) {
  const ballast = [], rails = [], decks = [];
  for (const r of d.rail) {
    if (r.p.length < 2) continue;
    const lift = r.b ? 5.5 : 0.3;
    if (r.b) { decks.push(ribbon(r.p, 9, lift - 0.9, 4)); decks.push(ribbon(r.p, 9.4, lift - 1.4, 4)); }
    ballast.push(ribbon(r.p, 7, lift, 4));
    const off = (p, o) => p.map(([x, z], i) => { const q = p[Math.min(p.length - 1, i + 1)], pr = p[Math.max(0, i - 1)]; let dx = q[0] - pr[0], dz = q[1] - pr[1]; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l; return [x - dz * o, z + dx * o]; });
    for (const o of [-0.72, 0.72]) rails.push(ribbon(off(r.p, o), 0.14, lift + 0.22, 4));
  }
  addMerged(ballast, MAT.ballast, false, true); addMerged(rails, MAT.rail, false, false); addMerged(decks, MAT.concrete, true, true);
}

function buildBuildings(d) {
  const lists = { terrace: [], terraceB: [], terraceC: [], terraceMod: [], shopfront: [], flats: [], brick: [], concrete: [], stone: [] }; const roofs = [];
  world.modules = []; const roofsMod = [], roofsFlat = [];
  const shopPts = d.pois.filter((p) => p.n && (p.k.startsWith('shop:') || p.k === 'cafe' || p.k === 'restaurant' || p.k === 'pub' || p.k === 'fast_food')); let styleSeed = 0;
  const rnd = seededRandom(42);
  const tint = new THREE.Color();
  // photo facades: each is a texture spanning a left-right line on the map, as seen from the street. A wall edge that
  // lies along that line (midpoint within 2 m of it, direction within 45 degrees, three quarters of it inside the span)
  // and faces the street the photo was taken from is textured by its position along it, and the building takes the
  // facade's measured height instead of the map's guess. A wall facing the other way would get the photo mirrored,
  // which the exporter corrects by negating u, and a clamped texture then smears one column across the whole wall.
  const facades = (world.facades || []).map((f) => { const ex = f.right[0] - f.left[0], ez = f.right[1] - f.left[1]; const len = Math.hypot(ex, ez) || 1; return { ...f, ex: ex / len, ez: ez / len, len }; });
  const photoLists = {}, photoMats = {};
  const facadeFor = (ax, az, bx, bz, cx, cz) => {
    const dl = Math.hypot(bx - ax, bz - az); if (dl < 0.3) return null;
    const mx0 = (ax + bx) / 2, mz0 = (az + bz) / 2;
    let nx = -(bz - az) / dl, nz = (bx - ax) / dl;   // outward: away from the footprint's centre
    if (nx * (cx - mx0) + nz * (cz - mz0) > 0) { nx = -nx; nz = -nz; }
    for (const f of facades) {
      if (Math.abs(((bx - ax) * f.ex + (bz - az) * f.ez) / dl) < 0.7) continue;
      if (f.ex * nz - f.ez * nx < 0.5) continue;   // the viewer's right along this wall must be the facade's left-to-right
      const mx = mx0 - f.left[0], mz = mz0 - f.left[1];
      if (Math.abs(mx * f.ez - mz * f.ex) > 2.0) continue;
      const ua = (ax - f.left[0]) * f.ex + (az - f.left[1]) * f.ez, ub = (bx - f.left[0]) * f.ex + (bz - f.left[1]) * f.ez;
      const inside = Math.min(Math.max(ua, ub), f.len) - Math.max(Math.min(ua, ub), 0);
      if (inside < 0.75 * dl) continue;
      return { f, ua: ua / f.len, ub: ub / f.len };
    }
    return null;
  };
  const photoMat = (f) => {
    if (!photoMats[f.name]) {
      const t = new THREE.TextureLoader().load('./public/' + f.texture); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
      photoMats[f.name] = new THREE.MeshStandardMaterial({ map: t, roughness: 0.92, name: 'photo_' + f.name }); photoLists[f.name] = [];
    }
    return photoMats[f.name];
  };
  for (const b of d.buildings) {
    const p = b.p; if (p.length < 3) continue;
    if (anyIn(p, 6)) continue;
    let minY = 1e9; for (const [x, z] of p) minY = Math.min(minY, terrainHeight(x, z));
    const pcx = p.reduce((s, q) => s + q[0], 0) / p.length, pcz = p.reduce((s, q) => s + q[1], 0) / p.length;
    const photo = facades.length ? p.map(([ax, az], i) => { const [bx, bz] = p[(i + 1) % p.length]; return facadeFor(ax, az, bx, bz, pcx, pcz); }) : null;
    let photoH = 0; if (photo) for (const m of photo) if (m) photoH = Math.max(photoH, m.f.height);
    const rf = b.roof || null; const base = minY - 2.5, top = minY + (photoH || (rf ? rf[0] : b.h));
    let matKey = b.k === 'flats' ? 'flats' : b.k === 'terrace' || b.k === 'commercial' ? 'terrace' : b.k === 'church' ? 'stone' : b.k === 'school' || b.k === 'civic' ? 'brick' : b.k === 'shed' ? 'concrete' : 'concrete';
    if (matKey === 'terrace') {
      // shops get a shopfront; the rest of the terraces alternate between three street styles so rows don't repeat
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
      const isShop = b.k === 'commercial' || shopPts.some((q) => Math.hypot(q.x - cx, q.z - cz) < Math.max(9, Math.sqrt(b.a || 60) * 0.7));
      matKey = isShop ? 'shopfront' : ['terrace', 'terraceB', 'terraceC'][(styleSeed++) % 3];
      // regular rows become modelled house modules up close (the textured box stays for the distance)
      if (Q() && !isShop && b.k === 'terrace' && !photoH) {
        const r = pitchRect(p); const ratio = polyArea(p) / (r.len * r.wid);
        if (ratio > 0.78 && r.wid >= 6 && r.wid <= 14 && r.len >= 4.5 && r.len <= 120) {
          const nd = nearestRoadInfo(d, r.x, r.z); const vx = -Math.sin(r.ang), vz = Math.cos(r.ang); const side = Math.sign((nd.px - r.x) * vx + (nd.pz - r.z) * vz) || 1;
          world.modules.push({ x: r.x, z: r.z, ang: r.ang, len: r.len, wid: r.wid, h: rf ? rf[0] + (rf[1] || 1.6) : b.h, base: minY - 0.05, front: [vx * side, vz * side], style: styleSeed % 2 });
          matKey = 'terraceMod';
        }
      }
    }
    const positions = [], normals = [], uvs = [], index = [], colors = [];
    const warm = rnd(); tint.setHSL(0.09 + warm * 0.04, 0.35 + rnd() * 0.25, 0.5 + rnd() * 0.22);
    let vi = 0;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length];
      const len = Math.hypot(bx - ax, bz - az); if (len < 0.3) continue;
      const nx = (bz - az) / len, nz = -(bx - ax) / len;   // outward for CCW in x/z with z south? we fix via doubleSide-free test below
      const m = photo && photo[i];
      if (m) {
        // one quad of its own in the photo's material: u along the facade, v 0 at the ground and 1 at the facade's top
        const vb = -2.5 / m.f.height, vt = (top - minY) / m.f.height;
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute([ax, base, az, bx, base, bz, bx, top, bz, ax, top, az], 3));
        g.setAttribute('normal', new THREE.Float32BufferAttribute([nx, 0, nz, nx, 0, nz, nx, 0, nz, nx, 0, nz], 3));
        g.setAttribute('uv', new THREE.Float32BufferAttribute([m.ua, vb, m.ub, vb, m.ub, vt, m.ua, vt], 2));
        g.setIndex([0, 1, 2, 0, 2, 3]); photoMat(m.f); photoLists[m.f.name].push(g);
        continue;
      }
      const uw = len / 7.6, vh = (top - base) / 6.6, v0 = -2.5 / 6.6;
      positions.push(ax, base, az, bx, base, bz, bx, top, bz, ax, top, az);
      for (let k = 0; k < 4; k++) { normals.push(nx, 0, nz); colors.push(tint.r, tint.g, tint.b); }
      uvs.push(0, v0, uw, v0, uw, vh + v0, 0, vh + v0);
      index.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); vi += 4;
    }
    // roof cap (a surveyed building gets a proper roof below instead)
    if (!rf) try {
      const tri = THREE.ShapeUtils.triangulateShape(p.map(([x, z]) => new THREE.Vector2(x, z)), []);
      const rv = vi; for (const [x, z] of p) { positions.push(x, top, z); normals.push(0, 1, 0); colors.push(1, 1, 1); uvs.push(x / 3, z / 3); }
      for (const t of tri) index.push(rv + t[0], rv + t[2], rv + t[1]);
      vi += p.length;
    } catch (_) {}
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3)); g.setIndex(index);
    lists[matKey].push(g);
    // pitched slate roofs with chimney stacks on the terraces; flat slab where the footprint is too irregular
    // a surveyed roof is pitched along the ridge the survey found, or flat behind the parapet the walls make
    const house = b.k === 'terrace' || b.k === 'commercial';
    if (rf && matKey === 'terraceMod') { if (!(Q() && rf[1] && gableRoof(p, top, roofsMod, lists, tint, { rise: rf[1], axis: rf[2], off: rf[3], ends: matKey }))) roofsMod.push(polygonFlat(p, top + 0.02, 0.3)); }
    else if (rf) { if (!(Q() && rf[1] && gableRoof(p, top, roofs, lists, tint, { rise: rf[1], axis: rf[2], off: rf[3], ends: matKey, chimneys: house }))) roofsFlat.push(polygonFlat(p, top - 0.35, 0.3)); }
    else if (matKey === 'terraceMod') roofsMod.push(polygonFlat(p, top + 0.02, 0.3));
    else if (house) { if (!(Q() && gableRoof(p, top, roofs, lists, tint))) roofs.push(polygonFlat(p, top + 0.02, 0.3)); }
    // collision
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9; for (const [x, z] of p) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
    const poly = { p, minx, minz, maxx, maxz, top, name: b.n, k: b.k };
    polys.push(poly); gridAdd(polyGrid, minx, minz, maxx, maxz, poly);
  }
  const mats = { terrace: MAT.terrace, flats: MAT.flats, brick: MAT.brick, concrete: MAT.concrete, stone: MAT.stone };
  mats.terraceB = MAT.terraceB; mats.terraceC = MAT.terraceC; mats.shopfront = MAT.shopfront; mats.terraceMod = MAT.terraceFar;
  for (const k in lists) { const m = addMerged(lists[k], mats[k], true, true); if (m) m.material.side = THREE.DoubleSide; }
  for (const k in photoLists) { const m = addMerged(photoLists[k], photoMats[k], true, true); if (m) m.material.side = THREE.DoubleSide; }
  addMerged(roofsMod, MAT.slateFar, false, true);
  addMerged(roofs, MAT.slate, false, true);
  if (roofsFlat.length) { const felt = MAT.concrete.clone(); felt.color.set(0x6c7076); felt.name = 'roof_flat'; addMerged(roofsFlat, felt, false, true); }
}

function buildAreas(d) {
  const grass = [], cem = [], hard = [], water = [], astro = [], court = [];
  for (const a of d.areas) {
    const y = a.p.reduce((s, [x, z]) => s + terrainHeight(x, z), 0) / a.p.length;
    if (a.k === 'water') water.push(polygonFlat(a.p, y + 0.05, 0.05));
  }
  for (const pt of d.pitches) {
    if (pt.k === 'playground') continue;
    const y = pt.p.reduce((s, [x, z]) => s + terrainHeight(x, z), 0) / pt.p.length;
    const g = polygonFlat(pt.p, y + 0.09, 0.5);
    if (pt.surface === 'artificial_turf' || pt.sport === 'soccer' || pt.sport === 'football') astro.push(g); else court.push(g);
  }
  addMerged(water, MAT.water, false, false); addMerged(astro, MAT.astro, false, true); addMerged(court, MAT.hard, false, true);
}

function buildFences(d) {
  const metal = [], walls = [], hedges = [], posts = [];
  for (const f0 of d.fences) {
    if (f0.p.length < 2) continue;
    if (anyIn(f0.p, 4)) continue;
    const f = { ...f0, p: dense(f0.p, 12) };
    const h = clamp(f.h || 1.8, 0.6, 3.5);
    for (let i = 0; i < f.p.length - 1; i++) {
      const [ax, az] = f.p[i], [bx, bz] = f.p[i + 1]; const ay = terrainHeight(ax, az), by = terrainHeight(bx, bz);
      const seg = { ax, az, bx, bz, h, kind: f.k };
      segments.push(seg); gridAdd(segGrid, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), seg);
      if (f.k === 'wall' || f.k === 'retaining_wall') walls.push(boxBetween(ax, ay, az, bx, by, bz, 0.3, h));
      else if (f.k === 'hedge') hedges.push(boxBetween(ax, ay, az, bx, by, bz, 0.8, Math.min(h, 2)));
      else { metal.push(boxBetween(ax, ay + h * 0.45, az, bx, by + h * 0.45, bz, 0.05, 0.06)); metal.push(boxBetween(ax, ay + h - 0.06, az, bx, by + h - 0.06, bz, 0.05, 0.06)); const len = Math.hypot(bx - ax, bz - az); for (let t = 0; t <= len; t += 2.5) { const x = ax + (bx - ax) * t / (len || 1), z = az + (bz - az) * t / (len || 1); const g = new THREE.BoxGeometry(0.08, h, 0.08); g.translate(x, terrainHeight(x, z) + h / 2, z); posts.push(g); } }
    }
  }
  addMerged(walls, MAT.wallBrick, true, true); addMerged(hedges, MAT.hedge, true, true); addMerged(metal.concat(posts), MAT.fenceGrey, true, false);
}

function polyArea(p) { let a = 0; for (let i = 0; i < p.length; i++) { const [x1, z1] = p[i], [x2, z2] = p[(i + 1) % p.length]; a += x1 * z2 - x2 * z1; } return Math.abs(a) / 2; }
// opt (from the survey): rise of the ridge, axis 1 = ridge across the rectangle, off = ridge off the middle,
// ends = which wall list takes the gable ends, chimneys. Without opt: a terrace's guessed roof along its length.
function gableRoof(p, top, roofs, lists, tint, opt = null) {
  const r = pitchRect(p);
  if (opt) { if (polyArea(p) / (r.len * r.wid) < 0.68) return false; if (opt.axis) { r.ang += Math.PI / 2; const l = r.len; r.len = r.wid; r.wid = l; } if (r.wid < 3 || r.wid > 26) return false; }
  else { if (r.wid < 4 || r.wid > 17 || r.len < 4) return false; if (polyArea(p) / (r.len * r.wid) < 0.72) return false; }
  const ca = Math.cos(r.ang), sa = Math.sin(r.ang);
  const P = (u, v, y) => [r.x + u * ca - v * sa, y, r.z + u * sa + v * ca];
  const L = r.len / 2 + 0.25, W = r.wid / 2 + 0.35, rh = opt ? opt.rise : Math.min(r.wid * 0.42, 3.2), ey = top - 0.08, ry = top + rh;
  const o = opt ? Math.max(-W * 0.3, Math.min(W * 0.3, (opt.axis ? -1 : 1) * (opt.off || 0))) : 0;   // the ridge, off the middle
  const pos = [], uv = [], idx = []; let vi = 0;
  const quad = (a, b, c, d, us, vs) => { pos.push(...a, ...b, ...c, ...d); uv.push(0, 0, us, 0, us, vs, 0, vs);
    // wind so the face points up (outside), whatever the building's orientation
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    if (ny >= 0) idx.push(vi, vi + 1, vi + 2, vi, vi + 2, vi + 3); else idx.push(vi, vi + 2, vi + 1, vi, vi + 3, vi + 2); vi += 4; };
  quad(P(-L, -W, ey), P(L, -W, ey), P(L, o, ry), P(-L, o, ry), L / 1.3, Math.hypot(W + o, rh) / 1.3);
  quad(P(L, W, ey), P(-L, W, ey), P(-L, o, ry), P(L, o, ry), L / 1.3, Math.hypot(W - o, rh) / 1.3);
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals(); roofs.push(g);
  // gable ends in the house brick
  const gp = [], gc = [], gn = [], gu = [], gi = [];
  for (const su of [-1, 1]) { const a = P(su * (L - 0.25), -W + 0.3, ey), b = P(su * (L - 0.25), W - 0.3, ey), c = P(su * (L - 0.25), o, ry - 0.05); const base = gp.length / 3; gp.push(...a, ...b, ...c); for (let k = 0; k < 3; k++) { gc.push(tint.r, tint.g, tint.b); gn.push(su * ca, 0, su * sa); } gu.push(0, 0, r.wid / 7.6, 0, (r.wid / 2 + o) / 7.6, rh / 6.6); gi.push(base, base + (su > 0 ? 1 : 2), base + (su > 0 ? 2 : 1)); }
  const ge = new THREE.BufferGeometry(); ge.setAttribute('position', new THREE.Float32BufferAttribute(gp, 3)); ge.setAttribute('normal', new THREE.Float32BufferAttribute(gn, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(gu, 2)); ge.setAttribute('color', new THREE.Float32BufferAttribute(gc, 3)); ge.setIndex(gi); lists[(opt && opt.ends) || 'terrace'].push(ge);
  if (opt && !opt.chimneys) return true;
  // chimney stacks along the ridge, one per house (~6 m), with two pots each
  const n = Math.max(1, Math.round(r.len / 6.5));
  for (let i = 0; i < n; i++) {
    const u = -r.len / 2 + (i + 0.5) * (r.len / n); const [cx, , cz] = P(u, o + 0.25, 0);
    const box = new THREE.BoxGeometry(0.9, 1.5, 0.75); box.rotateY(-r.ang); box.translate(cx, ry + 0.45, cz); lists.brick.push(box);
    for (const dv of [-0.2, 0.2]) { const pot = new THREE.CylinderGeometry(0.11, 0.13, 0.5, 8); const [px, , pz] = P(u, o + 0.25 + dv, 0); pot.translate(px, ry + 1.4, pz); lists.concrete.push(pot); }
  }
  return true;
}

// ---------------------------------------------------------------------------
// Grass carpet: a few thousand wind-blown blades that follow Cam around on grass (ultra)
// ---------------------------------------------------------------------------
// A lawn, not a meadow: short, fine tufts packed closely round Cam, each lit like the ground under it (normals up) so
// no card shows a dark face, sinking into the turf toward the edge of the patch so there is no line where it stops.
// Marked pitches stay mown. One tuft in twelve is left a little longer.
let grassMesh = null, grassMat = null, grassLast = null; const GRASS_N = 12000, GRASS_R = 26, GRASS_STEP = 0.5;
function bladeTexture() {
  const W = 256, H = 128; const c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d');
  const rnd = seededRandom(77); g.clearRect(0, 0, W, H);
  for (let i = 0; i < 46; i++) {
    const x0 = 6 + rnd() * (W - 12), w = 2.2 + rnd() * 2.6, h = H * (0.45 + rnd() * 0.55), lean = (rnd() - 0.5) * 26, k = rnd();
    const grd = g.createLinearGradient(0, H, 0, H - h);
    grd.addColorStop(0, k < 0.5 ? '#2c6a20' : '#33752a'); grd.addColorStop(1, k < 0.3 ? '#86b84a' : k < 0.7 ? '#6ea83a' : '#5c9a34');
    g.fillStyle = grd; g.beginPath(); g.moveTo(x0 - w / 2, H); g.quadraticCurveTo(x0 + lean * 0.25, H - h * 0.6, x0 + lean, H - h);
    g.quadraticCurveTo(x0 + lean * 0.35 + w * 0.4, H - h * 0.55, x0 + w / 2, H); g.closePath(); g.fill();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
export function buildGrass() {
  if (!QU()) return;
  // three crossed cards, each drawn from both sides, every normal straight up
  const pos = [], uv = [], nor = [], idx = [];
  for (let k = 0; k < 3; k++) {
    const a = k * Math.PI / 3 + 0.2, dx = Math.cos(a) * 0.3, dz = Math.sin(a) * 0.3, b = pos.length / 3;
    for (const [s, y] of [[-1, 0], [1, 0], [1, 1], [-1, 1]]) { pos.push(dx * s, y * 0.22, dz * s); uv.push(s < 0 ? 0 : 1, y); nor.push(0, 1, 0); }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3, b + 2, b + 1, b, b + 3, b + 2, b);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); geo.setIndex(idx);
  grassMat = new THREE.MeshStandardMaterial({ map: bladeTexture(), alphaTest: 0.4, side: THREE.FrontSide, roughness: 0.95, color: 0xffffff });
  setupMaterial(grassMat);
  const prev = grassMat.onBeforeCompile; grassMat.userData.time = { value: 0 }; grassMat.userData.centre = { value: new THREE.Vector3() };
  grassMat.onBeforeCompile = (shader, r) => {
    if (prev) prev(shader, r);
    shader.uniforms.uTime = grassMat.userData.time; shader.uniforms.uCentre = grassMat.userData.centre;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec3 uCentre;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n{ vec3 at = instanceMatrix[3].xyz; float d = distance(at.xz, uCentre.xz);\n transformed.y *= 1.0 - smoothstep(' + (GRASS_R * 0.55).toFixed(1) + ', ' + (GRASS_R - 1.5).toFixed(1) + ', d);\n float sway = sin(uTime * 1.6 + at.x * 0.7 + at.z * 0.5) * 0.035 * uv.y; transformed.x += sway; transformed.z += sway * 0.5; }');
  };
  grassMesh = new THREE.InstancedMesh(geo, grassMat, GRASS_N); grassMesh.frustumCulled = false; grassMesh.receiveShadow = true;
  grassMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(GRASS_N * 3), 3);
  cutouts.add(grassMesh); scene.add(grassMesh);
}
const _gm = new THREE.Matrix4(), _gq = new THREE.Quaternion(), _gs = new THREE.Vector3(), _gv = new THREE.Vector3(), _gc = new THREE.Color();
function mown(x, z) { return (world.noTree || []).some((r) => { const dx = x - r.x, dz = z - r.z, c = Math.cos(r.ang), s = Math.sin(r.ang); return Math.abs(dx * c + dz * s) < r.len / 2 && Math.abs(dz * c - dx * s) < r.wid / 2; }); }
export function updateGrass(px, pz, t) {
  if (!grassMesh) return;
  grassMat.userData.time.value = t; grassMat.userData.centre.value.set(px, 0, pz);
  if (grassLast && Math.hypot(px - grassLast[0], pz - grassLast[1]) < 3) return;
  grassLast = [px, pz];
  const S = GRASS_STEP, cx = Math.round(px / S), cz = Math.round(pz / S), R = Math.ceil(GRASS_R / S); let i = 0;
  for (let gz = cz - R; gz <= cz + R && i < GRASS_N; gz++) for (let gx = cx - R; gx <= cx + R && i < GRASS_N; gx++) {
    if ((gx - cx) * (gx - cx) + (gz - cz) * (gz - cz) > R * R) continue;
    const h = (Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663)) >>> 0; const r1 = (h % 1000) / 1000, r2 = ((h >>> 10) % 1000) / 1000, r3 = ((h >>> 20) % 1000) / 1000;
    const x = (gx + r1 - 0.5) * S, z = (gz + r2 - 0.5) * S; const sf = surfaceAt(x, z); if (sf !== SURF.park && sf !== SURF.cemetery && sf !== SURF.urban) continue;
    if ((world.hard && world.hard(x, z)) || mown(x, z)) continue;
    const y = terrainHeight(x, z); const long = r3 > 0.92 ? 1.7 : 1;
    _gv.set(x, y - 0.015, z); _gq.setFromAxisAngle(_gs.set(0, 1, 0), r1 * 6.28); const sc = 0.8 + r2 * 0.5; _gs.set(sc, (0.7 + r3 * 0.6) * long, sc); _gm.compose(_gv, _gq, _gs); grassMesh.setMatrixAt(i, _gm);
    _gc.setHSL(0.27 + r2 * 0.03, 0.55, 0.42 + r3 * 0.1); grassMesh.setColorAt(i, _gc); i++;
  }
  for (; i < GRASS_N; i++) { _gs.set(0, 0, 0); _gm.compose(_gv, _gq, _gs); grassMesh.setMatrixAt(i, _gm); }
  grassMesh.instanceMatrix.needsUpdate = true; if (grassMesh.instanceColor) grassMesh.instanceColor.needsUpdate = true;
}

let _roadCache = null;
function nearestRoadInfo(d, x, z) {
  let best = 1e9, px = x, pz = z;
  for (const r of d.roads) { if (r.w < 4) continue; for (let i = 0; i < r.p.length - 1; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1]; if (Math.abs(ax - x) > 60 && Math.abs(bx - x) > 60) continue; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)); const cx = ax + dx * t, cz = az + dz * t; const dd = Math.hypot(x - cx, z - cz); if (dd < best) { best = dd; px = cx; pz = cz; } } }
  return { px, pz, dist: best };
}
function buildTrees(d) {
  const rnd = seededRandom(7);
  const extra = [];
  // extra trees in parks/cemetery so the green spaces feel full
  for (const a of d.areas) if (a.k === 'grass' || a.k === 'cemetery') {
    const n = Math.min(60, Math.floor(a.a / (a.k === 'cemetery' ? 900 : 1600)));
    let minx = 1e9, minz = 1e9, maxx = -1e9, maxz = -1e9; for (const [x, z] of a.p) { minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); }
    for (let i = 0, tries = 0; i < n && tries < n * 6; tries++) { const x = minx + rnd() * (maxx - minx), z = minz + rnd() * (maxz - minz); if (pointInPoly(x, z, a.p) && surfaceAt(x, z) !== SURF.astro && surfaceAt(x, z) !== SURF.court) { extra.push([x, z]); i++; } }
  }
  const onPitch = (x, z) => (world.noTree || []).some((r) => { const dx = x - r.x, dz = z - r.z; const u = dx * Math.cos(-r.ang) - dz * Math.sin(-r.ang), v = dx * Math.sin(-r.ang) + dz * Math.cos(-r.ang); return Math.abs(u) < r.len / 2 && Math.abs(v) < r.wid / 2; });
  // the Green's street trees were mapped on the same line as its railings: stand each one a metre inside, on the lawn
  const G = world.green, runs = G ? (G.railings || []).map((r) => [r.p, true]).concat(((G.playground && G.playground.railings) || []).map((r) => [r.p, false])) : [];
  const offRail = ([x, z]) => {
    let best = null;
    for (const [run, lawn] of runs) for (let i = 0; i + 1 < run.length; i++) {
      const [ax, az] = run[i], [bx, bz] = run[i + 1], dx = bx - ax, dz = bz - az, L = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / L));
      const qx = ax + t * dx, qz = az + t * dz, dist = Math.hypot(x - qx, z - qz);
      if (dist < 1 && (!best || dist < best.dist)) best = { dist, qx, qz, nx: -dz / Math.sqrt(L), nz: dx / Math.sqrt(L), lawn };
    }
    if (!best) return [x, z];
    const ref = best.lawn || best.dist < 0.05 ? [G.pitch.x, G.pitch.z] : [x, z];   // which side of the railing to stand on
    const side = (ref[0] - best.qx) * best.nx + (ref[1] - best.qz) * best.nz < 0 ? -1 : 1;
    return [best.qx + best.nx * side, best.qz + best.nz * side];
  };
  const all = d.trees.concat(extra).map(offRail).filter(([x, z]) => !inStadium(x, z, 6) && !onPitch(x, z));
  const trunkGeo = new THREE.CylinderGeometry(0.22, 0.34, 1, Q() ? 9 : 7); trunkGeo.translate(0, 0.5, 0);
  const canopyGeo = new THREE.IcosahedronGeometry(1, Q() ? 2 : 0);
  if (Q()) { // roughen the canopy silhouette so it reads as foliage, not a ball
    const pa = canopyGeo.attributes.position; const vv = new THREE.Vector3();
    for (let i = 0; i < pa.count; i++) { vv.fromBufferAttribute(pa, i); const n = 1 + 0.16 * Math.sin(vv.x * 5.1 + vv.y * 3.3) * Math.cos(vv.z * 4.7 - vv.y * 2.1) + 0.08 * Math.sin(vv.y * 9.0 + vv.x * 2.0); vv.multiplyScalar(n); pa.setXYZ(i, vv.x, vv.y, vv.z); }
    canopyGeo.computeVertexNormals();
  }
  const lobes = Q() ? 3 : 2;
  const trunks = new THREE.InstancedMesh(trunkGeo, MAT.bark, all.length), canopies = new THREE.InstancedMesh(canopyGeo, Q() ? MAT.foliage : new THREE.MeshStandardMaterial({ roughness: 0.95 }), all.length * lobes);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), v = new THREE.Vector3(), c = new THREE.Color(); let ci = 0;
  all.forEach(([x, z], i) => {
    const y = terrainHeight(x, z), h = 3 + rnd() * 4, r = 1.6 + rnd() * 2.2;
    v.set(x, y - 0.3, z); s.set(1, h, 1); q.identity(); m.compose(v, q, s); trunks.setMatrixAt(i, m);
    for (let k = 0; k < lobes; k++) { v.set(x + (rnd() - 0.5) * r * 0.7, y + h + r * (0.35 + k * 0.42), z + (rnd() - 0.5) * r * 0.7); const rr = r * (k === 0 ? 1 : k === 1 ? 0.8 : 0.62); s.set(rr, rr * 0.85, rr); q.setFromEuler(new THREE.Euler(rnd() * 0.6, rnd() * 6.3, rnd() * 0.6)); m.compose(v, q, s); canopies.setMatrixAt(ci, m); if (Q()) c.setHSL(0.25 + rnd() * 0.07, 0.35 + rnd() * 0.25, 0.42 + rnd() * 0.2); else c.setHSL(0.27 + rnd() * 0.08, 0.5 + rnd() * 0.3, 0.3 + rnd() * 0.15); canopies.setColorAt(ci, c); ci++; }
    const circ = { x, z, r: 0.4, h }; circles.push(circ); gridAdd(circleGrid, x - 1, z - 1, x + 1, z + 1, circ);
  });
  trunks.castShadow = true; canopies.castShadow = true; canopies.receiveShadow = true; trunks.instanceMatrix.needsUpdate = true; canopies.instanceMatrix.needsUpdate = true; canopies.instanceColor.needsUpdate = true;
  scene.add(trunks, canopies);
  world.treeList = all; world.treeMeshes = [trunks, canopies]; world.treeOrig = { trunk: trunks.instanceMatrix.array.slice(), canopy: canopies.instanceMatrix.array.slice(), lobes };
}

function textTexture(text, w = 512, h = 128, bg = '#1b3a8f', fg = '#ffffff', font = 'bold 64px Oswald, Impact, Arial Narrow, sans-serif', border = '#ffffff') {
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d');
  g.fillStyle = bg; g.fillRect(0, 0, w, h); if (border) { g.strokeStyle = border; g.lineWidth = 8; g.strokeRect(6, 6, w - 12, h - 12); }
  g.fillStyle = fg; g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle';
  let size = parseInt(font.match(/(\d+)px/)[1], 10); while (g.measureText(text).width > w - 40 && size > 18) { size -= 4; g.font = font.replace(/\d+px/, size + 'px'); }
  g.fillText(text, w / 2, h / 2 + 2);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
// a sign board with a face on each side, so the lettering reads the right way round from behind as well
function signPlane(tex, w, h) {
  const x = w / 2, y = h / 2, g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-x, -y, 0, x, -y, 0, x, y, 0, -x, y, 0, x, -y, 0, -x, -y, 0, -x, y, 0, x, y, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
}
function nearestRoadDir(d, x, z) {
  let best = 1e9, dir = [1, 0], px = x, pz = z;
  for (const r of d.roads) { if (r.w < 4) continue; for (let i = 0; i < r.p.length - 1; i++) { const [ax, az] = r.p[i], [bx, bz] = r.p[i + 1]; const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1; const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1); const cx = ax + dx * t, cz = az + dz * t; const dd = Math.hypot(x - cx, z - cz); if (dd < best) { best = dd; dir = [dx, dz]; px = cx; pz = cz; } } }
  return { dir, px, pz, dist: best };
}
function buildSigns(d) {
  // street names (one per name, at the road's first node), station, pubs, shops, bus stops
  const seen = new Set();
  for (const r of d.roads) {
    if (!r.n || seen.has(r.n) || r.w < 4 || r.p.length < 2) continue; seen.add(r.n);
    const mid = Math.floor(r.p.length / 2); const [ax, az] = r.p[Math.max(0, mid - 1)], [bx, bz] = r.p[mid];
    const dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz) || 1; const nx = -dz / l, nz = dx / l;
    const x = (ax + bx) / 2 + nx * (r.w / 2 + 1.2), z = (az + bz) / 2 + nz * (r.w / 2 + 1.2), y = terrainHeight(x, z);
    const s = signPlane(textTexture(r.n.toUpperCase(), 512, 96, '#ffffff', '#111111', 'bold 54px Arial, Helvetica, sans-serif', '#111111'), 2.2, 0.42);
    s.position.set(x, y + 2.3, z); s.rotation.y = Math.atan2(dx, dz) + Math.PI / 2; scene.add(s);
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.3, 6), MAT.pole); post.position.set(x, y + 1.15, z); scene.add(post);
  }
  for (const p of d.pois) {
    if (p.k === 'station') {
      const t = textTexture(p.n.toUpperCase(), 1024, 192, '#e8571c', '#ffffff', 'bold 120px Oswald, Impact, sans-serif', null);
      const s = signPlane(t, 8, 1.5); const y = terrainHeight(p.x, p.z); s.position.set(p.x, y + 4.5, p.z); const nd = nearestRoadDir(d, p.x, p.z); s.rotation.y = Math.atan2(nd.dir[0], nd.dir[1]) + Math.PI / 2; scene.add(s);
      for (const sx of [-3.6, 3.6]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.2, 4.5, 0.2), MAT.pole); post.position.set(p.x + Math.cos(s.rotation.y) * sx, y + 2.25, p.z - Math.sin(s.rotation.y) * sx); scene.add(post); }
      world.signs.push({ x: p.x, z: p.z, n: p.n, k: 'station' });
    } else if ((p.k === 'pub' || p.k === 'cafe' || p.k === 'restaurant' || p.k.startsWith('shop:')) && p.n) {
      const nd = nearestRoadDir(d, p.x, p.z); if (nd.dist > 40) continue;
      const pub = p.k === 'pub';
      const t = textTexture(p.n, 768, 160, pub ? '#2a1a0a' : '#1e3f8a', pub ? '#f5d77a' : '#ffffff', pub ? 'bold 70px Georgia, serif' : 'bold 66px Oswald, Impact, sans-serif', pub ? '#f5d77a' : '#ffffff');
      const s = signPlane(t, pub ? 2.6 : 4, pub ? 0.55 : 0.8); const y = terrainHeight(p.x, p.z);
      // face the road
      const toRoad = Math.atan2(nd.px - p.x, nd.pz - p.z);
      s.position.set(p.x + Math.sin(toRoad) * 1.5, y + (pub ? 4.2 : 3.4), p.z + Math.cos(toRoad) * 1.5); s.rotation.y = toRoad; scene.add(s);
      if (pub) { const arm = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 1.6), MAT.botDark); arm.position.set(p.x + Math.sin(toRoad) * 1.5, y + 4.6, p.z + Math.cos(toRoad) * 1.5); arm.rotation.y = toRoad + Math.PI / 2; scene.add(arm); }
    } else if (p.k === 'bus_stop') {
      const y = terrainHeight(p.x, p.z); const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3, 6), MAT.pole); post.position.set(p.x, y + 1.5, p.z); scene.add(post);
      const flag = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.7, 0.06), MAT.red); flag.position.set(p.x, y + 2.9, p.z); scene.add(flag);
      const disc2 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.05, 16), MAT.white); disc2.rotation.x = Math.PI / 2; disc2.position.set(p.x, y + 2.9, p.z + 0.04); scene.add(disc2);
    } else if (p.k === 'post_box') {
      const y = terrainHeight(p.x, p.z); const box = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.3, 1.5, 14), MAT.postbox); box.position.set(p.x, y + 0.75, p.z); box.castShadow = true; scene.add(box);
      const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.34, 0.34, 0.12, 14), MAT.eye); cap.position.set(p.x, y + 1.55, p.z); scene.add(cap);
    }
  }
}
function buildLamps() {
  world.lamps = world.lamps.filter(([x, z]) => !inStadium(x, z, 6));
  const n = world.lamps.length; if (!n) return;
  const poleGeo = new THREE.CylinderGeometry(0.06, 0.09, 6, 6); poleGeo.translate(0, 3, 0);
  const headGeo = new THREE.BoxGeometry(0.5, 0.18, 0.3); headGeo.translate(0.2, 6, 0);
  const poles = new THREE.InstancedMesh(poleGeo, MAT.fenceGrey, n), heads = new THREE.InstancedMesh(headGeo, MAT.lampGlow, n);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  world.lamps.forEach(([x, z], i) => { v.set(x, terrainHeight(x, z), z); m.compose(v, q, s); poles.setMatrixAt(i, m); heads.setMatrixAt(i, m); const circ = { x, z, r: 0.2, h: 6 }; circles.push(circ); gridAdd(circleGrid, x - 1, z - 1, x + 1, z + 1, circ); });
  poles.castShadow = true; scene.add(poles, heads);
  // lamp glow: one Points object for every lamp, lit at golden hour
  const gp = new Float32Array(n * 3); world.lamps.forEach(([x, z], i) => { gp[i * 3] = x + 0.2; gp[i * 3 + 1] = terrainHeight(x, z) + 5.95; gp[i * 3 + 2] = z; });
  const gg = new THREE.BufferGeometry(); gg.setAttribute('position', new THREE.BufferAttribute(gp, 3));
  const glow = new THREE.Points(gg, new THREE.PointsMaterial({ map: TEX.glow || null, color: 0xffd9a0, size: 3.2, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0.9 }));
  glow.visible = document.body.classList.contains('evening'); glow.frustumCulled = false; scene.add(glow); world.lampGlow = glow;
  MAT.lampGlow.color.setHex(document.body.classList.contains('evening') ? 0xffe3b0 : 0xd8d8d0);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------
export async function loadWorld() {
  const res = await fetch(CFG.mapUrl); const d = await res.json(); world.data = d;
  // photo facades cut from reference shots (tools/cut_facades.py): walls along each one's left-right line get its texture
  try { const fr = await fetch(CFG.mapUrl.replace(/[^/]+$/, 'facades.json')); world.facades = fr.ok ? (await fr.json()).facades : []; } catch (_) { world.facades = []; }
  // Nunhead Green surveyed (tools/green_plan.py): its pitch, railings and play area. The OSM boundary fence it replaces
  // runs along the Green's outline, which lies in the carriageway once the roads are drawn at their width.
  // every building's height and roof as surveyed from the air (tools/lidar_roofs.py): [eave, ridge rise, ridge axis, ridge offset]
  try { const rr = await fetch(CFG.mapUrl.replace(/[^/]+$/, 'roofs.json')); const R = rr.ok ? await rr.json() : null; if (R && R.n === d.buildings.length) d.buildings.forEach((b, i) => { b.roof = R.roofs[i] || null; }); } catch (_) {}
  try { const gr = await fetch(CFG.mapUrl.replace(/[^/]+$/, 'green.json')); world.green = gr.ok ? await gr.json() : null; } catch (_) { world.green = null; }
  if (world.green) { const ng = d.areas.find((a) => a.n === 'Nunhead Green'); if (ng) d.fences = d.fences.filter((f) => !f.p.every(([x, z]) => ng.p.some(([px, pz]) => Math.hypot(px - x, pz - z) < 1.5))); }
  // the ground as surveyed from the air (tools/lidar_ground.py), in place of the map's hundred-metre grid
  try { const gg = await fetch(CFG.mapUrl.replace(/[^/]+$/, 'ground.json')); const G = gg.ok ? await gg.json() : null; if (G && G.elev && G.elev.length === G.rows * G.cols) d.elev = G; } catch (_) {}
  E = d.elev; E.base = E.elev.reduce((a, b) => Math.min(a, b), Infinity); E.x0 = d.elev.x0; E.z0 = d.elev.z0; E.x1 = d.elev.x1; E.z1 = d.elev.z1;
  // raster
  RW = Math.ceil((world.bounds.x1 - world.bounds.x0) / RASTER); RH = Math.ceil((world.bounds.z1 - world.bounds.z0) / RASTER); raster = new Uint8Array(RW * RH);
  for (const a of d.areas) { const code = a.k === 'grass' ? SURF.park : a.k === 'cemetery' ? SURF.cemetery : a.k === 'water' ? SURF.water : a.k === 'school' ? SURF.school : a.k === 'allotments' ? SURF.park : SURF.urban; if (code !== SURF.urban) rasterPoly(a.p, code); }
  for (const r of d.rail) rasterLine(r.p, 8, SURF.rail);
  for (const r of d.roads) { if (r.k === 'steps') continue; if (r.w <= 2) rasterLine(r.p, 2.2, SURF.pavement); else { rasterLine(r.p, r.w + 3.2, SURF.pavement); rasterLine(r.p, r.w, SURF.road); } }
  for (const p of d.pitches) { if (p.k === 'playground') continue; rasterPoly(p.p, (p.surface === 'artificial_turf' || p.sport === 'soccer' || p.sport === 'football') ? SURF.astro : SURF.court); }
  return d;
}
// The Rocco FC stadium footprint: a full-size pitch on the real school pitch, with a two-tier bowl around it.
// Everything the bowl sits on (houses, trees, fences, lamps) is left out of the world build.
export const STADIUM = { len: 84, wid: 54, bowl: 40 };
export function stadiumRect() {
  if (world.stadium) return world.stadium;
  const w = CFG.worlds.find((q) => q.id === 'stadium');
  const pitch = findPitch(w.x, w.z, 80, (p) => p.sport === 'soccer' || p.sport === 'football');
  const r = pitch ? pitchRect(pitch.p) : { x: w.x, z: w.z, ang: 0 };
  world.stadium = { x: r.x, z: r.z, ang: r.ang, len: STADIUM.len, wid: STADIUM.wid };
  return world.stadium;
}
export function inStadium(x, z, pad = 0) {
  const s = world.stadium; if (!s) return false;
  const dx = x - s.x, dz = z - s.z, ca = Math.cos(-s.ang), sa = Math.sin(-s.ang);
  const u = dx * ca - dz * sa, v = dx * sa + dz * ca;
  return Math.abs(u) < s.len / 2 + STADIUM.bowl + pad && Math.abs(v) < s.wid / 2 + STADIUM.bowl + pad;
}
const anyIn = (p, pad = 0) => p.some(([x, z]) => inStadium(x, z, pad));
export function buildWorld() {
  const d = world.data;
  stadiumRect();
  // the stadium apron reads as hard standing on the terrain and the minimap
  { const s = world.stadium; const R = Math.hypot(s.len / 2 + STADIUM.bowl + 6, s.wid / 2 + STADIUM.bowl + 6); for (let z = s.z - R; z <= s.z + R; z += RASTER) for (let x = s.x - R; x <= s.x + R; x += RASTER) if (inStadium(x, z, 6)) { const i = rasterIndex(x, z); if (i >= 0) raster[i] = inStadium(x, z, 6 - STADIUM.bowl) ? SURF.astro : SURF.court; } }
  buildTerrain(); buildAreas(d); buildStreets(d); buildRail(d); buildBuildings(d); buildFences(d); buildTrees(d); buildSigns(d); buildLamps();
}
export function findPitch(x, z, maxDist = 60, pred = null) {
  let best = null, bd = maxDist;
  for (const p of world.data.pitches) { if (p.k === 'playground') continue; if (pred && !pred(p)) continue; const dd = Math.hypot(p.c[0] - x, p.c[1] - z); if (dd < bd) { bd = dd; best = p; } }
  return best;
}
// oriented bounding rectangle (centre, axis angle, length, width) of a polygon by its longest edge
export function pitchRect(p) {
  let best = 0, ang = 0;
  for (let i = 0; i < p.length; i++) { const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length]; const l = Math.hypot(bx - ax, bz - az); if (l > best) { best = l; ang = Math.atan2(bz - az, bx - ax); } }
  const ca = Math.cos(-ang), sa = Math.sin(-ang); let minu = 1e9, maxu = -1e9, minv = 1e9, maxv = -1e9;
  for (const [x, z] of p) { const u = x * ca - z * sa, v = x * sa + z * ca; minu = Math.min(minu, u); maxu = Math.max(maxu, u); minv = Math.min(minv, v); maxv = Math.max(maxv, v); }
  const cu = (minu + maxu) / 2, cv = (minv + maxv) / 2;
  const cx = cu * Math.cos(ang) - cv * Math.sin(ang), cz = cu * Math.sin(ang) + cv * Math.cos(ang);
  return { x: cx, z: cz, ang, len: maxu - minu, wid: maxv - minv };
}
export function addSegment(ax, az, bx, bz, h, kind = 'wall') { const seg = { ax, az, bx, bz, h, kind }; segments.push(seg); gridAdd(segGrid, Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz), seg); return seg; }
export function addCircle(x, z, r, h = 3) { const c = { x, z, r, h }; circles.push(c); gridAdd(circleGrid, x - r, z - r, x + r, z + r, c); return c; }
export function removeSegment(seg) { const i = segments.indexOf(seg); if (i >= 0) segments.splice(i, 1); for (const [k, a] of segGrid) { const j = a.indexOf(seg); if (j >= 0) a.splice(j, 1); } }

function nearby(grid, x, z) { const out = []; const cx = cellOf(x), cz = cellOf(z); for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const a = grid.get(key(cx + i, cz + j)); if (a) for (const it of a) out.push(it); } return out; }
// Push a circle (x,z,r) at height y out of buildings, fences and trunks. Returns {x,z,hit, nx, nz}
export function collideCircle(x, z, r, y, h, cb = null) {
  let hit = false;
  for (const poly of nearby(polyGrid, x, z)) {
    if (x + r < poly.minx || x - r > poly.maxx || z + r < poly.minz || z - r > poly.maxz) continue;
    if (y > poly.top - 0.2) continue;
    const p = poly.p;
    // inside → push to nearest edge; edge overlap → push along edge normal
    let inside = pointInPoly(x, z, p);
    let bestD = 1e9, bn = null;
    for (let i = 0; i < p.length; i++) {
      const [ax, az] = p[i], [bx, bz] = p[(i + 1) % p.length];
      const res = circleSegmentPush(x, z, inside ? 1e6 : r, ax, az, bx, bz);
      if (res) { const depth = inside ? (1e6 - res[2]) : res[2]; const dd = inside ? depth : -depth; if (dd < bestD) { bestD = dd; bn = res; } }
    }
    if (bn) {
      if (inside) { const d = 1e6 - bn[2] + r; x += bn[0] * d; z += bn[1] * d; }
      else { x += bn[0] * bn[2]; z += bn[1] * bn[2]; }
      hit = true; if (cb) cb(bn[0], bn[1], 'building');
    }
  }
  for (const s of nearby(segGrid, x, z)) {
    if (y > terrainHeight(s.ax, s.az) + s.h) continue;
    const res = circleSegmentPush(x, z, r + 0.05, s.ax, s.az, s.bx, s.bz);
    if (res) { x += res[0] * res[2]; z += res[1] * res[2]; hit = true; if (cb) cb(res[0], res[1], s.kind); }
  }
  for (const c of nearby(circleGrid, x, z)) {
    if (y > terrainHeight(c.x, c.z) + c.h) continue;
    const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), rr = c.r + r;
    if (d < rr && d > 1e-6) { x = c.x + (dx / d) * rr; z = c.z + (dz / d) * rr; hit = true; if (cb) cb(dx / d, dz / d, 'post'); }
  }
  return { x, z, hit };
}
export function nearestWorld(x, z) { let best = null, bd = 1e9; for (const w of CFG.worlds) { const d = Math.hypot(w.x - x, w.z - z); if (d < bd) { bd = d; best = w; } } return { world: best, dist: bd }; }
