// Football: four arenas (stadium, cage, park, green), one real ball each, goals, keepers, bots, matches.
import { THREE, CFG, scene, MAT, TEX, player, say, cheer, synth, showToast, feed, emit, addScore, $, playSfx, setAmbience, D, mp } from './core.js';
import { makeNpc, npcPlay, npcUpdate } from './npc.js';
import { teleport, cam, input2 } from './player.js';
import { Ball, BALL_R } from './ball.js';
import { world, terrainHeight, groundAt, addFlatZone, findPitch, pitchRect, addSegment, addCircle, collideCircle, stadiumRect, STADIUM } from './map.js';

export const arenas = [];
export let activeArena = null;
const _v = new THREE.Vector3(), _d = new THREE.Vector3();
const rot = (x, z, a) => [x * Math.cos(a) - z * Math.sin(a), x * Math.sin(a) + z * Math.cos(a)];

// ---------------------------------------------------------------------------
// Pitch furniture
// ---------------------------------------------------------------------------
function lineMesh(ax, az, bx, bz, y, w = 0.12) {
  const len = Math.hypot(bx - ax, bz - az); const m = new THREE.Mesh(new THREE.PlaneGeometry(len, w), MAT.white);
  m.rotation.x = -Math.PI / 2; m.rotation.z = -Math.atan2(bz - az, bx - ax); m.position.set((ax + bx) / 2, y, (az + bz) / 2); m.receiveShadow = true; return m;
}
function pitchLines(r, y, full = true) {
  const g = new THREE.Group();
  const L = r.len / 2, W = r.wid / 2;
  const P = (u, v) => { const [x, z] = rot(u, v, r.ang); return [r.x + x, r.z + z]; };
  const seg = (u0, v0, u1, v1) => { const [ax, az] = P(u0, v0), [bx, bz] = P(u1, v1); g.add(lineMesh(ax, az, bx, bz, y)); };
  seg(-L, -W, L, -W); seg(-L, W, L, W); seg(-L, -W, -L, W); seg(L, -W, L, W); seg(0, -W, 0, W);
  const circ = new THREE.Mesh(new THREE.RingGeometry(Math.min(W * 0.4, 9) - 0.12, Math.min(W * 0.4, 9), 48), MAT.white); circ.rotation.x = -Math.PI / 2; circ.position.set(r.x, y, r.z); g.add(circ);
  if (full) for (const s of [-1, 1]) { const bl = Math.min(L * 0.3, 16.5), bw = Math.min(W * 0.75, 20); seg(s * L, -bw, s * (L - bl), -bw); seg(s * L, bw, s * (L - bl), bw); seg(s * (L - bl), -bw, s * (L - bl), bw); const [px, pz] = P(s * (L - bl * 0.66), 0); const spot = new THREE.Mesh(new THREE.CircleGeometry(0.2, 12), MAT.white); spot.rotation.x = -Math.PI / 2; spot.position.set(px, y, pz); g.add(spot); }
  scene.add(g); return g;
}
// Goal facing -u (goal line at u = gu, opening toward the pitch centre). width w, height h, depth dp.
function makeGoal(r, y, side, w, h, dp, postR = 0.06) {
  const g = new THREE.Group();
  const gu = side * r.len / 2;
  const P = (u, v, yy = 0) => { const [x, z] = rot(u, v, r.ang); return new THREE.Vector3(r.x + x, y + yy, r.z + z); };
  const postMat = MAT.white;
  const posts = [];
  for (const sv of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(postR, postR, h, 10), postMat); const pos = P(gu, sv * w / 2, h / 2); p.position.copy(pos); p.castShadow = true; g.add(p); posts.push({ x: pos.x, z: pos.z }); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(postR, postR, w + postR * 2, 10), postMat); bar.position.copy(P(gu, 0, h)); { const [dx, dz] = rot(0, 1, r.ang); bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(dx, 0, dz)); } bar.castShadow = true; g.add(bar);
  // net frame (back + sides) as wireframe boxes
  // net: back, two sides and roof panels with a repeating cord texture (0.12 m squares)
  const netPanel = (pw, ph) => { const geo = new THREE.PlaneGeometry(pw, ph); const uv = geo.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * pw / 0.48, uv.getY(i) * ph / 0.48); const m = new THREE.Mesh(geo, MAT.net); m.castShadow = false; return m; };
  { const back = netPanel(w, h); back.position.copy(P(gu + side * dp, 0, h / 2)); back.rotation.y = -r.ang + Math.PI / 2; g.add(back);
    const top = netPanel(dp, w); top.position.copy(P(gu + side * dp / 2, 0, h)); top.rotation.set(-Math.PI / 2, 0, -r.ang, 'YXZ'); g.add(top);
    for (const sv of [-1, 1]) { const sd = netPanel(dp, h); sd.position.copy(P(gu + side * dp / 2, sv * w / 2, h / 2)); sd.rotation.y = -r.ang; g.add(sd); } }
  for (const sv of [-1, 1]) { const bp = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, h * 0.6, 6), postMat); bp.position.copy(P(gu + side * dp, sv * w / 2, h * 0.3)); g.add(bp); }
  scene.add(g);
  // ball-only walls: back and sides of the net (low restitution)
  const a = P(gu + side * dp, -w / 2), b = P(gu + side * dp, w / 2), c1 = P(gu, -w / 2), c2 = P(gu, w / 2);
  const walls = [[a.x, a.z, b.x, b.z], [c1.x, c1.z, a.x, a.z], [c2.x, c2.z, b.x, b.z]];
  const ln = P(gu, -w / 2), ln2 = P(gu, w / 2);
  return { side, w, h, dp, posts, barY: y + h, walls, line: [ln.x, ln.z, ln2.x, ln2.z], mouth: P(gu, 0), inward: (() => { const [dx, dz] = rot(-side, 0, r.ang); return [dx, dz]; })(), mesh: g };
}
function stand(r, y, sideV, rows = 7) {
  const g = new THREE.Group();
  const L = r.len + 10, depth = rows * 1.1;
  const base = r.wid / 2 + 4;
  for (let i = 0; i < rows; i++) {
    const step = new THREE.Mesh(new THREE.BoxGeometry(L, 0.55 + i * 0.5, 1.1), i % 2 ? MAT.concrete : MAT.seats);
    const uv = step.geometry.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, uv.getX(k) * L / 4, uv.getY(k));
    const [x, z] = rot(0, sideV * (base + i * 1.1 + 0.55), r.ang);
    step.position.set(r.x + x, y + (0.55 + i * 0.5) / 2, r.z + z); step.rotation.y = -r.ang; step.castShadow = step.receiveShadow = true; g.add(step);
    // the crowd: a strip of fans on every row, leaning back a touch
    const fans = new THREE.Mesh(new THREE.PlaneGeometry(L, 1.55), MAT.crowd); const fuv = fans.geometry.attributes.uv; for (let k = 0; k < fuv.count; k++) fuv.setXY(k, fuv.getX(k) * L / 10 + i * 0.37, fuv.getY(k) * 0.55 + (i % 2) * 0.4);
    { const [fx, fz] = rot(0, sideV * (base + i * 1.1 + 0.05), r.ang); fans.position.set(r.x + fx, y + 0.55 + i * 0.5 + 0.62, r.z + fz); fans.rotation.y = -r.ang + (sideV > 0 ? 0 : Math.PI); fans.rotation.x = -sideV * 0.12; fans.castShadow = false; g.add(fans); }
  }
  const wallH = rows * 0.5 + 1.2;
  const back = new THREE.Mesh(new THREE.BoxGeometry(L, wallH, 0.4), MAT.navy); { const [x, z] = rot(0, sideV * (base + depth + 0.2), r.ang); back.position.set(r.x + x, y + wallH / 2, r.z + z); back.rotation.y = -r.ang; back.castShadow = true; g.add(back); }
  const roof = new THREE.Mesh(new THREE.BoxGeometry(L + 1, 0.3, depth + 3), MAT.metal); { const [x, z] = rot(0, sideV * (base + depth / 2 + 0.5), r.ang); roof.position.set(r.x + x, y + wallH + 1.8, r.z + z); roof.rotation.y = -r.ang; roof.rotation.x = sideV * 0.08; roof.castShadow = true; g.add(roof); }
  for (let i = 0; i <= 4; i++) { const col = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, wallH + 2, 8), MAT.navy); const [x, z] = rot(-L / 2 + i * L / 4, sideV * (base + depth + 1.2), r.ang); col.position.set(r.x + x, y + (wallH + 2) / 2, r.z + z); g.add(col); }
  // crest banner on the back wall
  const banner = new THREE.Mesh(new THREE.PlaneGeometry(6, 6), MAT.crest); { const [x, z] = rot(0, sideV * (base + depth - 0.05), r.ang); banner.position.set(r.x + x, y + wallH * 0.55, r.z + z); banner.rotation.y = -r.ang + (sideV > 0 ? Math.PI : 0); g.add(banner); }
  scene.add(g);
  // collision: the front of the stand is a wall
  const [ax, az] = rot(-L / 2, sideV * base, r.ang), [bx, bz] = rot(L / 2, sideV * base, r.ang);
  addSegment(r.x + ax, r.z + az, r.x + bx, r.z + bz, 4, 'stand');
}
function floodlight(x, z, y, h = 18) {
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.4, h, 10), MAT.fenceGrey); mast.position.set(x, y + h / 2, z); mast.castShadow = true; scene.add(mast);
  const head = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 0.4), MAT.botDark); head.position.set(x, y + h + 0.5, z); scene.add(head);
  const glow = new THREE.Mesh(new THREE.BoxGeometry(2.8, 1.2, 0.1), MAT.lampGlow); glow.position.set(x, y + h + 0.5, z); scene.add(glow); glow.userData.head = head;
  const halo = new THREE.Sprite(MAT.glowSprite); halo.scale.set(7, 5, 1); halo.position.set(x, y + h + 0.6, z); scene.add(halo);
  addCircle(x, z, 0.5, h);
  return { head, glow };
}
// ---------------------------------------------------------------------------
// The bowl: a two-tier all-seater stadium (Emirates / Camp Nou style) wrapped around the pitch,
// executive-box band between the tiers, cantilever roof ring, roof floodlights, big screens behind both goals.
// ---------------------------------------------------------------------------
function ringPoints(r, o, step = 5) {
  // rounded rectangle at offset o from the pitch edge, in pitch coords, counter-clockwise, closed
  // point counts depend only on `step` (not on o) so rings at different offsets line up vertex for vertex
  const hu = r.len / 2 + o, hv = r.wid / 2 + o, rc = Math.min(18 + o * 0.55, hv - 1, hu - 1);
  const pts = []; const nA = Math.max(4, Math.round(28 / step)), nL = Math.max(1, Math.round(r.len / step)), nW = Math.max(1, Math.round(r.wid / step));
  const arc = (cu, cv, a0, a1) => { for (let i = 0; i <= nA; i++) { const t = a0 + (a1 - a0) * i / nA; pts.push([cu + Math.cos(t) * rc, cv + Math.sin(t) * rc]); } };
  const line = (u0, v0, u1, v1) => { const n = Math.abs(u1 - u0) > Math.abs(v1 - v0) ? nL : nW; for (let i = 1; i < n; i++) pts.push([u0 + (u1 - u0) * i / n, v0 + (v1 - v0) * i / n]); };
  arc(hu - rc, hv - rc, 0, Math.PI / 2); line(hu - rc, hv, -hu + rc, hv);
  arc(-hu + rc, hv - rc, Math.PI / 2, Math.PI); line(-hu, hv - rc, -hu, -hv + rc);
  arc(-hu + rc, -hv + rc, Math.PI, Math.PI * 1.5); line(-hu + rc, -hv, hu - rc, -hv);
  arc(hu - rc, -hv + rc, Math.PI * 1.5, Math.PI * 2); line(hu, -hv + rc, hu, hv - rc);
  return pts;
}
function ringStrip(r, y, inner, outer, mat, uvAlong = 1, uvAcross = 1, vOff = 0, flip = false) {
  // quad strip between two rings [u,v,h] of equal length. uv: along the ring / across
  const pos = [], uv = [], idx = []; const n = inner.length; let dist = 0;
  for (let i = 0; i < n; i++) {
    const [u0, v0, h0] = inner[i], [u1, v1, h1] = outer[i];
    if (i) dist += Math.hypot(inner[i][0] - inner[i - 1][0], inner[i][1] - inner[i - 1][1]);
    const [x0, z0] = rot(u0, v0, r.ang), [x1, z1] = rot(u1, v1, r.ang);
    pos.push(r.x + x0, y + h0, r.z + z0, r.x + x1, y + h1, r.z + z1);
    uv.push(dist / uvAlong, vOff, dist / uvAlong, vOff + 1 / uvAcross);
  }
  for (let i = 0; i < n - 1; i++) { const a = i * 2, b = a + 1, c = a + 2, d = a + 3; if (flip) idx.push(a, c, b, b, c, d); else idx.push(a, b, c, b, d, c); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  const m = new THREE.Mesh(g, mat); m.castShadow = true; m.receiveShadow = true; scene.add(m); return m;
}
// stadium colours: the Rocco arena in navy and gold, the North London ground in red and white
const TH_ROCCO = { wall: 0x14275e, bg: '#14275e', dark: '#0d1a3f', fg: '#f2c233', seat: 0, name: 'ROCCO FC  ·  THE ROCCO ARENA', welcome: 'WELCOME TO THE ROCCO ARENA', screen: '#060b1c' };
const TH_NORTH = { wall: 0x8f1218, bg: '#a3131a', dark: '#6d0c11', fg: '#ffffff', seat: 0xc4161c, name: 'NORTH LONDON STADIUM', welcome: 'NORTH LONDON v ROCCO FC', screen: '#1a0506' };
function boxesTexture(th) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = th.bg; g.fillRect(0, 0, 1024, 256); g.fillStyle = th.fg; g.fillRect(0, 0, 1024, 10); g.fillRect(0, 246, 1024, 10);
  for (let i = 0; i < 8; i++) { const x = 14 + i * 128; const grd = g.createLinearGradient(0, 30, 0, 220); grd.addColorStop(0, '#9fc5ea'); grd.addColorStop(1, '#3d6ea8'); g.fillStyle = grd; g.fillRect(x, 34, 100, 180); g.fillStyle = 'rgba(255,255,255,0.35)'; g.fillRect(x + 8, 42, 30, 160); g.fillStyle = th.dark; g.fillRect(x + 48, 34, 4, 180); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}
function nameTexture(text, th) {
  const c = document.createElement('canvas'); c.width = 2048; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = th.dark; g.fillRect(0, 0, 2048, 256); g.fillStyle = th.fg; g.font = 'bold 190px Oswald, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 1024, 136);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}
function bowl(a, r, y, th = TH_ROCCO) {
  a.theme = th;
  const seatMat = th.seat ? new THREE.MeshStandardMaterial({ color: th.seat, roughness: 0.8 }) : MAT.seats, riserMat = MAT.concrete, crowdMat = MAT.crowd;
  const boxesMat = new THREE.MeshStandardMaterial({ map: boxesTexture(th), roughness: 0.35, metalness: 0.2 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0xd8dde3, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide });
  const wallMat = new THREE.MeshStandardMaterial({ color: th.wall, roughness: 0.7 });
  const tiers = [{ o: 6, h: 1.4, rows: 12, rise: 0.46, depth: 0.85 }, { o: 6 + 12 * 0.85 + 3.5, h: 1.4 + 12 * 0.46 + 4.6, rows: 13, rise: 0.56, depth: 0.85 }];
  // front hoarding wall (and the ball/player collision ring)
  const front = ringPoints(r, tiers[0].o); const frontPts = front.map(([u, v]) => [u, v, 0]);
  ringStrip(r, y, frontPts, front.map(([u, v]) => [u, v, tiers[0].h]), wallMat, 8, 1, 0, true);
  for (let i = 0; i < front.length - 1; i++) { const [ax, az] = rot(front[i][0], front[i][1], r.ang), [bx, bz] = rot(front[i + 1][0], front[i + 1][1], r.ang); addSegment(r.x + ax, r.z + az, r.x + bx, r.z + bz, 3, 'stand'); }
  let topO = 0, topH = 0;
  tiers.forEach((t, ti) => {
    for (let i = 0; i < t.rows; i++) {
      const o0 = t.o + i * t.depth, h0 = t.h + i * t.rise;
      const inner = ringPoints(r, o0), outer = ringPoints(r, o0 + t.depth);
      // tread (seats), riser (concrete), crowd strip leaning back on every row
      ringStrip(r, y, inner.map(([u, v]) => [u, v, h0]), outer.map(([u, v]) => [u, v, h0]), seatMat, 0.5, 1, 0, true);
      ringStrip(r, y, outer.map(([u, v]) => [u, v, h0]), outer.map(([u, v]) => [u, v, h0 + t.rise]), riserMat, 4, 2, 0, true);
      const lean = ringPoints(r, o0 + 0.35);
      ringStrip(r, y, inner.map(([u, v]) => [u, v, h0 + 0.05]), lean.map(([u, v]) => [u, v, h0 + 1.55]), crowdMat, 10, 1.9, (i % 3) * 0.3, true).castShadow = false;
      topO = o0 + t.depth; topH = h0 + t.rise;
    }
    if (ti === 0) {
      // executive boxes band between the tiers, with a gold-trimmed glass front
      const o = topO, h = topH; const next = tiers[1];
      ringStrip(r, y, ringPoints(r, o).map(([u, v]) => [u, v, h]), ringPoints(r, next.o).map(([u, v]) => [u, v, h]), riserMat, 4, 2, 0, true);   // walkway
      ringStrip(r, y, ringPoints(r, next.o).map(([u, v]) => [u, v, h]), ringPoints(r, next.o).map(([u, v]) => [u, v, next.h]), boxesMat, 12, 1, 0, true);
    }
  });
  // back wall, roof ring and its columns
  const backO = topO + 1.5, roofH = topH + 9;
  ringStrip(r, y, ringPoints(r, topO).map(([u, v]) => [u, v, topH]), ringPoints(r, backO).map(([u, v]) => [u, v, topH]), riserMat, 4, 2, 0, true);
  ringStrip(r, y, ringPoints(r, backO).map(([u, v]) => [u, v, 0]), ringPoints(r, backO).map(([u, v]) => [u, v, roofH]), wallMat, 8, 1, 0, false);
  ringStrip(r, y, ringPoints(r, backO + 2).map(([u, v]) => [u, v, roofH + 0.6]), ringPoints(r, tiers[0].o + 9).map(([u, v]) => [u, v, roofH - 3.2]), roofMat, 6, 1, 0, false);
  ringStrip(r, y, ringPoints(r, backO + 2).map(([u, v]) => [u, v, roofH + 0.6]), ringPoints(r, backO + 2).map(([u, v]) => [u, v, roofH - 1.6]), wallMat, 8, 1, 0, false);
  const cols = ringPoints(r, backO + 1, 14);
  for (const [u, v] of cols) { const [x, z] = rot(u, v, r.ang); const col = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.55, roofH + 0.6, 10), MAT.fenceGrey); col.position.set(r.x + x, y + (roofH + 0.6) / 2, r.z + z); col.castShadow = true; scene.add(col); addCircle(r.x + x, r.z + z, 0.6, roofH); }
  // club name across the roof fascia on both long sides and floodlight bars along the roof edge
  const nameTex = nameTexture(th.name, th); const nameMat = new THREE.MeshStandardMaterial({ map: nameTex, roughness: 0.6, emissive: 0x332a10, emissiveMap: nameTex, emissiveIntensity: 0.35 });
  for (const s of [-1, 1]) { const sign = new THREE.Mesh(new THREE.PlaneGeometry(40, 5), nameMat); const [x, z] = rot(0, s * (r.wid / 2 + backO + 2.05), r.ang); sign.position.set(r.x + x, y + roofH - 0.5, r.z + z); sign.rotation.y = -r.ang + (s > 0 ? 0 : Math.PI); scene.add(sign); }
  const lights = ringPoints(r, tiers[0].o + 9.5, 12);
  for (const [u, v] of lights) { const [x, z] = rot(u, v, r.ang); const head = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.9, 0.5), MAT.botDark); head.position.set(r.x + x, y + roofH - 3.4, r.z + z); head.rotation.y = -Math.atan2(v, u) + Math.PI / 2 - r.ang; scene.add(head); const glow = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.7, 0.1), MAT.lampGlow); glow.position.copy(head.position); glow.rotation.copy(head.rotation); scene.add(glow); const halo = new THREE.Sprite(MAT.glowSprite); halo.scale.set(6, 4, 1); halo.position.copy(head.position); scene.add(halo); }
  // big screens behind both goals, above the top tier
  a.screens = [];
  for (const s of [-1, 1]) {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 512; const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(22, 11), new THREE.MeshBasicMaterial({ map: tex, toneMapped: false }));
    const [x, z] = rot(s * (r.len / 2 + backO - 2), 0, r.ang); scr.position.set(r.x + x, y + roofH - 7, r.z + z); scr.rotation.y = -r.ang + (s > 0 ? -Math.PI / 2 : Math.PI / 2); scene.add(scr);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(23.5, 12.5, 0.8), MAT.botDark); frame.position.copy(scr.position); frame.rotation.copy(scr.rotation); frame.position.y += 0; frame.translateZ(-0.5); scene.add(frame);
    a.screens.push({ c, tex });
  }
  drawScreens(a, th.welcome);
  // concrete apron under the whole bowl
  const apron = ringPoints(r, backO + 12, 4); const shape = new THREE.Shape(apron.map(([u, v]) => { const [x, z] = rot(u, v, r.ang); return new THREE.Vector2(r.x + x, -(r.z + z)); }));
  const ag = new THREE.ShapeGeometry(shape); ag.rotateX(-Math.PI / 2); const uv = ag.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 4, uv.getY(i) / 4);
  const apronMesh = new THREE.Mesh(ag, MAT.pavement); apronMesh.position.y = y - 0.04; apronMesh.receiveShadow = true; scene.add(apronMesh);
}
export function drawScreens(a, line) {
  if (!a.screens) return;
  const m = a.match, th = a.theme || TH_ROCCO;
  for (const { c, tex } of a.screens) {
    const g = c.getContext('2d'); g.fillStyle = th.screen; g.fillRect(0, 0, 1024, 512);
    g.fillStyle = th.fg; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 498, 1024, 14);
    g.textAlign = 'center'; g.textBaseline = 'middle';
    if (m && m.active) {
      g.fillStyle = '#ffffff'; g.font = 'bold 64px Oswald, Impact, sans-serif'; g.fillText(a.teamHome, 260, 120); g.fillText(a.teamAway, 764, 120);
      g.fillStyle = th.fg; g.font = 'bold 230px Oswald, Impact, sans-serif'; g.fillText(`${m.home}  -  ${m.away}`, 512, 290);
      g.fillStyle = '#ffffff'; g.font = 'bold 72px Oswald, Impact, sans-serif'; g.fillText(m.time > 0 ? `${Math.floor(m.time / 60)}:${String(Math.ceil(m.time % 60) % 60).padStart(2, '0')}` : 'FULL TIME', 512, 440);
    } else { g.fillStyle = th.fg; g.font = 'bold 96px Oswald, Impact, sans-serif'; g.fillText(line || 'ROCCO FC', 512, 256); }
    tex.needsUpdate = true;
  }
}
function boards(r, y, text = 'ROCCO FC', th = TH_ROCCO) {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128; const g = c.getContext('2d');
  g.fillStyle = th.bg; g.fillRect(0, 0, 1024, 128); g.fillStyle = th.fg; g.font = 'bold 84px Oswald, Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const tw = g.measureText(text).width; if (tw > 440) g.font = `bold ${Math.floor(84 * 440 / tw)}px Oswald, Impact, sans-serif`;
  for (let i = 0; i < 2; i++) g.fillText(text, 256 + i * 512, 68);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = THREE.RepeatWrapping;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.7 }); const back = new THREE.MeshStandardMaterial({ color: th.wall, roughness: 0.8 });
  const L = r.len + 6, W = r.wid + 6;
  for (const [u0, v0, u1, v1] of [[-L / 2, -W / 2, L / 2, -W / 2], [-L / 2, W / 2, L / 2, W / 2], [-L / 2, -W / 2, -L / 2, W / 2], [L / 2, -W / 2, L / 2, W / 2]]) {
    const [ax, az] = rot(u0, v0, r.ang), [bx, bz] = rot(u1, v1, r.ang); const len = Math.hypot(bx - ax, bz - az);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), mat); m.material.map.repeat.set(len / 8, 1);
    m.position.set(r.x + (ax + bx) / 2, y + 0.45, r.z + (az + bz) / 2); m.rotation.y = -Math.atan2(bz - az, bx - ax);
    // face the text toward the pitch (plane normal is +z after rotation)
    const nx = Math.sin(m.rotation.y), nz = Math.cos(m.rotation.y); if ((r.x - m.position.x) * nx + (r.z - m.position.z) * nz < 0) m.rotation.y += Math.PI;
    scene.add(m);
    const bk = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), back); bk.position.copy(m.position); bk.rotation.y = m.rotation.y + Math.PI; scene.add(bk);
    addSegment(r.x + ax, r.z + az, r.x + bx, r.z + bz, 0.9, 'board');
  }
}
function cageFence(r, y, h = 3.6, gapU = 0) {
  // green weld-mesh cage around the rect; the two short ends have goal openings handled by goals' walls
  const g = new THREE.Group();
  const L = r.len / 2 + 1, W = r.wid / 2 + 1;
  const wire = new THREE.MeshStandardMaterial({ color: 0x2f7a3e, roughness: 0.5, metalness: 0.5, transparent: true, opacity: 0.55, side: THREE.DoubleSide });
  const edges = [[-L, -W, L, -W], [-L, W, L, W], [-L, -W, -L, W], [L, -W, L, W]];
  for (const [u0, v0, u1, v1] of edges) {
    const [ax, az] = rot(u0, v0, r.ang), [bx, bz] = rot(u1, v1, r.ang); const len = Math.hypot(bx - ax, bz - az);
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(len, h, Math.ceil(len), 6), wire); panel.position.set(r.x + (ax + bx) / 2, y + h / 2, r.z + (az + bz) / 2); panel.rotation.y = -Math.atan2(bz - az, bx - ax); g.add(panel);
    const grid = new THREE.Mesh(new THREE.PlaneGeometry(len, h, Math.ceil(len * 2), Math.ceil(h * 2)), new THREE.MeshBasicMaterial({ color: 0x1f5c2c, wireframe: true, transparent: true, opacity: 0.5 })); grid.position.copy(panel.position); grid.rotation.copy(panel.rotation); g.add(grid);
    for (let t = 0; t <= len; t += 3) { const x = ax + (bx - ax) * t / len, z = az + (bz - az) * t / len; const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, h, 6), MAT.fenceGreen); post.position.set(r.x + x, y + h / 2, r.z + z); g.add(post); }
    const top = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, len, 6), MAT.fenceGreen); top.position.set(r.x + (ax + bx) / 2, y + h, r.z + (az + bz) / 2); top.rotation.z = Math.PI / 2; top.rotation.y = -Math.atan2(bz - az, bx - ax); g.add(top);
    addSegment(r.x + ax, r.z + az, r.x + bx, r.z + bz, h, 'cage');
  }
  scene.add(g);
}

