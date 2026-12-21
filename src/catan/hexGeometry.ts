import * as THREE from 'three';
import { axialToWorld, HEX_RADIUS } from './boardGenerator';
import { getTokenPips, HarborData, HexTileData, RESOURCE_META } from './types';

const TILE_HEIGHT = 0.42;
const TILE_TOP_Y = TILE_HEIGHT / 2;

// Simple deterministic PRNG so each tile looks handcrafted and consistent
function createRng(seed: number) {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function flatMat(color: number, roughness = 0.85, metalness = 0.05): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

function createNumberTokenMesh(num: number): THREE.Group {
  const group = new THREE.Group();
  const isHot = num === 6 || num === 8;
  const pips = getTokenPips(num);

  // Canvas texture for crisp number & probability dots
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    // Warm parchment disc background
    ctx.fillStyle = '#f6ecd7';
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 4, 0, Math.PI * 2);
    ctx.fill();

    // Inner decorative border ring
    ctx.strokeStyle = isHot ? '#c83e37' : '#b79f77';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2 - 18, 0, Math.PI * 2);
    ctx.stroke();

    // Number text
    ctx.fillStyle = isHot ? '#c83e37' : '#2b241c';
    ctx.font = 'bold 110px system-ui, -apple-system, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(num), size / 2, size / 2 - 14);

    // Probability pips
    const dotRadius = 8;
    const dotSpacing = 24;
    const totalWidth = (pips - 1) * dotSpacing;
    const startX = size / 2 - totalWidth / 2;
    const dotY = size / 2 + 64;

    ctx.fillStyle = isHot ? '#c83e37' : '#574a3a';
    for (let i = 0; i < pips; i++) {
      ctx.beginPath();
      ctx.arc(startX + i * dotSpacing, dotY, dotRadius, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;

  const sideMat = new THREE.MeshStandardMaterial({
    color: 0xcab38b,
    roughness: 0.75,
    flatShading: true,
  });
  const topMat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.65,
  });

  const disc = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.44, 0.09, 24),
    [sideMat, topMat, sideMat]
  );
  disc.castShadow = true;
  disc.receiveShadow = true;
  // Rotate so top number faces cleanly toward default camera (+Z)
  disc.rotation.y = 0;
  group.add(disc);

  return group;
}

function addPineTree(parent: THREE.Group, x: number, z: number, scale: number, rng: () => number) {
  const tree = new THREE.Group();

  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05 * scale, 0.08 * scale, 0.28 * scale, 5),
    flatMat(0x5c3d28, 0.92)
  );
  trunk.position.y = 0.14 * scale;
  trunk.castShadow = true;
  tree.add(trunk);

  const greens = [0x265931, 0x2e6b38, 0x367d40];
  const tiers = 3;
  for (let i = 0; i < tiers; i++) {
    const r = (0.28 - i * 0.065) * scale;
    const h = (0.36 - i * 0.05) * scale;
    const cone = new THREE.Mesh(
      new THREE.ConeGeometry(r, h, 6),
      flatMat(greens[i % greens.length], 0.85)
    );
    cone.position.y = (0.32 + i * 0.19) * scale;
    cone.rotation.y = rng() * Math.PI;
    cone.castShadow = true;
    cone.receiveShadow = true;
    tree.add(cone);
  }

  tree.position.set(x, TILE_TOP_Y, z);
  parent.add(tree);
}

function decorateForest(group: THREE.Group, rng: () => number) {
  const spots: Array<[number, number, number]> = [
    [-0.78, -0.42, 1.15],
    [-0.25, -0.82, 0.95],
    [0.52, -0.68, 1.1],
    [0.82, -0.1, 1.0],
    [0.62, 0.62, 1.2],
    [-0.58, 0.56, 1.05],
    [-0.92, 0.14, 0.88],
    [0.05, 0.88, 0.92],
  ];

  for (const [bx, bz, s] of spots) {
    const ox = (rng() - 0.5) * 0.16;
    const oz = (rng() - 0.5) * 0.16;
    addPineTree(group, bx + ox, bz + oz, s * (0.88 + rng() * 0.25), rng);
  }
}

