import * as THREE from '../vendor/three.module.min.js';

/* ============================================================
   Splash! — 3D Water Polo for iPhone (touch) & desktop (keys)
   ============================================================ */

// ---------- field constants (metres) ----------
const HW = 8;          // half width of field  (x)
const HL = 12.5;       // half length of field (z)
const GOAL_HW = 1.5;   // half width of goal mouth
const GOAL_H = 0.9;    // crossbar height above water
const WATER_Y = 0;
const BALL_R = 0.12;
const BALL_FLOAT_Y = 0.06;
const GRAV = 9.8;
const QUARTER_LEN = 120;  // seconds per quarter
const QUARTERS = 4;
const SHOT_CLOCK = 30;    // seconds, like the real rule

const PLAYER_SPEED = 3.3;
const CPU_SPEED = 3.25;
const GOALIE_X_MAX = 1.35;

// ---------- dom ----------
const canvas = document.getElementById('game');
const hud = document.getElementById('hud');
const menuEl = document.getElementById('menu');
const playBtn = document.getElementById('playBtn');
const msgEl = document.getElementById('msg');
const clockEl = document.getElementById('clock');
const scoreAEl = document.querySelector('#scoreA b');
const scoreBEl = document.querySelector('#scoreB b');
const stickEl = document.getElementById('stick');
const knobEl = document.getElementById('stickKnob');
const btnPass = document.getElementById('btnPass');
const btnShoot = document.getElementById('btnShoot');

// ---------- renderer / scene ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0xdcedf5); // bright natatorium skylight

const camera = new THREE.PerspectiveCamera(55, 2, 0.1, 220);
camera.position.set(0, 10, -16);
camera.lookAt(0, 0, 0);

scene.add(new THREE.HemisphereLight(0xeaf4fb, 0x35708f, 1.0));
const sun = new THREE.DirectionalLight(0xfff2d8, 1.5);
sun.position.set(-14, 22, -10);
scene.add(sun);
const fill = new THREE.DirectionalLight(0xcfe4ff, 0.45);
fill.position.set(12, 10, 14);
scene.add(fill);

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ============================================================
//  ENVIRONMENT
// ============================================================

// --- water surface (animated shader) ---
const waterUniforms = { uTime: { value: 0 } };
const waterMat = new THREE.ShaderMaterial({
  transparent: true,
  uniforms: waterUniforms,
  vertexShader: `
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vNorm;
    varying vec3 vWorld;
    float hgt(vec2 p) {
      return sin(p.x * 0.9 + uTime * 1.7) * 0.055
           + sin(p.y * 1.25 - uTime * 2.1) * 0.05
           + sin((p.x + p.y) * 0.55 + uTime * 1.15) * 0.045
           + sin(p.x * 2.3 - p.y * 1.7 - uTime * 2.9) * 0.02;
    }
    void main() {
      vUv = uv;
      vec3 p = position;
      float H = hgt(p.xy);
      p.z += H;
      float e = 0.18;
      float hx = hgt(position.xy + vec2(e, 0.0)) - H;
      float hy = hgt(position.xy + vec2(0.0, e)) - H;
      vNorm = normalize(vec3(-hx / e, -hy / e, 1.0));
      vec4 w = modelMatrix * vec4(p, 1.0);
      vWorld = w.xyz;
      gl_Position = projectionMatrix * viewMatrix * w;
    }`,
  fragmentShader: `
    uniform float uTime;
    varying vec2 vUv;
    varying vec3 vNorm;
    varying vec3 vWorld;
    void main() {
      // plane is rotated -90deg about X: local (x,y,z) -> world (x,z,-y)
      vec3 N = normalize(vec3(vNorm.x, vNorm.z, -vNorm.y));
      vec3 L = normalize(vec3(-0.45, 0.8, -0.35));
      vec3 V = normalize(cameraPosition - vWorld);
      float diff = max(dot(N, L), 0.0);
      float spec = pow(max(dot(N, normalize(L + V)), 0.0), 140.0) * 0.9;
      float fres = pow(1.0 - max(dot(N, V), 0.0), 3.0);
      vec3 deep = vec3(0.01, 0.24, 0.46);
      vec3 lite = vec3(0.07, 0.50, 0.72);
      vec3 skyc = vec3(0.75, 0.88, 0.94);
      vec3 col = mix(deep, lite, diff * 0.65 + 0.18);
      col = mix(col, skyc, fres * 0.28);
      col += spec;
      float sp2 = sin(vUv.x * 140.0 + uTime * 2.6) * sin(vUv.y * 170.0 - uTime * 3.1);
      col += pow(max(sp2, 0.0), 10.0) * 0.12;
      gl_FragColor = vec4(col, 0.86);
    }`,
});
const water = new THREE.Mesh(new THREE.PlaneGeometry(HW * 2 + 3, HL * 2 + 3, 56, 72), waterMat);
water.rotation.x = -Math.PI / 2;
water.position.y = WATER_Y;
scene.add(water);

// --- pool floor with tile texture ---
function makeTileTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.fillStyle = '#0d5d8f';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.22)';
  g.lineWidth = 2;
  for (let i = 0; i <= 8; i++) {
    g.beginPath(); g.moveTo(i * 32, 0); g.lineTo(i * 32, 256); g.stroke();
    g.beginPath(); g.moveTo(0, i * 32); g.lineTo(256, i * 32); g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(10, 16);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(HW * 2 + 3, HL * 2 + 3),
  new THREE.MeshLambertMaterial({ map: makeTileTexture() })
);
floor.rotation.x = -Math.PI / 2;
floor.position.y = -2;
scene.add(floor);

// centre line on floor
const midLine = new THREE.Mesh(
  new THREE.PlaneGeometry(HW * 2 + 3, 0.3),
  new THREE.MeshBasicMaterial({ color: 0x083b5c })
);
midLine.rotation.x = -Math.PI / 2;
midLine.position.y = -1.98;
scene.add(midLine);

// --- animated caustics dancing on the pool floor ---
function makeCausticTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d');
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(255,255,255,0.5)';
  for (let i = 0; i < 70; i++) {
    g.lineWidth = 1 + Math.random() * 2;
    g.beginPath();
    g.ellipse(Math.random() * 256, Math.random() * 256,
      8 + Math.random() * 26, 6 + Math.random() * 20,
      Math.random() * Math.PI, 0, Math.PI * 2);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}
const causticLayers = [];
{
  const tex = makeCausticTexture();
  for (const [rep, op] of [[6, 0.22], [9, 0.14]]) {
    const t2 = tex.clone();
    t2.repeat.set(rep, rep * 1.4);
    t2.needsUpdate = true;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(HW * 2 + 3, HL * 2 + 3),
      new THREE.MeshBasicMaterial({
        map: t2, transparent: true, opacity: op,
        blending: THREE.AdditiveBlending, depthWrite: false,
      })
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = -1.94 + causticLayers.length * 0.01;
    scene.add(m);
    causticLayers.push(t2);
  }
}

// --- deck around the pool ---
const deckMat = new THREE.MeshLambertMaterial({ color: 0xcfd6da });
function deck(w, d, x, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.5, d), deckMat);
  m.position.set(x, 0.05, z);
  scene.add(m);
}
deck(HW * 2 + 15, 5.5, 0, HL + 4.35);   // ends
deck(HW * 2 + 15, 5.5, 0, -HL - 4.35);
deck(6, HL * 2 + 3.2, HW + 4.6, 0);     // sides
deck(6, HL * 2 + 3.2, -HW - 4.6, 0);

// white pool edge / gutter
const edgeMat = new THREE.MeshLambertMaterial({ color: 0xf4f8fa });
function edge(w, d, x, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.34, d), edgeMat);
  m.position.set(x, 0.14, z);
  scene.add(m);
}
edge(HW * 2 + 3.6, 0.35, 0, HL + 1.62);
edge(HW * 2 + 3.6, 0.35, 0, -HL - 1.62);
edge(0.35, HL * 2 + 3.6, HW + 1.62, 0);
edge(0.35, HL * 2 + 3.6, -HW - 1.62, 0);