// ---------------------------------------------------------------------------
// Bots (footballers)
// ---------------------------------------------------------------------------
function makeFootballer(kit) {
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.26, 0.55, 4, 12), kit); body.position.y = 0.95; g.add(body);
  const shorts = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.3, 0.3, 12), MAT.white); shorts.position.y = 0.6; g.add(shorts);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), MAT.skin); head.position.y = 1.5; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, 0, Math.PI / 2.2), MAT.botDark); hair.position.y = 1.53; g.add(hair);
  const legs = [];
  for (const sx of [-0.12, 0.12]) { const leg = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.4, 4, 8), MAT.skin); leg.position.set(sx, 0.3, 0); g.add(leg); legs.push(leg); const sock = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.1, 0.22, 8), kit); sock.position.set(sx, 0.2, 0); leg.add(sock); sock.position.set(0, -0.2, 0); const boot = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.1, 0.3), MAT.eye); boot.position.set(0, -0.37, 0.04); leg.add(boot); }
  for (const sx of [-0.33, 0.33]) { const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, 0.4, 4, 8), MAT.skin); arm.position.set(sx, 0.95, 0); g.add(arm); }
  g.userData.legs = legs;
  g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
  scene.add(g);
  return g;
}

// ---------------------------------------------------------------------------
// Arena creation
// ---------------------------------------------------------------------------
function makeArena(opts) {
  const a = { id: opts.id, name: opts.name, rect: opts.rect, y: opts.y, goals: [], bots: [], ball: null, match: null, mode: opts.mode, walls: [], homeSide: -1, targets: [] };
  const tp = opts.treePad || [12, 8];
  (world.noTree = world.noTree || []).push({ x: opts.rect.x, z: opts.rect.z, ang: opts.rect.ang, len: opts.rect.len + tp[0], wid: opts.rect.wid + tp[1] });   // keep trees off the pitches and out of the goalmouths
  a.ball = new Ball(opts.rect.x, opts.y + 1.5, opts.rect.z);
  a.ball.home.set(opts.rect.x, opts.y + 1, opts.rect.z);
  arenas.push(a);
  return a;
}
// the largest rectangle (up to len × wid) that sits inside the green containing (x, z), aligned to the green's long axis
function fitInArea(x, z, len, wid) {
  const d = world.data; const a = d.areas.find((q) => (q.k === 'grass' || q.k === 'cemetery') && pointIn(x, z, q.p)); if (!a) return null;
  const r = pitchRect(a.p); const ca = Math.cos(-r.ang), sa = Math.sin(-r.ang);
  const inside = (u, v) => { const px = r.x + u * Math.cos(r.ang) - v * Math.sin(r.ang), pz = r.z + u * Math.sin(r.ang) + v * Math.cos(r.ang); return pointIn(px, pz, a.p); };
  // shrink until all four corners (plus the goal mouths, 4 m beyond the ends) are on the grass
  for (let s = 1; s >= 0.3; s -= 0.05) {
    const L = len * s, Wd = wid * s; let ok = true;
    for (const [u, v] of [[-L / 2 - 4, -Wd / 2], [-L / 2 - 4, Wd / 2], [L / 2 + 4, -Wd / 2], [L / 2 + 4, Wd / 2], [0, -Wd / 2 - 2], [0, Wd / 2 + 2]]) if (!inside(u, v)) { ok = false; break; }
    if (ok) return { x: r.x, z: r.z, ang: r.ang, len: L, wid: Wd };
  }
  return { x: r.x, z: r.z, ang: r.ang, len: len * 0.3, wid: wid * 0.3 };
}
function pointIn(x, z, p) { let inside = false; for (let i = 0, j = p.length - 1; i < p.length; j = i++) { const xi = p[i][0], zi = p[i][1], xj = p[j][0], zj = p[j][1]; if ((zi > z) !== (zj > z) && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside; } return inside; }
export function buildArenas() {
  const W = Object.fromEntries(CFG.worlds.map((w) => [w.id, w]));
  // --- Rocco FC Stadium (the real pitch by St Thomas the Apostle College) ---
  {
    const r = stadiumRect();
    const y = addFlatZone(r.x, r.z, Math.hypot(r.len / 2 + STADIUM.bowl, r.wid / 2 + STADIUM.bowl) + 4, 36) + 0.1;
    const a = makeArena({ id: 'stadium', name: 'Rocco FC Stadium', rect: r, y, mode: 'match' });
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(r.len + 12, r.wid + 12), MAT.astro); turf.geometry.attributes.uv.array.forEach((v, i, arr) => (arr[i] = v * (i % 2 ? (r.wid + 12) / 4 : (r.len + 12) / 4))); turf.rotation.x = -Math.PI / 2; turf.rotation.z = -r.ang; turf.position.set(r.x, y - 0.02, r.z); turf.receiveShadow = true; scene.add(turf);
    pitchLines(r, y + 0.01, true);
    for (const s of [-1, 1]) a.goals.push(makeGoal(r, y, s, 7.32, 2.44, 2.2));
    bowl(a, r, y);
    boards(r, y, 'ROCCO FC   ·   TEAM ROCCO   ·   COME ON ROCCO');
    // dugouts + centre crest
    const crest = new THREE.Mesh(new THREE.CircleGeometry(4, 32), MAT.crest); crest.rotation.x = -Math.PI / 2; crest.rotation.z = -r.ang; crest.position.set(r.x, y + 0.015, r.z); scene.add(crest);
    a.teamHome = 'ROCCO FC'; a.teamAway = 'NUNHEAD ROVERS'; a.big = true;
  }
  // --- North London Stadium: an away ground on its own patch of grass off the north edge of the map ---
  if (W.north) {
    const w = W.north; const r = { x: w.x, z: w.z, ang: 0, len: STADIUM.len, wid: STADIUM.wid };
    const y = addFlatZone(r.x, r.z, 380, 10) + 0.1;
    const a = makeArena({ id: 'north', name: 'North London Stadium', rect: r, y, mode: 'match' });
    const land = new THREE.Mesh(new THREE.CircleGeometry(390, 64), new THREE.MeshStandardMaterial({ color: 0x4f7d3a, roughness: 1 })); land.rotation.x = -Math.PI / 2; land.position.set(r.x, y - 0.16, r.z); land.receiveShadow = true; scene.add(land);
    const turf = new THREE.Mesh(new THREE.PlaneGeometry(r.len + 12, r.wid + 12), MAT.astro); turf.geometry.attributes.uv.array.forEach((v, i, arr) => (arr[i] = v * (i % 2 ? (r.wid + 12) / 4 : (r.len + 12) / 4))); turf.rotation.x = -Math.PI / 2; turf.position.set(r.x, y - 0.02, r.z); turf.receiveShadow = true; scene.add(turf);
    pitchLines(r, y + 0.01, true);
    for (const sd of [-1, 1]) a.goals.push(makeGoal(r, y, sd, 7.32, 2.44, 2.2));
    bowl(a, r, y, TH_NORTH);
    boards(r, y, 'NORTH LONDON   ·   THE REDS   ·   NORTH LONDON', TH_NORTH);
    a.teamHome = 'ROCCO FC'; a.teamAway = 'NORTH LONDON'; a.big = true;
  }
  // --- The Cage at Edmund Waller ---
  {
    const w = W.cage; const pitch = findPitch(w.x, w.z, 90, (p) => p.k === 'pitch' && (p.surface === 'asphalt' || p.sport === 'multi' || p.sport === 'basketball'));
    let r = pitch ? pitchRect(pitch.p) : { x: w.x, z: w.z, ang: 0, len: 30, wid: 16 };
    r.len = Math.max(r.len, 28); r.wid = Math.max(r.wid, 15);
    const y = addFlatZone(r.x, r.z, Math.max(r.len, r.wid) / 2 + 8, 14) + 0.1;
    const a = makeArena({ id: 'cage', name: 'The Cage', rect: r, y, mode: 'cage' });
    const courtMat = MAT.tarmac.clone(); courtMat.map = MAT.tarmac.map.clone(); courtMat.map.repeat.set((r.len + 2) / 6, (r.wid + 2) / 6); courtMat.map.needsUpdate = true; courtMat.color.setHex(0xb9bcc2);
    const court = new THREE.Mesh(new THREE.PlaneGeometry(r.len + 2, r.wid + 2), courtMat); court.rotation.x = -Math.PI / 2; court.rotation.z = -r.ang; court.position.set(r.x, y - 0.02, r.z); court.receiveShadow = true; scene.add(court);
    pitchLines(r, y + 0.01, false);
    for (const s of [-1, 1]) a.goals.push(makeGoal(r, y, s, 3.6, 1.8, 1.0, 0.05));
    cageFence(r, y, 3.6);
    for (const [su, sv] of [[-1, -1], [1, 1]]) { const [x, z] = rot(su * (r.len / 2 + 2.5), sv * (r.wid / 2 + 2.5), r.ang); floodlight(r.x + x, r.z + z, y, 9); }
    a.teamHome = 'CAM'; a.teamAway = 'YEAR 6';
  }
  // --- Dr Harold Moody Park ---
  {
    const w = W.park; const r = fitInArea(w.x, w.z, 36, 22) || { x: w.x + 6, z: w.z - 10, ang: 0.3, len: 36, wid: 22 };
    const y = addFlatZone(r.x, r.z, 26, 16) + 0.1;
    const a = makeArena({ id: 'park', name: 'Dr Harold Moody Park', rect: r, y, mode: 'free' });
    for (const s of [-1, 1]) a.goals.push(makeGoal(r, y, s, 4.4, 1.9, 1.2, 0.05));
    // cones as touchline markers
    for (let i = -2; i <= 2; i++) for (const sv of [-1, 1]) { const [x, z] = rot(i * r.len / 4, sv * r.wid / 2, r.ang); const cone = new THREE.Mesh(new THREE.ConeGeometry(0.18, 0.4, 8), new THREE.MeshStandardMaterial({ color: 0xff7a00 })); cone.position.set(r.x + x, y + 0.2, r.z + z); scene.add(cone); }
    a.teamHome = 'CAM'; a.teamAway = 'PARK KEEPER';
  }
  // --- Nunhead Green: a small pitch marked out on the main lawn, lying along the Green (surveyed by tools/green_plan.py
  //     so it clears the railings, the paths and the trees), with three targets to knock down in the far goal ---
  {
    const w = W.nunhead; const gp = world.green && world.green.pitch;
    const r = gp ? { x: gp.x, z: gp.z, ang: gp.ang, len: gp.len, wid: gp.wid } : fitInArea(w.x, w.z, 26, 16) || { x: w.x + 4, z: w.z + 8, ang: -0.6, len: 26, wid: 16 };
    const y = addFlatZone(r.x, r.z, Math.hypot(r.len / 2 + 2, r.wid / 2) + 1, 12) + 0.1;
    const a = makeArena({ id: 'nunhead', name: 'Nunhead Green', rect: r, y, mode: 'targets', treePad: gp ? [4.8, 2.4] : null });
    pitchLines(r, y - 0.07, false);
    // the goals and targets are the browser game's own: the Unreal level stands its goals on the same pitch (world.json)
    for (const s of [-1, 1]) { const g = makeGoal(r, y, s, 3.6, 1.8, 1.0, 0.05); g.mesh.userData.noExport = true; a.goals.push(g); }
    for (let i = -1; i <= 1; i++) {
      const [x, z] = rot(r.len / 2 + 0.45, i * 1.15, r.ang);
      const board = new THREE.Mesh(new THREE.BoxGeometry(0.08, 1.2, 1.0), new THREE.MeshStandardMaterial({ color: [0xff3b5c, 0xffd83d, 0x2fb0ff][i + 1], roughness: 0.6 }));
      board.position.set(r.x + x, y + 0.6, r.z + z); board.rotation.y = -r.ang; board.castShadow = true; board.userData.noExport = true; scene.add(board);
      a.targets.push({ mesh: board, x: r.x + x, z: r.z + z, up: true, t: 0 });
    }
    a.teamHome = 'CAM'; a.teamAway = 'TARGETS';
  }
}