function decorateHills(group: THREE.Group, rng: () => number) {
  // Terraced open-pit clay quarry / brickworks (flat-topped boxy steps instead of pointed cones)
  const terraceColors = [0xb35432, 0xc4633c, 0x9c4527];
  const terraces: Array<[number, number, number, number, number, number]> = [
    // [x, z, width, height, depth, rotY]
    [-0.68, -0.42, 0.72, 0.22, 0.56, 0.25],
    [-0.74, -0.46, 0.48, 0.38, 0.36, 0.25],
    [0.64, -0.46, 0.68, 0.2, 0.52, -0.35],
    [0.7, -0.5, 0.42, 0.36, 0.32, -0.35],
    [-0.58, 0.58, 0.66, 0.22, 0.48, -0.2],
    [-0.62, 0.62, 0.4, 0.34, 0.28, -0.2],
  ];

  for (let i = 0; i < terraces.length; i++) {
    const [x, z, w, h, d, rot] = terraces[i];
    const block = new THREE.Mesh(
      new THREE.BoxGeometry(w, h, d),
      flatMat(terraceColors[i % terraceColors.length], 0.92)
    );
    block.position.set(x, TILE_TOP_Y + h / 2 - 0.02, z);
    block.rotation.y = rot;
    block.castShadow = true;
    block.receiveShadow = true;
    group.add(block);
  }

  // Small brick kiln / quarry furnace with chimney
  const kilnGroup = new THREE.Group();
  const kilnBody = new THREE.Mesh(
    new THREE.BoxGeometry(0.34, 0.24, 0.3),
    flatMat(0x8c3b24, 0.88)
  );
  kilnBody.position.y = 0.12;
  kilnBody.castShadow = true;
  kilnBody.receiveShadow = true;
  kilnGroup.add(kilnBody);

  const kilnChimney = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.28, 0.1),
    flatMat(0x6e2d1b, 0.9)
  );
  kilnChimney.position.set(0.08, 0.28, -0.04);
  kilnChimney.castShadow = true;
  kilnGroup.add(kilnChimney);

  const furnaceGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.12, 0.1, 0.03),
    new THREE.MeshStandardMaterial({
      color: 0xff9f43,
      emissive: 0xff6b2b,
      emissiveIntensity: 0.7,
      roughness: 0.4,
    })
  );
  furnaceGlow.position.set(-0.04, 0.08, 0.155);
  kilnGroup.add(furnaceGlow);

  kilnGroup.position.set(0.68, TILE_TOP_Y, 0.38);
  kilnGroup.rotation.y = -0.6 + (rng() - 0.5) * 0.2;
  group.add(kilnGroup);

  // Crisp stacked red clay bricks (2 neat stacks)
  const brickMat = flatMat(0x9e3620, 0.84);
  const stackPositions: Array<[number, number, number]> = [
    [-0.82, 0.06, 0.35],
    [0.2, 0.78, -0.25],
  ];
  for (const [sx, sz, sRot] of stackPositions) {
    const stack = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const brick = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.085, 0.095), brickMat);
      brick.position.set((i % 2) * 0.19 - 0.095, 0.045 + Math.floor(i / 2) * 0.088, 0);
      brick.castShadow = true;
      stack.add(brick);
    }
    stack.position.set(sx, TILE_TOP_Y, sz);
    stack.rotation.y = sRot;
    group.add(stack);
  }
}

function addSheep(parent: THREE.Group, x: number, z: number, angle: number) {
  const sheep = new THREE.Group();

  const body = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.12, 0),
    flatMat(0xf5f2e9, 0.92)
  );
  body.scale.set(1.25, 0.95, 0.95);
  body.position.y = 0.13;
  body.castShadow = true;
  sheep.add(body);

  const head = new THREE.Mesh(
    new THREE.DodecahedronGeometry(0.065, 0),
    flatMat(0x3a3532, 0.9)
  );
  head.position.set(0.14, 0.16, 0);
  head.castShadow = true;
  sheep.add(head);

  sheep.position.set(x, TILE_TOP_Y, z);
  sheep.rotation.y = angle;
  parent.add(sheep);
}

