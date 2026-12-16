// Small 3D props that stand in the icon area of special tiles (GO, jail, chance, stations, utilities...).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { resolveTileIcon } from './tileArt.js';

const std = (color, roughness = 0.5, metalness = 0.1, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });
const lacquer = (color) => new THREE.MeshPhysicalMaterial({ color, roughness: 0.3, metalness: 0.2, clearcoat: 1, clearcoatRoughness: 0.1 });
const goldMat = () => std(0xd8ac4c, 0.25, 1);
const steel = () => std(0xc9ced6, 0.3, 0.9);
const glowMat = (color, i = 1.4) => std(color, 0.3, 0, { emissive: color, emissiveIntensity: i });

function mesh(geo, mat, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const _up = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, mat, seg = 8) {
  const va = new THREE.Vector3(...a);
  const vb = new THREE.Vector3(...b);
  const m = mesh(new THREE.CylinderGeometry(r, r, va.distanceTo(vb), seg), mat);
  m.position.copy(va).add(vb).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(_up, vb.clone().sub(va).normalize());
  return m;
}

function coinStack(g, x, z, n, mat) {
  for (let i = 0; i < n; i++) {
    const c = mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.028, 28), mat, x + Math.sin(i * 1.7) * 0.006, 0.016 + i * 0.03, z);
    g.add(c);
  }
}

// ---------- props ----------
function goProp() {
  const g = new THREE.Group();
  const gm = goldMat();
  coinStack(g, -0.17, 0.02, 5, gm);
  coinStack(g, 0.02, -0.06, 3, gm);
  // arrow showing the direction of travel (pieces move toward -X on the GO row)
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0); s.lineTo(-0.02, 0.13); s.lineTo(-0.02, 0.05); s.lineTo(0.2, 0.05);
  s.lineTo(0.2, -0.05); s.lineTo(-0.02, -0.05); s.lineTo(-0.02, -0.13); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
  geo.rotateX(-Math.PI / 2);
  g.add(mesh(geo, lacquer(0x2e9e57), 0.12, 0.01, 0.12));
  return g;
}

function jailProp() {
  const g = new THREE.Group();
  const base = mesh(new THREE.BoxGeometry(0.5, 0.05, 0.34), std(0x59606b, 0.8), 0, 0.025, 0);
  const roof = mesh(new THREE.BoxGeometry(0.54, 0.05, 0.38), std(0x3b414b, 0.6, 0.3), 0, 0.42, 0);
  g.add(base, roof);
  const bars = steel();
  for (let i = 0; i < 7; i++) {
    const x = -0.21 + i * 0.07;
    g.add(rod([x, 0.05, 0.15], [x, 0.4, 0.15], 0.011, bars));
    g.add(rod([x, 0.05, -0.15], [x, 0.4, -0.15], 0.011, bars));
  }
  for (const x of [-0.24, 0.24]) g.add(mesh(new THREE.BoxGeometry(0.03, 0.35, 0.32), std(0x59606b, 0.7), x, 0.225, 0));
  g.add(rod([-0.24, 0.23, 0.15], [0.24, 0.23, 0.15], 0.012, bars));
  return g;
}

function gotojailProp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.06, 32), std(0x22262e, 0.5, 0.4), 0, 0.03, 0));
  g.add(mesh(new THREE.BoxGeometry(0.34, 0.05, 0.12), std(0xd9dde3, 0.4, 0.5), 0, 0.085, 0));
  const red = mesh(new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowMat(0xff2a2a, 1.6), -0.1, 0.11, 0);
  const blue = mesh(new THREE.SphereGeometry(0.075, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), glowMat(0x2a6bff, 1.6), 0.1, 0.11, 0);
  g.add(red, blue);
  return g;
}

function parkingProp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.05, 28), std(0xe8d3a0, 0.9), 0, 0.025, 0));
  const trunk = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.08, 0.05, 0), new THREE.Vector3(-0.05, 0.2, 0), new THREE.Vector3(0.02, 0.36, 0), new THREE.Vector3(0.06, 0.44, 0),
  ]);
  g.add(mesh(new THREE.TubeGeometry(trunk, 12, 0.022, 8), std(0x8a6239, 0.85)));
  const leaf = std(0x2f9e4f, 0.6, 0, { side: THREE.DoubleSide });
  for (let i = 0; i < 6; i++) {
    const l = mesh(new THREE.ConeGeometry(0.045, 0.24, 6), leaf, 0.06, 0.44, 0);
    l.geometry.translate(0, 0.12, 0);
    l.rotation.set(1.25, (i / 6) * Math.PI * 2, 0, 'YXZ');
    l.scale.set(1, 1, 0.25);
    g.add(l);
  }
  // beach umbrella
  g.add(rod([0.15, 0.05, 0.08], [0.15, 0.3, 0.08], 0.008, std(0xeeeeee, 0.4)));
  g.add(mesh(new THREE.ConeGeometry(0.13, 0.06, 12), std(0xe2553f, 0.5, 0, { side: THREE.DoubleSide }), 0.15, 0.31, 0.08));
  return g;
}