// ---------------------------------------------------------------------------
// Match control
// ---------------------------------------------------------------------------
const HUD = {};
function hud() { if (!HUD.el) { HUD.el = $('matchHud'); HUD.home = $('mhHome'); HUD.away = $('mhAway'); HUD.time = $('mhTime'); HUD.names = $('mhNames'); } return HUD; }
// where Cam lands when he picks a world: on the touchline (or just inside the cage), facing the ball
export function arenaSpawn(id) {
  const a = arenas.find((q) => q.id === id); if (!a) return null;
  const r = a.rect; const inside = a.mode !== 'match';
  const [ox, oz] = rot(inside ? -r.len / 2 + 7 : 0, inside ? 0 : r.wid / 2 - 2.5, r.ang);
  const x = r.x + ox, z = r.z + oz; const dx = r.x - x, dz = r.z - z;
  return { x, z, yaw: Math.atan2(-dx, -dz) };
}
function inRect(a, x, z, pad = 2) { const [u, v] = rot(x - a.rect.x, z - a.rect.z, -a.rect.ang); return Math.abs(u) < a.rect.len / 2 + pad && Math.abs(v) < a.rect.wid / 2 + pad; }

function spawnBots(a) {
  for (const b of a.bots) scene.remove(b.mesh); a.bots.length = 0;
  const r = a.rect;
  const add = (kit, u, v, role, team) => { const kind = role === 'keeper' ? 'boyKeeper' : team === 'home' ? 'boyHome' : 'boyAway'; const mesh = makeNpc(kind); scene.add(mesh); const [x, z] = rot(u, v, r.ang); const b = { mesh, x: r.x + x, z: r.z + z, role, team, vx: 0, vz: 0, cool: 0, home: [u, v], phase: Math.random() * 6 }; a.bots.push(b); return b; };
  if (a.mode === 'match') {
    // five-a-side: Cam + three team-mates + keeper against four Rovers and their keeper
    add(MAT.kitKeeper, -r.len / 2 + 1.2, 0, 'keeper', 'home');          // Cam's keeper (home attacks +u side)
    add(MAT.kitHome, -r.len * 0.25, 7, 'mate', 'home'); add(MAT.kitHome, -r.len * 0.25, -7, 'mate', 'home'); add(MAT.kitHome, -r.len * 0.1, 0, 'mate', 'home');
    add(MAT.kitKeeper, r.len / 2 - 1.2, 0, 'keeper', 'away');
    add(MAT.kitAway, r.len * 0.12, -5, 'out', 'away'); add(MAT.kitAway, r.len * 0.12, 5, 'out', 'away'); add(MAT.kitAway, r.len * 0.3, -9, 'out', 'away'); add(MAT.kitAway, r.len * 0.3, 9, 'out', 'away');
  } else if (a.mode === 'cage') {
    // three-a-side in the cage: Cam and two mates against three
    add(MAT.kitHome, -r.len * 0.25, 3, 'mate', 'home'); add(MAT.kitHome, -r.len * 0.25, -3, 'mate', 'home');
    add(MAT.kitAway, r.len * 0.2, -3, 'out', 'away'); add(MAT.kitAway, r.len * 0.3, 3, 'out', 'away'); add(MAT.kitAway, r.len * 0.1, 0, 'out', 'away');
  } else if (a.mode === 'free') {
    add(MAT.kitKeeper, r.len / 2 - 1.2, 0, 'keeper', 'away');
  }
}