function decoratePasture(group: THREE.Group, rng: () => number) {
  // Cute low-poly sheep grazing on clean open meadow
  addSheep(group, -0.62, 0.44, rng() * Math.PI * 2);
  addSheep(group, 0.68, -0.45, rng() * Math.PI * 2);
  addSheep(group, -0.15, -0.82, rng() * Math.PI * 2);
  addSheep(group, 0.42, 0.72, rng() * Math.PI * 2);

  // Small wooden fence
  const fenceMat = flatMat(0x7d5838, 0.9);
  for (let i = 0; i < 3; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.04), fenceMat);
    post.position.set(-0.85 + i * 0.18, TILE_TOP_Y + 0.09, -0.05);
    post.castShadow = true;
    group.add(post);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.03), fenceMat);
  rail.position.set(-0.67, TILE_TOP_Y + 0.13, -0.05);
  group.add(rail);
}

function decorateFields(group: THREE.Group, rng: () => number) {
  // Golden-yellow low crop rows with intentional harvested gaps for round hay bales
  const fieldGroup = new THREE.Group();
  const rowColors = [0xf2c94c, 0xe8bc38, 0xf7d560];
  const baleMat = flatMat(0xd49b27, 0.9);
  const baleEndMat = flatMat(0xe7b944, 0.92);

  // Parallel low rectangular yellow crop rows across the hex (leaving center clear for number token)
  const rows: Array<[number, number, number]> = [
    // [xCenter, zPos, length]
    [-0.1, -0.92, 0.92],
    [-0.52, -0.7, 0.62],
    [0.52, -0.7, 0.56],
    [-0.78, -0.48, 0.46],
    [0.72, -0.48, 0.52],
    [-0.84, -0.24, 0.44],
    [0.82, -0.24, 0.46],
    [-0.82, 0.24, 0.48],
    [0.8, 0.24, 0.46],
    [-0.7, 0.48, 0.56],
    [0.68, 0.48, 0.52],
    [-0.46, 0.72, 0.64],
    [0.5, 0.72, 0.52],
    [0.04, 0.94, 0.84],
  ];

  for (let i = 0; i < rows.length; i++) {
    const [rx, rz, len] = rows[i];
    // Leave occasional open pockets so the harvested field looks organic
    if (i === 2 || i === 10) continue;
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(len, 0.055, 0.12),
      flatMat(rowColors[i % rowColors.length], 0.88)
    );
    strip.position.set(rx, TILE_TOP_Y + 0.028, rz);
    strip.castShadow = true;
    strip.receiveShadow = true;
    fieldGroup.add(strip);
  }

  // Round golden hay bales placed inside the open harvested gaps
  const baleSpots: Array<[number, number, number]> = [
    [0.54, -0.68, 0.3],
    [0.72, -0.62, -0.5],
    [0.64, 0.48, 0.8],
    [-0.86, 0.0, 0.2],
    [0.86, 0.02, -0.4],
  ];

  for (const [bx, bz, rot] of baleSpots) {
    const bale = new THREE.Mesh(
      new THREE.CylinderGeometry(0.085, 0.085, 0.14, 10),
      [baleMat, baleEndMat, baleEndMat]
    );
    bale.rotation.z = Math.PI / 2;
    bale.rotation.y = rot;
    bale.position.set(bx, TILE_TOP_Y + 0.085, bz);
    bale.castShadow = true;
    bale.receiveShadow = true;
    fieldGroup.add(bale);
  }

  fieldGroup.rotation.y = (rng() - 0.5) * 0.5;
  group.add(fieldGroup);
}

