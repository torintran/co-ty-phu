// Player token models: collectible-style pedestal + realistic procedural pieces (PBR), and the GLB table.
import * as THREE from 'three';
import { bakeStatic } from './bake.js';
import { makeCanvas } from './canvas.js';

/**
 * Optional licensed GLB models per token kind (see public/models/CREDITS.md).
 * fit: 'height' scales by height, 'max' by the longest side (vehicles).
 * idle / move: animation clip names played while standing / moving.
 * yaw: extra rotation so the model faces +Z like the procedural pieces.
 */
export const TOKEN_GLB = {
  1: { url: '/models/tokens/sports_car.glb', fit: 'max', size: 0.86, yaw: 0 },
  6: { url: '/models/tokens/robot.glb', fit: 'height', size: 0.86, yaw: 0, idle: 'Idle', move: 'Walking' },
  7: { url: '/models/tokens/pup.glb', fit: 'max', size: 0.78, yaw: 0, idle: 'Survey', move: 'Walk' },
};

/** Height of the pedestal top; the piece stands on it. */
export const PEDESTAL_TOP = 0.075;

// ---------- materials ----------
const paint = (color, extra = {}) => new THREE.MeshPhysicalMaterial({
  color, metalness: 0.45, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.08, ...extra,
});
const chrome = () => new THREE.MeshStandardMaterial({ color: 0xe9ecf2, metalness: 1, roughness: 0.14 });
const gold = () => new THREE.MeshStandardMaterial({ color: 0xd8ac4c, metalness: 1, roughness: 0.24 });
const rubber = () => new THREE.MeshStandardMaterial({ color: 0x17181a, metalness: 0, roughness: 0.86 });
const glass = () => new THREE.MeshPhysicalMaterial({
  color: 0x1a2733, metalness: 0.2, roughness: 0.06, clearcoat: 1, clearcoatRoughness: 0.03,
});
const ivory = () => paint(0xf4f3ef, { metalness: 0.1, roughness: 0.32 });
const glow = (color, intensity = 1.6) => new THREE.MeshStandardMaterial({
  color, emissive: color, emissiveIntensity: intensity, roughness: 0.3,
});

/** Straw texture for the conical hat: woven rings (v) and fine ribs (u). */
function strawTexture() {
  const [c, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = '#e3c487';
  ctx.fillRect(0, 0, 256, 256);
  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = 'rgba(120,84,30,0.38)';
    ctx.fillRect(0, y, 256, 2);
    ctx.fillStyle = 'rgba(255,240,200,0.35)';
    ctx.fillRect(0, y + 3, 256, 2);
  }
  for (let x = 0; x < 256; x += 4) {
    ctx.fillStyle = `rgba(140,100,40,${0.08 + ((x * 37) % 11) / 90})`;
    ctx.fillRect(x, 0, 1, 256);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 1);
  t.anisotropy = 4;
  return t;
}

// ---------- geometry helpers ----------
const _up = new THREE.Vector3(0, 1, 0);

/** Cylinder between two points. */
function tube(a, b, r, mat, seg = 12) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const len = va.distanceTo(vb);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_up, vb.clone().sub(va).normalize());
  return m;
}

/** Side profile (x = forward/Z, y = up) extruded across X, centred. */
function sideExtrude(points, width, bevel = 0.02, curveSegments = 18) {
  const shape = new THREE.Shape();
  points.forEach((p, i) => {
    if (i === 0) shape.moveTo(p[0], p[1]);
    else if (p.length === 4) shape.quadraticCurveTo(p[2], p[3], p[0], p[1]);
    else shape.lineTo(p[0], p[1]);
  });
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: width - bevel * 2, bevelEnabled: bevel > 0,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments,
  });
  g.translate(0, 0, -(width - bevel * 2) / 2);
  g.rotateY(-Math.PI / 2); // shape x → +Z, extrusion → X
  return g;
}