function questionMark(mat) {
  const g = new THREE.Group();
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.07, 0.36, 0), new THREE.Vector3(-0.04, 0.42, 0), new THREE.Vector3(0.04, 0.42, 0),
    new THREE.Vector3(0.075, 0.35, 0), new THREE.Vector3(0.03, 0.28, 0), new THREE.Vector3(0, 0.24, 0), new THREE.Vector3(0, 0.18, 0),
  ]);
  g.add(mesh(new THREE.TubeGeometry(curve, 32, 0.028, 10), mat));
  g.add(mesh(new THREE.SphereGeometry(0.032, 14, 10), mat, 0, 0.1, 0));
  return g;
}

function chanceProp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.14, 0.17, 0.06, 28), std(0x22262e, 0.4, 0.5), 0, 0.03, 0));
  const q = questionMark(lacquer(0xf08a24));
  q.rotation.y = 0.3;
  g.add(q);
  return g;
}

function chestProp() {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.2, 0); s.lineTo(0.2, 0); s.lineTo(0, 0.34); s.closePath();
  const tri = new THREE.ExtrudeGeometry(s, { depth: 0.03, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.01, bevelSegments: 3 });
  const sign = mesh(tri, lacquer(0xf2c230), 0, 0.09, -0.015);
  g.add(sign);
  g.add(rod([0, 0, -0.04], [0, 0.2, -0.04], 0.015, steel()));
  g.add(mesh(new THREE.BoxGeometry(0.035, 0.12, 0.01), std(0x1b1b1b, 0.5), 0, 0.22, 0.03));
  g.add(mesh(new THREE.BoxGeometry(0.035, 0.035, 0.01), std(0x1b1b1b, 0.5), 0, 0.13, 0.03));
  return g;
}

function taxProp() {
  const g = new THREE.Group();
  const note = std(0x6fae6a, 0.7);
  for (let i = 0; i < 5; i++) {
    const b = mesh(new THREE.BoxGeometry(0.3, 0.018, 0.15), note, -0.06, 0.012 + i * 0.02, 0.02);
    b.rotation.y = (i % 2 ? 0.08 : -0.06);
    g.add(b);
  }
  g.add(mesh(new THREE.BoxGeometry(0.06, 0.1, 0.152), std(0xe9e2cf, 0.7), -0.06, 0.05, 0.02));
  coinStack(g, 0.17, -0.03, 4, goldMat());
  return g;
}

function lotteryProp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.CylinderGeometry(0.17, 0.19, 0.08, 28), lacquer(0xb3261e), 0, 0.04, 0));
  const dome = mesh(new THREE.SphereGeometry(0.16, 28, 18), new THREE.MeshPhysicalMaterial({
    color: 0xffffff, roughness: 0.05, metalness: 0, transparent: true, opacity: 0.28, clearcoat: 1,
  }), 0, 0.22, 0);
  dome.castShadow = false;
  g.add(dome);
  const cols = [0xf2c230, 0xe2553f, 0x2a7ee0, 0x2e9e57, 0xffffff, 0x9b59b6];
  cols.forEach((c, i) => {
    const a = i * 1.1;
    g.add(mesh(new THREE.SphereGeometry(0.04, 14, 10), lacquer(c), Math.cos(a) * 0.07, 0.12 + (i % 3) * 0.05, Math.sin(a) * 0.07));
  });
  return g;
}

function hospitalProp() {
  const g = new THREE.Group();
  g.add(mesh(new THREE.BoxGeometry(0.42, 0.24, 0.26), lacquer(0xf4f4f0), 0, 0.12, 0));
  g.add(mesh(new THREE.BoxGeometry(0.2, 0.1, 0.22), lacquer(0xf4f4f0), 0, 0.29, 0));
  const glass = std(0x335070, 0.1, 0.5);
  for (const x of [-0.14, 0.14]) g.add(mesh(new THREE.BoxGeometry(0.08, 0.08, 0.005), glass, x, 0.14, 0.131));
  const green = glowMat(0x2fbf71, 0.6);
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.03, 0.01), green, 0, 0.3, 0.115));
  g.add(mesh(new THREE.BoxGeometry(0.03, 0.1, 0.01), green, 0, 0.3, 0.115));
  return g;
}