function addMountainPeak(
  parent: THREE.Group,
  x: number,
  z: number,
  radius: number,
  height: number,
  rng: () => number
) {
  const peakGroup = new THREE.Group();
  const rotY = rng() * Math.PI;

  const base = new THREE.Mesh(
    new THREE.ConeGeometry(radius, height, 6),
    flatMat(0x6c7582, 0.88, 0.1)
  );
  base.position.y = height / 2;
  base.rotation.y = rotY;
  base.castShadow = true;
  base.receiveShadow = true;
  peakGroup.add(base);

  // Snow cap
  const snowHeight = height * 0.36;
  const snowRadius = radius * 0.38;
  const snow = new THREE.Mesh(
    new THREE.ConeGeometry(snowRadius, snowHeight, 6),
    flatMat(0xf0f4f8, 0.75)
  );
  snow.position.y = height - snowHeight / 2 + 0.015;
  snow.rotation.y = rotY;
  snow.castShadow = true;
  peakGroup.add(snow);

  peakGroup.position.set(x, TILE_TOP_Y - 0.02, z);
  parent.add(peakGroup);
}

function addQuarryCrane(parent: THREE.Group, x: number, z: number, rotY: number) {
  const crane = new THREE.Group();
  const yellowMat = flatMat(0xe5a928, 0.55, 0.25);
  const steelMat = flatMat(0x4b525c, 0.5, 0.45);
  const rockMat = flatMat(0x7c8591, 0.88);

  // Concrete base pad
  const pad = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.06, 0.22), steelMat);
  pad.position.y = 0.03;
  crane.add(pad);

  // Vertical mast
  const mast = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.68, 0.07), yellowMat);
  mast.position.y = 0.37;
  mast.castShadow = true;
  crane.add(mast);

  // Operator cab
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 0.12), yellowMat);
  cab.position.set(0.04, 0.54, 0);
  cab.castShadow = true;
  crane.add(cab);

  // Horizontal jib boom + counterweight
  const jib = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.055, 0.055), yellowMat);
  jib.position.set(0.14, 0.68, 0);
  jib.castShadow = true;
  crane.add(jib);

  const counterWeight = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.1, 0.1), steelMat);
  counterWeight.position.set(-0.18, 0.66, 0);
  crane.add(counterWeight);

  // Hanging cable + lifted quarry boulder
  const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.3, 4), steelMat);
  cable.position.set(0.36, 0.51, 0);
  crane.add(cable);

  const liftedRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.085, 0), rockMat);
  liftedRock.position.set(0.36, 0.33, 0);
  liftedRock.castShadow = true;
  crane.add(liftedRock);

  crane.position.set(x, TILE_TOP_Y, z);
  crane.rotation.y = rotY;
  parent.add(crane);
}

function addOreHaulTruck(parent: THREE.Group, x: number, z: number, rotY: number) {
  const truck = new THREE.Group();
  const bodyMat = flatMat(0xd99626, 0.55, 0.2);
  const bedMat = flatMat(0x525a66, 0.65, 0.35);
  const wheelMat = flatMat(0x23262b, 0.9);
  const stoneMat = flatMat(0x8a939e, 0.85, 0.12);

  // Chassis + dump bed
  const bed = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.11, 0.28), bedMat);
  bed.position.set(0, 0.12, -0.05);
  bed.castShadow = true;
  truck.add(bed);

  // Front cab
  const cab = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.13, 0.14), bodyMat);
  cab.position.set(0, 0.13, 0.14);
  cab.castShadow = true;
  truck.add(cab);

  // 4 chunky quarry wheels
  const wheelOffsets: Array<[number, number]> = [
    [-0.1, 0.12],
    [0.1, 0.12],
    [-0.1, -0.1],
    [0.1, -0.1],
  ];
  for (const [wx, wz] of wheelOffsets) {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.045, 8), wheelMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.055, wz);
    truck.add(wheel);
  }

  // Pile of stones/ore rocks inside the truck bed
  const rockPositions: Array<[number, number, number, number]> = [
    [-0.04, 0.19, -0.02, 0.055],
    [0.045, 0.19, -0.06, 0.05],
    [0, 0.22, -0.09, 0.052],
    [-0.03, 0.185, -0.12, 0.045],
  ];
  for (const [rx, ry, rz, rr] of rockPositions) {
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(rr, 0), stoneMat);
    rock.position.set(rx, ry, rz);
    rock.castShadow = true;
    truck.add(rock);
  }

  truck.position.set(x, TILE_TOP_Y, z);
  truck.rotation.y = rotY;
  parent.add(truck);
}