export function startMatch(a) {
  if (a.match && a.match.active) return;
  a.match = { active: true, time: a.mode === 'match' ? 180 : a.mode === 'cage' ? 90 : 0, home: 0, away: 0, kickoffT: 0, celebrate: 0, half: 1 };
  spawnBots(a);
  a.ball.reset(a.rect.x, a.y + 0.5, a.rect.z);
  if ((a.mode === 'match' || a.mode === 'cage') && !a.ref) { a.ref = makeNpc('referee'); scene.add(a.ref); const [rx, rz] = rot(0, -6, a.rect.ang); a.ref.position.set(a.rect.x + rx, a.y, a.rect.z + rz); a.refX = a.ref.position.x; a.refZ = a.ref.position.z; }
  const h = hud(); h.el.hidden = false; h.names.textContent = `${a.teamHome}  v  ${a.teamAway}`;
  playSfx(CFG.sfx.whistle, 0.8); say('woohoo', true);
  showToast(a.mode === 'match' ? 'KICK OFF!' : a.mode === 'cage' ? 'CAGE MATCH!' : a.mode === 'targets' ? 'KNOCK DOWN THE TARGETS' : 'KICKABOUT', 1600);
  feed(`${a.name}: ${a.mode === 'match' ? `3 minutes against ${a.teamAway}` : a.mode === 'cage' ? '90 seconds in the cage' : 'free play'}`);
  emit('match', a.id);
}
function endMatch(a) {
  if (!a.match || !a.match.active) return;
  a.match.active = false;
  const h = hud(); setTimeout(() => { if (!activeArena || !activeArena.match || !activeArena.match.active) h.el.hidden = true; }, 3500);
  synth('whistle'); setTimeout(() => synth('whistle'), 250); setTimeout(() => synth('whistle'), 500);
  const won = a.match.home > a.match.away;
  showToast(a.match.home === a.match.away ? `FULL TIME  ${a.match.home}-${a.match.away}` : won ? `ROCCO WIN ${a.match.home}-${a.match.away}!` : `LOST ${a.match.home}-${a.match.away}`, 3200);
  say(won ? 'woohoo' : 'ooh', true);
  if (won) { addScore(1000); emit('win', a.id); }
  for (const b of a.bots) scene.remove(b.mesh); a.bots.length = 0;
  playSfx(CFG.sfx.whistle, 0.8); if (a.big) playSfx(CFG.sfx.crowdGoal, 0.5);
  emit('fulltime', a.id);
}
function goalScored(a, forHome) {
  const m = a.match;
  if (forHome) { m.home++; player.goals++; addScore(500); say('ohyeah', true); showToast('GOAL!!!', 1600); crowdCheer(a); feed(a.ball.lastKicker === 'p2' ? `GOAL! Player 2 scores for ${a.teamHome}` : a.ball.lastKicker === 'cam' ? `GOAL! Cam scores for ${a.teamHome}` : `GOAL for ${a.teamHome}!`); emit('goal', a.id); }
  else { m.away++; say('ohno', true); showToast(`${a.teamAway} SCORE`, 1400); feed(a.ball.lastKicker === 'p2' ? `Player 2 scores for ${a.teamAway}` : `${a.teamAway} score`); if (a.big) playSfx(CFG.sfx.groan, 0.8); else crowdCheer(a, 0.4); }
  playSfx(CFG.sfx.whistle, 0.5);
  m.celebrate = 2.2;
}

