import * as THREE from 'three';

function flatMat(color: number, roughness = 0.65, metalness = 0.08): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    flatShading: true,
  });
}

/**
 * Low-poly Catan Settlement (Tier 1: cozy miniature village cluster with
 * two cottages, rustic fence, and a little village tree).
 */
export function createSettlementMesh(colorNum: number): THREE.Group {
  const group = new THREE.Group();
  const wallMat = flatMat(0xf2eadc, 0.8);
  const roofMat = flatMat(colorNum, 0.55, 0.1);
  const darkRoofColor = new THREE.Color(colorNum).multiplyScalar(0.8).getHex();
  const darkRoofMat = flatMat(darkRoofColor, 0.62, 0.08);
  const woodMat = flatMat(0x7c5534, 0.9);
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b3,
    emissive: 0xffc857,
    emissiveIntensity: 0.5,
    roughness: 0.4,
  });

  // Rustic village cobblestone & grass plot
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.35, 0.055, 7),
    flatMat(0x88a85b, 0.9)
  );
  base.position.y = 0.028;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Main cottage
  const mainHouse = new THREE.Group();
  const walls1 = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.17, 0.18), wallMat);
  walls1.position.y = 0.085;
  walls1.castShadow = true;
  walls1.receiveShadow = true;
  mainHouse.add(walls1);

  const roof1 = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.25, 3), roofMat);
  roof1.rotation.z = Math.PI / 2;
  roof1.rotation.x = Math.PI / 6;
  roof1.position.y = 0.22;
  roof1.castShadow = true;
  mainHouse.add(roof1);

  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.11, 0.045), darkRoofMat);
  chimney.position.set(0.06, 0.27, 0.04);
  chimney.castShadow = true;
  mainHouse.add(chimney);

  const win1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.055, 0.19), windowMat);
  win1.position.set(0, 0.095, 0);
  mainHouse.add(win1);

  mainHouse.position.set(-0.07, 0.055, -0.05);
  mainHouse.rotation.y = 0.25;
  group.add(mainHouse);

  // Secondary smaller village hut
  const sideHut = new THREE.Group();
  const walls2 = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.13, 0.14), wallMat);
  walls2.position.y = 0.065;
  walls2.castShadow = true;
  sideHut.add(walls2);

  const roof2 = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.18, 3), darkRoofMat);
  roof2.rotation.z = Math.PI / 2;
  roof2.rotation.x = Math.PI / 6;
  roof2.position.y = 0.17;
  roof2.castShadow = true;
  sideHut.add(roof2);

  const win2 = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.045, 0.15), windowMat);
  win2.position.set(0, 0.07, 0);
  sideHut.add(win2);

  sideHut.position.set(0.12, 0.055, 0.08);
  sideHut.rotation.y = -0.55;
  group.add(sideHut);

  // Tiny village pine tree
  const treeTrunk = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.028, 0.09, 5), woodMat);
  treeTrunk.position.set(-0.15, 0.1, 0.13);
  group.add(treeTrunk);

  const treeCrown = new THREE.Mesh(
    new THREE.ConeGeometry(0.075, 0.17, 5),
    flatMat(0x3a7a42, 0.88)
  );
  treeCrown.position.set(-0.15, 0.19, 0.13);
  treeCrown.castShadow = true;
  group.add(treeCrown);

  // Small wooden village fence along one edge
  for (let i = 0; i < 3; i++) {
    const post = new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.065, 0.02), woodMat);
    post.position.set(0.06 + i * 0.065, 0.085, -0.15);
    group.add(post);
  }
  const rail = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.015, 0.015), woodMat);
  rail.position.set(0.125, 0.1, -0.15);
  group.add(rail);

  return group;
}

/**
 * Low-poly Catan City (Tier 2: grand walled medieval metropolis with stone
 * battlements, dense multi-story urban blocks, and tall twin citadel spires).
 */
