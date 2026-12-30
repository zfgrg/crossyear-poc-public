import * as THREE from 'three';
import { Client } from '@colyseus/sdk';

const $ = (id) => document.getElementById(id);
const client = new Client(window.location.origin);
let room = null;
let snapshot = null;
let mySeat = -1;
let myName = '旅人';
let myKey = '';
let roomIdFromUrl = new URLSearchParams(location.search).get('room') || '';
let intentionalLeave = false;
let lastStateAt = 0;

const errors = [];
window.addEventListener('error', (e) => errors.push(String(e.message || e)));
window.addEventListener('unhandledrejection', (e) => errors.push(String(e.reason || e)));

// ---------- UI helpers ----------
let toastTimer = null;
function toast(text, ms = 2600) {
  const el = $('toast');
  el.textContent = text;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), ms);
}
function setLoading(on) { $('loading').classList.toggle('hidden', !on); }
function showLanding(err = '') {
  $('landing').classList.remove('hidden');
  $('hud').classList.add('hidden');
  $('landingErr').textContent = err;
}
function showHud() {
  $('landing').classList.add('hidden');
  $('hud').classList.remove('hidden');
}

// ---------- Three.js placeholder world ----------
const canvas = $('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
renderer.setSize(window.innerWidth, window.innerHeight, false);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#081321');
scene.fog = new THREE.FogExp2('#0a1828', 0.018);

const camera = new THREE.PerspectiveCamera(48, window.innerWidth / window.innerHeight, 0.1, 220);
camera.position.set(0, 8.2, 13.2);
camera.lookAt(0, 0.9, -2.0);

const hemi = new THREE.HemisphereLight('#a9c7ff', '#33281f', 0.7);
scene.add(hemi);
const moonLight = new THREE.DirectionalLight('#ffd9a0', 1.35);
moonLight.position.set(-8, 14, 8);
moonLight.castShadow = true;
moonLight.shadow.mapSize.set(1024, 1024);
moonLight.shadow.camera.left = -12; moonLight.shadow.camera.right = 12;
moonLight.shadow.camera.top = 12; moonLight.shadow.camera.bottom = -14;
scene.add(moonLight);

const mat = (color, opts = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, ...opts });
const addBox = (w, h, d, x, y, z, material, cast = true, receive = true) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z); m.castShadow = cast; m.receiveShadow = receive; scene.add(m); return m;
};

// Floor & room
const floor = addBox(10.2, 0.22, 8.5, 0, -0.11, 0, mat('#7d5a40', { roughness: 0.9 }), false, true);
// plank lines
for (let i = -4; i <= 4; i++) addBox(0.03, 0.01, 8.3, i * 1.05, 0.002, 0, mat('#5e4130'), false, false);
// Rug
const rug = new THREE.Mesh(new THREE.CircleGeometry(2.1, 48), mat('#2f4c68', { roughness: 0.95 }));
rug.rotation.x = -Math.PI / 2; rug.position.set(0, 0.012, 0.6); rug.receiveShadow = true; scene.add(rug);

const wallMat = mat('#e6d4b6', { roughness: 0.92 });
const wallSideMat = mat('#d8c4a6', { roughness: 0.92 });
// Side walls
addBox(0.22, 3.2, 8.5, -5.1, 1.6, 0, wallSideMat);
addBox(0.22, 3.2, 8.5, 5.1, 1.6, 0, wallSideMat);
// Back wall with doorway (x -0.98..0.98, y 0..2.45)
addBox(4.1, 3.2, 0.24, -3.04, 1.6, -4.28, wallMat);
addBox(4.1, 3.2, 0.24, 3.04, 1.6, -4.28, wallMat);
addBox(1.96, 0.75, 0.24, 0, 2.83, -4.28, wallMat);
// Baseboards
addBox(0.08, 0.16, 8.3, -4.97, 0.08, 0, mat('#b59673'), false);
addBox(0.08, 0.16, 8.3, 4.97, 0.08, 0, mat('#b59673'), false);