function decorateMountains(group: THREE.Group, rng: () => number) {
  // Large mountains framing a central/open-pit stone quarry
  addMountainPeak(group, -0.66, -0.44, 0.58, 1.12, rng);
  addMountainPeak(group, 0.62, -0.46, 0.56, 1.02, rng);
  addMountainPeak(group, -0.58, 0.56, 0.5, 0.82, rng);

  // Quarry crane standing in the valley between mountains
  addQuarryCrane(group, 0.58, 0.36, -2.25);

  // Ore haul truck loaded with quarried stones
  addOreHaulTruck(group, 0.02, 0.78, 0.55);

  // Shimmering ore crystal cluster near the mountain base
  const oreMat = flatMat(0x4b5c74, 0.35, 0.55);
  for (let i = 0; i < 3; i++) {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.1, 0), oreMat);
    crystal.position.set(-0.08 + i * 0.11, TILE_TOP_Y + 0.08, -0.82);
    crystal.rotation.set(rng(), rng(), rng());
    crystal.castShadow = true;
    group.add(crystal);
  }
}

function addSandDuneRidge(
  parent: THREE.Group,
  x: number,
  z: number,
  length: number,
  width: number,
  height: number,
  rotY: number,
  color: number
) {
  // Sculpted asymmetric low-poly sand mountain ridge (triangular prism tapered at both ends)
  const geo = new THREE.ConeGeometry(1, height, 4);
  geo.rotateY(Math.PI / 4);
  const ridge = new THREE.Mesh(geo, flatMat(color, 0.94));
  ridge.scale.set(length * 0.5, 1, width * 0.5);
  ridge.position.set(x, TILE_TOP_Y + height / 2 - 0.03, z);
  ridge.rotation.y = rotY;
  ridge.castShadow = true;
  ridge.receiveShadow = true;
  parent.add(ridge);
}

function decorateDesert(group: THREE.Group, rng: () => number) {
  // Layered wind-swept sand mountains / dune ridges (沙山)
  addSandDuneRidge(group, -0.58, -0.48, 1.05, 0.62, 0.44, 0.45, 0xe2bf78);
  addSandDuneRidge(group, -0.32, -0.78, 0.72, 0.46, 0.3, 0.2, 0xd8b168);
  addSandDuneRidge(group, 0.62, 0.48, 1.0, 0.58, 0.4, -0.55, 0xe0ba70);
  addSandDuneRidge(group, 0.3, 0.78, 0.68, 0.42, 0.26, -0.35, 0xd4aa5f);

  // Desert sandstone rocks & stone-ore outcrops (石矿元素)
  const rockMat = flatMat(0x8d8274, 0.9);
  const darkRockMat = flatMat(0x6e6862, 0.88, 0.12);
  const oreCrystalMat = flatMat(0x52647a, 0.35, 0.55);

  const rockGroup = new THREE.Group();
  const mainBoulder = new THREE.Mesh(new THREE.DodecahedronGeometry(0.24, 0), rockMat);
  mainBoulder.scale.set(1.2, 0.85, 0.95);
  mainBoulder.position.set(0, 0.14, 0);
  mainBoulder.castShadow = true;
  mainBoulder.receiveShadow = true;
  rockGroup.add(mainBoulder);

  const sideRock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.15, 0), darkRockMat);
  sideRock.position.set(0.2, 0.09, 0.1);
  sideRock.castShadow = true;
  rockGroup.add(sideRock);

  // Small exposed mineral ore veins in the desert rock
  for (let i = 0; i < 2; i++) {
    const vein = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 0), oreCrystalMat);
    vein.position.set(-0.08 + i * 0.16, 0.24 - i * 0.05, 0.12);
    vein.rotation.set(rng(), rng(), rng());
    vein.castShadow = true;
    rockGroup.add(vein);
  }

  rockGroup.position.set(0.68, TILE_TOP_Y, -0.42);
  rockGroup.rotation.y = rng() * Math.PI;
  group.add(rockGroup);

  // Secondary smaller desert rock cluster
  const pebble = new THREE.Mesh(new THREE.DodecahedronGeometry(0.14, 0), rockMat);
  pebble.scale.set(1.2, 0.7, 1.0);
  pebble.position.set(-0.78, TILE_TOP_Y + 0.07, 0.22);
  pebble.castShadow = true;
  group.add(pebble);

  // Low-poly cacti
  const cactusMat = flatMat(0x4a7c45, 0.88);
  const cactusSpots: Array<[number, number]> = [
    [0.22, -0.78],
    [-0.64, 0.56],
  ];
  for (const [cx, cz] of cactusSpots) {
    const cactus = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.06, 0.34, 6), cactusMat);
    stem.position.y = 0.17;
    stem.castShadow = true;
    cactus.add(stem);

    const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.04, 0.16, 5), cactusMat);
    arm.position.set(0.08, 0.2, 0);
    arm.rotation.z = -0.6;
    arm.castShadow = true;
    cactus.add(arm);

    cactus.position.set(cx, TILE_TOP_Y, cz);
    cactus.rotation.y = rng() * Math.PI;
    group.add(cactus);
  }
}

