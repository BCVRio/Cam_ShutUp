// Cam's Footie Adventures: SE London — main loop.
import { applyTimeOfDay, tod, D } from './core.js';
import { THREE, CFG, IS_TOUCH, $, player, renderer, scene, camera, applyQuality, applyViewport, initAudio, unlockAudio, buildMaterials, say, cheer, synth, showToast, feed, addScore, bus, urlParams, toggleMusic, TEX, Q, render, initLighting, loadEnvironment, initPost, setupObject, loadTexture } from './core.js';
import { loadWorld, buildWorld, nearestWorld, groundAt, world, buildGrass, updateGrass } from './map.js';
import { buildArenas, updateFootball, kickBallToMe, activeArena, arenas, arenaSpawn } from './football.js';
import { bindInput, readInput, updatePlayer, updateCamera, loadOutfit, teleport, toggleEmote, input, cam, keys, pollPad, pad } from './player.js';
import { locker, outfitDef, updateAccessories } from './locker.js';
import { initUI, ui, openMenu, closeMenu, setLocation, updateMinimap, goFullscreen } from './ui.js';
import { buildLife, updateLife, walkers, cars, cats } from './life.js';
import { buildShops, updateShops, interact, talk, choose, closeTalk, shops, nextTab } from './shops.js';
import { startPenalties, toggleMatchCam } from './football.js';
import { buildScenery, updateScenery, HOUSE_FADE } from './scenery.js';
import { buildGreen } from './green.js';
import { buildInterior, enterShop, leaveShop, updateInterior, interior } from './interior.js';
import { setEnterHandler } from './shops.js';
import { MAT, cutouts } from './core.js';

const status = (t) => { const e = $('loadStatus'); if (e) e.textContent = t; };
let started = false, lastWorldId = null;
const clock = new THREE.Clock();
const FAST = urlParams.has('fast'); const STEPS = FAST ? Math.max(1, Number(urlParams.get('fast')) || 1) : 1; let simT = 0, frames = 0;

function buildSky() {
  if (Q()) {
    // the Higgsfield panorama is the sky; add a few drifting cloud sprites for parallax
    const clouds = new THREE.Group(); const cm = new THREE.SpriteMaterial({ map: TEX.cloud || null, transparent: true, depthWrite: false, opacity: 0.9, fog: false });
    for (let i = 0; i < 22; i++) { const sp = new THREE.Sprite(cm); const s = 90 + Math.random() * 120; sp.scale.set(s, s * 0.55, 1); sp.position.set((Math.random() - 0.5) * 2600, 230 + Math.random() * 90, (Math.random() - 0.5) * 2600); clouds.add(sp); }
    cutouts.add(clouds);   // sprites would shade as solid squares in the ambient-occlusion pass
    scene.add(clouds); return { dome: null, clouds };
  }
  const geo = new THREE.SphereGeometry(1200, 24, 12);
  const col = new Float32Array(geo.attributes.position.count * 3); const top = new THREE.Color(0x3b86e0), mid = new THREE.Color(0x8ec5ff), hor = new THREE.Color(0xe7f0fa); const pos = geo.attributes.position, c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) { const h = THREE.MathUtils.clamp(pos.getY(i) / 1200, -0.2, 1); if (h > 0.25) c.copy(mid).lerp(top, (h - 0.25) / 0.75); else c.copy(hor).lerp(mid, Math.max(0, h) / 0.25); col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b; }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const dome = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, toneMapped: false, depthWrite: false })); dome.renderOrder = -1; scene.add(dome);
  const sunDir = new THREE.Vector3(60, 90, 40).normalize();
  const disc = new THREE.Mesh(new THREE.CircleGeometry(40, 32), new THREE.MeshBasicMaterial({ color: 0xfff6d5, fog: false, toneMapped: false, depthWrite: false })); disc.position.copy(sunDir).multiplyScalar(1150); disc.lookAt(0, 0, 0); dome.add(disc);
  const glow = new THREE.Mesh(new THREE.CircleGeometry(110, 32), new THREE.MeshBasicMaterial({ color: 0xffe9b0, transparent: true, opacity: 0.3, fog: false, toneMapped: false, depthWrite: false })); glow.position.copy(sunDir).multiplyScalar(1155); glow.lookAt(0, 0, 0); dome.add(glow);
  scene.background = null;
  const clouds = new THREE.Group(); const cm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  for (let i = 0; i < 30; i++) { const g = new THREE.Group(); const n = 3 + Math.floor(Math.random() * 3); for (let k = 0; k < n; k++) { const s = 8 + Math.random() * 10; const m = new THREE.Mesh(new THREE.SphereGeometry(s, 10, 8), cm); m.position.set(k * 10 - n * 5, Math.random() * 4, Math.random() * 6 - 3); g.add(m); } g.position.set((Math.random() - 0.5) * 2200, 160 + Math.random() * 60, (Math.random() - 0.5) * 2200); clouds.add(g); }
  scene.add(clouds); return { dome, clouds };
}