function planeProp() {
  const g = new THREE.Group();
  const white = lacquer(0xf3f3ef);
  const body = mesh(new THREE.CapsuleGeometry(0.04, 0.32, 6, 14), white, 0, 0.24, 0);
  body.rotation.x = Math.PI / 2;
  g.add(body);
  g.add(mesh(new THREE.BoxGeometry(0.44, 0.012, 0.09), white, 0, 0.23, 0.01));
  g.add(mesh(new THREE.BoxGeometry(0.16, 0.01, 0.05), white, 0, 0.25, -0.17));
  g.add(mesh(new THREE.BoxGeometry(0.01, 0.09, 0.07), lacquer(0x2a7ee0), 0, 0.3, -0.18));
  g.add(rod([0, 0, 0], [0, 0.2, 0], 0.01, steel()));
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.02, 20), std(0x22262e, 0.5, 0.4), 0, 0.01, 0));
  g.rotation.y = -0.5;
  return g;
}

function shipProp() {
  const g = new THREE.Group();
  const hull = new THREE.Shape();
  hull.moveTo(-0.22, 0.02); hull.lineTo(0.18, 0.02); hull.lineTo(0.26, 0.11); hull.lineTo(-0.24, 0.11); hull.closePath();
  const geo = new THREE.ExtrudeGeometry(hull, { depth: 0.12, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
  geo.translate(0, 0, -0.06);
  geo.rotateY(-Math.PI / 2);
  g.add(mesh(geo, lacquer(0x1f3b63)));
  const cols = [0xe2553f, 0xf2c230, 0x2e9e57, 0x2a7ee0];
  for (let i = 0; i < 6; i++) {
    g.add(mesh(new THREE.BoxGeometry(0.1, 0.055, 0.07), std(cols[i % 4], 0.6), (i % 2 ? 0.03 : -0.03) * 1.4, 0.14 + Math.floor(i / 4) * 0.055, -0.1 + (i % 3) * 0.08));
  }
  g.add(mesh(new THREE.BoxGeometry(0.1, 0.1, 0.07), lacquer(0xf3f3ef), 0, 0.16, -0.17));
  return g;
}

function rocketProp() {
  const g = new THREE.Group();
  const prof = [[0, 0.06], [0.05, 0.07], [0.06, 0.12], [0.06, 0.34], [0.045, 0.42], [0, 0.48]].map(([r, y]) => new THREE.Vector2(r, y));
  g.add(mesh(new THREE.LatheGeometry(prof, 24), lacquer(0xf3f3ef)));
  for (let i = 0; i < 3; i++) {
    const fin = mesh(new THREE.BoxGeometry(0.01, 0.09, 0.07), lacquer(0xe2553f), 0, 0.1, 0);
    fin.geometry.translate(0, 0, 0.07);
    fin.rotation.y = (i / 3) * Math.PI * 2;
    g.add(fin);
  }
  g.add(mesh(new THREE.SphereGeometry(0.025, 12, 8), std(0x2a7ee0, 0.1, 0.4), 0, 0.3, 0.055));
  const flame = mesh(new THREE.ConeGeometry(0.04, 0.08, 12), glowMat(0xffa030, 1.5), 0, 0.04, 0);
  flame.rotation.x = Math.PI;
  g.add(flame);
  return g;
}

function trainProp() {
  const g = new THREE.Group();
  const body = mesh(new THREE.CapsuleGeometry(0.06, 0.34, 6, 14), lacquer(0xf3f3ef), 0, 0.1, 0);
  body.rotation.x = Math.PI / 2;
  body.scale.set(1, 1, 0.9);
  g.add(body);
  g.add(mesh(new THREE.BoxGeometry(0.122, 0.02, 0.34), lacquer(0x2a7ee0), 0, 0.09, -0.02));
  g.add(mesh(new THREE.BoxGeometry(0.124, 0.03, 0.26), std(0x1a2733, 0.1, 0.4), 0, 0.13, -0.05));
  for (const x of [-0.05, 0.05]) g.add(mesh(new THREE.BoxGeometry(0.012, 0.012, 0.56), steel(), x, 0.006, 0));
  g.rotation.y = Math.PI / 2;
  return g;
}

function boltProp() {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(0.02, 0.46); s.lineTo(-0.1, 0.2); s.lineTo(-0.01, 0.2); s.lineTo(-0.06, 0.02);
  s.lineTo(0.1, 0.27); s.lineTo(0.01, 0.27); s.lineTo(0.08, 0.46); s.closePath();
  const geo = new THREE.ExtrudeGeometry(s, { depth: 0.04, bevelEnabled: true, bevelSize: 0.01, bevelThickness: 0.01, bevelSegments: 2 });
  geo.translate(0, 0, -0.02);
  g.add(mesh(geo, glowMat(0xf8c630, 0.45)));
  g.add(mesh(new THREE.CylinderGeometry(0.12, 0.14, 0.04, 24), std(0x22262e, 0.5, 0.4), 0, 0.02, 0));
  return g;
}

function cloudProp() {
  const g = new THREE.Group();
  const white = lacquer(0xf2f6fb);
  for (const [x, y, r] of [[-0.12, 0.26, 0.09], [0, 0.3, 0.12], [0.13, 0.26, 0.085], [0.05, 0.22, 0.09], [-0.06, 0.21, 0.08]]) {
    g.add(mesh(new THREE.SphereGeometry(r, 18, 12), white, x, y, 0));
  }
  g.add(rod([0, 0, 0], [0, 0.18, 0], 0.012, steel()));
  g.add(mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.03, 20), std(0x22262e, 0.5, 0.4), 0, 0.015, 0));
  for (const [x, y] of [[-0.08, 0.32], [0.1, 0.33]]) g.add(mesh(new THREE.SphereGeometry(0.016, 8, 6), glowMat(0x38e1ff, 1.5), x, y, 0.1));
  return g;
}