// --- floating lane-rope markers along both sides ---
{
  const n = Math.floor((HL * 2) / 0.55);
  const geo = new THREE.SphereGeometry(0.09, 8, 6);
  const inst = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial(), n * 2);
  const colors = [new THREE.Color(0xffe14a), new THREE.Color(0xff5340), new THREE.Color(0x3ddc6a), new THREE.Color(0xffffff)];
  const m4 = new THREE.Matrix4();
  let k = 0;
  for (const sx of [-HW - 0.25, HW + 0.25]) {
    for (let i = 0; i < n; i++) {
      const z = -HL + 0.3 + i * 0.55;
      m4.setPosition(sx, 0.04, z);
      inst.setMatrixAt(k, m4);
      // real markings: red inside 2m, yellow at the 5m line, green/white elsewhere
      let col;
      if (Math.abs(z) > HL - 2) col = colors[1];
      else if (Math.abs(Math.abs(z) - (HL - 5)) < 0.3) col = colors[0];
      else col = colors[i % 2 === 0 ? 2 : 3];
      inst.setColorAt(k, col);
      k++;
    }
  }
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  scene.add(inst);
}

// --- natatorium arena: stands, crowd, walls, scoreboard, flags ---
let referee = null;
{
  const concrete = new THREE.MeshLambertMaterial({ color: 0x9fb4bf });
  const wallMat = new THREE.MeshLambertMaterial({ color: 0xc3d8e2 });

  // tiered grandstands along both long sides
  for (const side of [-1, 1]) {
    for (let tier = 0; tier < 5; tier++) {
      const step = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.6 + tier * 0.55, HL * 2 + 10), concrete);
      step.position.set(side * (HW + 7.2 + tier * 1.6), (0.6 + tier * 0.55) / 2, 0);
      scene.add(step);
    }
  }

  // crowd — one instanced mesh, randomly coloured spectators
  {
    const seats = [];
    for (const side of [-1, 1]) {
      for (let tier = 0; tier < 5; tier++) {
        for (let z = -HL - 4; z <= HL + 4; z += 0.85) {
          if (Math.random() < 0.24) continue; // empty seats
          seats.push([side * (HW + 7.2 + tier * 1.6), 0.62 + tier * 0.55 + 0.32, z + (Math.random() - 0.5) * 0.3]);
        }
      }
    }
    const inst = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.17, 0.3, 3, 6), new THREE.MeshLambertMaterial(), seats.length);
    const m4 = new THREE.Matrix4();
    const col = new THREE.Color();
    seats.forEach(([x, y, z], i) => {
      m4.makeRotationY(Math.random() * 0.6 - 0.3);
      m4.setPosition(x, y, z);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, col.setHSL(Math.random(), 0.55, 0.35 + Math.random() * 0.35));
    });
    scene.add(inst);
  }

  // arena walls
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.BoxGeometry(0.5, 11, HL * 2 + 12), wallMat);
    w.position.set(side * (HW + 15.5), 5.5, 0);
    scene.add(w);
  }
  for (const side of [-1, 1]) {
    const ew = new THREE.Mesh(new THREE.BoxGeometry(HW * 2 + 32, 11, 0.5), wallMat);
    ew.position.set(0, 5.5, side * (HL + 9));
    scene.add(ew);
  }

  // scoreboard on the far end wall
  {
    const c = document.createElement('canvas');
    c.width = 512; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#0b1e33'; g.fillRect(0, 0, 512, 256);
    g.strokeStyle = '#2e5f83'; g.lineWidth = 10; g.strokeRect(5, 5, 502, 246);
    g.fillStyle = '#ffd54a'; g.font = 'bold 74px Arial'; g.textAlign = 'center';
    g.fillText('SPLASH ARENA', 256, 110);
    g.fillStyle = '#8fd4ff'; g.font = 'bold 44px Arial';
    g.fillText('WATER POLO', 256, 185);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(7, 3.5), new THREE.MeshBasicMaterial({ map: tex }));
    board.position.set(0, 7.6, HL + 8.7);
    board.rotation.y = Math.PI;
    scene.add(board);
  }

  // strings of pennant flags across the pool
  {
    const cols = [0xff5340, 0xffe14a, 0x3ddc6a, 0x4a9dff, 0xffffff];
    const pts = [];
    for (const fz of [-6.5, 6.5]) {
      for (let i = 0; i <= 36; i++) {
        const u = i / 36;
        const x = -HW - 6 + u * (HW * 2 + 12);
        const y = 7.2 - Math.sin(u * Math.PI) * 1.3;
        pts.push([x, y, fz]);
      }
    }
    const inst = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.3, 0.48),
      new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }),
      pts.length
    );
    const m4 = new THREE.Matrix4();
    const col = new THREE.Color();
    pts.forEach(([x, y, z], i) => {
      m4.makeRotationY((Math.random() - 0.5) * 0.4);
      m4.setPosition(x, y - 0.24, z);
      inst.setMatrixAt(i, m4);
      inst.setColorAt(i, col.setHex(cols[i % cols.length]));
    });
    scene.add(inst);
  }

  // roof beams
  for (const bz of [-8, 0, 8]) {
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, HW * 2 + 31, 8), new THREE.MeshLambertMaterial({ color: 0xd7e4ea }));
    beam.rotation.z = Math.PI / 2;
    beam.position.set(0, 10.2, bz);
    scene.add(beam);
  }

  // pool ladders
  const ladderMat = new THREE.MeshLambertMaterial({ color: 0xe8eef1 });
  for (const [lx, lz] of [[HW + 1.55, -7], [HW + 1.55, 7], [-HW - 1.55, -7], [-HW - 1.55, 7]]) {
    const lg = new THREE.Group();
    for (const s of [-0.18, 0.18]) {
      const rail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.9, 6), ladderMat);
      rail.position.set(0, 0.45, s);
      lg.add(rail);
    }
    for (let r = 0; r < 3; r++) {
      const rung = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.4, 6), ladderMat);
      rung.rotation.x = Math.PI / 2;
      rung.position.set(0, 0.15 + r * 0.28, 0);
      lg.add(rung);
    }
    lg.position.set(lx, 0.1, lz);
    scene.add(lg);
  }

  // referee patrolling the near deck, following play
  {
    referee = new THREE.Group();
    const shirt = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.4, 4, 8), new THREE.MeshLambertMaterial({ color: 0xf5f5f5 }));
    shirt.position.y = 1.05;
    referee.add(shirt);
    const shorts = new THREE.Mesh(new THREE.CapsuleGeometry(0.16, 0.25, 4, 8), new THREE.MeshLambertMaterial({ color: 0x24303a }));
    shorts.position.y = 0.62;
    referee.add(shorts);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 10, 8), new THREE.MeshLambertMaterial({ color: 0xd9a06b }));
    head.position.y = 1.5;
    referee.add(head);
    referee.position.set(-HW - 2.4, 0.3, 0);
    scene.add(referee);
  }
}

// --- goals ---
function makeGoal(z) {
  const g = new THREE.Group();
  const postMat = new THREE.MeshLambertMaterial({ color: 0xffffff });
  const post = new THREE.CylinderGeometry(0.05, 0.05, GOAL_H + 0.25, 8);
  for (const sx of [-GOAL_HW, GOAL_HW]) {
    const p = new THREE.Mesh(post, postMat);
    p.position.set(sx, (GOAL_H + 0.25) / 2 - 0.25, 0);
    g.add(p);
  }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, GOAL_HW * 2 + 0.1, 8), postMat);
  bar.rotation.z = Math.PI / 2;
  bar.position.set(0, GOAL_H, 0);
  g.add(bar);
  // proper woven net (alpha grid texture)
  const netMat = new THREE.MeshBasicMaterial({
    map: makeGoal.netTex || (makeGoal.netTex = (() => {
      const c = document.createElement('canvas');
      c.width = c.height = 128;
      const gg = c.getContext('2d');
      gg.clearRect(0, 0, 128, 128);
      gg.strokeStyle = 'rgba(255,255,255,0.85)';
      gg.lineWidth = 1.5;
      for (let i = 0; i <= 16; i++) {
        gg.beginPath(); gg.moveTo(i * 8, 0); gg.lineTo(i * 8, 128); gg.stroke();
        gg.beginPath(); gg.moveTo(0, i * 8); gg.lineTo(128, i * 8); gg.stroke();
      }
      const t = new THREE.CanvasTexture(c);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      return t;
    })()),
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const back = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HW * 2, GOAL_H + 0.2), netMat);
  back.position.set(0, GOAL_H / 2 - 0.1, Math.sign(z) * 0.55);
  g.add(back);
  for (const sx of [-GOAL_HW, GOAL_HW]) {
    const side = new THREE.Mesh(new THREE.PlaneGeometry(0.55, GOAL_H + 0.2), netMat);
    side.rotation.y = Math.PI / 2;
    side.position.set(sx, GOAL_H / 2 - 0.1, Math.sign(z) * 0.275);
    g.add(side);
  }
  const top = new THREE.Mesh(new THREE.PlaneGeometry(GOAL_HW * 2, 0.55), netMat);
  top.rotation.x = Math.PI / 2;
  top.position.set(0, GOAL_H + 0.02, Math.sign(z) * 0.275);
  g.add(top);
  g.position.set(0, 0, z);
  scene.add(g);
  return g;
}
makeGoal(HL);
makeGoal(-HL);