// Door
const doorFrameMat = mat('#70492f', { roughness: 0.7 });
addBox(0.14, 2.5, 0.3, -1.03, 1.25, -4.25, doorFrameMat);
addBox(0.14, 2.5, 0.3, 1.03, 1.25, -4.25, doorFrameMat);
addBox(2.2, 0.16, 0.3, 0, 2.48, -4.25, doorFrameMat);
const doorPivot = new THREE.Group();
doorPivot.position.set(-0.96, 0, -4.22);
const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(1.92, 2.36, 0.1), mat('#8d5c3d', { roughness: 0.72 }));
doorPanel.position.set(0.96, 1.2, 0); doorPanel.castShadow = true; doorPivot.add(doorPanel);
const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), mat('#ffd27a', { metalness: 0.6, roughness: 0.25 }));
doorKnob.position.set(1.72, 1.15, 0.1); doorPivot.add(doorKnob);
scene.add(doorPivot);

// Window on back wall
const windowGroup = new THREE.Group(); scene.add(windowGroup);
const winPane = new THREE.Mesh(new THREE.PlaneGeometry(2.0, 1.35), new THREE.MeshBasicMaterial({ color: '#17335a' }));
winPane.position.set(3.0, 1.85, -4.145); windowGroup.add(winPane);
addBox(2.18, 0.1, 0.1, 3.0, 2.56, -4.13, doorFrameMat);
addBox(2.18, 0.1, 0.1, 3.0, 1.14, -4.13, doorFrameMat);
addBox(0.08, 1.45, 0.1, 1.93, 1.85, -4.13, doorFrameMat);
addBox(0.08, 1.45, 0.1, 4.07, 1.85, -4.13, doorFrameMat);
addBox(0.05, 1.35, 0.06, 3.0, 1.85, -4.12, doorFrameMat);
for (let i = 0; i < 14; i++) {
  const s = new THREE.Mesh(new THREE.SphereGeometry(0.018 + (i % 3) * 0.008, 6, 6), new THREE.MeshBasicMaterial({ color: '#fff1c9' }));
  s.position.set(2.1 + ((i * 37) % 180) / 100, 1.3 + ((i * 53) % 110) / 100, -4.13); windowGroup.add(s);
}

// Fireplace
const fireGroup = new THREE.Group(); scene.add(fireGroup);
const fireBody = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.2, 0.35), mat('#4b3930', { roughness: 0.9 }));
fireBody.position.set(-3.85, 0.62, -4.04); fireBody.castShadow = true; fireGroup.add(fireBody);
const fireMouth = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.68), new THREE.MeshStandardMaterial({ color: '#ff8a3a', emissive: '#ff6a1f', emissiveIntensity: 1.4, roughness: 0.5 }));
fireMouth.position.set(-3.85, 0.58, -3.85); fireGroup.add(fireMouth);
const fireLight = new THREE.PointLight('#ff9a4d', 1.2, 6.5, 2);
fireLight.position.set(-3.8, 0.9, -3.3); fireGroup.add(fireLight);

// Photo wall
const frameMat = mat('#5d4030');
const photos = [];
const photoColors = ['#d9a05b', '#f2c17d', '#c98262', '#e8b47a'];
for (let i = 0; i < 4; i++) {
  const g = new THREE.Group();
  const f = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.78, 0.05), frameMat);
  g.add(f);
  const canvasTex = document.createElement('canvas'); canvasTex.width = 128; canvasTex.height = 160;
  const ctx = canvasTex.getContext('2d');
  const grd = ctx.createLinearGradient(0, 0, 0, 160); grd.addColorStop(0, '#1a2942'); grd.addColorStop(1, photoColors[i]);
  ctx.fillStyle = grd; ctx.fillRect(0, 0, 128, 160);
  ctx.fillStyle = 'rgba(255,255,255,.82)'; ctx.font = 'bold 26px sans-serif'; ctx.textAlign = 'center'; ctx.fillText(i < 2 ? '♥' : '✧', 64, 88);
  const tex = new THREE.CanvasTexture(canvasTex);
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.66), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, emissive: new THREE.Color('#ffbd7a'), emissiveIntensity: i === 0 ? 0.35 : 0.0, emissiveMap: tex }));
  pic.position.z = 0.03; g.add(pic);
  g.position.set(-2.85 + (i % 2) * 0.78, 2.15 - Math.floor(i / 2) * 0.94, -4.13);
  scene.add(g); photos.push(pic);
}