/**
 * Builds the standalone low-poly 3D Catan Robber pawn so it can move dynamically across tiles.
 */
export function createRobberMesh(): THREE.Group {
  const robber = new THREE.Group();
  const robberMat = flatMat(0x2c2f36, 0.55, 0.2);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.12, 8), robberMat);
  base.position.y = 0.06;
  base.castShadow = true;
  base.receiveShadow = true;
  robber.add(base);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 0.42, 8), robberMat);
  body.position.y = 0.33;
  body.castShadow = true;
  body.receiveShadow = true;
  robber.add(body);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), robberMat);
  head.position.y = 0.64;
  head.castShadow = true;
  head.receiveShadow = true;
  robber.add(head);

  return robber;
}

/**
 * Builds a complete low-poly 3D Catan hex tile mesh group.
 */
export function createHexTileGroup(tile: HexTileData): {
  group: THREE.Group;
  tokenMesh: THREE.Group | null;
  highlightMesh: THREE.Mesh;
} {
  const group = new THREE.Group();
  const meta = RESOURCE_META[tile.resource];
  const rng = createRng(tile.seed);

  // Base hexagonal prism (slightly inset for clean tactile board seams)
  const hexRadius = HEX_RADIUS * 0.968;
  const sideMat = flatMat(meta.cliffColor, 0.9);
  const topMat = flatMat(meta.topColor, 0.88);

  const baseMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(hexRadius, hexRadius * 1.02, TILE_HEIGHT, 6),
    [sideMat, topMat, sideMat]
  );
  baseMesh.castShadow = true;
  baseMesh.receiveShadow = true;
  baseMesh.userData.tileId = tile.id;
  group.add(baseMesh);

  // Subtle sandy/earthy rim bevel
  const rimMesh = new THREE.Mesh(
    new THREE.CylinderGeometry(hexRadius * 1.01, hexRadius * 1.03, 0.06, 6),
    flatMat(0xd6be8c, 0.92)
  );
  rimMesh.position.y = -TILE_HEIGHT / 2 + 0.04;
  rimMesh.receiveShadow = true;
  group.add(rimMesh);

  // Terrain-specific low-poly props
  switch (tile.resource) {
    case 'wood':
      decorateForest(group, rng);
      break;
    case 'brick':
      decorateHills(group, rng);
      break;
    case 'sheep':
      decoratePasture(group, rng);
      break;
    case 'wheat':
      decorateFields(group, rng);
      break;
    case 'ore':
      decorateMountains(group, rng);
      break;
    case 'desert':
      decorateDesert(group, rng);
      break;
  }

  // Number token disc on non-desert tiles
  let tokenMesh: THREE.Group | null = null;
  if (tile.numberToken !== null) {
    tokenMesh = createNumberTokenMesh(tile.numberToken);
    tokenMesh.position.set(0, TILE_TOP_Y + 0.055, 0);
    group.add(tokenMesh);
  }

  // Hover / selection highlight ring
  const ringGeo = new THREE.RingGeometry(hexRadius * 0.9, hexRadius * 0.99, 6);
  ringGeo.rotateX(-Math.PI / 2);
  ringGeo.rotateY(Math.PI / 6);
  const highlightMat = new THREE.MeshBasicMaterial({
    color: 0xffd56b,
    transparent: true,
    opacity: 0,
    side: THREE.DoubleSide,
  });
  const highlightMesh = new THREE.Mesh(ringGeo, highlightMat);
  highlightMesh.position.y = TILE_TOP_Y + 0.02;
  group.add(highlightMesh);

  // Tag every child mesh for raycasting back to this tile
  group.traverse((obj) => {
    obj.userData.tileId = tile.id;
  });

  const { x, z } = axialToWorld(tile.q, tile.r);
  group.position.set(x, 0, z);

  return { group, tokenMesh, highlightMesh };
}