// ============================================================
//  PLAYERS
// ============================================================
const TEAM = {
  0: { cap: 0xf5f5f5, capText: '#123', name: 'YOU', dir: 1 },   // attacks +z
  1: { cap: 0x1b4dbb, capText: '#fff', name: 'CPU', dir: -1 },  // attacks -z
};
const SKIN_TONES = [0xd9a06b, 0xb97a4e, 0x8a5a3a, 0xe8b88a, 0x6d4328];

const players = [];

// numbered water-polo cap texture (numbers on both sides, like the real caps)
function makeCapTexture(capColor, number, textColor) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = '#' + capColor.toString(16).padStart(6, '0');
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = textColor;
  g.font = 'bold 54px Arial';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const x of [32, 96, 160, 224]) g.fillText(String(number), x, 74);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makePlayerMesh(team, isGoalie, skin, number) {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshLambertMaterial({ color: skin });
  const capColor = isGoalie ? 0xd42b2b : TEAM[team].cap;
  const capText = isGoalie ? '#fff' : TEAM[team].capText;
  const capMat = new THREE.MeshLambertMaterial({ map: makeCapTexture(capColor, number, capText) });
  const suitMat = new THREE.MeshLambertMaterial({ color: team === 0 ? 0x14264d : 0x1c1c22 });

  // suit-covered lower torso, mostly submerged
  const hips = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.26, 4, 10), suitMat);
  hips.position.y = -0.3;
  g.add(hips);

  // bare chest and shoulders above the waterline
  const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.3, 4, 10), skinMat);
  chest.position.y = -0.02;
  g.add(chest);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.155, 14, 12), skinMat);
  head.position.y = 0.42;
  g.add(head);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.172, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.58), capMat);
  cap.position.y = 0.435;
  g.add(cap);

  // ear protectors
  const earMat = new THREE.MeshLambertMaterial({ color: isGoalie ? 0xb02020 : capColor });
  for (const s of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.02, 6, 12), earMat);
    ear.rotation.y = Math.PI / 2;
    ear.position.set(s * 0.155, 0.42, 0);
    g.add(ear);
  }

  // two-segment arms: shoulder pivot + elbow pivot, so strokes look human
  const upperGeo = new THREE.CapsuleGeometry(0.055, 0.2, 3, 8);
  const foreGeo = new THREE.CapsuleGeometry(0.048, 0.2, 3, 8);
  const arms = [];
  for (const s of [-1, 1]) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * 0.26, 0.14, 0);
    const upper = new THREE.Mesh(upperGeo, skinMat);
    upper.position.y = -0.13;
    shoulder.add(upper);
    const elbow = new THREE.Group();
    elbow.position.y = -0.26;
    const fore = new THREE.Mesh(foreGeo, skinMat);
    fore.position.y = -0.12;
    elbow.add(fore);
    shoulder.add(elbow);
    shoulder.rotation.z = s * 0.3;
    elbow.rotation.x = 0.5;
    g.add(shoulder);
    arms.push({ shoulder, elbow });
  }

  // foam ring at the waterline
  const foam = new THREE.Mesh(
    new THREE.CircleGeometry(0.5, 20),
    new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.25, depthWrite: false })
  );
  foam.rotation.x = -Math.PI / 2;
  foam.position.y = 0.02;
  g.add(foam);

  // selection ring (only shown on the controlled player)
  const sel = new THREE.Mesh(
    new THREE.RingGeometry(0.5, 0.62, 24),
    new THREE.MeshBasicMaterial({ color: 0xffe14a, transparent: true, opacity: 0.9, depthWrite: false })
  );
  sel.rotation.x = -Math.PI / 2;
  sel.position.y = 0.035;
  sel.visible = false;
  g.add(sel);

  scene.add(g);
  return { group: g, arms, foam, sel };
}

function addPlayer(team, isGoalie, idx) {
  const skin = SKIN_TONES[(idx * 3 + team * 2) % SKIN_TONES.length];
  const mesh = makePlayerMesh(team, isGoalie, skin, isGoalie ? 1 : idx + 1);
  const p = {
    team, isGoalie, idx,
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    heading: TEAM[team].dir > 0 ? 0 : Math.PI, // yaw, 0 faces +z
    mesh,
    bobPhase: Math.random() * Math.PI * 2,
    thinkAt: Math.random() * 0.25,
    target: new THREE.Vector3(),
    lunge: 0,          // remaining lunge-burst time
    lungeCd: 0,
    holdTime: 0,       // how long they've held the ball
    protect: 0,        // steal protection right after gaining ball
  };
  players.push(p);
  return p;
}

for (const team of [0, 1]) {
  addPlayer(team, true, 0);                       // goalie
  for (let i = 1; i <= 6; i++) addPlayer(team, false, i); // real 7-a-side
}
const fieldPlayers = t => players.filter(p => p.team === t && !p.isGoalie);
const goalieOf = t => players.find(p => p.team === t && p.isGoalie);

// attacking formation, given attack direction d (+1 / -1):
// a real 3-3 umbrella — wings, drivers, hole set at 2m, point up top
function formationPoint(idx, d) {
  switch (idx) {
    case 1: return new THREE.Vector3(-5.2, 0, d * 5.2);   // left wing
    case 2: return new THREE.Vector3(-2.7, 0, d * 7.8);   // left driver
    case 3: return new THREE.Vector3(0, 0, d * 10.1);     // hole set (2m)
    case 4: return new THREE.Vector3(2.7, 0, d * 7.8);    // right driver
    case 5: return new THREE.Vector3(5.2, 0, d * 5.2);    // right wing
    default: return new THREE.Vector3(0, 0, d * 6.4);     // point
  }
}

// ============================================================
//  BALL
// ============================================================
function makeBallTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = '#ffd21f';
  g.fillRect(0, 0, 128, 64);
  g.strokeStyle = '#e04a1f';
  g.lineWidth = 4;
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(i * 32 + 8, 0);
    g.quadraticCurveTo(i * 32 + 24, 32, i * 32 + 8, 64);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}
const ball = {
  mesh: new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 16, 12), new THREE.MeshLambertMaterial({ map: makeBallTexture() })),
  pos: new THREE.Vector3(0, BALL_FLOAT_Y, 0),
  vel: new THREE.Vector3(),
  holder: null,
  lastHolder: null,
  noGrab: 0,          // time the lastHolder must wait before re-grabbing
  receiver: null,     // intended pass receiver
  spin: new THREE.Vector3(),
};
scene.add(ball.mesh);

// ---------- splash rings ----------
const splashes = [];
{
  const geo = new THREE.RingGeometry(0.5, 0.72, 20);
  for (let i = 0; i < 10; i++) {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.visible = false;
    scene.add(m);
    splashes.push({ mesh: m, t: 1 });
  }
}
function splash(x, z, size = 1) {
  const s = splashes.find(s => s.t >= 1);
  if (!s) return;
  s.t = 0;
  s.size = size;
  s.mesh.position.set(x, 0.03, z);
  s.mesh.visible = true;
}
function updateSplashes(dt) {
  for (const s of splashes) {
    if (s.t >= 1) continue;
    s.t = Math.min(1, s.t + dt * 2.2);
    const k = 0.25 + s.t * 1.1 * (s.size || 1);
    s.mesh.scale.setScalar(k);
    s.mesh.material.opacity = 0.65 * (1 - s.t);
    if (s.t >= 1) s.mesh.visible = false;
  }
}