/**
 * Builds the prop for a tile, or null for tiles without one (properties show buildings instead).
 * The prop faces the outer edge of the board (+Z in the tile's own frame) and stands on y = 0.
 */
export function buildTileProp(t, idx = -1, groups) {
  let g = null;
  switch (t?.type) {
    case 'go': g = goProp(); break;
    case 'jail': g = jailProp(); break;
    case 'gotojail': g = gotojailProp(); break;
    case 'parking': g = parkingProp(); break;
    case 'chance': g = chanceProp(); break;
    case 'chest': g = chestProp(); break;
    case 'tax': g = taxProp(); break;
    case 'lottery': g = lotteryProp(); break;
    case 'hospital': g = hospitalProp(); break;
    case 'railroad': {
      const icon = resolveTileIcon(t, idx, groups);
      g = icon === '✈️' ? planeProp() : icon === '🚢' ? shipProp() : icon === '🚀' ? rocketProp() : trainProp();
      break;
    }
    case 'utility': g = resolveTileIcon(t, idx, groups) === '☁️' ? cloudProp() : boltProp(); break;
    default: return null;
  }
  return bakeProp(g);
}

/** Key that is equal for materials that look the same, so their meshes can share one draw call. */
function materialKey(m) {
  const parts = [m.type, m.color?.getHex(), m.emissive?.getHex(), m.emissiveIntensity, m.roughness, m.metalness,
    m.transparent, m.opacity, m.side, m.clearcoat, m.transmission];
  return parts.join('|');
}

/**
 * Props are static, so their parts are merged into one mesh per material
 * (a prop has 10-30 parts; merged, the whole board adds about 40 draw calls instead of 125).
 */
function bakeProp(root) {
  root.updateMatrixWorld(true);
  const buckets = new Map();
  root.traverse((o) => {
    if (!o.isMesh) return;
    const key = materialKey(o.material);
    if (!buckets.has(key)) buckets.set(key, { material: o.material, geos: [] });
    let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal' && name !== 'uv') geo.deleteAttribute(name);
    }
    if (!geo.attributes.uv) {
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
    }
    geo.clearGroups();
    geo.applyMatrix4(o.matrixWorld);
    buckets.get(key).geos.push(geo);
  });
  const baked = new THREE.Group();
  for (const { material, geos } of buckets.values()) {
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) continue;
    const m = new THREE.Mesh(merged, material);
    m.castShadow = true;
    m.receiveShadow = true;
    baked.add(m);
  }
  const kept = new Set([...buckets.values()].map((b) => b.material));
  root.traverse((o) => {
    if (!o.isMesh) return;
    o.geometry.dispose();
    if (!kept.has(o.material)) o.material.dispose();
  });
  return baked;
}