// Table & shared memory box
const tableTop = new THREE.Mesh(new THREE.CylinderGeometry(0.98, 0.98, 0.12, 32), mat('#6c4630', { roughness: 0.6 }));
tableTop.position.set(0, 0.78, 2.2); tableTop.castShadow = true; tableTop.receiveShadow = true; scene.add(tableTop);
const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.22, 0.75, 16), mat('#4e3222'));
tableLeg.position.set(0, 0.38, 2.2); tableLeg.castShadow = true; scene.add(tableLeg);
const boxMat = new THREE.MeshStandardMaterial({ color: '#ffcf70', emissive: '#ffad2f', emissiveIntensity: 0.9, roughness: 0.32, metalness: 0.25 });
const memoryBox = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.34, 0.46), boxMat);
memoryBox.position.set(0, 1.02, 2.2); memoryBox.castShadow = true; scene.add(memoryBox);
const boxLid = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.08, 0.5), mat('#ffe1a1', { emissive: '#ffc86a', emissiveIntensity: 0.5 }));
boxLid.position.set(0, 1.22, 2.2); scene.add(boxLid);
const boxLight = new THREE.PointLight('#ffb347', 1.3, 4.5, 2); boxLight.position.set(0, 1.45, 2.2); scene.add(boxLight);

// Label sprites
function makeLabel(text, color = '#ffe2a8', bg = 'rgba(10,20,36,.82)') {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128;
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; roundRect(ctx, 8, 22, 496, 84, 42); ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,.25)'; ctx.lineWidth = 3; roundRect(ctx, 8, 22, 496, 84, 42); ctx.stroke();
  ctx.fillStyle = color; ctx.font = '600 42px "Microsoft YaHei", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, 256, 66);
  const tex = new THREE.CanvasTexture(c);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
  sp.scale.set(2.25, 0.56, 1);
  return sp;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
const boxLabel = makeLabel('回忆盒子 · 两人一起按 E'); boxLabel.position.set(0, 1.92, 2.2); scene.add(boxLabel);
const doorLabel = makeLabel('门 · 回忆收齐后两人靠近'); doorLabel.position.set(0, 3.0, -3.6); scene.add(doorLabel);

// Outdoor: deck, sand, sea, moon, lanterns, stars
const deck = addBox(10.2, 0.18, 2.8, 0, -0.12, -5.9, mat('#6a4b36', { roughness: 0.9 }), false);
const sand = new THREE.Mesh(new THREE.PlaneGeometry(36, 12), mat('#b99a70', { roughness: 0.98 }));
sand.rotation.x = -Math.PI / 2; sand.position.set(0, -0.2, -13.2); sand.receiveShadow = true; scene.add(sand);
const sea = new THREE.Mesh(new THREE.PlaneGeometry(160, 120), mat('#123a63', { roughness: 0.28, metalness: 0.25 }));
sea.rotation.x = -Math.PI / 2; sea.position.set(0, -0.32, -55); scene.add(sea);
const seaMoonGlow = new THREE.Mesh(new THREE.PlaneGeometry(6, 26), new THREE.MeshBasicMaterial({ color: '#ffd58a', transparent: true, opacity: 0.16 }));
seaMoonGlow.rotation.x = -Math.PI / 2; seaMoonGlow.position.set(-8.5, -0.3, -25); scene.add(seaMoonGlow);
const moon = new THREE.Mesh(new THREE.SphereGeometry(2.8, 32, 24), new THREE.MeshBasicMaterial({ color: '#ffe6ae' }));
moon.position.set(-11, 10, -38); scene.add(moon);
const moonHalo = new THREE.Mesh(new THREE.SphereGeometry(4.6, 24, 18), new THREE.MeshBasicMaterial({ color: '#ffe2a6', transparent: true, opacity: 0.1 }));
moonHalo.position.copy(moon.position); scene.add(moonHalo);