/** Top-view outline (x, z) extruded upward from y0 by height h. */
function topExtrude(points, h, y0 = 0, bevel = 0.015) {
  const shape = new THREE.Shape();
  points.forEach((p, i) => {
    if (i === 0) shape.moveTo(p[0], -p[1]);
    else if (p.length === 4) shape.quadraticCurveTo(p[2], -p[3], p[0], -p[1]);
    else shape.lineTo(p[0], -p[1]);
  });
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.001, h - bevel * 2), bevelEnabled: bevel > 0,
    bevelSize: bevel, bevelThickness: bevel, bevelSegments: 3, curveSegments: 20,
  });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0 + bevel, 0);
  return g;
}

function wheel(radius, width, rimMat) {
  const w = new THREE.Group();
  const tyre = new THREE.Mesh(new THREE.TorusGeometry(radius - width * 0.45, width * 0.5, 12, 32), rubber());
  tyre.rotation.y = Math.PI / 2;
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.62, radius * 0.62, width * 0.9, 24), rimMat);
  hub.rotation.z = Math.PI / 2;
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.18, radius * 0.18, width * 1.05, 12), rubber());
  cap.rotation.z = Math.PI / 2;
  w.add(tyre, hub, cap);
  return w;
}

// ---------- pedestal ----------
/** Lacquered collector's base with a player-coloured enamel top and a soft glowing ring. */
export function buildPedestal(color) {
  const g = new THREE.Group();
  const profile = [
    new THREE.Vector2(0, 0), new THREE.Vector2(0.37, 0), new THREE.Vector2(0.385, 0.012),
    new THREE.Vector2(0.385, 0.03), new THREE.Vector2(0.36, 0.055), new THREE.Vector2(0.345, 0.07),
    new THREE.Vector2(0, 0.07),
  ];
  const base = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 48),
    new THREE.MeshPhysicalMaterial({ color: 0x15171c, metalness: 0.3, roughness: 0.38, clearcoat: 1, clearcoatRoughness: 0.12 }),
  );
  base.castShadow = true;
  base.receiveShadow = true;
  const enamel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.3, 0.3, 0.012, 48),
    paint(color, { metalness: 0.25, roughness: 0.22 }),
  );
  enamel.position.y = 0.068;
  enamel.receiveShadow = true;
  const trim = new THREE.Mesh(new THREE.TorusGeometry(0.33, 0.009, 8, 64), gold());
  trim.rotation.x = Math.PI / 2;
  trim.position.y = 0.071;
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.39, 0.016, 8, 64),
    new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, roughness: 0.4 }),
  );
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.02;
  g.add(base, enamel, trim, ring);
  return g;
}

// ---------- pieces (all face +Z, stand on y = 0) ----------
function scooter(color) {
  const g = new THREE.Group();
  const body = paint(color);
  const ch = chrome();
  g.add(new THREE.Mesh(sideExtrude([
    [-0.34, 0.17], [0.16, 0.17], [0.29, 0.5], [0.23, 0.55], [0.13, 0.26], [0.01, 0.26],
    [-0.03, 0.4], [-0.29, 0.43], [-0.39, 0.3, -0.38, 0.42], [-0.34, 0.17, -0.4, 0.2],
  ], 0.2, 0.03), body));
  const fw = wheel(0.15, 0.07, ch); fw.position.set(0, 0.15, 0.3); g.add(fw);
  const rw = wheel(0.15, 0.07, ch); rw.position.set(0, 0.15, -0.27); g.add(rw);
  // front fender
  const fender = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.03, 8, 20, Math.PI * 0.8), body);
  fender.rotation.y = Math.PI / 2; fender.rotation.x = Math.PI * 0.1; fender.position.set(0, 0.15, 0.3);
  g.add(fender);
  // seat
  const seat = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.22, 6, 12), new THREE.MeshPhysicalMaterial({ color: 0x2a1d15, roughness: 0.5, clearcoat: 0.5 }));
  seat.rotation.x = Math.PI / 2; seat.scale.set(1.35, 1, 1); seat.position.set(0, 0.46, -0.17);
  g.add(seat);
  // fork, column, handlebar
  g.add(tube([0, 0.15, 0.3], [0, 0.55, 0.25], 0.018, ch));
  g.add(tube([-0.19, 0.64, 0.25], [0.19, 0.64, 0.25], 0.016, ch));
  g.add(tube([0, 0.55, 0.25], [0, 0.64, 0.25], 0.03, body));
  for (const x of [-0.2, 0.2]) {
    g.add(tube([x * 0.82, 0.64, 0.25], [x * 1.08, 0.64, 0.25], 0.024, rubber()));
    g.add(tube([x * 0.55, 0.64, 0.25], [x * 0.75, 0.78, 0.22], 0.008, ch));
    const mirror = new THREE.Mesh(new THREE.SphereGeometry(0.03, 12, 8), ch);
    mirror.scale.set(1, 0.7, 0.4); mirror.position.set(x * 0.75, 0.79, 0.22); g.add(mirror);
  }
  const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.05, 0.04, 20), ch);
  lamp.rotation.x = Math.PI / 2; lamp.position.set(0, 0.6, 0.3); g.add(lamp);
  const lens = new THREE.Mesh(new THREE.CircleGeometry(0.04, 20), glow(0xfff4d6, 1.2));
  lens.position.set(0, 0.6, 0.322); g.add(lens);
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.02), glow(0xff2a2a, 1.4));
  tail.position.set(0, 0.33, -0.395); g.add(tail);
  return g;
}