// ---------------------------------------------------------------------------
// Per-frame
// ---------------------------------------------------------------------------
const PR = 0.42;
let lastHeader = 0;
export function updateFootball(dt, t, input) {
  // active arena = the one whose rect (padded) contains Cam, else nearest ball within 70 m for free kicks
  let near = null, nd = 1e9;
  for (const a of arenas) { const d = Math.hypot(a.ball.pos.x - player.pos.x, a.ball.pos.z - player.pos.z); if (d < nd) { nd = d; near = a; } }
  let inside = null; for (const a of arenas) if (inRect(a, player.pos.x, player.pos.z, 3)) inside = a;
  const prev = activeArena;
  activeArena = inside || (nd < 70 ? near : null);
  if (inside && (!inside.match || !inside.match.active) && !inside.pen && !(inside.noAuto > 0) && player.grounded) startMatch(inside);
  for (const a of arenas) if (a.noAuto > 0) a.noAuto -= dt;
  // football-game controls, the TV camera and player 2 belong to a live match at a stadium or in the cage
  const fcA = activeArena && (activeArena.mode === 'match' || activeArena.mode === 'cage') && activeArena.match && activeArena.match.active && inRect(activeArena, player.pos.x, player.pos.z, 8) ? activeArena : null;
  player.onPitch = !!fcA; player.who = 'cam'; player.team = 'home'; player.inp = input;
  cam.bc = fcA && (camTV || mp.mode !== 'off') ? tvCam(fcA) : null;
  syncP2(fcA, dt);
  if (prev && prev !== activeArena && prev.match && prev.match.active && prev.mode !== 'match') { /* leaving a free arena keeps it running */ }

  // crowd beds: the stadium murmurs (louder during a match), the cage has the playground, the parks have birds
  { const a = activeArena; const inside = a && inRect(a, player.pos.x, player.pos.z, 30);
    if (a && a.big && inside) setAmbience(CFG.sfx.crowdLoop, a.match && a.match.active ? 0.9 : 0.45);
    else if (a && a.big) setAmbience(CFG.sfx.crowdLoop, 0.2);
    else if (a && a.id === 'cage' && inside) setAmbience(CFG.sfx.playground, 0.5);
    else setAmbience(null, 0); }
  for (const a of arenas) {
    const ball = a.ball;
    if (a.ref) updateRef(a, dt, t);
    if (a.pen) updatePenalties(a, dt, t);
    const far = Math.hypot(ball.pos.x - player.pos.x, ball.pos.z - player.pos.z) > 140;
    if (far && ball.sleep > 2) continue;   // asleep far away: skip physics
    // --- player ↔ ball ---
    if (a === activeArena) { actorBall(a, dt, t, player); if (p2 && p2.arena === a) actorBall(a, dt, t, p2); }
    // --- physics ---
    ball.step(dt, groundAt, (b) => worldBounce(a, b));
    // --- goals / nets / targets ---
    for (const g of a.goals) ballGoal(a, g, ball);
    for (const tg of a.targets) { if (tg.up && Math.hypot(ball.pos.x - tg.x, ball.pos.z - tg.z) < BALL_R + 0.8 && ball.pos.y < a.y + 1.4 && ball.vel.length() > 3) { tg.up = false; tg.t = 0; addScore(150); say('ohyeah', true); synth('post'); feed('Target down!'); ball.vel.multiplyScalar(0.3); if (a.targets.every((q) => !q.up)) { showToast('ALL TARGETS DOWN!', 2000); say('woohoo', true); addScore(500); emit('targets'); setTimeout(() => a.targets.forEach((q) => { q.up = true; q.mesh.rotation.x = 0; }), 4000); } } if (!tg.up) { tg.t += dt; tg.mesh.rotation.x = -Math.min(1.5, tg.t * 6); } }
    // --- lost ball: bring it back after a while ---
    if (!inRect(a, ball.pos.x, ball.pos.z, a.mode === 'match' ? 14 : 40) && ball.sleep > 4) { ball.reset(ball.home.x, ball.home.y + 1, ball.home.z); feed('Ball back on the pitch'); }
    // --- bots + match ---
    if (a.match && a.match.active) updateMatch(a, dt, t);
  }
  // HUD
  if (!activeArena || !activeArena.match || !activeArena.match.active) { const h = hud(); if (!h.el.hidden && !arenas.some((q) => q.pen)) h.el.hidden = true; }
  if (activeArena && activeArena.match && activeArena.match.active) {
    const h = hud(), m = activeArena.match;
    // free kickabouts and the target game only show their board while Cam is on that pitch
    if (activeArena.mode === 'targets' || activeArena.mode === 'free') { const near = inRect(activeArena, player.pos.x, player.pos.z, 14); h.el.hidden = !near; if (!near) return; }
    if (activeArena.mode === 'targets') { h.home.textContent = activeArena.targets.filter((q) => !q.up).length; h.away.textContent = activeArena.targets.length; h.time.textContent = 'DOWN'; return; }
    h.el.hidden = false;
    h.home.textContent = m.home; h.away.textContent = m.away;
    if (activeArena.screens && (activeArena._scrT = (activeArena._scrT || 0) + dt) > 0.5) { activeArena._scrT = 0; drawScreens(activeArena); }
    h.time.textContent = m.time > 0 ? `${Math.floor(m.time / 60)}:${String(Math.ceil(m.time % 60) % 60).padStart(2, '0')}` : 'FREE';
  }
}