// Stars
const starGeo = new THREE.BufferGeometry();
const starPos = [];
for (let i = 0; i < 280; i++) {
  const a = (i / 280) * Math.PI * 2; const r = 45 + (i % 7) * 3;
  starPos.push(Math.cos(a) * r, 8 + ((i * 29) % 35), -25 - ((i * 17) % 35));
}
starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPos, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: '#fff4d8', size: 0.28, sizeAttenuation: true, transparent: true, opacity: 0.85 }));
scene.add(stars);

// Lanterns appear with sharedDone
const lanterns = [];
for (let i = 0; i < 5; i++) {
  const l = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffc76d', transparent: true, opacity: 0.95 }));
  l.position.set(-4 + i * 1.8, 3.2 + (i % 3) * 0.6, -10 - i * 2.6); l.visible = false; scene.add(l); lanterns.push(l);
}

// Cat (placeholder procedural 3D)
const cat = new THREE.Group();
const catOrange = mat('#f2a25a', { roughness: 0.9 });
const catWhite = mat('#fff4e2', { roughness: 0.9 });
const catBody = new THREE.Mesh(new THREE.SphereGeometry(0.3, 20, 16), catOrange);
catBody.scale.set(0.9, 0.82, 1.4); catBody.position.y = 0.35; catBody.castShadow = true; cat.add(catBody);
const catChest = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 12), catWhite);
catChest.scale.set(0.8, 0.9, 0.6); catChest.position.set(0, 0.33, 0.3); cat.add(catChest);
const catHead = new THREE.Group(); catHead.position.set(0, 0.64, 0.45); cat.add(catHead);
const catFace = new THREE.Mesh(new THREE.SphereGeometry(0.24, 20, 16), catOrange);
catFace.scale.set(1, 0.92, 0.95); catFace.castShadow = true; catHead.add(catFace);
const catMuzzle = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), catWhite);
catMuzzle.scale.set(1.15, 0.8, 0.7); catMuzzle.position.set(0, -0.06, 0.18); catHead.add(catMuzzle);
for (const s of [-1, 1]) {
  const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.2, 4), catOrange);
  ear.position.set(s * 0.15, 0.22, 0); ear.rotation.z = s * -0.18; ear.rotation.y = Math.PI / 4; catHead.add(ear);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), mat('#1d1b1a'));
  eye.position.set(s * 0.095, 0.03, 0.21); catHead.add(eye);
}
const catTail = new THREE.Group(); catTail.position.set(0, 0.4, -0.4); cat.add(catTail);
for (let i = 0; i < 4; i++) {
  const seg = new THREE.Mesh(new THREE.SphereGeometry(0.075 - i * 0.01, 10, 8), i % 2 ? catWhite : catOrange);
  seg.position.set(0, 0.1 + i * 0.14, -0.08 - i * 0.1); catTail.add(seg);
}
for (const [lx, lz] of [[-0.16, 0.2], [0.16, 0.2], [-0.16, -0.22], [0.16, -0.22]]) {
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.055, 0.24, 8), catWhite);
  leg.position.set(lx, 0.12, lz); leg.castShadow = true; cat.add(leg);
}
const catLabel = makeLabel('团子', '#ffe2a8'); catLabel.scale.set(1.3, 0.33, 1); catLabel.position.y = 1.25; cat.add(catLabel);
cat.position.set(0.8, 0, 0.8); scene.add(cat);