function sportsCar(color) {
  const g = new THREE.Group();
  const body = paint(color);
  g.add(new THREE.Mesh(sideExtrude([
    [-0.44, 0.08], [0.44, 0.08], [0.46, 0.15, 0.48, 0.1], [0.12, 0.24], [-0.02, 0.36, 0.06, 0.34],
    [-0.22, 0.35], [-0.42, 0.25, -0.36, 0.33], [-0.44, 0.08, -0.47, 0.18],
  ], 0.46, 0.04), body));
  const cabin = new THREE.Mesh(sideExtrude([
    [-0.2, 0.3], [0.1, 0.27], [-0.02, 0.36, 0.04, 0.35], [-0.18, 0.355], [-0.2, 0.3],
  ], 0.38, 0.02), glass());
  cabin.position.y = 0.012; g.add(cabin);
  const ch = chrome();
  for (const [x, z] of [[-0.21, 0.27], [0.21, 0.27], [-0.21, -0.27], [0.21, -0.27]]) {
    const w = wheel(0.1, 0.08, ch); w.position.set(x, 0.1, z); g.add(w);
  }
  for (const x of [-0.15, 0.15]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.025, 0.02), glow(0xfff4d6, 1.1));
    hl.position.set(x, 0.17, 0.445); g.add(hl);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.025, 0.02), glow(0xff2020, 1.3));
    tl.position.set(x, 0.2, -0.45); g.add(tl);
  }
  return g;
}

function conicalHat(color) {
  const g = new THREE.Group();
  const prof = [];
  for (let i = 0; i <= 16; i++) {
    const t = i / 16;
    prof.push(new THREE.Vector2(0.005 + 0.46 * t, 0.66 - 0.42 * t - 0.05 * Math.sin(t * Math.PI)));
  }
  const strawMat = new THREE.MeshStandardMaterial({ map: strawTexture(), roughness: 0.78, metalness: 0, side: THREE.DoubleSide });
  const cone = new THREE.Mesh(new THREE.LatheGeometry(prof, 64), strawMat);
  g.add(cone);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.465, 0.012, 8, 64), new THREE.MeshStandardMaterial({ color: 0xb08a4e, roughness: 0.7 }));
  rim.rotation.x = Math.PI / 2; rim.position.y = 0.24; g.add(rim);
  // ribbon in player colour hanging under the brim
  const ribbon = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.014, 8, 40, Math.PI), paint(color, { metalness: 0.1, roughness: 0.45 }));
  ribbon.rotation.z = Math.PI; ribbon.position.y = 0.3; ribbon.scale.set(1, 0.9, 1); g.add(ribbon);
  // small stand so the hat floats like a display piece
  g.add(tube([0, 0, 0], [0, 0.26, 0], 0.025, gold()));
  g.rotation.x = -0.12;
  return g;
}