function worldBounce(a, b) {
  const res = collideCircle(b.pos.x, b.pos.z, BALL_R, b.pos.y - BALL_R, 0.3, (nx, nz, kind) => b.bounceOff(nx, nz, kind === 'cage' ? 0.75 : kind === 'board' ? 0.6 : 0.5, kind === 'cage' ? 'fence' : 'bounce'));
  b.pos.x = res.x; b.pos.z = res.z;
  // goal nets + posts
  for (const g of a.goals) {
    for (const [ax, az, bx, bz] of g.walls) { const r = segPush(b.pos.x, b.pos.z, BALL_R, ax, az, bx, bz); if (r && b.pos.y < g.barY + 0.4) { b.pos.x += r[0] * r[2]; b.pos.z += r[1] * r[2]; b.bounceOff(r[0], r[1], 0.15, null); b.vel.multiplyScalar(0.7); } }
    for (const p of g.posts) { const dx = b.pos.x - p.x, dz = b.pos.z - p.z, d = Math.hypot(dx, dz), rr = BALL_R + 0.06; if (d < rr && d > 1e-6 && b.pos.y < g.barY + 0.1) { b.pos.x = p.x + dx / d * rr; b.pos.z = p.z + dz / d * rr; b.bounceOff(dx / d, dz / d, 0.8, 'post'); } }
    // crossbar: a horizontal cylinder along the goal line at barY
    { const [ax, az, bx, bz] = g.line; const r = segPush(b.pos.x, b.pos.z, BALL_R + 0.06, ax, az, bx, bz); if (r && Math.abs(b.pos.y - g.barY) < BALL_R + 0.06) { const dy = b.pos.y - g.barY; const d = Math.hypot(r[2] > 0 ? (BALL_R + 0.06 - r[2]) : 0, dy); if (b.vel.y > 0 && dy < 0) { b.vel.y = -b.vel.y * 0.6; synth('post'); } else if (dy > 0 && b.vel.y < 0) { b.vel.y = -b.vel.y * 0.6; synth('post'); } } }
  }
}
import { circleSegmentPush as segPush } from './ball.js';

function crowdCheer(a, vol = 1) {
  if (a.big) playSfx(CFG.sfx.crowdGoal, vol); else if (a.id === 'cage') playSfx(CFG.sfx.kidsCheer, vol * 0.8); else if (a.id === 'park') playSfx(CFG.sfx.parkClap, vol * 0.7); else playSfx(CFG.sfx.kidsCheer, vol * 0.35);
}
export function inGoal(a, g, ball) {
  const [ax, az, bx, bz] = g.line; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const inx = g.inward[0], inz = g.inward[1];
  const depthIn = -((ball.pos.x - mx) * inx + (ball.pos.z - mz) * inz);
  const along = Math.abs((ball.pos.x - mx) * -inz + (ball.pos.z - mz) * inx);
  return depthIn > BALL_R && depthIn < g.dp + 0.5 && along < g.w / 2 && ball.pos.y < g.barY;
}
function updateRef(a, dt, t) {
  const r = a.ref, b = a.ball; const live = a.match && a.match.active;
  // stand off the play, ~9 m from the ball toward the centre line, never on the pitch edge
  const [bu, bv] = rot(b.pos.x - a.rect.x, b.pos.z - a.rect.z, -a.rect.ang);
  const tu = live ? Math.max(-a.rect.len / 2 + 4, Math.min(a.rect.len / 2 - 4, bu * 0.6)) : 0, tv = live ? (bv > 0 ? bv - 8 : bv + 8) : -6;
  const [tx, tz] = rot(tu, tv, a.rect.ang); const gx = a.rect.x + tx, gz = a.rect.z + tz;
  const dx = gx - r.position.x, dz = gz - r.position.z, d = Math.hypot(dx, dz);
  if (d > 1.5) { const sp = Math.min(d, (live ? 3.2 : 1.4) * dt); r.position.x += dx / d * sp; r.position.z += dz / d * sp; r.rotation.y = Math.atan2(dx, dz); npcPlay(r, 'walk'); }
  else { npcPlay(r, 'idle'); r.rotation.y = Math.atan2(b.pos.x - r.position.x, b.pos.z - r.position.z); }
  r.position.y = groundAt(r.position.x, r.position.z).y;
  npcUpdate(r, dt);
}
function ballGoal(a, g, ball) {
  const m = a.match; if (!m || !m.active || m.celebrate > 0) return;
  // a keeper's throw-out rolling into a goal is not a goal: goal kick instead
  if (ball.lastKicker === 'keeper' && inGoal(a, g, ball)) { ball.reset(a.rect.x, a.y + 0.5, a.rect.z); feed('Goal kick'); return; }
  // near miss: a hard shot from Cam that goes wide or over
  if (!inGoal(a, g, ball) && ball.lastKicker === 'cam' && ball.vel.length() > 7 && !a._missT) {
    const [ax, az, bx, bz] = g.line; const mx = (ax + bx) / 2, mz = (az + bz) / 2; const inx = g.inward[0], inz = g.inward[1];
    const depthIn = -((ball.pos.x - mx) * inx + (ball.pos.z - mz) * inz); const along = Math.abs((ball.pos.x - mx) * -inz + (ball.pos.z - mz) * inx);
    if (depthIn > BALL_R && depthIn < 2 && along < g.w / 2 + 5 && (along > g.w / 2 || ball.pos.y >= g.barY)) { a._missT = 6; if (a.big) playSfx(CFG.sfx.groan, 0.7); feed(g.side === 1 ? 'Just wide!' : 'Off target'); say('ohno', true); }
  }
  if (a._missT > 0) a._missT -= 1 / 60;
  // ball fully past the goal line, between the posts, under the bar, moving into the goal
  const [ax, az, bx, bz] = g.line; const mx = (ax + bx) / 2, mz = (az + bz) / 2;
  const inx = g.inward[0], inz = g.inward[1];
  const depthIn = -((ball.pos.x - mx) * inx + (ball.pos.z - mz) * inz);   // >0 means behind the line
  const along = Math.abs((ball.pos.x - mx) * -inz + (ball.pos.z - mz) * inx);
  if (depthIn > BALL_R && depthIn < g.dp + 0.5 && along < g.w / 2 && ball.pos.y < g.barY) {
    // which team attacks this goal? home attacks side +1 (the far goal), away attacks side -1
    const forHome = g.side === 1;
    if (a.mode === 'targets') return;
    goalScored(a, forHome);
  }
}

// --- the TV camera: on the touchline, following the ball. The left stick then moves relative to the screen. ---
let camTV = true;
export function toggleMatchCam() { camTV = !camTV; showToast(camTV ? 'TV CAMERA' : 'BEHIND CAM', 1100); }
function tvCam(a) {
  const r = a.rect, b = a.ball, big = a.mode === 'match';
  const [bu, bv] = rot(b.pos.x - r.x, b.pos.z - r.z, -r.ang), [pu] = rot(player.pos.x - r.x, player.pos.z - r.z, -r.ang);
  const lim = Math.max(0, r.len / 2 - (big ? 12 : 6));
  const fu = Math.max(-lim, Math.min(lim, bu * 0.75 + pu * 0.25));
  const off = big ? 9.5 : 1, h = big ? 9.5 : 15;   // the cage has houses right beside it, so its camera sits high over the touchline
  const [cx, cz] = rot(fu * 0.92, r.wid / 2 + off, r.ang), [lx, lz] = rot(fu, Math.max(-r.wid / 2, Math.min(r.wid / 2, bv)) * 0.35 - r.wid * 0.08, r.ang);
  const [fx, fz] = rot(0, -1, r.ang); cam.yaw = Math.atan2(-fx, -fz);
  return { x: r.x + cx, y: a.y + h, z: r.z + cz, lx: r.x + lx, ly: a.y + 0.8, lz: r.z + lz };
}

// --- player 2: a second footballer on the same screen, on either team ---
let p2 = null;
function syncP2(a, dt) {
  const want = a && mp.mode !== 'off';
  if (p2 && (!want || p2.arena !== a || p2.team !== mp.mode)) { scene.remove(p2.mesh); p2 = null; }
  if (want && !p2) {
    const team = mp.mode, r = a.rect; const npc = makeNpc(team === 'home' ? 'boyHome' : 'boyAway'); const mesh = new THREE.Group(); mesh.add(npc);
    const mark = new THREE.Mesh(new THREE.ConeGeometry(0.17, 0.36, 4), new THREE.MeshBasicMaterial({ color: team === 'home' ? 0xffd83d : 0xff3b5c })); mark.rotation.x = Math.PI; mark.position.y = 1.95; mesh.add(mark);
    const [x, z] = rot(team === 'home' ? -6 : 6, 4, r.ang);
    p2 = { arena: a, team, who: 'p2', mesh, npc, pos: new THREE.Vector3(r.x + x, a.y, r.z + z), vel: new THREE.Vector3(), yaw: 0, kickCharge: 0, kicking: 0, lobCharge: 0, touchCool: 0, grounded: true, onPitch: true, inp: input2, mvx: 0, mvz: 1, moving: false };
    scene.add(mesh); feed(`Player 2 joins ${team === 'home' ? a.teamHome : a.teamAway}`);
  }
  if (!p2) return;
  const inp = input2, r = a.rect;
  const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw), rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
  const wx = fx * -inp.iz + rx * inp.ix, wz = fz * -inp.iz + rz * inp.ix; const len = Math.hypot(inp.ix, inp.iz), moving = len > 0.08;
  const speed = (inp.run ? CFG.runSpeed : CFG.walkSpeed) * (p2.kicking > 0 ? 0.5 : 1), k = Math.min(1, 36 * dt / speed);
  p2.vel.x += ((moving ? wx * speed * Math.min(1, len * 1.2) : 0) - p2.vel.x) * k; p2.vel.z += ((moving ? wz * speed * Math.min(1, len * 1.2) : 0) - p2.vel.z) * k;
  p2.pos.x += p2.vel.x * dt; p2.pos.z += p2.vel.z * dt;
  let [u, v] = rot(p2.pos.x - r.x, p2.pos.z - r.z, -r.ang); const pd = a.mode === 'match' ? 4.5 : 0.6;
  u = Math.max(-r.len / 2 - pd, Math.min(r.len / 2 + pd, u)); v = Math.max(-r.wid / 2 - pd, Math.min(r.wid / 2 + pd, v));
  const [qx, qz] = rot(u, v, r.ang); p2.pos.x = r.x + qx; p2.pos.z = r.z + qz; p2.pos.y = groundAt(p2.pos.x, p2.pos.z).y;
  p2.moving = moving; if (moving) { const l = Math.hypot(wx, wz) || 1; p2.mvx = wx / l; p2.mvz = wz / l; let d = Math.atan2(wx, wz) - p2.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); p2.yaw += d * Math.min(1, 14 * dt); }
  p2.kicking = Math.max(0, p2.kicking - dt);
  p2.mesh.position.copy(p2.pos); p2.mesh.rotation.y = p2.yaw;
  npcPlay(npc2(), Math.hypot(p2.vel.x, p2.vel.z) > 0.8 ? 'run' : 'idle'); npcUpdate(npc2(), dt);
}
const npc2 = () => p2.npc;