function frame() {
  requestAnimationFrame(frame);
  const real = clock.getDelta();
  const dt = FAST ? 1 / 30 : Math.min(real, 0.05);
  const t = FAST ? (simT += dt) : clock.elapsedTime;
  frames++;
  pollPad(ui.open || !started || talk.open);
  if (started && !ui.open && !talk.open) {
    for (let s = 0; s < STEPS; s++) { if (s) { simT += dt; } readInput(); updatePlayer(dt); updateFootball(dt, FAST ? simT : t, input); }
    updateLife(dt, t); updateShops(dt, t); updateScenery(dt); updateInterior(dt, t);
    updateMinimap(dt);
    const pw = $('power'); if (pw) { pw.style.opacity = player.kickCharge > 0 ? 1 : 0; pw.firstElementChild.style.width = (player.kickCharge * 100).toFixed(0) + '%'; }
    // location banner
    const nw = nearestWorld(player.pos.x, player.pos.z);
    const id = interior.active ? lastWorldId : nw.dist < nw.world.radius ? nw.world.id : null;   // a shop interior is off the map: not a change of area
    if (id !== lastWorldId) { const leaving = lastWorldId !== null; lastWorldId = id; if (id) { setLocation(nw.world.name, nw.world.sub); feed('Entering ' + nw.world.name); player.world = id; } if (leaving && Math.random() < 0.4) cheer(true); }
  } else { if (player.mixer) player.mixer.update(dt); if (talk.open) { updateShops(0, t); updateLife(dt * 0.5, t); } }
  updateAccessories(t);
  if (sky.dome) sky.dome.position.copy(camera.position);
  sky.clouds.position.x = (t * 1.5) % 200;
  updateCamera(dt);
  updateGrass(player.pos.x, player.pos.z, t);
  render();
}
let sky = null;

function dropAt(w) {
  const sp = arenaSpawn(w.id);
  if (sp) teleport(sp.x, sp.z, sp.yaw); else teleport(w.x + 6, w.z + 12, Math.PI + 0.3);
  closeMenu(); started = true;
  if (IS_TOUCH) goFullscreen();
  lastWorldId = null;
  showToast(w.name.toUpperCase(), 1500);
  cheer(true);
}