function dragonBoat(color) {
  const g = new THREE.Group();
  const hullPts = [[0, -0.48], [0.12, -0.28, 0.14, -0.42], [0.13, 0.26], [0, 0.48, 0.13, 0.42], [-0.13, 0.26, -0.13, 0.42], [-0.12, -0.28], [0, -0.48, -0.14, -0.42]];
  g.add(new THREE.Mesh(topExtrude(hullPts, 0.14, 0.02, 0.02), paint(color)));
  const trimShape = topExtrude(hullPts, 0.012, 0.155, 0.004);
  trimShape.scale(1.04, 1, 1.02);
  g.add(new THREE.Mesh(trimShape, gold()));
  const deck = new THREE.Mesh(topExtrude([[0, -0.42], [0.1, -0.26], [0.1, 0.24], [0, 0.42], [-0.1, 0.24], [-0.1, -0.26]], 0.01, 0.14, 0), new THREE.MeshStandardMaterial({ color: 0x7a4a25, roughness: 0.6 }));
  g.add(deck);
  const gm = gold();
  // dragon neck + head at the bow
  const neck = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.15, 0.42), new THREE.Vector3(0, 0.3, 0.47), new THREE.Vector3(0, 0.42, 0.44), new THREE.Vector3(0, 0.46, 0.5),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(neck, 20, 0.035, 10), gm));
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.06, 16, 12), gm);
  head.scale.set(0.9, 0.8, 1.4); head.position.set(0, 0.47, 0.53); g.add(head);
  const jaw = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1, 10), gm);
  jaw.rotation.x = Math.PI / 2; jaw.position.set(0, 0.44, 0.61); g.add(jaw);
  for (const x of [-0.03, 0.03]) {
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.08, 6), gm);
    horn.position.set(x, 0.53, 0.5); horn.rotation.x = -0.6; g.add(horn);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.012, 8, 6), glow(0xff3030, 1.2));
    eye.position.set(x * 1.4, 0.49, 0.57); g.add(eye);
  }
  // curled tail at the stern
  const tail = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0.15, -0.44), new THREE.Vector3(0, 0.3, -0.5), new THREE.Vector3(0, 0.38, -0.44), new THREE.Vector3(0, 0.33, -0.4),
  ]);
  g.add(new THREE.Mesh(new THREE.TubeGeometry(tail, 16, 0.025, 8), gm));
  // rowers with oars and a drum
  const shirt = new THREE.MeshStandardMaterial({ color: 0xc0392b, roughness: 0.7 });
  for (let i = 0; i < 4; i++) {
    const z = 0.2 - i * 0.14;
    for (const side of [-1, 1]) {
      const r = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.04, 4, 8), shirt);
      r.position.set(side * 0.05, 0.2, z); g.add(r);
      const hat = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.03, 12), new THREE.MeshStandardMaterial({ color: 0xe0c07e, roughness: 0.8 }));
      hat.position.set(side * 0.05, 0.255, z); g.add(hat);
      g.add(tube([side * 0.07, 0.2, z], [side * 0.24, 0.05, z - 0.04], 0.007, new THREE.MeshStandardMaterial({ color: 0x8a5a2b, roughness: 0.6 })));
    }
  }
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 0.05, 16), paint(0xb3261e, { metalness: 0.1 }));
  drum.position.set(0, 0.18, 0.33); g.add(drum);
  g.position.y = 0.02;
  g.scale.setScalar(1.12);
  return g;
}

function bulletTrain(color) {
  const g = new THREE.Group();
  const white = ivory();
  const shell = sideExtrude([
    [-0.46, 0.08], [0.22, 0.08], [0.54, 0.12, 0.5, 0.08], [0.12, 0.36, 0.4, 0.31], [-0.46, 0.36], [-0.46, 0.08],
  ], 0.3, 0.035, 24);
  // taper the nose in plan view so it reads as a high-speed train from every angle
  const pos = shell.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z > 0.05) pos.setX(i, pos.getX(i) * (1 - 0.6 * Math.pow(Math.min(1, (z - 0.05) / 0.5), 1.6)));
  }
  shell.computeVertexNormals();
  g.add(new THREE.Mesh(shell, white));
  const livery = paint(color);
  for (const x of [-1, 1]) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.035, 0.58), livery);
    strip.position.set(x * 0.151, 0.16, -0.16); g.add(strip);
    const win = new THREE.Mesh(new THREE.BoxGeometry(0.004, 0.05, 0.5), glass());
    win.position.set(x * 0.151, 0.27, -0.19); g.add(win);
  }
  const cockpit = new THREE.Mesh(new THREE.SphereGeometry(0.11, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), glass());
  cockpit.scale.set(0.85, 0.42, 1.3); cockpit.position.set(0, 0.27, 0.24); cockpit.rotation.x = 0.32; g.add(cockpit);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), glow(0xfff4d6, 1));
  nose.position.set(0, 0.11, 0.52); g.add(nose);
  // bogies and a short track
  const dark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, metalness: 0.6, roughness: 0.45 });
  for (const z of [-0.32, 0.18]) {
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.05, 0.18), dark);
    b.position.set(0, 0.06, z); g.add(b);
  }
  const ch = chrome();
  for (const x of [-0.08, 0.08]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.02, 0.9), ch);
    rail.position.set(x, 0.02, -0.02); g.add(rail);
  }
  const sleeperMat = new THREE.MeshStandardMaterial({ color: 0x6b5a4a, roughness: 0.8 });
  for (let i = 0; i < 7; i++) {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.012, 0.04), sleeperMat);
    s.position.set(0, 0.006, -0.38 + i * 0.12); g.add(s);
  }
  return g;
}