// ============================================================
//  AUDIO (tiny WebAudio helpers)
// ============================================================
let actx = null;
function audioInit() {
  if (!actx) {
    try { actx = new (window.AudioContext || window.webkitAudioContext)(); } catch { /* no audio */ }
  }
  if (actx && actx.state === 'suspended') actx.resume();
}
function beep(freq, dur, type = 'square', vol = 0.12, when = 0) {
  if (!actx) return;
  const t0 = actx.currentTime + when;
  const o = actx.createOscillator();
  const g = actx.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, t0);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  o.connect(g).connect(actx.destination);
  o.start(t0); o.stop(t0 + dur + 0.02);
}
const sfx = {
  whistle() { beep(2100, 0.28, 'square', 0.09); beep(2400, 0.28, 'square', 0.05); },
  whistleLong() { beep(2100, 0.6, 'square', 0.09); beep(2400, 0.6, 'square', 0.05); },
  goal() { beep(660, 0.12, 'triangle', 0.16); beep(880, 0.12, 'triangle', 0.16, 0.12); beep(1320, 0.3, 'triangle', 0.16, 0.24); },
  splash() {
    if (!actx) return;
    const n = actx.createBufferSource();
    const len = actx.sampleRate * 0.18;
    const buf = actx.createBuffer(1, len, actx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    n.buffer = buf;
    const f = actx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 900; f.Q.value = 0.7;
    const g = actx.createGain(); g.gain.value = 0.18;
    n.connect(f).connect(g).connect(actx.destination);
    n.start();
  },
  block() { beep(300, 0.09, 'sawtooth', 0.12); },
};

// ============================================================
//  INPUT — virtual joystick + buttons + keyboard
// ============================================================
const input = {
  move: new THREE.Vector2(),  // -1..1 (x = right, y = forward/up-screen)
  shootHeld: false,
  shootCharge: 0,
  passTap: false,
  shootRelease: false,
  aimX: 0, // stick x captured at the instant the shoot button is released
};

let stickTouchId = null;
const stickOrigin = new THREE.Vector2();
const STICK_R = 54;

function onTouchStart(e) {
  audioInit();
  for (const t of e.changedTouches) {
    const el = document.elementFromPoint(t.clientX, t.clientY);
    if (el === btnPass || btnPass.contains(el)) { pressPass(t.identifier); continue; }
    if (el === btnShoot || btnShoot.contains(el)) { pressShoot(t.identifier); continue; }
    if (t.clientX < innerWidth * 0.55 && stickTouchId === null) {
      stickTouchId = t.identifier;
      stickOrigin.set(t.clientX, t.clientY);
      stickEl.style.display = 'block';
      stickEl.style.left = (t.clientX - STICK_R) + 'px';
      stickEl.style.top = (t.clientY - STICK_R) + 'px';
      knobEl.style.left = '30px'; knobEl.style.top = '30px';
    }
  }
  e.preventDefault();
}
function onTouchMove(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === stickTouchId) {
      const dx = t.clientX - stickOrigin.x;
      const dy = t.clientY - stickOrigin.y;
      const len = Math.hypot(dx, dy);
      const cl = Math.min(len, STICK_R);
      const nx = len > 0 ? dx / len : 0, ny = len > 0 ? dy / len : 0;
      input.move.set(nx * (cl / STICK_R), -ny * (cl / STICK_R));
      knobEl.style.left = (30 + nx * cl * 0.75) + 'px';
      knobEl.style.top = (30 + ny * cl * 0.75) + 'px';
    }
  }
  e.preventDefault();
}
function onTouchEnd(e) {
  for (const t of e.changedTouches) {
    if (t.identifier === stickTouchId) {
      stickTouchId = null;
      input.move.set(0, 0);
      stickEl.style.display = 'none';
    }
    if (t.identifier === passTouchId) releasePass();
    if (t.identifier === shootTouchId) releaseShoot();
  }
  e.preventDefault();
}

let passTouchId = null, shootTouchId = null;
function pressPass(id) { passTouchId = id; btnPass.classList.add('pressed'); input.passTap = true; }
function releasePass() { passTouchId = null; btnPass.classList.remove('pressed'); }
function pressShoot(id) { shootTouchId = id; btnShoot.classList.add('pressed'); input.shootHeld = true; }
function releaseShoot() {
  shootTouchId = null;
  btnShoot.classList.remove('pressed');
  if (input.shootHeld) {
    input.shootRelease = true;
    input.aimX = input.move.x; // latch aim before the stick finger lifts too
  }
  input.shootHeld = false;
}

document.addEventListener('touchstart', onTouchStart, { passive: false });
document.addEventListener('touchmove', onTouchMove, { passive: false });
document.addEventListener('touchend', onTouchEnd, { passive: false });
document.addEventListener('touchcancel', onTouchEnd, { passive: false });
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

// keyboard fallback (desktop testing)
const keys = {};
addEventListener('keydown', e => {
  if (e.repeat) return;
  keys[e.code] = true;
  if (e.code === 'Space') { input.shootHeld = true; e.preventDefault(); }
  if (e.code === 'ShiftLeft' || e.code === 'KeyX') input.passTap = true;
  audioInit();
});
addEventListener('keyup', e => {
  keys[e.code] = false;
  if (e.code === 'Space') {
    if (input.shootHeld) { input.shootRelease = true; input.aimX = input.move.x; }
    input.shootHeld = false;
  }
});
function pollKeys() {
  let x = 0, y = 0;
  if (keys.KeyA || keys.ArrowLeft) x -= 1;
  if (keys.KeyD || keys.ArrowRight) x += 1;
  if (keys.KeyW || keys.ArrowUp) y += 1;
  if (keys.KeyS || keys.ArrowDown) y -= 1;
  if (x || y) input.move.set(x, y).normalize();
  else if (stickTouchId === null) input.move.set(0, 0);
}

// ============================================================
//  GAME STATE
// ============================================================
const game = {
  state: 'menu',       // menu | countdown | play | goal | quarter | end
  stateT: 0,
  clock: QUARTER_LEN,
  quarter: 1,
  shotClock: SHOT_CLOCK,
  score: [0, 0],
  controlled: null,
  possessionTeam: -1,
  kickoffTeam: 0,      // conceding team restarts with the ball
  restartLock: false,  // after a goal the ball is only in play once it's passed
};

function setMsg(text, sticky = false) {
  msgEl.textContent = text;
  msgEl.classList.add('show');
  clearTimeout(setMsg._t);
  if (!sticky) setMsg._t = setTimeout(() => msgEl.classList.remove('show'), 1400);
}
function clearMsg() { msgEl.classList.remove('show'); }

const shotClockEl = document.getElementById('shotclock');