// Player avatars
const avatarColors = ['#5b8def', '#ff7a90'];
function makePlayerAvatar(seat, name) {
  const g = new THREE.Group();
  const bodyMat = mat(avatarColors[seat] || '#9ab', { roughness: 0.6 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.32, 0.66, 6, 14), bodyMat);
  body.position.y = 0.72; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.23, 20, 16), mat('#ffe0c2', { roughness: 0.75 }));
  head.position.y = 1.37; head.castShadow = true; g.add(head);
  const hair = new THREE.Mesh(new THREE.SphereGeometry(0.245, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55), mat(seat === 0 ? '#2b2523' : '#3a2620'));
  hair.position.y = 1.4; g.add(hair);
  const shadow = new THREE.Mesh(new THREE.CircleGeometry(0.42, 20), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.22 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.015; g.add(shadow);
  const label = makeLabel(name, '#ffffff', seat === 0 ? 'rgba(36,72,134,.85)' : 'rgba(130,42,60,.85)');
  label.position.y = 2.0; g.add(label);
  const bubble = makeLabel('♥', '#fff', 'rgba(255,120,140,.9)'); bubble.scale.set(0.8, 0.8, 1); bubble.position.y = 2.5; bubble.visible = false; g.add(bubble);
  g.userData = { label, bubble, body, head, bubbleUntil: 0 };
  scene.add(g); return g;
}
const avatarCache = new Map();

// Simple fireworks when door opens (placeholder, client-side)
const bursts = [];
function spawnBurst(x, y, z, color) {
  const n = 70;
  const pos = new Float32Array(n * 3); const vel = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const theta = Math.acos(1 - 2 * (i + 0.5) / n); const phi = i * 2.39996;
    const sp = 2.6 + Math.random() * 1.8;
    const vx = Math.sin(theta) * Math.cos(phi) * sp, vy = Math.cos(theta) * sp, vz = Math.sin(theta) * Math.sin(phi) * sp;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color, size: 0.16, transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false }));
  scene.add(pts); bursts.push({ pts, vel, age: 0, life: 2.2 });
  const flash = new THREE.PointLight(color, 8, 14, 2); flash.position.set(x, y, z); scene.add(flash); bursts[bursts.length - 1].flash = flash;
}

// ---------- Client state & movement ----------
const self = { x: -1.6, z: -0.8, r: 0 };
const keys = new Set();
window.addEventListener('keydown', (e) => {
  if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) { keys.add(e.code); e.preventDefault(); }
  if (e.code === 'KeyE' && room && mySeat >= 0) room.send('interact');
  if (e.code === 'Digit1' && room) { room.send('emote', { kind: 'wave' }); showBubble(mySeat, '挥手'); }
  if (e.code === 'Digit2' && room) { room.send('emote', { kind: 'heart' }); showBubble(mySeat, '♥'); }
});
window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => keys.clear());

function showBubble(seat, kind) {
  for (const av of avatarCache.values()) if (av.userData.seat === seat) { av.userData.bubbleUntil = performance.now() + 2200; av.userData.bubble.visible = true; }
}

function catStateLabel(s) {
  return ({ guide: '带路去回忆盒子', wait_item: '在盒子旁等你们', guide_door: '带路去门口', wait_door: '在门口等你们', to_beach: '跑去海边', wait_beach: '在海边等你们', beach: '趴在你们中间' })[s] || s || '—';
}

let lastSend = 0;
function updateSelfMovement(dt) {
  if (!room || mySeat < 0) return;
  let dx = 0, dz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) dz -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) dz += 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
  if (dx || dz) {
    const len = Math.hypot(dx, dz); dx /= len; dz /= len;
    const speed = 3.4;
    const nx = Math.max(-4.8, Math.min(4.8, self.x + dx * speed * dt));
    let nz = Math.max(-10.5, Math.min(3.7, self.z + dz * speed * dt));
    const doorOpen = snapshot && snapshot.doorOpen;
    if (nz < -3.72) {
      const inDoorway = Math.abs(nx) < 0.86;
      if (!(doorOpen && inDoorway) && self.z >= -3.72) nz = -3.72;
      else if (!doorOpen) nz = -3.72;
    }
    self.x = nx; self.z = nz; self.r = Math.atan2(dx, dz);
  }
  const now = performance.now();
  if (now - lastSend > 70) { lastSend = now; room.send('move', { x: self.x, z: self.z, r: self.r }); }
}