function jetPlane(color) {
  const g = new THREE.Group();
  const plane = new THREE.Group();
  const white = ivory();
  const livery = paint(color);
  const prof = [[0, -0.46], [0.045, -0.44], [0.075, -0.32], [0.085, 0.12], [0.07, 0.3], [0.035, 0.42], [0, 0.46]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const fus = new THREE.LatheGeometry(prof, 32);
  fus.rotateX(Math.PI / 2);
  plane.add(new THREE.Mesh(fus, white));
  const wingShape = new THREE.Shape();
  wingShape.moveTo(-0.48, -0.17); wingShape.lineTo(-0.48, -0.11); wingShape.lineTo(0, 0.14);
  wingShape.lineTo(0.48, -0.11); wingShape.lineTo(0.48, -0.17); wingShape.lineTo(0, -0.05); wingShape.closePath();
  const wing = new THREE.ExtrudeGeometry(wingShape, { depth: 0.012, bevelEnabled: true, bevelSize: 0.006, bevelThickness: 0.006, bevelSegments: 2 });
  wing.rotateX(Math.PI / 2);
  const wingMesh = new THREE.Mesh(wing, white); wingMesh.position.set(0, 0.0, 0.0); plane.add(wingMesh);
  const tailWing = wing.clone(); tailWing.scale(0.42, 1, 0.5);
  const tw = new THREE.Mesh(tailWing, white); tw.position.set(0, 0.02, -0.36); plane.add(tw);
  const fin = new THREE.Mesh(sideExtrude([[-0.46, 0.03], [-0.28, 0.03], [-0.4, 0.24], [-0.47, 0.24], [-0.46, 0.03]], 0.02, 0.006), livery);
  plane.add(fin);
  for (const x of [-0.47, 0.47]) {
    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.02, 0.08), livery);
    tip.position.set(x, 0, -0.14); plane.add(tip);
  }
  const eng = new THREE.MeshStandardMaterial({ color: 0xc9ccd3, metalness: 0.8, roughness: 0.3 });
  for (const x of [-0.2, 0.2]) {
    const e = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.035, 0.16, 18), eng);
    e.rotation.x = Math.PI / 2; e.position.set(x, -0.05, 0.02); plane.add(e);
    const intake = new THREE.Mesh(new THREE.CircleGeometry(0.034, 18), rubber());
    intake.position.set(x, -0.05, 0.101); plane.add(intake);
  }
  const cock = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 10), glass());
  cock.scale.set(1, 0.6, 1.4); cock.position.set(0, 0.045, 0.34); plane.add(cock);
  const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.087, 0.087, 0.03, 32, 1, true), livery);
  stripe.rotation.x = Math.PI / 2; stripe.position.z = 0.18; plane.add(stripe);
  plane.position.y = 0.48;
  plane.rotation.x = -0.12;
  plane.rotation.z = 0.08;
  g.add(plane);
  g.add(tube([0, 0, 0], [0, 0.44, 0], 0.018, chrome()));
  return g;
}

