import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getStandardHarbors } from '../catan/boardGenerator';
import {
  createHarborGroup,
  createHexTileGroup,
  createLowPolyOcean,
} from '../catan/hexGeometry';
import { HexTileData } from '../catan/types';

interface CatanBoard3DProps {
  tiles: HexTileData[];
  selectedTileId: string | null;
  showTokens: boolean;
  autoRotate: boolean;
  resetCameraTrigger: number;
  onSelectTile: (tile: HexTileData | null) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 12.5, 13.5);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);

interface TileRuntime {
  data: HexTileData;
  group: THREE.Group;
  tokenMesh: THREE.Group | null;
  highlightMesh: THREE.Mesh;
}

function disposeObject3D(root: THREE.Object3D) {
  root.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      obj.geometry.dispose();
      const materials = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of materials) {
        if (mat instanceof THREE.MeshStandardMaterial && mat.map) {
          mat.map.dispose();
        }
        mat.dispose();
      }
    }
  });
}

export function CatanBoard3D({
  tiles,
  selectedTileId,
  showTokens,
  autoRotate,
  resetCameraTrigger,
  onSelectTile,
}: CatanBoard3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const boardGroupRef = useRef<THREE.Group | null>(null);
  const tileMapRef = useRef<Map<string, TileRuntime>>(new Map());
  const selectedIdRef = useRef<string | null>(selectedTileId);
  const showTokensRef = useRef<boolean>(showTokens);
  const onSelectTileRef = useRef(onSelectTile);

  selectedIdRef.current = selectedTileId;
  showTokensRef.current = showTokens;
  onSelectTileRef.current = onSelectTile;

  // Toggle token visibility without rebuilding geometry
  useEffect(() => {
    for (const runtime of tileMapRef.current.values()) {
      if (runtime.tokenMesh) {
        runtime.tokenMesh.visible = showTokens;
      }
    }
  }, [showTokens]);

  // Toggle OrbitControls autoRotate
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
    }
  }, [autoRotate]);

  // Reset camera smoothly when triggered
  useEffect(() => {
    if (resetCameraTrigger === 0) return;
    const camera = cameraRef.current;
    const controls = controlsRef.current;
    if (!camera || !controls) return;
    camera.position.copy(DEFAULT_CAMERA_POS);
    controls.target.copy(DEFAULT_TARGET);
    controls.update();
  }, [resetCameraTrigger]);

  // Rebuild 19-hex board whenever tiles array changes
  useEffect(() => {
    const boardGroup = boardGroupRef.current;
    if (!boardGroup) return;

    // Clear previous tiles
    while (boardGroup.children.length > 0) {
      const child = boardGroup.children[0];
      boardGroup.remove(child);
      disposeObject3D(child);
    }
    tileMapRef.current.clear();

    for (const tile of tiles) {
      const { group, tokenMesh, highlightMesh } = createHexTileGroup(tile);
      if (tokenMesh) {
        tokenMesh.visible = showTokensRef.current;
      }
      boardGroup.add(group);
      tileMapRef.current.set(tile.id, {
        data: tile,
        group,
        tokenMesh,
        highlightMesh,
      });
    }
  }, [tiles]);

  // Initialize Three.js scene once
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f2538);
    scene.fog = new THREE.FogExp2(0x13334c, 0.018);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / container.clientHeight,
      0.1,
      140
    );
    camera.position.copy(DEFAULT_CAMERA_POS);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setSize(container.clientWidth, container.clientHeight);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);

    // OrbitControls for mouse rotation, zoom, and pan
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.07;
    controls.rotateSpeed = 0.78;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.7;
    controls.minDistance = 6.5;
    controls.maxDistance = 28;
    controls.minPolarAngle = 0.22;
    controls.maxPolarAngle = Math.PI / 2 - 0.14;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.65;
    controls.target.copy(DEFAULT_TARGET);
    controls.update();
    controlsRef.current = controls;

    // Warm sunlit tabletop lighting
    const hemiLight = new THREE.HemisphereLight(0xdff2ff, 0x3b5970, 0.85);
    scene.add(hemiLight);

    const sunLight = new THREE.DirectionalLight(0xfff1d6, 2.0);
    sunLight.position.set(11, 18, 9);
    sunLight.castShadow = true;
    sunLight.shadow.mapSize.width = 2048;
    sunLight.shadow.mapSize.height = 2048;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 45;
    const shadowBound = 12;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.bias = -0.0005;
    scene.add(sunLight);

    // Cool rim light from opposite side for crisp low-poly facet contrast
    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.55);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Low-poly animated ocean
    const ocean = createLowPolyOcean();
    scene.add(ocean.mesh);

    // Decorative coastal harbors
    const harborGroup = new THREE.Group();
    const harbors = getStandardHarbors().map((h) => createHarborGroup(h));
    for (const h of harbors) {
      harborGroup.add(h);
    }
    scene.add(harborGroup);

    // Hex board container
    const boardGroup = new THREE.Group();
    scene.add(boardGroup);
    boardGroupRef.current = boardGroup;

    // Populate initial tiles right away
    for (const tile of tiles) {
      const { group, tokenMesh, highlightMesh } = createHexTileGroup(tile);
      if (tokenMesh) {
        tokenMesh.visible = showTokensRef.current;
      }
      boardGroup.add(group);
      tileMapRef.current.set(tile.id, {
        data: tile,
        group,
        tokenMesh,
        highlightMesh,
      });
    }

    // Raycasting for hover and click
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let hoveredTileId: string | null = null;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickTileId = (): string | null => {
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(boardGroup.children, true);
      for (const hit of hits) {
        const id = hit.object.userData.tileId as string | undefined;
        if (id && tileMapRef.current.has(id)) {
          return id;
        }
      }
      return null;
    };

    const handlePointerMove = (event: PointerEvent) => {
      updatePointer(event);
      hoveredTileId = pickTileId();
      renderer.domElement.style.cursor = hoveredTileId ? 'pointer' : 'grab';
    };

    const handlePointerDown = (event: PointerEvent) => {
      pointerDownPos = { x: event.clientX, y: event.clientY };
    };

    const handlePointerUp = (event: PointerEvent) => {
      // Ignore drags so rotating the camera doesn't trigger a click
      const dx = event.clientX - pointerDownPos.x;
      const dy = event.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return;

      updatePointer(event);
      const clickedId = pickTileId();
      if (clickedId) {
        const runtime = tileMapRef.current.get(clickedId);
        onSelectTileRef.current(runtime ? runtime.data : null);
      } else {
        onSelectTileRef.current(null);
      }
    };

    const handlePointerLeave = () => {
      hoveredTileId = null;
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

    // Handle resize
    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
    };
    window.addEventListener('resize', handleResize);

    // Animation loop
    const clock = new THREE.Clock();
    let frameId = 0;

    const animate = () => {
      frameId = requestAnimationFrame(animate);
      const t = clock.getElapsedTime();

      // Gentle ocean wave animation
      const posAttr = ocean.mesh.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const x = posAttr.getX(i);
        const z = posAttr.getZ(i);
        const wave = Math.sin(x * 0.35 + t * 1.1) * 0.06 + Math.cos(z * 0.32 + t * 0.85) * 0.06;
        posAttr.setY(i, ocean.baseY[i] + wave);
      }
      posAttr.needsUpdate = true;

      // Subtle harbor bobbing
      harbors.forEach((h, idx) => {
        h.position.y = Math.sin(t * 1.4 + idx * 0.9) * 0.025;
      });

      // Smooth hover / select lift & highlight ring
      for (const [id, runtime] of tileMapRef.current.entries()) {
        const isSelected = id === selectedIdRef.current;
        const isHovered = id === hoveredTileId;
        const targetY = isSelected ? 0.24 : isHovered ? 0.13 : 0;
        runtime.group.position.y += (targetY - runtime.group.position.y) * 0.14;

        const mat = runtime.highlightMesh.material as THREE.MeshBasicMaterial;
        const targetOpacity = isSelected ? 0.9 : isHovered ? 0.5 : 0;
        mat.opacity += (targetOpacity - mat.opacity) * 0.18;
      }

      controls.update();
      renderer.render(scene, camera);
    };

    animate();

    return () => {
      cancelAnimationFrame(frameId);
      window.removeEventListener('resize', handleResize);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      controls.dispose();
      disposeObject3D(boardGroup);
      disposeObject3D(harborGroup);
      disposeObject3D(ocean.mesh);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} className="catan-canvas-container" />;
}