async function main() {
  applyQuality(); applyTimeOfDay(); initLighting(); applyTimeOfDay(); applyViewport();
  window.addEventListener('resize', applyViewport); window.addEventListener('orientationchange', () => setTimeout(applyViewport, 150));
  initAudio(); buildMaterials(); loadTexture('cloud', 1, 1, false); loadEnvironment(); initUI();
  status('Loading south-east London…');
  await loadWorld();
  status('Building the streets…');
  sky = buildSky();
  buildArenas();   // before the terrain so the pitches' flat zones shape the ground Cam walks on
  buildWorld();
  buildShops(); setEnterHandler(enterShop); buildInterior();
  buildLife();
  buildScenery();
  buildGreen();
  buildGrass();
  setupObject(scene);
  initPost(); applyViewport();
  status('Loading Cam…');
  const w0 = CFG.worlds[0]; teleport(w0.x + 6, w0.z + 12, Math.PI + 0.3);
  frame();
  bindInput({ key: (code) => {
    if (talk.open) {   // chatting: 1/2/3 or A/B/C pick, X / Escape leaves, Enter / E / Space continues
      const pr = $('packReveal'); if (pr && !pr.hidden && ['Enter', 'KeyE', 'Space', 'Escape', 'KeyX'].includes(code)) { pr.hidden = true; return; }
      const idx = { Digit1: 0, Digit2: 1, Digit3: 2, Digit4: 3, Digit5: 4, Digit6: 5, Digit7: 6, Digit8: 7, Digit9: 8 }[code]; if (idx !== undefined) { choose(idx); return; }
      if (code === 'Tab' || code === 'KeyQ') { nextTab(1); return; }
      if (code === 'Escape' || code === 'KeyX') { closeTalk(); return; }
      if (code === 'Enter' || code === 'KeyE' || code === 'Space') { choose(0); return; }
      return;
    }
    if (code === 'Escape') { if (ui.open && started) closeMenu(); else openMenu('pause'); }
    if (ui.open) return;
    if (code === 'KeyE' || code === 'Enter') { if (interact()) return; }
    if (code === 'KeyM') toggleMusic();
    if (code === 'KeyG') toggleEmote();
    if (code === 'KeyB' && !(player.onPitch && D().name !== 'Amateur')) kickBallToMe();   // no calling the ball to your feet in a proper match
    if (code === 'KeyC' && player.onPitch) toggleMatchCam();
    if (code === 'KeyL' && !player.onPitch) { openMenu('pause'); document.querySelector('[data-tab="locker"]').click(); }
    if (code === 'KeyT') { openMenu('pause'); document.querySelector('[data-tab="worlds"]').click(); }
    if (code === 'KeyN') { openMenu('pause'); document.querySelector('[data-tab="map"]').click(); }
  } });
  ui.onPlay = () => dropAt(CFG.worlds[0]);
  ui.onWorld = (w) => dropAt(w);
  ui.onOutfit = (o) => loadOutfit(o, status).then(() => setupObject(player.root));
  ui.onResume = () => { started = true; };
  ui.onPenalties = () => { dropAt(CFG.worlds.find((w) => w.id === 'stadium')); setTimeout(startPenalties, 400); };
  ui.onShop = (s) => {   // land on the pavement a few metres from the door, facing the shop
    if (interior.active) leaveShop();
    const dx = s.doorX - s.x, dz = s.doorZ - s.z, l = Math.hypot(dx, dz) || 1; const fx = dx / l, fz = dz / l;
    teleport(s.x - fx * 4, s.z - fz * 4, Math.atan2(-fx, -fz)); closeMenu(); started = true; lastWorldId = null; showToast(s.name.toUpperCase(), 1500);
  };
  await loadOutfit(outfitDef(), status); setupObject(player.root);
  status('Ready');
  $('playBtn').disabled = false;
  if (urlParams.has('at')) { const [ax, az] = urlParams.get('at').split(',').map(Number); teleport(ax, az); }
  if (urlParams.has('autoplay')) { const id = urlParams.get('autoplay'); dropAt(CFG.worlds.find((w) => w.id === id) || CFG.worlds[0]); }
  window.__cam = { THREE, pad, interior, enterShop, leaveShop, walkers, cars, cats, shops, talk, startPenalties, interact, player, keys, cam, arenas, world, ui, locker, input, renderer, scene, teleport, dropAt, openMenu, closeMenu, get frames() { return frames; }, get simT() { return simT; } };
}
main();