function robot(color) {
  const g = new THREE.Group();
  const shell = paint(0xdfe3ea, { metalness: 0.6, roughness: 0.25 });
  const accent = paint(color);
  const joint = new THREE.MeshStandardMaterial({ color: 0x30343b, metalness: 0.8, roughness: 0.35 });
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.14, 8, 20), shell);
  torso.position.y = 0.42; torso.scale.set(1.1, 1, 0.8); g.add(torso);
  const chest = new THREE.Mesh(new THREE.CircleGeometry(0.05, 20), glow(0x38e1ff, 1.3));
  chest.position.set(0, 0.46, 0.125); g.add(chest);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 24, 16), shell);
  head.position.y = 0.74; head.scale.set(1.15, 0.9, 1); g.add(head);
  const visor = new THREE.Mesh(new THREE.SphereGeometry(0.1, 24, 12, -Math.PI * 0.35, Math.PI * 0.7, Math.PI * 0.35, Math.PI * 0.28), glass());
  visor.position.set(0, 0.74, 0.03); visor.scale.set(1.2, 1, 1.05); g.add(visor);
  for (const x of [-0.04, 0.04]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 8), glow(0x38e1ff, 2));
    eye.position.set(x, 0.75, 0.12); g.add(eye);
  }
  for (const x of [-0.21, 0.21]) {
    const sh = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), accent); sh.position.set(x, 0.53, 0); g.add(sh);
    g.add(tube([x, 0.52, 0], [x * 1.08, 0.32, 0.05], 0.032, shell));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.038, 12, 8), joint); hand.position.set(x * 1.08, 0.3, 0.05); g.add(hand);
    g.add(tube([x * 0.45, 0.27, 0], [x * 0.45, 0.04, 0], 0.04, joint));
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.04, 0.14), accent); foot.position.set(x * 0.45, 0.02, 0.02); g.add(foot);
  }
  g.add(tube([0, 0.84, 0], [0, 0.94, 0], 0.008, chrome()));
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.02, 10, 8), glow(color, 1.5)); tip.position.y = 0.95; g.add(tip);
  return g;
}

function pup(color) {
  const g = new THREE.Group();
  const fur = new THREE.MeshStandardMaterial({ color: 0xd98a3a, roughness: 0.75 });
  const cream = new THREE.MeshStandardMaterial({ color: 0xf6ead6, roughness: 0.8 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.13, 0.26, 8, 16), fur);
  body.rotation.x = Math.PI / 2; body.position.set(0, 0.3, 0); g.add(body);
  const belly = new THREE.Mesh(new THREE.SphereGeometry(0.12, 16, 12), cream);
  belly.scale.set(0.9, 0.7, 1.4); belly.position.set(0, 0.25, 0.04); g.add(belly);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.12, 20, 14), fur); head.position.set(0, 0.5, 0.24); g.add(head);
  const snout = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), cream); snout.scale.set(1, 0.8, 1.3); snout.position.set(0, 0.46, 0.34); g.add(snout);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 6), rubber()); nose.position.set(0, 0.48, 0.41); g.add(nose);
  for (const x of [-0.07, 0.07]) {
    const ear = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.1, 10), fur); ear.position.set(x, 0.62, 0.22); ear.rotation.z = -x; g.add(ear);
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.014, 8, 6), rubber()); eye.position.set(x * 0.7, 0.53, 0.34); g.add(eye);
    for (const z of [-0.14, 0.14]) g.add(tube([x * 1.1, 0.25, z], [x * 1.1, 0.0, z], 0.03, fur));
  }
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.015, 8, 24), paint(color)); collar.position.set(0, 0.42, 0.18); collar.rotation.x = 1.1; g.add(collar);
  const tail = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.025, 8, 16, Math.PI * 1.4), fur); tail.position.set(0, 0.45, -0.2); tail.rotation.y = Math.PI / 2; g.add(tail);
  return g;
}

const BUILDERS = [scooter, sportsCar, conicalHat, dragonBoat, bulletTrain, jetPlane, robot, pup];

/** Procedural piece for a token kind (0..7), facing +Z, standing on y = 0. */
export function buildTokenPiece(kind, color) {
  const g = (BUILDERS[kind] ?? pup)(color);
  g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  // The piece is static inside its holder: merge its 15-30 parts into one mesh per material.
  return bakeStatic(g);
}
