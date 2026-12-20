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
 * Low-poly Catan Settlement (small house with pitched roof, chimney, and warm windows).
 */
export function createSettlementMesh(colorNum: number): THREE.Group {
  const group = new THREE.Group();
  const mainMat = flatMat(colorNum, 0.55, 0.1);
  const roofColor = new THREE.Color(colorNum).multiplyScalar(0.82).getHex();
  const roofMat = flatMat(roofColor, 0.65, 0.08);
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b3,
    emissive: 0xffc857,
    emissiveIntensity: 0.45,
    roughness: 0.4,
  });

  // Base pedestal
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.24, 0.27, 0.06, 6),
    flatMat(0xebe3d5, 0.85)
  );
  base.position.y = 0.03;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // House walls
  const walls = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.24, 0.24), mainMat);
  walls.position.y = 0.18;
  walls.castShadow = true;
  walls.receiveShadow = true;
  group.add(walls);

  // Pitched roof (triangular prism via 3-sided cylinder rotated)
  const roof = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.34, 3), roofMat);
  roof.rotation.z = Math.PI / 2;
  roof.rotation.x = Math.PI / 6;
  roof.position.y = 0.36;
  roof.scale.set(1, 1, 1.05);
  roof.castShadow = true;
  roof.receiveShadow = true;
  group.add(roof);

  // Tiny chimney
  const chimney = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.14, 0.06), roofMat);
  chimney.position.set(0.08, 0.42, 0.06);
  chimney.castShadow = true;
  group.add(chimney);

  // Warm window glow on front & back
  const winFront = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.02), windowMat);
  winFront.position.set(0, 0.19, 0.125);
  group.add(winFront);

  const winBack = winFront.clone();
  winBack.position.z = -0.125;
  group.add(winBack);

  return group;
}

/**
 * Low-poly Catan City (fortified keep with main hall + tall watchtower spire).
 */
export function createCityMesh(colorNum: number): THREE.Group {
  const group = new THREE.Group();
  const mainMat = flatMat(colorNum, 0.5, 0.14);
  const roofColor = new THREE.Color(colorNum).multiplyScalar(0.78).getHex();
  const roofMat = flatMat(roofColor, 0.6, 0.12);
  const windowMat = new THREE.MeshStandardMaterial({
    color: 0xfff0b3,
    emissive: 0xffc857,
    emissiveIntensity: 0.55,
    roughness: 0.35,
  });

  // Stone courtyard base
  const base = new THREE.Mesh(
    new THREE.CylinderGeometry(0.32, 0.35, 0.07, 6),
    flatMat(0xd9d2c5, 0.85)
  );
  base.position.y = 0.035;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Lower hall
  const hall = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.26, 0.28), mainMat);
  hall.position.set(0.04, 0.2, 0);
  hall.castShadow = true;
  hall.receiveShadow = true;
  group.add(hall);

  // Hall roof
  const hallRoof = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.32, 3), roofMat);
  hallRoof.rotation.z = Math.PI / 2;
  hallRoof.rotation.x = Math.PI / 6;
  hallRoof.position.set(0.11, 0.38, 0);
  hallRoof.castShadow = true;
  group.add(hallRoof);

  // Watchtower
  const tower = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.54, 0.22), mainMat);
  tower.position.set(-0.11, 0.34, 0);
  tower.castShadow = true;
  tower.receiveShadow = true;
  group.add(tower);

  // Tower spire
  const spire = new THREE.Mesh(new THREE.ConeGeometry(0.19, 0.28, 4), roofMat);
  spire.rotation.y = Math.PI / 4;
  spire.position.set(-0.11, 0.75, 0);
  spire.castShadow = true;
  group.add(spire);

  // Glowing tower windows
  const win = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.1, 0.23), windowMat);
  win.position.set(-0.11, 0.45, 0);
  group.add(win);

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