function updateScoreboard() {
  scoreAEl.textContent = game.score[0];
  scoreBEl.textContent = game.score[1];
  const t = Math.max(0, Math.ceil(game.clock));
  clockEl.textContent = `Q${game.quarter} ${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  clockEl.classList.toggle('low', t <= 30);
  const sc = Math.max(0, Math.ceil(game.shotClock));
  shotClockEl.textContent = sc;
  shotClockEl.classList.toggle('low', sc <= 5);
}

function dropBallAtCentre() {
  ball.holder = null;
  ball.lastHolder = null;
  ball.receiver = null;
  ball.noGrab = 0;
  ball.pos.set(0, BALL_FLOAT_Y, 0);
  ball.vel.set(0, 0, 0);
}

// water-polo style sprint start: both teams line up on their own goal line
function resetForSprint() {
  dropBallAtCentre();
  for (const t of [0, 1]) {
    const d = TEAM[t].dir;
    const gk = goalieOf(t);
    gk.pos.set(0, 0, -d * (HL - 0.4));
    gk.vel.set(0, 0, 0);
    const fps = fieldPlayers(t);
    fps.forEach((p, i) => {
      p.pos.set(-5 + i * 2, 0, -d * (HL - 1.6));
      p.vel.set(0, 0, 0);
      p.heading = d > 0 ? 0 : Math.PI;
      p.holdTime = 0;
    });
  }
  // control a centre-most swimmer for the sprint
  game.controlled = fieldPlayers(0)[2];
}

// after a goal: real rule — everyone back in their own half,
// the conceding team restarts with the ball at centre
function startRestart(team) {
  dropBallAtCentre();
  for (const t of [0, 1]) {
    const d = TEAM[t].dir;
    const gk = goalieOf(t);
    gk.pos.set(0, 0, -d * (HL - 0.4));
    gk.vel.set(0, 0, 0);
    for (const p of fieldPlayers(t)) {
      const fp = formationPoint(p.idx, d);
      p.pos.set(fp.x * 0.9, 0, -d * Math.max(2, Math.abs(fp.z) * 0.45));
      p.vel.set(0, 0, 0);
      p.heading = d > 0 ? 0 : Math.PI;
      p.holdTime = 0;
    }
  }
  const carrier = fieldPlayers(team).find(p => p.idx === 6) || fieldPlayers(team)[0];
  carrier.pos.set(0, 0, -TEAM[team].dir * 0.6);
  giveBall(carrier);
  game.shotClock = SHOT_CLOCK;
  game.restartLock = true; // free throw: must be passed to put the ball in play
  game.state = 'countdown';
  game.stateT = 0;
  setMsg(team === 0 ? 'PASS TO RESTART' : 'PLAY!', true);
}

function shotClockTurnover() {
  const t = game.possessionTeam;
  game.shotClock = SHOT_CLOCK;
  if (t !== 0 && t !== 1) return;
  setMsg('SHOT CLOCK!');
  sfx.whistle();
  giveBall(goalieOf(1 - t));
}

function startCountdown() {
  resetForSprint();
  game.state = 'countdown';
  game.stateT = 0;
  setMsg('SWIM!', true);
}

function startMatch() {
  game.score = [0, 0];
  game.quarter = 1;
  game.clock = QUARTER_LEN;
  game.shotClock = SHOT_CLOCK;
  updateScoreboard();
  startCountdown();
}

function startGame() {
  if (menuEl.classList.contains('off')) return;
  audioInit();
  menuEl.classList.add('off');
  hud.classList.add('on');
  startMatch();
}
playBtn.addEventListener('click', startGame);
playBtn.addEventListener('touchstart', startGame, { passive: true });

// ============================================================
//  BALL HANDLING
// ============================================================
function giveBall(p) {
  ball.holder = p;
  ball.lastHolder = p;
  ball.receiver = null;
  ball.vel.set(0, 0, 0);
  p.holdTime = 0;
  p.protect = 0.7;
  if (game.possessionTeam !== p.team) game.shotClock = SHOT_CLOCK;
  game.possessionTeam = p.team;
  // you always control your team's ball carrier (never the goalie)
  if (p.team === 0 && !p.isGoalie) game.controlled = p;
}

function releaseBall(vel, receiver = null) {
  const h = ball.holder;
  if (!h) return;
  game.restartLock = false; // the pass puts the ball in play
  ball.holder = null;
  ball.lastHolder = h;
  ball.noGrab = 0.7;
  ball.receiver = receiver;
  ball.vel.copy(vel);
  ball.shotId = (ball.shotId || 0) + 1;
  ball.pos.y = Math.max(ball.pos.y, 0.35); // release from the hand, above water
}

// ballistic throw: reach `target` in time `t`
function throwVelocity(from, target, t) {
  const v = new THREE.Vector3().subVectors(target, from);
  const vy = (target.y - from.y + 0.5 * GRAV * t * t) / t;
  v.y = 0;
  v.divideScalar(t);
  v.y = vy;
  return v;
}

function bestPassTarget(p) {
  const d = TEAM[p.team].dir;
  const mates = fieldPlayers(p.team).filter(m => m !== p);
  let best = null, bestScore = -Infinity;
  for (const m of mates) {
    const dist = m.pos.distanceTo(p.pos);
    if (dist < 1.2) continue;
    let openness = Infinity;
    for (const o of players) {
      if (o.team === p.team) continue;
      openness = Math.min(openness, o.pos.distanceTo(m.pos));
    }
    const forward = m.pos.z * d;                    // progress toward opponent goal
    const score = forward * 1.1 + Math.min(openness, 4) * 1.5 - dist * 0.35;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function doPass(p) {
  const m = bestPassTarget(p);
  if (!m) return;
  const lead = m.pos.clone().addScaledVector(m.vel, 0.35);
  lead.y = 0.25;
  const dist = lead.distanceTo(p.pos);
  const t = THREE.MathUtils.clamp(dist / 9, 0.35, 1.15);
  const v = throwVelocity(ball.pos.clone().setY(0.35), lead, t);
  releaseBall(v, m);
  sfx.splash();
}

let shotCount = 0;

function doShoot(p, power, aimX = 0) {
  shotCount++;
  game.shotClock = SHOT_CLOCK; // a shot on goal resets the clock
  const d = TEAM[p.team].dir;
  const goalZ = d * HL;
  const tx = THREE.MathUtils.clamp(aimX, -1.25, 1.25);
  const target = new THREE.Vector3(tx, 0.25 + power * 0.45, goalZ);
  const dist = target.distanceTo(p.pos);
  const speed = 9.5 + power * 9;
  const t = Math.max(dist / speed, 0.2);
  const v = throwVelocity(ball.pos.clone().setY(0.4), target, t);
  releaseBall(v);
  p.protect = 0;
  sfx.splash();
}

// ============================================================
//  AI
// ============================================================
const tmpV = new THREE.Vector3();
const tmpV2 = new THREE.Vector3();

function nearestOpponentDist(p) {
  let d = Infinity;
  for (const o of players) if (o.team !== p.team && !o.isGoalie) d = Math.min(d, o.pos.distanceTo(p.pos));
  return d;
}

function aiFieldPlayer(p, dt) {
  const d = TEAM[p.team].dir;
  const myTeamHasBall = ball.holder && ball.holder.team === p.team;
  const oppHasBall = ball.holder && ball.holder.team !== p.team;
  const maxSpeed = p.team === 0 ? PLAYER_SPEED * 0.92 : CPU_SPEED;

  if (ball.holder === p) {
    aiCarrier(p, dt);
    return;
  }

  // intended receiver swims to meet the pass
  if (ball.receiver === p && !ball.holder) {
    p.target.copy(ball.pos).addScaledVector(ball.vel, 0.25);
    p.target.y = 0;
    steer(p, maxSpeed * 1.05, dt);
    return;
  }

  if (myTeamHasBall) {
    // spread into attacking formation, drift toward open water
    p.target.copy(formationPoint(p.idx, d));
    // small offset away from the nearest defender
    let nd = null, ndd = Infinity;
    for (const o of players) {
      if (o.team === p.team || o.isGoalie) continue;
      const dd = o.pos.distanceTo(p.pos);
      if (dd < ndd) { ndd = dd; nd = o; }
    }
    if (nd && ndd < 1.6) {
      tmpV.subVectors(p.pos, nd.pos).setY(0).normalize();
      p.target.addScaledVector(tmpV, 1.4);
    }
    // until the restart pass is away, stay onside in our own half
    if (game.restartLock) p.target.z = d * Math.min(d * p.target.z, -1);
    steer(p, maxSpeed * 0.9, dt);
  } else if (oppHasBall) {
    // opponents restarting: hold in our half until the ball is in play
    if (game.restartLock) {
      p.target.copy(p.pos);
      steer(p, maxSpeed * 0.3, dt);
      return;
    }
    // the closest defender presses the carrier, others mark their man
    const carrier = ball.holder;
    const defs = fieldPlayers(p.team).sort((a, b) => a.pos.distanceTo(carrier.pos) - b.pos.distanceTo(carrier.pos));
    if (defs[0] === p) {
      p.target.copy(carrier.pos);
      steer(p, maxSpeed, dt);
    } else {
      const marks = fieldPlayers(carrier.team === 0 ? 0 : 1).filter(m => m !== carrier);
      const mark = marks[(p.idx - 1) % Math.max(marks.length, 1)];
      if (mark) {
        // stand between the mark and our goal
        tmpV.set(0, 0, -d * HL).sub(mark.pos).setY(0).normalize();
        p.target.copy(mark.pos).addScaledVector(tmpV, 1.1);
      } else {
        p.target.set(0, 0, -d * 5);
      }
      steer(p, maxSpeed * 0.95, dt);
    }
  } else {
    // loose ball: two nearest per team chase it, others take up positions
    const chasers = fieldPlayers(p.team).sort((a, b) => a.pos.distanceTo(ball.pos) - b.pos.distanceTo(ball.pos));
    if (chasers[0] === p || chasers[1] === p) {
      p.target.copy(ball.pos).addScaledVector(ball.vel, 0.3);
      steer(p, maxSpeed * 1.05, dt);
    } else {
      p.target.copy(formationPoint(p.idx, d)).multiplyScalar(0.65);
      steer(p, maxSpeed * 0.85, dt);
    }
  }
}

function aiCarrier(p, dt) {
  const d = TEAM[p.team].dir;

  // taking the goal restart: hold position and pass the ball into play
  if (game.restartLock) {
    p.target.copy(p.pos);
    steer(p, 0.5, dt);
    if (p.decide) {
      p.decide = false;
      if (p.holdTime > 0.6) doPass(p);
    }
    return;
  }

  const goal = tmpV2.set(0, 0, d * HL);
  const distGoal = p.pos.distanceTo(goal);
  const pressured = nearestOpponentDist(p) < 1.3;
  const maxSpeed = (p.team === 0 ? PLAYER_SPEED * 0.92 : CPU_SPEED) * 0.9; // dribbling is slower

  // drive at the goal through the centre lane
  p.target.set(p.pos.x * 0.5, 0, d * (HL - 2.8));
  steer(p, maxSpeed * (pressured ? 1.1 : 1.0), dt);

  // decisions (rate-limited by think timer in update loop)
  if (p.decide) {
    p.decide = false;
    const open = nearestOpponentDist(p) > 1.1;
    const shootRange = distGoal < 6.0;
    const desperate = p.holdTime > 7 || game.shotClock < 3;
    if ((shootRange && p.holdTime > 1.0 && (open || Math.random() < 0.35)) || desperate) {
      // shoot cross-cage, away from where the keeper is leaning
      const gk = goalieOf(1 - p.team);
      const power = 0.75 + Math.random() * 0.25;
      const aimX = (gk.pos.x > 0 ? -1 : 1) * (0.85 + Math.random() * 0.4);
      doShoot(p, power, aimX);
    } else if ((pressured && p.holdTime > 0.8 && Math.random() < 0.7) || (p.holdTime > 3 && Math.random() < 0.35)) {
      doPass(p);
    }
  }
}

function aiGoalie(p, dt) {
  const d = TEAM[p.team].dir;          // attacks d, defends -d... goalie guards own goal at -d*HL? no:
  // each team's goalie guards the goal OPPOSITE their attack direction
  const gz = -d * (HL - 0.4);
  let targetX = ball.pos.x * 0.45;

  // shot incoming: freeze for human reaction time, then dive at the
  // predicted crossing point (with a small read error). Close-range
  // corner shots beat the dive; from distance the keeper gets there.
  let speed = 3.0;
  p.reactT = Math.max(0, (p.reactT || 0) - dt);
  if (!ball.holder && Math.sign(ball.vel.z) === Math.sign(gz) && Math.abs(ball.vel.z) > 4) {
    const t = (gz - ball.pos.z) / ball.vel.z;
    if (t > 0 && t < 1.4) {
      if (p.seenShot !== ball.shotId) {
        p.seenShot = ball.shotId;
        p.reactT = 0.17;
        p.reactErr = (Math.random() - 0.5) * 1.4;
      }
      if (p.reactT > 0) {
        targetX = p.pos.x; // still reacting
      } else {
        targetX = ball.pos.x + ball.vel.x * t + p.reactErr;
        speed = 5.2;       // dive
        p.diving = true;
      }
    }
  }
  targetX = THREE.MathUtils.clamp(targetX, -GOALIE_X_MAX, GOALIE_X_MAX);
  p.target.set(targetX, 0, gz);
  steer(p, speed, dt, p.diving);
  p.diving = false;

  // goalie holding the ball: clear it quickly
  if (ball.holder === p && p.holdTime > 0.8) doPass(p);
}

function steer(p, maxSpeed, dt, snappy = false) {
  tmpV.subVectors(p.target, p.pos).setY(0);
  const dist = tmpV.length();
  // snappy = explosive dive: full speed until nearly there, fast ramp-up
  const speed = snappy
    ? maxSpeed * Math.min(1, dist / 0.15)
    : Math.min(maxSpeed, dist * 2.2);
  if (dist > 0.001) tmpV.normalize().multiplyScalar(speed);
  const accel = Math.min(1, dt * (snappy ? 12 : 5));
  p.vel.x += (tmpV.x - p.vel.x) * accel;
  p.vel.z += (tmpV.z - p.vel.z) * accel;
}

// ============================================================
//  PER-FRAME UPDATE
// ============================================================
function controlledUpdate(p, dt) {
  pollKeys();
  // dribbling the ball slows you down, like real swimming with the ball
  const speed = PLAYER_SPEED * (p.lunge > 0 ? 1.65 : 1) * (ball.holder === p ? 0.88 : 1);
  // screen-up is +z (toward the CPU goal); screen-right is world -x for this camera
  const vx = -input.move.x * speed;
  const vz = input.move.y * speed;
  p.vel.x += (vx - p.vel.x) * Math.min(1, dt * 7);
  p.vel.z += (vz - p.vel.z) * Math.min(1, dt * 7);

  // PASS button: pass, or switch player when we don't have the ball
  if (input.passTap) {
    input.passTap = false;
    if (ball.holder === p) {
      doPass(p);
    } else {
      // switch to the teammate closest to the ball
      const cands = fieldPlayers(0).filter(m => m !== p);
      cands.sort((a, b) => a.pos.distanceTo(ball.pos) - b.pos.distanceTo(ball.pos));
      if (cands[0]) game.controlled = cands[0];
    }
  }

  // SHOOT button (dead during a goal restart — the ball must be passed in)
  if (input.shootHeld && ball.holder === p && !game.restartLock) {
    input.shootCharge = Math.min(1, input.shootCharge + dt / 0.9);
  }
  if (input.shootRelease) {
    input.shootRelease = false;
    if (ball.holder === p) {
      if (game.restartLock) {
        setMsg('PASS FIRST!');
      } else {
        const power = 0.35 + 0.65 * input.shootCharge;
        doShoot(p, power, -input.aimX * 1.4);
      }
    } else if (p.lungeCd <= 0) {
      // lunge toward the ball / carrier
      p.lunge = 0.45;
      p.lungeCd = 1.5;
      const to = ball.holder ? ball.holder.pos : ball.pos;
      tmpV.subVectors(to, p.pos).setY(0).normalize();
      p.vel.addScaledVector(tmpV, 4.5);
      splash(p.pos.x, p.pos.z, 0.7);
      // steal attempt if we reach the carrier (not during a restart)
      if (ball.holder && ball.holder.team === 1 && !game.restartLock && ball.holder.pos.distanceTo(p.pos) < 1.3 && ball.holder.protect <= 0) {
        if (Math.random() < 0.45) {
          const h = ball.holder;
          ball.holder = null;
          ball.lastHolder = h;
          ball.noGrab = 0.4;
          ball.vel.set((Math.random() - 0.5) * 3, 1.5, (Math.random() - 0.5) * 3);
          sfx.block();
        }
      }
    }
    input.shootCharge = 0;
  }
  if (!input.shootHeld && ball.holder !== p) input.shootCharge = 0;
  btnShoot.style.setProperty('--charge', (input.shootCharge * 100) + '%');

  // button labels reflect context
  btnPass.querySelector('span').textContent = ball.holder === p ? 'PASS' : 'SWITCH';
  btnShoot.querySelector('span').textContent = ball.holder === p ? (game.restartLock ? '—' : 'SHOOT') : 'LUNGE';
  btnShoot.classList.toggle('disabled', ball.holder === p && game.restartLock);
}

function updatePlayers(dt) {
  for (const p of players) {
    p.lunge = Math.max(0, p.lunge - dt);
    p.lungeCd = Math.max(0, p.lungeCd - dt);
    p.protect = Math.max(0, p.protect - dt);
    if (ball.holder === p) p.holdTime += dt;

    const isUser = p === game.controlled && (game.state === 'play' || game.state === 'countdown');
    if (isUser) {
      controlledUpdate(p, dt);
    } else if (p.isGoalie) {
      aiGoalie(p, dt);
    } else {
      p.thinkAt -= dt;
      if (p.thinkAt <= 0) { p.thinkAt = 0.2 + Math.random() * 0.15; p.decide = true; }
      aiFieldPlayer(p, dt);
      p.decide = false;
    }

    // integrate
    p.pos.x += p.vel.x * dt;
    p.pos.z += p.vel.z * dt;

    // bounds — goalies stay near their line, field players inside the pool
    if (p.isGoalie) {
      const d = TEAM[p.team].dir;
      p.pos.z = THREE.MathUtils.clamp(p.pos.z, -d > 0 ? HL - 2 : -(HL - 0.3), -d > 0 ? HL - 0.3 : -(HL - 2));
      p.pos.x = THREE.MathUtils.clamp(p.pos.x, -2.6, 2.6);
    } else {
      p.pos.x = THREE.MathUtils.clamp(p.pos.x, -HW + 0.4, HW - 0.4);
      p.pos.z = THREE.MathUtils.clamp(p.pos.z, -HL + 0.35, HL - 0.35);
    }

    // heading follows velocity
    const sp = Math.hypot(p.vel.x, p.vel.z);
    if (sp > 0.4) {
      const want = Math.atan2(p.vel.x, p.vel.z);
      let diff = want - p.heading;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      p.heading += diff * Math.min(1, dt * 8);
    }
  }

  // simple separation so swimmers don't overlap
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i], b = players[j];
      tmpV.subVectors(b.pos, a.pos).setY(0);
      const d = tmpV.length();
      const min = 0.62;
      if (d > 0.0001 && d < min) {
        tmpV.normalize().multiplyScalar((min - d) * 0.5);
        a.pos.sub(tmpV);
        b.pos.add(tmpV);
      }
    }
  }

  // defenders pressing the carrier can strip the ball (not during a restart)
  if (ball.holder && !ball.holder.isGoalie && ball.holder.protect <= 0 && !game.restartLock) {
    const h = ball.holder;
    for (const o of players) {
      if (o.team === h.team || o.isGoalie || o === game.controlled) continue;
      const rate = o.team === 1 ? 0.45 : 0.25; // your AI teammates steal less keenly — defend yourself
      if (o.pos.distanceTo(h.pos) < 0.8 && Math.random() < dt * rate) {
        ball.holder = null;
        ball.lastHolder = h;
        ball.noGrab = 0.4;
        ball.vel.set((Math.random() - 0.5) * 3, 1.4, (Math.random() - 0.5) * 3);
        sfx.block();
        break;
      }
    }
  }
}

function updateBall(dt) {
  ball.noGrab = Math.max(0, ball.noGrab - dt);

  if (ball.holder) {
    const h = ball.holder;
    // ball rides the bow wave in front of the swimmer —
    // lifted up into the shooting hand while winding up
    const charging = h === game.controlled && input.shootCharge > 0.05;
    if (charging) {
      ball.pos.set(
        h.pos.x + Math.sin(h.heading) * 0.22 - Math.cos(h.heading) * 0.26,
        0.62 + input.shootCharge * 0.18,
        h.pos.z + Math.cos(h.heading) * 0.22 + Math.sin(h.heading) * 0.26
      );
    } else {
      ball.pos.set(
        h.pos.x + Math.sin(h.heading) * 0.5,
        BALL_FLOAT_Y + 0.02,
        h.pos.z + Math.cos(h.heading) * 0.5
      );
    }
    ball.vel.set(0, 0, 0);
  } else {
    const inWater = ball.pos.y <= BALL_FLOAT_Y + 0.01;
    if (!inWater) {
      ball.vel.y -= GRAV * dt;
    } else {
      // buoyancy + drag
      ball.vel.y += (BALL_FLOAT_Y - ball.pos.y) * 30 * dt;
      ball.vel.y *= Math.max(0, 1 - dt * 6);
      const drag = Math.max(0, 1 - dt * 1.4);
      ball.vel.x *= drag;
      ball.vel.z *= drag;
    }
    const wasAbove = ball.pos.y > BALL_FLOAT_Y + 0.05;
    ball.pos.addScaledVector(ball.vel, dt);
    if (wasAbove && ball.pos.y <= BALL_FLOAT_Y + 0.05 && ball.vel.y < -1.5) {
      splash(ball.pos.x, ball.pos.z, 0.8);
      sfx.splash();
    }
    if (ball.pos.y < -0.05) { ball.pos.y = -0.05; ball.vel.y = Math.abs(ball.vel.y) * 0.3; }

    // side walls
    if (Math.abs(ball.pos.x) > HW - BALL_R) {
      ball.pos.x = Math.sign(ball.pos.x) * (HW - BALL_R);
      ball.vel.x *= -0.45;
    }
    // end walls & goals
    for (const d of [1, -1]) {
      const gz = d * HL;
      if (d * ball.pos.z > HL - BALL_R) {
        const inMouth = Math.abs(ball.pos.x) < GOAL_HW && ball.pos.y < GOAL_H;
        if (inMouth) {
          if (d * ball.pos.z > HL + 0.25 && (game.state === 'play' || game.state === 'countdown')) {
            onGoal(d > 0 ? 0 : 1);
            return;
          }
          if (d * ball.pos.z > HL + 0.5) { ball.pos.z = d * (HL + 0.5); ball.vel.z *= -0.2; }
        } else {
          ball.pos.z = d * (HL - BALL_R);
          ball.vel.z *= -0.45;
        }
      }
    }

    // goalie blocks
    for (const t of [0, 1]) {
      const gk = goalieOf(t);
      const gz = -TEAM[t].dir * (HL - 0.4);
      const toward = Math.sign(ball.vel.z) === Math.sign(gz) && Math.abs(ball.vel.z) > 2;
      if (toward && Math.abs(ball.pos.z - gz) < 0.5 && Math.abs(ball.pos.x - gk.pos.x) < 0.55 && ball.pos.y < 0.95) {
        ball.vel.z *= -0.35;
        ball.vel.x += (ball.pos.x - gk.pos.x) * 5 + (Math.random() - 0.5) * 2;
        ball.vel.y = Math.abs(ball.vel.y) * 0.3 + 1.2;
        ball.noGrab = 0.25;
        ball.lastHolder = null;
        splash(ball.pos.x, ball.pos.z, 1.1);
        sfx.block();
      }
    }

    // catching / picking up
    if (game.state === 'play' || game.state === 'countdown') {
      let grabbed = null;
      const ballSpeed = ball.vel.length();
      for (const p of players) {
        if (p === ball.lastHolder && ball.noGrab > 0) continue;
        // hard shots are too hot to catch — only the intended receiver can take a fast pass
        if (ballSpeed > (p === ball.receiver ? 12 : 6.5)) {
          // ...but a defender right in the flight path can get a hand to it
          // (passes are picked off in a wider radius than rifled shots)
          const reach2 = ballSpeed > 14 ? 0.35 * 0.35 : 0.45 * 0.45;
          const chance = ballSpeed > 14 ? 6 : 9;
          const dx = p.pos.x - ball.pos.x, dz = p.pos.z - ball.pos.z;
          if (ball.pos.y < 1.3 && dx * dx + dz * dz < reach2 && Math.random() < dt * chance) {
            ball.vel.multiplyScalar(0.25);
            ball.vel.x += (Math.random() - 0.5) * 2;
            ball.vel.y = 1.2;
            ball.receiver = null;
            splash(ball.pos.x, ball.pos.z, 0.8);
            sfx.block();
            break;
          }
          continue;
        }
        const reach = p === ball.receiver ? 0.95 : p.isGoalie ? 1.0 : 0.62;
        const dx = p.pos.x - ball.pos.x, dz = p.pos.z - ball.pos.z;
        if (ball.pos.y < 1.35 && dx * dx + dz * dz < reach * reach) {
          if (!grabbed || p.pos.distanceToSquared(ball.pos) < grabbed.pos.distanceToSquared(ball.pos)) grabbed = p;
        }
      }
      if (grabbed) giveBall(grabbed);
    }
  }

  // spin the mesh for flavour
  ball.mesh.position.copy(ball.pos);
  ball.mesh.rotation.x += ball.vel.z * dt * 4;
  ball.mesh.rotation.z -= ball.vel.x * dt * 4;
}

function onGoal(scoringTeam) {
  game.score[scoringTeam]++;
  game.kickoffTeam = 1 - scoringTeam;
  updateScoreboard();
  game.state = 'goal';
  game.stateT = 0;
  setMsg(scoringTeam === 0 ? 'GOAL! 🎉' : 'CPU SCORES', true);
  sfx.goal();
  sfx.whistleLong();
  splash(ball.pos.x, ball.pos.z, 1.4);
  ball.vel.multiplyScalar(0.1);
}

// ============================================================
//  RENDER SYNC
// ============================================================
const clock3 = new THREE.Clock();
let camFocus = new THREE.Vector3(0, 0, -4);

function syncMeshes(t, dt, moveCam = true) {
  for (const p of players) {
    const g = p.mesh.group;
    const bob = Math.sin(t * 2.1 + p.bobPhase) * 0.045;
    g.position.set(p.pos.x, bob, p.pos.z);
    g.rotation.y = p.heading;
    const sp = Math.hypot(p.vel.x, p.vel.z);
    g.rotation.x = THREE.MathUtils.lerp(g.rotation.x, sp * 0.1, 0.1);

    const carrying = ball.holder === p;
    const swimming = sp > 0.6 && !carrying;
    const [R, L] = p.mesh.arms; // arms[0] sits at local -x, the ball-hand side
    if (swimming) {
      // freestyle: alternating over-the-top strokes with body roll
      const stroke = t * (3.6 + sp * 1.2) + p.bobPhase;
      L.shoulder.rotation.x = -stroke;
      R.shoulder.rotation.x = -stroke + Math.PI;
      L.elbow.rotation.x = R.elbow.rotation.x = 0.55;
      g.rotation.z = Math.sin(stroke) * 0.13;
    } else if (carrying) {
      // head-up: off hand sculls, ball hand rides forward on the ball
      const scull = Math.sin(t * 4.5 + p.bobPhase);
      L.shoulder.rotation.x = -0.5 + scull * 0.25;
      L.elbow.rotation.x = 0.9;
      const charging = p === game.controlled && input.shootCharge > 0.05;
      R.shoulder.rotation.x = THREE.MathUtils.lerp(R.shoulder.rotation.x, charging ? -2.5 : -0.7, 0.25);
      R.elbow.rotation.x = charging ? 0.25 : 0.7;
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, 0.1);
    } else {
      // treading water: gentle alternating sculls
      const scull = t * 2.2 + p.bobPhase;
      L.shoulder.rotation.x = -0.4 + Math.sin(scull) * 0.3;
      R.shoulder.rotation.x = -0.4 + Math.sin(scull + Math.PI) * 0.3;
      L.elbow.rotation.x = R.elbow.rotation.x = 0.8;
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, 0.1);
    }

    // foam wake stretches along the direction of travel
    p.mesh.foam.material.opacity = 0.12 + Math.min(sp * 0.09, 0.3) + Math.abs(bob) * 0.6;
    p.mesh.foam.scale.set(0.9 + Math.min(sp * 0.06, 0.25), 0.9 + Math.min(sp * 0.3, 1.1), 1);
    p.mesh.foam.rotation.z = Math.PI; // stretch trails behind (group already faces heading)

    const isSel = p === game.controlled;
    p.mesh.sel.visible = isSel;
    if (isSel) p.mesh.sel.material.opacity = 0.6 + Math.sin(t * 5) * 0.25;
  }

  // caustics drift; referee tracks play along the near deck
  causticLayers[0].offset.set(t * 0.015, t * 0.021);
  causticLayers[1].offset.set(-t * 0.012, t * -0.017);
  if (referee) {
    referee.position.z += (THREE.MathUtils.clamp(ball.pos.z * 0.85, -HL + 1, HL - 1) - referee.position.z) * Math.min(1, dt * 1.5);
    referee.position.y = 0.3 + Math.abs(Math.sin(t * 6)) * 0.02;
    referee.rotation.y = ball.pos.x * -0.04 + Math.PI / 2;
  }

  if (!moveCam) return;

  // camera: follow the action from behind your goal
  const focusTarget = tmpV;
  if (ball.holder && ball.holder.team === 0 && game.controlled) {
    focusTarget.copy(game.controlled.pos);
  } else if (game.controlled) {
    // frame both your swimmer and the ball
    focusTarget.copy(game.controlled.pos).lerp(ball.pos, 0.45);
  } else {
    focusTarget.copy(ball.pos);
  }
  focusTarget.x *= 0.75;
  camFocus.lerp(focusTarget, Math.min(1, dt * 3));
  const cz = THREE.MathUtils.clamp(camFocus.z, -HL + 2, HL - 4);
  camera.position.x += (camFocus.x * 0.8 - camera.position.x) * Math.min(1, dt * 3);
  camera.position.y += (9.2 - camera.position.y) * Math.min(1, dt * 3);
  camera.position.z += (cz - 12.5 - camera.position.z) * Math.min(1, dt * 3);
  camera.lookAt(camFocus.x, 0, Math.min(camFocus.z + 3.5, HL));
}

// ============================================================
//  MAIN LOOP
// ============================================================
let lastHudSecond = -1;

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock3.getDelta(), 0.05);
  const t = clock3.elapsedTime;
  waterUniforms.uTime.value = t;

  switch (game.state) {
    case 'menu':
      // idle attract camera drift
      camera.position.set(Math.sin(t * 0.1) * 6, 10, -16);
      camera.lookAt(0, 0, 0);
      syncMeshes(t, dt, false);
      break;

    case 'countdown':
      game.stateT += dt;
      if (game.stateT > 0.9) {
        clearMsg();
        sfx.whistle();
        game.state = 'play';
      }
      updatePlayers(dt);
      updateBall(dt);
      syncMeshes(t, dt);
      break;

    case 'play': {
      game.clock -= dt;
      game.shotClock -= dt;
      if (game.shotClock <= 0) shotClockTurnover();
      if (game.clock <= 0) {
        game.clock = 0;
        if (game.quarter < QUARTERS) {
          game.state = 'quarter';
          game.stateT = 0;
          setMsg(`END OF Q${game.quarter}`, true);
          sfx.whistleLong();
        } else {
          game.state = 'end';
          game.stateT = 0;
          const [a, b] = game.score;
          setMsg(a > b ? 'YOU WIN! 🏆' : a < b ? 'CPU WINS' : 'DRAW', true);
          sfx.whistleLong();
        }
      }
      const sec = Math.ceil(game.clock) * 100 + Math.ceil(game.shotClock);
      if (sec !== lastHudSecond) { lastHudSecond = sec; updateScoreboard(); }
      updatePlayers(dt);
      updateBall(dt);
      syncMeshes(t, dt);
      break;
    }

    case 'quarter':
      game.stateT += dt;
      syncMeshes(t, dt);
      if (game.stateT > 2.2) {
        clearMsg();
        game.quarter++;
        game.clock = QUARTER_LEN;
        updateScoreboard();
        startCountdown(); // each quarter opens with a sprint
      }
      break;

    case 'goal':
      game.stateT += dt;
      updateBall(dt);
      syncMeshes(t, dt);
      if (game.stateT > 2.4) {
        clearMsg();
        startRestart(game.kickoffTeam);
      }
      break;

    case 'end':
      game.stateT += dt;
      syncMeshes(t, dt);
      if (game.stateT > 2.5 && (input.passTap || input.shootRelease || stickTouchId !== null)) {
        input.passTap = false;
        input.shootRelease = false;
        clearMsg();
        startMatch();
      }
      break;
  }

  updateSplashes(dt);
  renderer.render(scene, camera);
});

// pause the clock when the tab is hidden
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) clock3.getDelta(); // swallow the gap
});

// place everyone for the menu backdrop
resetForSprint();
game.controlled = null;
ball.mesh.position.copy(ball.pos);

// debug handle for automated testing
window.__game = {
  game, ball, players, giveBall,
  get shots() { return shotCount; },
};

