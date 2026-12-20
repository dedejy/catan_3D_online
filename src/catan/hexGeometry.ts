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
  // Soft rolling grass hills
  const hills: Array<[number, number, number]> = [
    [-0.62, -0.5, 0.48],
    [0.64, 0.42, 0.52],
  ];
  for (const [x, z, r] of hills) {
    const hill = new THREE.Mesh(
      new THREE.IcosahedronGeometry(r, 1),
      flatMat(0x7cb342, 0.9)
    );
    hill.scale.set(1, 0.32, 1);
    hill.position.set(x, TILE_TOP_Y + 0.02, z);
    hill.receiveShadow = true;
    group.add(hill);
  }

  // Cute low-poly sheep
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

function addWheatCluster(parent: THREE.Group, x: number, z: number, rng: () => number) {
  const cluster = new THREE.Group();
  const stalkColors = [0xefc042, 0xe2ad2f, 0xf5cd5b];

  // Low soil bed under the wheat patch
  const soil = new THREE.Mesh(
    new THREE.CylinderGeometry(0.28, 0.3, 0.03, 6),
    flatMat(0xa87e3a, 0.95)
  );
  soil.position.y = 0.015;
  soil.receiveShadow = true;
  cluster.add(soil);

  // Upright golden wheat sheaves / stalks
  for (let i = 0; i < 7; i++) {
    const angle = (i / 7) * Math.PI * 2 + rng() * 0.5;
    const dist = i === 0 ? 0 : 0.09 + rng() * 0.12;
    const h = 0.26 + rng() * 0.12;
    const stalk = new THREE.Mesh(
      new THREE.ConeGeometry(0.055, h, 5),
      flatMat(stalkColors[i % stalkColors.length], 0.85)
    );
    stalk.position.set(Math.cos(angle) * dist, h / 2 + 0.02, Math.sin(angle) * dist);
    stalk.rotation.z = (rng() - 0.5) * 0.25;
    stalk.rotation.x = (rng() - 0.5) * 0.25;
    stalk.castShadow = true;
    cluster.add(stalk);
  }

  cluster.position.set(x, TILE_TOP_Y, z);
  parent.add(cluster);
}

function addMiniWindmill(parent: THREE.Group, x: number, z: number, rotY: number) {
  const mill = new THREE.Group();

  const tower = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.18, 0.44, 6),
    flatMat(0xefe6d5, 0.85)
  );
  tower.position.y = 0.22;
  tower.castShadow = true;
  tower.receiveShadow = true;
  mill.add(tower);

  const roof = new THREE.Mesh(
    new THREE.ConeGeometry(0.15, 0.18, 6),
    flatMat(0xb54834, 0.8)
  );
  roof.position.y = 0.52;
  roof.castShadow = true;
  mill.add(roof);

  // Wooden windmill sails
  const sailGroup = new THREE.Group();
  const bladeMat = flatMat(0xd9c298, 0.8);
  const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.48, 0.015), bladeMat);
  const b2 = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.05, 0.015), bladeMat);
  sailGroup.add(b1, b2);
  sailGroup.position.set(0, 0.36, 0.14);
  sailGroup.rotation.z = 0.35;
  mill.add(sailGroup);

  mill.position.set(x, TILE_TOP_Y, z);
  mill.rotation.y = rotY;
  parent.add(mill);
}

function decorateFields(group: THREE.Group, rng: () => number) {
  // Golden wheat clusters arranged naturally around the center token
  const wheatSpots: Array<[number, number]> = [
    [-0.68, -0.4],
    [-0.22, -0.82],
    [0.54, -0.62],
    [0.74, 0.15],
    [0.44, 0.72],
    [-0.58, 0.56],
    [-0.86, 0.12],
  ];
  for (const [wx, wz] of wheatSpots) {
    addWheatCluster(group, wx + (rng() - 0.5) * 0.08, wz + (rng() - 0.5) * 0.08, rng);
  }

  // Iconic miniature farm windmill on one edge
  addMiniWindmill(group, 0.72, -0.36, -0.65);

  // Two tidy round hay bales
  const baleMat = flatMat(0xd69f2d, 0.9);
  const baleSpots: Array<[number, number]> = [
    [-0.08, 0.82],
    [0.14, 0.78],
  ];
  for (const [bx, bz] of baleSpots) {
    const bale = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.085, 0.15, 8), baleMat);
    bale.rotation.z = Math.PI / 2;
    bale.rotation.y = rng() * Math.PI;
    bale.position.set(bx, TILE_TOP_Y + 0.085, bz);
    bale.castShadow = true;
    group.add(bale);
  }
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

function decorateMountains(group: THREE.Group, rng: () => number) {
  addMountainPeak(group, -0.58, -0.42, 0.58, 1.05, rng);
  addMountainPeak(group, 0.56, -0.38, 0.52, 0.92, rng);
  addMountainPeak(group, 0.45, 0.55, 0.48, 0.78, rng);
  addMountainPeak(group, -0.62, 0.48, 0.44, 0.68, rng);

  // Shimmering ore crystal cluster
  const oreMat = flatMat(0x4b5c74, 0.35, 0.55);
  for (let i = 0; i < 3; i++) {
    const crystal = new THREE.Mesh(new THREE.OctahedronGeometry(0.11, 0), oreMat);
    crystal.position.set(-0.08 + i * 0.12, TILE_TOP_Y + 0.09, -0.82);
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

  // Classic Catan Robber pawn in the center of the desert
  const robber = new THREE.Group();
  const robberMat = flatMat(0x2c2f36, 0.55, 0.2);

  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.12, 8), robberMat);
  base.position.y = 0.06;
  base.castShadow = true;
  robber.add(base);

  const body = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.19, 0.42, 8), robberMat);
  body.position.y = 0.33;
  body.castShadow = true;
  robber.add(body);

  const head = new THREE.Mesh(new THREE.IcosahedronGeometry(0.15, 1), robberMat);
  head.position.y = 0.64;
  head.castShadow = true;
  robber.add(head);

  robber.position.set(0, TILE_TOP_Y, 0);
  group.add(robber);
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
 * Creates a low-poly animated ocean plane with gentle faceted ripples.
 */
export function createLowPolyOcean(): {
  mesh: THREE.Mesh;
  baseY: Float32Array;
} {
  const geo = new THREE.PlaneGeometry(76, 76, 44, 44);
  geo.rotateX(-Math.PI / 2);

  const pos = geo.attributes.position;
  const baseY = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    const jitter = (Math.sin(pos.getX(i) * 0.7) * Math.cos(pos.getZ(i) * 0.7)) * 0.1;
    baseY[i] = jitter;
    pos.setY(i, jitter);
  }
  geo.computeVertexNormals();

  const mat = new THREE.MeshStandardMaterial({
    color: 0x1e6f9f,
    roughness: 0.35,
    metalness: 0.12,
    flatShading: true,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -0.16;
  mesh.receiveShadow = true;

  return { mesh, baseY };
}