/**
 * Builds a miniature wooden dock & sailboat marker for coastal harbors.
 */
export function createHarborGroup(harbor: HarborData): THREE.Group {
  const group = new THREE.Group();
  const { x, z } = axialToWorld(harbor.q, harbor.r);

  // Place harbor halfway between ocean hex center and island shoreline
  const dockDist = 0.72;
  group.position.set(x * dockDist, 0, z * dockDist);

  // Angle pointing toward board center (0, 0)
  const angleToCenter = Math.atan2(-x, -z);
  group.rotation.y = angleToCenter;

  // Wooden pier planks
  const woodMat = flatMat(0x7c5433, 0.9);
  const pier = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.08, 0.75), woodMat);
  pier.position.set(0, 0.08, 0.35);
  pier.castShadow = true;
  pier.receiveShadow = true;
  group.add(pier);

  // Tiny low-poly boat hull
  const hullColor = harbor.resource ? RESOURCE_META[harbor.resource].topColor : 0x8b5a2b;
  const hull = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.42, 4),
    flatMat(hullColor, 0.8)
  );
  hull.rotation.x = Math.PI;
  hull.scale.set(0.85, 0.55, 1.3);
  hull.position.set(0, 0.06, -0.18);
  hull.castShadow = true;
  group.add(hull);

  // Sail
  const sail = new THREE.Mesh(
    new THREE.ConeGeometry(0.22, 0.45, 3),
    flatMat(0xfaf4e8, 0.75)
  );
  sail.scale.set(0.25, 1, 1);
  sail.position.set(0, 0.34, -0.18);
  sail.castShadow = true;
  group.add(sail);

  return group;
}

/**
 * Creates a compact, smooth stylized ocean disc with a radial lagoon-to-deep-sea
 * gradient texture (minimal triangles, zero per-frame CPU vertex animation).
 */