// Everyone on A's side that a pass can go to: the outfield bots and the other human
function mates(a, A) {
  const out = a.bots.filter((q) => q.team === A.team && q.role !== 'keeper').map((q) => ({ x: q.x, z: q.z }));
  for (const h of [player, p2]) if (h && h !== A && h.team === A.team) out.push({ x: h.pos.x, z: h.pos.z });
  return out;
}
// where a kick goes: in a match, the way the stick points (or the way you face); elsewhere, facing blended with the camera
function aimDir(A) {
  const fx = Math.sin(A.yaw), fz = Math.cos(A.yaw);
  if (A.onPitch) return A.moving ? [A.mvx, A.mvz] : [fx, fz];
  let dx = fx * 0.55 + A.inp.camFx * 0.45, dz = fz * 0.55 + A.inp.camFz * 0.45; const l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l];
}
function lunge(A, dx, dz, dh, s) { if (A.lungeCool > 0 || dh < 1e-3) return; A.vel.x = dx / dh * s; A.vel.z = dz / dh * s; A.lungeCool = 0.7; synth('tap', 0.3); }

// One human (Cam or player 2) and the ball: shoot, pass, through ball, lob, tackles, dribbling, headers
function actorBall(a, dt, t, A) {
  const inp = A.inp, b = a.ball, p = A.pos, fc = !!A.onPitch;
  const dx = b.pos.x - p.x, dz = b.pos.z - p.z, dh = Math.hypot(dx, dz);
  const feetY = p.y, ballH = b.pos.y - BALL_R;
  A.touchCool = (A.touchCool || 0) - dt; A.lungeCool = (A.lungeCool || 0) - dt;
  const fx = Math.sin(A.yaw), fz = Math.cos(A.yaw);
  if (inp.kickHeld) A.kickCharge = Math.min(1, A.kickCharge + dt * 1.4);
  if (fc && inp.lobHeld) A.lobCharge = Math.min(1, (A.lobCharge || 0) + dt * 1.6);
  const lobReleased = fc && A._lobWas && !inp.lobHeld, lobPressed = fc && inp.lobHeld && !A._lobWas; A._lobWas = !!inp.lobHeld;
  const reach = PR + BALL_R + 0.35;
  const canKick = dh < reach + 0.9 && ballH - feetY < (fc ? 2.3 : 1.4);
  const [ax, az] = aimDir(A);
  const kicked = (cool = 0.25) => { b.lastKicker = A.who; b.lastTouch = t; A.touchCool = cool; A.kicking = 0.35; emit('kick'); };
  // --- shoot (hold for power) ---
  if (inp.kickReleased) {
    const charge = A.kickCharge; A.kickCharge = 0; A.kicking = 0.35;
    if (canKick) {
      let dirx = ax, dirz = az, speed = 7 + charge * 19, curl = fc ? 0 : -inp.strafe * (0.4 + charge * 0.6);
      const high = ballH - feetY > 1.0;
      if (fc) {
        // aim assist: a shot roughly at the goal is placed between the posts, on the side the stick leans
        const g = a.goals.find((q) => q.side === (A.team === 'home' ? 1 : -1));
        if (g) {
          const [lx0, lz0, lx1, lz1] = g.line; const mx = (lx0 + lx1) / 2, mz = (lz0 + lz1) / 2; const gx = mx - p.x, gz = mz - p.z, gd = Math.hypot(gx, gz) || 1; const ux = gx / gd, uz = gz / gd;
          const dot = ux * dirx + uz * dirz, cross = ux * dirz - uz * dirx;
          if (dot > 0.72 && gd < 48) {
            const lat = Math.max(-(g.w / 2 - 0.7), Math.min(g.w / 2 - 0.7, cross / dot * gd)); const tx = mx - uz * lat - p.x, tz = mz + ux * lat - p.z; const l = Math.hypot(tx, tz) || 1; dirx = tx / l; dirz = tz / l;
            if (inp.finesse) { speed *= 0.82; curl = (lat >= 0 ? -1 : 1) * 0.9; }
          }
        }
        if (high) speed = 9 + charge * 7;   // header
      }
      const loft = fc && high ? 0.05 : ballH - feetY > 0.5 ? 0.35 : 0.08 + charge * 0.3 + (inp.jumpHeld ? 0.25 : 0);
      b.kick(_d.set(dirx, 0, dirz), speed, loft, curl, 0.15 + charge * 0.3); kicked();
      if (A === player && charge > 0.95 && Math.random() < 0.2) cheer(true);
      return;
    } else if (fc && dh < 5) lunge(A, dx, dz, dh, 11);   // without the ball: standing tackle
  }
  // --- pass / through ball: to the team-mate the stick points at ---
  if (inp.passPressed || inp.throughPressed) {
    if (canKick) {
      const thr = inp.throughPressed; let best = null, bs = -1e9;
      for (const q of mates(a, A)) { const qx = q.x - p.x, qz = q.z - p.z, qd = Math.hypot(qx, qz); if (qd < 2.5 || qd > 55) continue; const c = (qx * ax + qz * az) / qd; if (c < 0.2) continue; const sc = c * 2 - qd / 40; if (sc > bs) { bs = sc; best = q; } }
      let tx = ax * 12, tz = az * 12;
      if (best) { tx = best.x - p.x; tz = best.z - p.z; if (thr) { const [lx, lz] = rot((A.team === 'home' ? 1 : -1) * 8, 0, a.rect.ang); tx += lx; tz += lz; } }
      const d = Math.hypot(tx, tz) || 1;
      b.kick(_d.set(tx / d, 0, tz / d), Math.max(8, Math.min(23, 5.5 + d * 0.62 + (thr ? 1.5 : 0))), 0.03, 0, 0.05); kicked(0.35);
      return;
    } else if (fc && dh < 5) lunge(A, dx, dz, dh, 9);      // without the ball: close down and poke it away
  }
  // --- lob / cross (hold for distance); without the ball it is a slide tackle ---
  if (lobReleased) { const charge = A.lobCharge || 0; A.lobCharge = 0; if (canKick) { b.kick(_d.set(ax, 0, az), 10 + charge * 12, 0.55, 0, 0.3); kicked(); return; } }
  if (lobPressed && !canKick && dh < 7) { lunge(A, dx, dz, dh, 14); A.kicking = 0.6; }
  // --- close control ---
  if (dh < reach && ballH - feetY < 0.9 && A.touchCool <= 0) {
    const hs = Math.hypot(A.vel.x, A.vel.z);
    if (hs > 0.8 && b.vel.length() < hs + 2) {
      // dribble: push the ball a little ahead of the run, with natural roll
      const vx = A.vel.x / hs, vz = A.vel.z / hs;
      b.vel.set(vx * (hs * 1.08 + 0.9), 0.35, vz * (hs * 1.08 + 0.9)); b.pos.x = p.x + vx * (reach - 0.05); b.pos.z = p.z + vz * (reach - 0.05);
      b.lastKicker = A.who; b.lastTouch = t; A.touchCool = 0.18; synth('tap', 0.4);
    } else if (b.vel.length() > 2.5 && (b.vel.x * dx + b.vel.z * dz) < 0) {
      // the ball arrives: cushion it down to the feet
      b.vel.multiplyScalar(0.25); b.vel.y = 0.5; A.touchCool = 0.2; synth('tap', 0.5);
    } else if (dh < PR + BALL_R) {
      // standing on the ball: nudge it out
      b.pos.x = p.x + dx / (dh || 1) * (PR + BALL_R + 0.02); b.pos.z = p.z + dz / (dh || 1) * (PR + BALL_R + 0.02);
    }
  }
  // header (Cam, jumping)
  if (A === player && inp.jumpPressed && !player.grounded && dh < 1.1 && ballH > 1.0 && ballH < 2.2 && t - lastHeader > 0.5) {
    lastHeader = t; b.kick(_d.set(fx, 0, fz), 9, 0.2, 0, 0.1); b.vel.y = 2.5; say('ooh', true); emit('kick');
  }
}