function renderAvatars(now) {
  const players = (snapshot && snapshot.players) || {};
  const seen = new Set();
  for (const [sid, p] of Object.entries(players)) {
    seen.add(sid);
    let av = avatarCache.get(sid);
    if (!av) { av = makePlayerAvatar(p.seat, p.name); av.userData.seat = p.seat; av.userData.labelTex = av.userData.label.material.map; avatarCache.set(sid, av); }
    const isSelf = sid === room?.sessionId;
    if (isSelf) {
      av.position.x += (self.x - av.position.x) * 0.35;
      av.position.z += (self.z - av.position.z) * 0.35;
      av.rotation.y = self.r;
    } else {
      av.position.x += (p.x - av.position.x) * 0.22;
      av.position.z += (p.z - av.position.z) * 0.22;
      av.rotation.y = p.r;
    }
    av.userData.bubble.visible = now < av.userData.bubbleUntil;
  }
  for (const [sid, av] of avatarCache) {
    if (!seen.has(sid) && sid !== room?.sessionId) { scene.remove(av); avatarCache.delete(sid); }
  }
}

function updateWorld(now, dt) {
  if (!snapshot) return;
  const t = now / 1000;
  memoryBox.rotation.y = t * 0.6;
  boxLid.position.y = 1.22 + Math.sin(t * 2) * 0.035;
  if (snapshot.sharedDone) {
    boxMat.color.set('#a7f3d0'); boxMat.emissive.set('#4ade80'); boxLid.position.y = 1.42; boxLight.color.set('#8ef0b4'); boxLight.intensity = 1.8;
  } else if (snapshot.sharedA || snapshot.sharedB) {
    boxMat.emissiveIntensity = 1.5 + Math.sin(t * 8) * 0.4;
  }
  boxLabel.visible = !snapshot.sharedDone;

  const lit = snapshot.sharedDone ? 2 : 1;
  photos.forEach((p, i) => { p.material.emissiveIntensity = i < lit ? 0.6 : 0.0; });
  fireLight.intensity = snapshot.sharedDone ? 2.7 : 1.4;
  fireMouth.material.emissiveIntensity = snapshot.sharedDone ? 2.3 : 1.4;
  lanterns.forEach((l, i) => { l.visible = snapshot.sharedDone; l.position.y += Math.sin(t * 0.8 + i) * 0.0015; });

  const targetDoorRot = snapshot.doorOpen ? -1.9 : 0;
  doorPivot.rotation.y += (targetDoorRot - doorPivot.rotation.y) * Math.min(1, dt * 3.2);
  doorLabel.visible = !snapshot.doorOpen;

  const cx = snapshot.catX ?? 0.8, cz = snapshot.catZ ?? 0.8;
  const moving = Math.hypot(cx - cat.position.x, cz - cat.position.z) > 0.01;
  cat.position.x += (cx - cat.position.x) * Math.min(1, dt * 7);
  cat.position.z += (cz - cat.position.z) * Math.min(1, dt * 7);
  cat.position.y = moving ? Math.abs(Math.sin(t * 10)) * 0.045 : 0;
  cat.rotation.y += (snapshot.catR - cat.rotation.y) * Math.min(1, dt * 5);
  catTail.rotation.x = Math.sin(t * 3.5) * 0.28;
  if (snapshot.catState === 'beach') cat.rotation.x = -0.15;

  if (snapshot.doorOpen) {
    if (!updateWorld._nextFw) updateWorld._nextFw = now + 500;
    if (now > updateWorld._nextFw) {
      updateWorld._nextFw = now + 1700;
      const x = -4 + Math.random() * 8, y = 5.5 + Math.random() * 3, z = -14 - Math.random() * 8;
      const colors = ['#ffbe6b', '#ff7a90', '#7fb2ff', '#b6f2c8'];
      spawnBurst(x, y, z, colors[Math.floor(Math.random() * colors.length)]);
    }
  }
  for (let i = bursts.length - 1; i >= 0; i--) {
    const b = bursts[i]; b.age += dt;
    const pos = b.pts.geometry.attributes.position.array;
    for (let j = 0; j < pos.length; j += 3) {
      b.vel[j + 1] -= 2.4 * dt;
      pos[j] += b.vel[j] * dt; pos[j + 1] += b.vel[j + 1] * dt; pos[j + 2] += b.vel[j + 2] * dt;
    }
    b.pts.geometry.attributes.position.needsUpdate = true;
    b.pts.material.opacity = Math.max(0, 1 - b.age / b.life);
    if (b.flash) b.flash.intensity = Math.max(0, 8 * (1 - b.age / 0.5));
    if (b.age > b.life) { scene.remove(b.pts); b.pts.geometry.dispose(); b.pts.material.dispose(); if (b.flash) scene.remove(b.flash); bursts.splice(i, 1); }
  }

  const list = Object.values((snapshot && snapshot.players) || {});
  const me = list.find(p => p.seat === mySeat);
  const other = list.find(p => p.seat !== mySeat);
  $('chipRoom').innerHTML = `房间：<b>${room ? room.roomId : '—'}</b>`;
  $('chipMe').innerHTML = `我：<b>${me ? me.name : myName}</b>（位${mySeat}）`;
  $('chipOther').innerHTML = other ? `她/他：<b>${other.name}</b> 在线` : '她：等待进入';
  $('chipCat').innerHTML = `猫：<b>${catStateLabel(snapshot.catState)}</b>`;
  if (snapshot.message && snapshot.message !== updateWorld._lastMessage) {
    updateWorld._lastMessage = snapshot.message;
    toast(snapshot.message, 2200);
  }
}