export function createLowPolyOcean(): THREE.Mesh {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');

  if (ctx) {
    const cx = size / 2;
    const grad = ctx.createRadialGradient(cx, cx, size * 0.18, cx, cx, size * 0.5);
    grad.addColorStop(0, '#2c8fb5');
    grad.addColorStop(0.55, '#1d6b94');
    grad.addColorStop(0.82, '#134263');
    grad.addColorStop(1, '#0f2538');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;

  const geo = new THREE.CircleGeometry(14.5, 36);
  geo.rotateX(-Math.PI / 2);

  const mat = new THREE.MeshStandardMaterial({
    map: texture,
    roughness: 0.45,
    metalness: 0.08,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.17;
  mesh.receiveShadow = true;

  return mesh;
}

const COAST_DIRECTIONS: ReadonlyArray<[number, number]> = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
];

/**
 * Builds a ring of golden low-poly sandy beaches, shallow turquoise surf,
 * beach rocks, and occasional palm trees along the exact outer coastline of the 19-hex island.
 */
export function createCoastalBeachesGroup(tiles: HexTileData[]): THREE.Group {
  const beachRoot = new THREE.Group();
  const tileSet = new Set(tiles.map((t) => `${t.q},${t.r}`));
  const apothem = (HEX_RADIUS * Math.sqrt(3)) / 2;

  const sandMat = flatMat(0xedd191, 0.94);
  const wetSandMat = flatMat(0xdcb974, 0.88);
  const surfMat = new THREE.MeshStandardMaterial({
    color: 0x57c5cf,
    roughness: 0.35,
    metalness: 0.08,
    transparent: true,
    opacity: 0.72,
    flatShading: true,
  });
  const rockMat = flatMat(0x9a9286, 0.9);
  const trunkMat = flatMat(0x825b37, 0.9);
  const palmLeafMat = flatMat(0x3f8c47, 0.85);

  let coastIndex = 0;

  for (const tile of tiles) {
    const { x: cx, z: cz } = axialToWorld(tile.q, tile.r);

    for (const [dq, dr] of COAST_DIRECTIONS) {
      if (tileSet.has(`${tile.q + dq},${tile.r + dr}`)) continue;

      const { x: dx, z: dz } = axialToWorld(dq, dr);
      const len = Math.hypot(dx, dz);
      const nx = dx / len;
      const nz = dz / len;
      const yaw = Math.atan2(nx, nz);

      const segment = new THREE.Group();
      segment.position.set(cx + nx * apothem, 0, cz + nz * apothem);
      segment.rotation.y = yaw;

      // Upper golden sandy beach apron sloping gently toward the ocean
      const upperSand = new THREE.Mesh(
        new THREE.BoxGeometry(HEX_RADIUS * 1.16, 0.14, 0.62),
        sandMat
      );
      upperSand.position.set(0, -0.04, 0.24);
      upperSand.rotation.x = 0.24;
      upperSand.receiveShadow = true;
      segment.add(upperSand);

      // Lower wet shoreline sand dipping into water
      const lowerSand = new THREE.Mesh(
        new THREE.BoxGeometry(HEX_RADIUS * 1.32, 0.08, 0.56),
        wetSandMat
      );
      lowerSand.position.set(0, -0.13, 0.62);
      lowerSand.rotation.x = 0.14;
      lowerSand.receiveShadow = true;
      segment.add(lowerSand);

      // Shallow turquoise coastal water shelf
      const surf = new THREE.Mesh(
        new THREE.BoxGeometry(HEX_RADIUS * 1.48, 0.04, 0.52),
        surfMat
      );
      surf.position.set(0, -0.155, 0.94);
      segment.add(surf);

      // Decorative beach rocks on every 3rd coastal segment
      if (coastIndex % 3 === 0) {
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(0.11, 0), rockMat);
        rock.scale.set(1.3, 0.65, 1.0);
        rock.position.set(0.38, -0.02, 0.3);
        rock.castShadow = true;
        segment.add(rock);
      }

      // Occasional miniature coastal palm tree on sunny coves
      if (coastIndex % 5 === 1) {
        const palm = new THREE.Group();
        const trunk = new THREE.Mesh(
          new THREE.CylinderGeometry(0.026, 0.042, 0.42, 5),
          trunkMat
        );
        trunk.position.y = 0.21;
        trunk.rotation.z = 0.18;
        trunk.castShadow = true;
        palm.add(trunk);

        for (let f = 0; f < 5; f++) {
          const leaf = new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.28, 4), palmLeafMat);
          const a = (f / 5) * Math.PI * 2;
          leaf.position.set(-0.04 + Math.cos(a) * 0.11, 0.41, Math.sin(a) * 0.11);
          leaf.rotation.z = -Math.PI / 2.6;
          leaf.rotation.y = a;
          leaf.castShadow = true;
          palm.add(leaf);
        }

        palm.position.set(-0.36, -0.02, 0.25);
        segment.add(palm);
      }

      beachRoot.add(segment);
      coastIndex++;
    }
  }

  return beachRoot;
}