function updateMatch(a, dt, t) {
  const m = a.match, r = a.rect, b = a.ball;
  if (m.celebrate > 0) { m.celebrate -= dt; if (m.celebrate <= 0) { b.reset(r.x, a.y + 0.5, r.z); } }
  if (m.time > 0) { m.time -= dt; if (m.time <= 0) { m.time = 0; endMatch(a); return; } }
  // bots
  for (const bot of a.bots) {
    const [bu, bv] = rot(b.pos.x - r.x, b.pos.z - r.z, -r.ang);          // ball in pitch coords
    const [pu, pv] = rot(bot.x - r.x, bot.z - r.z, -r.ang);
    let tu = pu, tv = pv, speed = 4.6;
    if (bot.role === 'keeper') {
      const gu = bot.home[0]; tu = gu; tv = Math.max(-a.goals[0].w / 2 - 0.5, Math.min(a.goals[0].w / 2 + 0.5, bv));
      if (Math.abs(bu - gu) < 10 && Math.abs(bv) < 6) tu = gu + (gu < 0 ? 1 : -1) * Math.min(3, Math.abs(bu - gu) * 0.4);
      speed = bot.team === 'away' ? D().kspd : 6;
    } else {
      // the nearest outfield player on each team goes for the ball; team-mates take up a support position between the ball and the goal they attack
      const team = a.bots.filter((q) => q.team === bot.team && q.role !== 'keeper');
      let nearest = bot, nd = 1e9; for (const q of team) { const dq = Math.hypot(b.pos.x - q.x, b.pos.z - q.z); if (dq < nd) { nd = dq; nearest = q; } }
      const attackU = bot.team === 'away' ? -r.len / 2 : r.len / 2;
      if (nearest === bot) { tu = bu; tv = bv; speed = bot.team === 'away' ? 5.6 * D().spd : 5.0; }
      else { const k = team.indexOf(bot); tu = bu + (attackU - bu) * (0.25 + 0.15 * (k % 3)); tv = bv * 0.4 + (k % 2 ? 9 : -9) * (1 + Math.floor(k / 2) * 0.6); speed = bot.team === 'away' ? 4.2 * D().spd : 4.2; }
      tu = Math.max(-r.len / 2 + 1, Math.min(r.len / 2 - 1, tu)); tv = Math.max(-r.wid / 2 + 1, Math.min(r.wid / 2 - 1, tv));
    }
    const ddu = tu - pu, ddv = tv - pv, dd = Math.hypot(ddu, ddv);
    const mv = Math.min(speed * dt, dd); const nu = pu + (dd > 0.01 ? ddu / dd * mv : 0), nv = pv + (dd > 0.01 ? ddv / dd * mv : 0);
    const [nx, nz] = rot(nu, nv, r.ang); bot.x = r.x + nx; bot.z = r.z + nz;
    const y = groundAt(bot.x, bot.z).y;
    bot.mesh.position.set(bot.x, y, bot.z);
    if (dd > 0.3) { const [wx, wz] = rot(ddu, ddv, r.ang); bot.mesh.rotation.y = Math.atan2(wx, wz); npcPlay(bot.mesh, 'run'); } else { npcPlay(bot.mesh, 'idle'); bot.mesh.rotation.y = Math.atan2(b.pos.x - bot.x, b.pos.z - bot.z); }
    npcUpdate(bot.mesh, dt);
    // bot touches the ball
    bot.cool -= dt;
    const bd = Math.hypot(b.pos.x - bot.x, b.pos.z - bot.z);
    const kr = bot.role === 'keeper' && bot.team === 'away' ? D().kreach : 0;   // a better keeper covers more of his goal
    if (bd < 0.45 + BALL_R + 0.1 + kr && b.pos.y - BALL_R - a.y < 1.2 + kr * 1.5 && bot.cool <= 0) {
      bot.cool = bot.team === 'away' ? D().cool : 0.6;
      if (bot.role === 'keeper') { // catch and throw out
        const outU = bot.home[0] < 0 ? 1 : -1; const [kx, kz] = rot(outU, (Math.random() - 0.5) * 0.8, r.ang); const l = Math.hypot(kx, kz) || 1;
        b.kick(_d.set(kx / l, 0, kz / l), 7.5, 0.3, 0, 0); b.lastKicker = 'keeper'; feed('Keeper saves it!'); synth('tap');
      } else {
        // shoot at the goal they attack (away → side -1 goal; home → side +1 goal); otherwise move it on:
        // Cam's team-mates look for Cam or player 2 further up the pitch, and a good away side passes forward too
        const away = bot.team === 'away', dir = away ? -1 : 1, attackU = dir * r.len / 2, gw = a.goals[0].w;
        const shoot = Math.abs(attackU - pu) < r.len * 0.4;
        let tu = attackU, tv = (Math.random() - 0.5) * 3, sp = 4.5 + Math.random() * 2, loft = 0.03;
        if (shoot) { sp = (away ? D().shot : 13) + Math.random() * 5; loft = 0.12; if (away) tv = (D().corner ? (Math.random() < 0.5 ? -1 : 1) * (gw / 2 - 1) : 0) + (Math.random() - 0.5) * D().err; }
        else {
          let to = null;
          if (!away) { for (const h of [player, p2]) { if (!h || h.team !== 'home') continue; const [hu, hv] = rot(h.pos.x - r.x, h.pos.z - r.z, -r.ang); if (hu > pu + 2 && Math.abs(hu) < r.len / 2 && Math.abs(hv) < r.wid / 2 && (!to || hu > to[0])) to = [hu, hv]; } }
          else if (D().pass) { for (const q of a.bots) { if (q === bot || q.team !== 'away' || q.role === 'keeper') continue; const [qu, qv] = rot(q.x - r.x, q.z - r.z, -r.ang); if (qu < pu - 4 && (!to || qu < to[0])) to = [qu, qv]; } }
          if (to) { tu = to[0] + dir * 2; tv = to[1]; sp = Math.max(8, Math.min(20, 5.5 + Math.hypot(tu - pu, tv - pv) * 0.62)); }
        }
        const [kx, kz] = rot(tu - pu, tv - pv, r.ang); const l = Math.hypot(kx, kz) || 1;
        b.kick(_d.set(kx / l, 0, kz / l), sp, loft, (Math.random() - 0.5) * 0.4, 0.15); b.lastKicker = 'bot';
        if (shoot && a.big) feed(`${a.teamAway} shoot!`);
      }
    }
    // keep bots off Cam
    const pd = Math.hypot(player.pos.x - bot.x, player.pos.z - bot.z);
    if (pd < 0.8 && pd > 1e-3) { const ax = (player.pos.x - bot.x) / pd, az = (player.pos.z - bot.z) / pd; player.pos.x = bot.x + ax * 0.8; player.pos.z = bot.z + az * 0.8; }
  }
}

export function kickBallToMe() {
  const a = activeArena || arenas[0]; const b = a.ball;
  const fx = Math.sin(player.yaw), fz = Math.cos(player.yaw);
  b.reset(player.pos.x + fx * 1.5, player.pos.y + 0.8, player.pos.z + fz * 1.5);
  feed('Ball!');
}
export function nearestBallDistance() { let d = 1e9; for (const a of arenas) d = Math.min(d, Math.hypot(a.ball.pos.x - player.pos.x, a.ball.pos.z - player.pos.z)); return d; }


// ---------------------------------------------------------------------------
// Penalty shootout (stadium): five from the spot against the Rovers keeper
// ---------------------------------------------------------------------------
export function startPenalties() {
  const a = arenas.find((q) => q.id === 'stadium'); if (!a || a.pen) return;
  if (a.match && a.match.active) { a.match.active = false; for (const b of a.bots) scene.remove(b.mesh); a.bots.length = 0; }
  const r = a.rect;
  a.pen = { n: 0, scored: 0, state: 'setup', t: 0, dive: 0, taken: [] };
  const keeper = makeNpc('boyKeeper'); scene.add(keeper);
  a.pen.keeper = keeper;
  const h = hud(); h.el.hidden = false; h.names.textContent = 'PENALTIES  ·  CAM v ROVERS KEEPER';
  setupPenalty(a);
  playSfx(CFG.sfx.chant, 0.9); showToast('PENALTY SHOOTOUT', 1800); feed('Five penalties. Hold kick to charge, A/D to aim, release.');
  emit('penalties');
}
function setupPenalty(a) {
  const r = a.rect, p = a.pen; p.state = 'ready'; p.t = 0; p.dive = 0;
  const [sx, sz] = rot(r.len / 2 - 11, 0, r.ang); a.ball.reset(r.x + sx, a.y + 0.3, r.z + sz);
  const [cx, cz] = rot(r.len / 2 - 14.5, 0, r.ang); const [gx, gz] = rot(1, 0, r.ang); teleport(r.x + cx, r.z + cz, Math.atan2(-gx, -gz));
  const [kx, kz] = rot(r.len / 2 - 0.8, 0, r.ang); p.keeper.position.set(r.x + kx, a.y, r.z + kz); p.keeper.rotation.y = Math.atan2(-gx, -gz); npcPlay(p.keeper, 'idle');
  const h = hud(); h.home.textContent = p.scored; h.away.textContent = p.n; h.time.textContent = `${p.n + 1} / 5`;
  drawScreens(a, `PENALTY ${p.n + 1} OF 5`);
}
function updatePenalties(a, dt, t) {
  const p = a.pen, b = a.ball, r = a.rect, g = a.goals.find((q) => q.side === 1);
  npcUpdate(p.keeper, dt);
  if (p.state === 'ready') {
    if (b.lastKicker === 'cam' && b.vel.length() > 3) { p.state = 'shot'; p.t = 0; const [, bv] = rot(b.vel.x, b.vel.z, -r.ang); p.dive = (Math.random() < 0.65 ? Math.sign(bv || 1) : -Math.sign(bv || 1)) * (2 + Math.random() * 1.2); if (Math.random() < 0.15) p.dive = 0; }
    return;
  }
  if (p.state === 'shot') {
    p.t += dt;
    // keeper dives across the line
    const [ku, kv] = rot(p.keeper.position.x - r.x, p.keeper.position.z - r.z, -r.ang);
    const tv = p.dive; const nv = kv + (tv - kv) * Math.min(1, 6 * dt); const [kx, kz] = rot(r.len / 2 - 0.8, nv, r.ang); p.keeper.position.set(r.x + kx, a.y, r.z + kz); npcPlay(p.keeper, Math.abs(tv - kv) > 0.3 ? 'run' : 'idle');
    // save?
    const kd = Math.hypot(b.pos.x - p.keeper.position.x, b.pos.z - p.keeper.position.z);
    if (kd < 1.1 && b.pos.y < a.y + 2.3 && !inGoal(a, g, b)) { b.vel.multiplyScalar(-0.25); b.vel.y = 1.5; b.lastKicker = 'bot'; p.state = 'done'; p.t = 0; p.taken.push(false); feed('SAVED by the keeper!'); say('ohno', true); if (a.big) playSfx(CFG.sfx.groan, 0.8); return; }
    if (inGoal(a, g, b)) { p.scored++; player.goals++; addScore(300); p.state = 'done'; p.t = 0; p.taken.push(true); showToast('GOAL!!!', 1400); say('ohyeah', true); crowdCheer(a); b.vel.multiplyScalar(0.2); hud().home.textContent = p.scored; drawScreens(a, `GOAL!  ${p.scored} / 5`); return; }
    if (p.t > 3.5 || (b.sleep > 0.5 && p.t > 1)) { p.state = 'done'; p.t = 0; p.taken.push(false); feed('Missed!'); if (a.big) playSfx(CFG.sfx.groan, 0.6); }
    return;
  }
  if (p.state === 'done') {
    p.t += dt; if (p.t < 2.2) return;
    p.n++;
    if (p.n >= 5) { endPenalties(a); return; }
    setupPenalty(a);
  }
}
function endPenalties(a) {
  const p = a.pen; scene.remove(p.keeper); a.pen = null; a.noAuto = 10;
  const h = hud(); setTimeout(() => { if (!a.pen && !(a.match && a.match.active)) h.el.hidden = true; }, 3500);
  showToast(p.scored >= 4 ? `${p.scored}/5 — HERO!` : p.scored >= 2 ? `${p.scored}/5 PENALTIES` : `${p.scored}/5 — UNLUCKY`, 3200);
  if (p.scored >= 4) { addScore(500); say('woohoo', true); crowdCheer(a); }
  drawScreens(a, `PENALTIES  ${p.scored} / 5`);
  emit('penaltiesDone', p.scored);
}