// FPS
let fpsFrames = 0, fpsStart = performance.now(), fpsValue = 0;
function updateFps(now) {
  fpsFrames++;
  if (now - fpsStart >= 500) {
    fpsValue = Math.round(fpsFrames * 1000 / (now - fpsStart));
    fpsFrames = 0; fpsStart = now;
    $('fps').textContent = `FPS ${fpsValue}`;
  }
}

let lastFrame = performance.now();
function animate(now) {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  updateSelfMovement(dt);
  if (snapshot) { renderAvatars(now); updateWorld(now, dt); }
  camera.position.y = 8.2 + Math.sin(now / 4500) * 0.08;
  camera.lookAt(0, 0.9, -2.0);
  renderer.render(scene, camera);
  updateFps(now);
}

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight; camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight, false);
});
requestAnimationFrame(animate);

// ---------- Colyseus connection ----------
function registerRoomHandlers(rm) {
  rm.onMessage('seat', (v) => {
    mySeat = v.seat; myKey = v.key;
    self.x = mySeat === 0 ? -1.6 : 1.6; self.z = -0.8;
    $('landingErr').textContent = '';
    showHud();
    toast(`已进入房间 ${rm.roomId} · 你的席位 ${mySeat}`, 2600);
  });
  rm.onMessage('notice', (v) => toast(v.text || ''));
  rm.onMessage('emote', (v) => showBubble(v.seat, v.kind));
  rm.onStateChange((state) => {
    lastStateAt = performance.now();
    try { snapshot = state.toJSON(); } catch (e) { errors.push('state.toJSON: ' + e.message); }
  });
  rm.onLeave((code) => {
    if (intentionalLeave) return;
    toast('连接断开，正在尝试回到小屋…', 3000);
    setTimeout(() => { if (!intentionalLeave && roomIdFromUrl) joinRoom(roomIdFromUrl, myName).catch(() => {}); }, 1500);
  });
  rm.onError((code, message) => { errors.push(`room error ${code}: ${message}`); });
}

