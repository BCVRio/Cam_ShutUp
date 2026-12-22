// Nunhead Green as it stands, from the survey in public/maps/green.json (tools/green_plan.py): low black railings
// along both roads with the path entrances left open, the play area's surface, mint railing and swings, the flagpole
// on its gravel circle and the benches by the path. The pitch on the main lawn is football.js's, from the same survey.
import { THREE, scene, Q, MAT } from './core.js';
import { world, terrainHeight, addSegment, addCircle, addMerged, disc } from './map.js';
import { placeProp } from './props.js';

const POST = 1.9;          // metres between railing posts
const BENCH_FRONT = 0;     // the bench model's seat faces +z at yaw 0

function inPoly(x, z, p) { let c = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c; } return c; }
// a box from one point to another: rails that follow the ground, swing legs
function bar(ax, ay, az, bx, by, bz, hgt, wid) {
  const dx = bx - ax, dy = by - ay, dz = bz - az; const flat = Math.hypot(dx, dz) || 1e-4;
  const g = new THREE.BoxGeometry(Math.hypot(flat, dy), hgt, wid); g.rotateZ(Math.atan2(dy, flat)); g.rotateY(-Math.atan2(dz, dx)); g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2); return g;
}
// posts with caps, two rails and upright bars along a run of [x, z] points; the bars stand a little proud of the top rail
function railing(run, h, frame, pickets, gap) {
  const posts = [];
  for (let i = 0; i < run.length - 1; i++) { const [ax, az] = run[i], [bx, bz] = run[i + 1]; const n = Math.max(1, Math.round(Math.hypot(bx - ax, bz - az) / POST)); for (let k = 0; k < n; k++) posts.push([ax + (bx - ax) * k / n, az + (bz - az) * k / n]); addSegment(ax, az, bx, bz, h, 'fence'); }
  posts.push(run[run.length - 1]);
  for (const [x, z] of posts) { const y = terrainHeight(x, z); const g = new THREE.BoxGeometry(0.07, h + 0.1, 0.07); g.translate(x, y + (h + 0.1) / 2, z); frame.push(g); const cap = new THREE.BoxGeometry(0.11, 0.05, 0.11); cap.translate(x, y + h + 0.125, z); frame.push(cap); }
  for (let i = 0; i < posts.length - 1; i++) {
    const [ax, az] = posts[i], [bx, bz] = posts[i + 1]; const ay = terrainHeight(ax, az), by = terrainHeight(bx, bz);
    for (const yo of [0.14, h - 0.12]) frame.push(bar(ax, ay + yo, az, bx, by + yo, bz, 0.045, 0.03));
    const n = Math.max(2, Math.round(Math.hypot(bx - ax, bz - az) / gap));
    for (let k = 1; k < n; k++) { const t = k / n; const g = new THREE.BoxGeometry(0.02, h - 0.08, 0.02); g.translate(ax + (bx - ax) * t, ay + (by - ay) * t + 0.08 + (h - 0.08) / 2, az + (bz - az) * t); pickets.push(g); }
  }
}
// a polygon laid on the ground: triangulated, cut down to short edges, every vertex on the terrain
function draped(poly, lift, maxEdge = 2) {
  const sg = new THREE.ShapeGeometry(new THREE.Shape(poly.map(([x, z]) => new THREE.Vector2(x, -z)))).toNonIndexed(); sg.rotateX(-Math.PI / 2);
  const p = sg.attributes.position; const stack = [], out = [];
  for (let i = 0; i < p.count; i += 3) stack.push([[p.getX(i), p.getZ(i)], [p.getX(i + 1), p.getZ(i + 1)], [p.getX(i + 2), p.getZ(i + 2)]]);
  while (stack.length) {
    const t = stack.pop(); let bi = 0, bl = 0;
    for (let i = 0; i < 3; i++) { const l = Math.hypot(t[(i + 1) % 3][0] - t[i][0], t[(i + 1) % 3][1] - t[i][1]); if (l > bl) { bl = l; bi = i; } }
    if (bl <= maxEdge) { out.push(t); continue; }
    const a = t[bi], b = t[(bi + 1) % 3], c = t[(bi + 2) % 3], m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    stack.push([a, m, c], [m, b, c]);
  }
  const pos = new Float32Array(out.length * 9), nor = new Float32Array(out.length * 9), uv = new Float32Array(out.length * 6);
  out.forEach((t, i) => t.forEach(([x, z], k) => { pos.set([x, terrainHeight(x, z) + lift, z], i * 9 + k * 3); nor.set([0, 1, 0], i * 9 + k * 3); uv.set([x * 0.25, z * 0.25], i * 6 + k * 2); }));
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); return g;
}
// a two-seat swing: A-frames, a top bar, hangers and seats, along (dx, dz)
function swings(x, z, dx, dz, list) {
  const y = terrainHeight(x, z), H = 2.3, half = 1.7, px = -dz, pz = dx;
  for (const s of [-1, 1]) for (const d of [-1, 1]) list.push(bar(x + dx * half * s + px * 0.95 * d, y, z + dz * half * s + pz * 0.95 * d, x + dx * half * s, y + H, z + dz * half * s, 0.07, 0.07));
  list.push(bar(x - dx * (half + 0.1), y + H, z - dz * (half + 0.1), x + dx * (half + 0.1), y + H, z + dz * (half + 0.1), 0.08, 0.08));
  for (const s of [-0.75, 0.75]) {
    const sx = x + dx * s, sz = z + dz * s;
    for (const e of [-0.22, 0.22]) { const g = new THREE.BoxGeometry(0.02, H - 0.5, 0.02); g.translate(sx + dx * e, y + 0.5 + (H - 0.5) / 2, sz + dz * e); list.push(g); }
    list.push(bar(sx - dx * 0.25, y + 0.5, sz - dz * 0.25, sx + dx * 0.25, y + 0.5, sz + dz * 0.25, 0.04, 0.2));
  }
  addCircle(x, z, 1.6, H);
}