export function createCityMesh(colorNum: number): THREE.Group {
  const group = new THREE.Group();
  const accentMat = flatMat(colorNum, 0.48, 0.14);
  const darkAccentColor = new THREE.Color(colorNum).multiplyScalar(0.75).getHex();
  const darkAccentMat = flatMat(darkAccentColor, 0.58, 0.12);
  const stoneMat = flatMat(0xd6cfc2, 0.85, 0.05);
  const darkStoneMat = flatMat(0xa8a095, 0.88, 0.06);
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b3,
    emissive: 0xffc857,
    emissiveIntensity: 0.65,
    roughness: 0.35,
  });

  // Elevated stone city foundation
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.4, 0.44, 0.08, 6),
    darkStoneMat
  );
  base.position.y = 0.04;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Perimeter city walls with corner turrets (hexagonal fortress ring)
  for (let i = 0; i < 6; i++) {
    const angle = (i * Math.PI) / 3;
    const tx = Math.sin(angle) * 0.34;
    const tz = Math.cos(angle) * 0.34;
    const turret = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.06, 0.22, 6), stoneMat);
    turret.position.set(tx, 0.15, tz);
    turret.castShadow = true;
    group.add(turret);

    // Wall segment connecting turret i to i+1
    const nextAngle = ((i + 1) * Math.PI) / 3;
    const nx = Math.sin(nextAngle) * 0.34;
    const nz = Math.cos(nextAngle) * 0.34;
    const wall = new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.16, 0.32), stoneMat);
    wall.position.set((tx + nx) / 2, 0.12, (tz + nz) / 2);
    wall.rotation.y = Math.atan2(nx - tx, nz - tz);
    wall.castShadow = true;
    group.add(wall);
  }

  // Dense inner urban district buildings (varying heights for a real city skyline)
  const blocks: Array<[number, number, number, number, number, boolean]> = [
    // [x, z, w, h, d, usePlayerColorBody]
    [0.14, 0.1, 0.18, 0.32, 0.16, true],
    [-0.15, 0.12, 0.17, 0.28, 0.16, false],
    [0.14, -0.12, 0.16, 0.38, 0.16, false],
    [-0.14, -0.14, 0.18, 0.26, 0.15, true],
  ];

  for (const [bx, bz, bw, bh, bd, useAccent] of blocks) {
    const bldg = new THREE.Mesh(
      new THREE.BoxGeometry(bw, bh, bd),
      useAccent ? accentMat : stoneMat
    );
    bldg.position.set(bx, 0.08 + bh / 2, bz);
    bldg.castShadow = true;
    bldg.receiveShadow = true;
    group.add(bldg);

    // Colored pitched or stepped roof cap
    const cap = new THREE.Mesh(
      new THREE.ConeGeometry(Math.max(bw, bd) * 0.72, 0.12, 4),
      useAccent ? darkAccentMat : accentMat
    );
    cap.rotation.y = Math.PI / 4;
    cap.position.set(bx, 0.08 + bh + 0.06, bz);
    cap.castShadow = true;
    group.add(cap);

    // Warm city window band
    const winBand = new THREE.Mesh(
      new THREE.BoxGeometry(bw + 0.012, 0.045, bd + 0.012),
      windowMat
    );
    winBand.position.set(bx, 0.08 + bh * 0.65, bz);
    group.add(winBand);
  }

  // Tall central Citadel / Cathedral Spire (grand city landmark)
  const mainTower = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.62, 0.2), accentMat);
  mainTower.position.set(-0.02, 0.39, -0.01);
  mainTower.castShadow = true;
  mainTower.receiveShadow = true;
  group.add(mainTower);

  const mainSpire = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.32, 4), darkAccentMat);
  mainSpire.rotation.y = Math.PI / 4;
  mainSpire.position.set(-0.02, 0.86, -0.01);
  mainSpire.castShadow = true;
  group.add(mainSpire);

  // Twin glowing window rows on the central tower
  for (const wy of [0.46, 0.58]) {
    const tWin = new THREE.Mesh(new THREE.BoxGeometry(0.215, 0.055, 0.08), windowMat);
    tWin.position.set(-0.02, wy, -0.01);
    group.add(tWin);

    const tWinCross = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.055, 0.215), windowMat);
    tWinCross.position.set(-0.02, wy, -0.01);
    group.add(tWinCross);
  }

  // Secondary companion spire for authentic metropolis silhouette
  const subTower = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.44, 0.12), stoneMat);
  subTower.position.set(0.11, 0.3, -0.09);
  subTower.castShadow = true;
  group.add(subTower);

  const subSpire = new THREE.Mesh(new THREE.ConeGeometry(0.1, 0.2, 4), accentMat);
  subSpire.rotation.y = Math.PI / 4;
  subSpire.position.set(0.11, 0.62, -0.09);
  subSpire.castShadow = true;
  group.add(subSpire);

  return group;
}

/**
 * Low-poly Catan Road bar aligned along the Z axis (rotated by edge.angle when placed).
 */
export function createRoadMesh(colorNum: number, edgeLength: number): THREE.Group {
  const group = new THREE.Group();
  const roadLen = edgeLength * 0.66;

  const roadMat = flatMat(colorNum, 0.55, 0.1);
  const trimMat = flatMat(0xe8dfd0, 0.85);

  const curb = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.05, roadLen + 0.06), trimMat);
  curb.position.y = 0.025;
  curb.receiveShadow = true;
  group.add(curb);

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.11, roadLen), roadMat);
  bar.position.y = 0.08;
  bar.castShadow = true;
  bar.receiveShadow = true;
  group.add(bar);

  return group;
}

/**
 * Interactive glowing build marker for a valid vertex (settlement or city upgrade).
 */
export function createVertexMarkerMesh(colorNum: number, isUpgrade: boolean): THREE.Group {
  const group = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorNum,
    emissive: colorNum,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.78,
    roughness: 0.35,
  });

  if (isUpgrade) {
    // Floating pulsing halo ring above the settlement
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.045, 8, 20), mat);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.52;
    group.add(ring);

    // Invisible larger hit cylinder so clicking the settlement is effortless
    const hitArea = new THREE.Mesh(
      new THREE.CylinderGeometry(0.36, 0.36, 0.75, 10),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitArea.position.y = 0.38;
    group.add(hitArea);
  } else {
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.09, 12), mat);
    disc.position.y = 0.06;
    group.add(disc);

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.23, 0.3, 16),
      new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.02;
    group.add(ring);
  }

  return group;
}

/**
 * Interactive glowing build marker for a valid road edge.
 */
export function createEdgeMarkerMesh(colorNum: number, edgeLength: number): THREE.Group {
  const group = new THREE.Group();
  const markerLen = edgeLength * 0.62;

  const mat = new THREE.MeshStandardMaterial({
    color: colorNum,
    emissive: colorNum,
    emissiveIntensity: 0.45,
    transparent: true,
    opacity: 0.75,
    roughness: 0.35,
  });

  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.07, markerLen), mat);
  bar.position.y = 0.05;
  group.add(bar);

  // Slightly wider invisible hit box for easier clicking
  const hitBox = new THREE.Mesh(
    new THREE.BoxGeometry(0.36, 0.22, markerLen + 0.1),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
  );
  hitBox.position.y = 0.1;
  group.add(hitBox);

  return group;
}