async function joinRoom(roomId, name) {
  setLoading(true);
  try {
    const rm = await client.joinById(roomId, { name });
    room = rm; roomIdFromUrl = rm.roomId;
    if (mySeat < 0) { mySeat = 0; self.x = -1.6; self.z = -0.8; }
    const url = new URL(location.href); url.searchParams.set('room', roomId); url.searchParams.set('name', name);
    history.replaceState(null, '', url.toString());
    registerRoomHandlers(rm);
    rm.send('whoami');
    showHud();
  } finally { setLoading(false); }
}

async function createRoom(name) {
  setLoading(true);
  $('landingErr').textContent = '';
  try {
    const rm = await client.create('crossyear', { name });
    room = rm; roomIdFromUrl = rm.roomId;
    mySeat = 0; self.x = -1.6; self.z = -0.8;
    const url = new URL(location.href); url.searchParams.set('room', rm.roomId); url.searchParams.set('name', name);
    history.replaceState(null, '', url.toString());
    registerRoomHandlers(rm);
    rm.send('whoami');
    showHud();
    setTimeout(() => toast('房间已创建，把房间码或邀请链接发给她', 3200), 500);
  } catch (e) {
    $('landingErr').textContent = '创建失败：' + (e.message || e);
  } finally { setLoading(false); }
}

// ---------- Landing events ----------
$('btnCreate').addEventListener('click', () => {
  myName = ($('nameInput').value || '旅人').trim().slice(0, 12);
  localStorage.setItem('poc-name', myName);
  createRoom(myName);
});
$('btnJoin').addEventListener('click', () => {
  const code = ($('roomInput').value || '').trim();
  if (!code) { $('landingErr').textContent = '请输入房间码'; return; }
  myName = ($('nameInput').value || '她').trim().slice(0, 12);
  localStorage.setItem('poc-name', myName);
  joinRoom(code, myName).catch(e => { $('landingErr').textContent = '加入失败：' + (e.message || e); showLanding('加入失败：' + (e.message || e)); });
});
$('btnInvite').addEventListener('click', async () => {
  const url = new URL(location.href); url.searchParams.set('room', room ? room.roomId : roomIdFromUrl); url.searchParams.delete('name');
  try { await navigator.clipboard.writeText(url.toString()); toast('邀请链接已复制', 1800); } catch { toast('邀请链接：' + url.toString(), 5000); }
});
$('btnWave').addEventListener('click', () => { room?.send('emote', { kind: 'wave' }); showBubble(mySeat, '挥手'); });
$('btnHeart').addEventListener('click', () => { room?.send('emote', { kind: 'heart' }); showBubble(mySeat, '♥'); });

const urlName = new URLSearchParams(location.search).get('name');
const savedName = localStorage.getItem('poc-name');
if (urlName) myName = urlName.slice(0, 12);
else if (savedName) myName = savedName;
$('nameInput').value = myName;
if (roomIdFromUrl) $('roomInput').value = roomIdFromUrl;

// Expose verification hooks (test-only; do not use in final game UI)
window.__poc = {
  get roomId() { return room?.roomId || roomIdFromUrl; },
  get mySeat() { return mySeat; },
  get state() { return snapshot; },
  get self() { return { x: self.x, z: self.z }; },
  get fps() { return fpsValue; },
  get errors() { return errors.slice(); },
  get connected() { return !!room; },
  teleport(x, z) { self.x = x; self.z = z; room?.send('move', { x, z, r: self.r }); },
  interact() { room?.send('interact'); },
  emote(kind) { room?.send('emote', { kind }); },
  snapshotDom() { return { hud: !$('hud').classList.contains('hidden'), landing: !$('landing').classList.contains('hidden'), chips: document.querySelector('.chips')?.innerText || '', fps: $('fps').textContent }; },
};

// Auto-join when opened through an invite link
if (roomIdFromUrl) {
  const joinName = urlName || '她';
  joinRoom(roomIdFromUrl, joinName).catch(e => {
    mySeat = -1; room = null; showLanding('自动加入失败：' + (e.message || e));
  });
} else {
  showLanding();
}