export function buildGreen() {
  const G = world.green; if (!G) return;
  const black = new THREE.MeshStandardMaterial({ color: 0x17191c, roughness: 0.55, metalness: 0.5 }); black.name = 'rail_black';
  const mint = new THREE.MeshStandardMaterial({ color: 0x9fd3bd, roughness: 0.6, metalness: 0.25 }); mint.name = 'rail_mint';
  const gap = Q() ? 0.14 : 0.28;
  for (const [runs, mat] of [[G.railings || [], black], [(G.playground && G.playground.railings) || [], mint]]) {
    const frame = [], pickets = [];
    for (const r of runs) if (r.p.length >= 2) railing(r.p, r.h || 1, frame, pickets, gap);
    addMerged(frame, mat, true, false); addMerged(pickets, mat, false, false);
  }
  if (G.playground && G.playground.surface && G.playground.surface.length >= 3) {
    const poly = G.playground.surface; let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9, cx = 0, cz = 0;
    for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); cx += x / poly.length; cz += z / poly.length; }
    const soft = new THREE.MeshStandardMaterial({ color: 0x5d6065, roughness: 0.97 }); soft.name = 'play_surface';
    const m = new THREE.Mesh(draped(poly, 0.07), soft); m.receiveShadow = true; scene.add(m);
    world.hard = (x, z) => x > x0 && x < x1 && z > z0 && z < z1 && inPoly(x, z, poly);   // no grass tufts, and Cam stands on the surface
    // swings on the lawn side of the play area, set along the Green
    const a = (G.pitch && G.pitch.ang) || 0, dx = Math.cos(a), dz = Math.sin(a); const sx = cx + dx * 7, sz = cz + dz * 7;
    if (inPoly(sx, sz, poly)) { const list = []; swings(sx, sz, -dz, dx, list); addMerged(list, MAT.fenceGrey, true, false); }
  }
  if (G.gravel) { const g = new THREE.MeshStandardMaterial({ color: 0xc6b28c, roughness: 1 }); g.name = 'gravel'; const m = new THREE.Mesh(disc(G.gravel.x, G.gravel.z, G.gravel.r, 0.05, 28), g); m.receiveShadow = true; scene.add(m); }
  if (G.flagpole) {
    const [x, z] = G.flagpole, y = terrainHeight(x, z), H = 9;
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.07, H, 10), MAT.white); pole.position.set(x, y + H / 2, z); pole.castShadow = true; scene.add(pole);
    const flag = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), new THREE.MeshStandardMaterial({ color: 0x1f9d4d, roughness: 0.8, side: THREE.DoubleSide })); flag.material.name = 'green_flag';
    flag.position.set(x + 0.8, y + H - 0.6, z); flag.castShadow = true; scene.add(flag);
    addCircle(x, z, 0.15, H);
  }
  for (const [x, z, fx, fz] of G.benches || []) { placeProp('bench', x, terrainHeight(x, z), z, Math.atan2(fx, fz) + BENCH_FRONT); addCircle(x, z, 0.8, 1); }
}
