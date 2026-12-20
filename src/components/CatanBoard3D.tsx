import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { getStandardHarbors } from '../catan/boardGenerator';
import {
  createCoastalBeachesGroup,
  createHarborGroup,
  createHexTileGroup,
  createLowPolyOcean,
} from '../catan/hexGeometry';
import {
  createCityMesh,
  createEdgeMarkerMesh,
  createRoadMesh,
  createSettlementMesh,
  createVertexMarkerMesh,
} from '../catan/pieceGeometry';
import {
  BoardGraph,
  BuildMode,
  HexTileData,
  PlacedBuilding,
  PlacedRoad,
  PLAYER_MAP,
  PlayerId,
} from '../catan/types';

interface CatanBoard3DProps {
  tiles: HexTileData[];
  graph: BoardGraph;
  buildings: Record<string, PlacedBuilding>;
  roads: Record<string, PlacedRoad>;
  buildMode: BuildMode;
  activePlayer: PlayerId;
  validVertices: Set<string>;
  validEdges: Set<string>;
  selectedTileId: string | null;
  showTokens: boolean;
  autoRotate: boolean;
  resetCameraTrigger: number;
  onSelectTile: (tile: HexTileData | null) => void;
  onBuildAtVertex: (vertexId: string) => void;
  onBuildAtEdge: (edgeId: string) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 12.5, 13.5);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);
const SURFACE_Y = 0.21;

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

function clearGroup(group: THREE.Group) {
  while (group.children.length > 0) {
    const child = group.children[0];
    group.remove(child);
    disposeObject3D(child);
  }
}

export function CatanBoard3D({
  tiles,
  graph,
  buildings,
  roads,
  buildMode,
  activePlayer,
  validVertices,
  validEdges,
  selectedTileId,
  showTokens,
  autoRotate,
  resetCameraTrigger,
  onSelectTile,
  onBuildAtVertex,
  onBuildAtEdge,
}: CatanBoard3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const boardGroupRef = useRef<THREE.Group | null>(null);
  const piecesGroupRef = useRef<THREE.Group | null>(null);
  const markersGroupRef = useRef<THREE.Group | null>(null);
  const tileMapRef = useRef<Map<string, TileRuntime>>(new Map());
  const markerMapRef = useRef<Map<string, THREE.Group>>(new Map());

  const selectedIdRef = useRef<string | null>(selectedTileId);
  const showTokensRef = useRef<boolean>(showTokens);
  const buildModeRef = useRef<BuildMode>(buildMode);
  const onSelectTileRef = useRef(onSelectTile);
  const onBuildAtVertexRef = useRef(onBuildAtVertex);
  const onBuildAtEdgeRef = useRef(onBuildAtEdge);

  selectedIdRef.current = selectedTileId;
  showTokensRef.current = showTokens;
  buildModeRef.current = buildMode;
  onSelectTileRef.current = onSelectTile;
  onBuildAtVertexRef.current = onBuildAtVertex;
  onBuildAtEdgeRef.current = onBuildAtEdge;

  // Toggle token visibility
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

    clearGroup(boardGroup);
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

  // Rebuild placed 3D settlements, cities, and roads whenever state changes
  useEffect(() => {
    const piecesGroup = piecesGroupRef.current;
    if (!piecesGroup) return;

    clearGroup(piecesGroup);

    for (const road of Object.values(roads)) {
      const edge = graph.edges.get(road.edgeId);
      if (!edge) continue;
      const colorNum = PLAYER_MAP[road.playerId].colorNum;
      const mesh = createRoadMesh(colorNum, edge.length);
      mesh.position.set(edge.midX, SURFACE_Y, edge.midZ);
      mesh.rotation.y = edge.angle;
      piecesGroup.add(mesh);
    }

    for (const building of Object.values(buildings)) {
      const vertex = graph.vertices.get(building.vertexId);
      if (!vertex) continue;
      const colorNum = PLAYER_MAP[building.playerId].colorNum;
      const mesh =
        building.type === 'city'
          ? createCityMesh(colorNum)
          : createSettlementMesh(colorNum);
      mesh.position.set(vertex.x, SURFACE_Y, vertex.z);
      // Slight deterministic orientation toward board center
      mesh.rotation.y = Math.atan2(-vertex.x, -vertex.z);
      piecesGroup.add(mesh);
    }
  }, [graph, buildings, roads]);

  // Rebuild interactive placement markers whenever build mode, active player, or valid spots change
  useEffect(() => {
    const markersGroup = markersGroupRef.current;
    if (!markersGroup) return;

    clearGroup(markersGroup);
    markerMapRef.current.clear();

    if (buildMode === 'inspect') return;

    const colorNum = PLAYER_MAP[activePlayer].colorNum;

    if (buildMode === 'settlement' || buildMode === 'city') {
      const isUpgrade = buildMode === 'city';
      for (const vId of validVertices) {
        const vertex = graph.vertices.get(vId);
        if (!vertex) continue;
        const marker = createVertexMarkerMesh(colorNum, isUpgrade);
        marker.position.set(vertex.x, SURFACE_Y + 0.01, vertex.z);
        marker.traverse((obj) => {
          obj.userData.markerKind = 'vertex';
          obj.userData.markerId = vId;
        });
        markersGroup.add(marker);
        markerMapRef.current.set(vId, marker);
      }
    } else if (buildMode === 'road') {
      for (const eId of validEdges) {
        const edge = graph.edges.get(eId);
        if (!edge) continue;
        const marker = createEdgeMarkerMesh(colorNum, edge.length);
        marker.position.set(edge.midX, SURFACE_Y + 0.01, edge.midZ);
        marker.rotation.y = edge.angle;
        marker.traverse((obj) => {
          obj.userData.markerKind = 'edge';
          obj.userData.markerId = eId;
        });
        markersGroup.add(marker);
        markerMapRef.current.set(eId, marker);
      }
    }
  }, [graph, buildMode, activePlayer, validVertices, validEdges]);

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

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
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

    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.55);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Low-poly animated ocean
    const ocean = createLowPolyOcean();
    scene.add(ocean.mesh);

    // Golden coastal beaches around the 19-hex island perimeter
    const beachesGroup = createCoastalBeachesGroup(tiles);
    scene.add(beachesGroup);

    // Decorative coastal harbors
    const harborGroup = new THREE.Group();
    const harbors = getStandardHarbors().map((h) => createHarborGroup(h));
    for (const h of harbors) {
      harborGroup.add(h);
    }
    scene.add(harborGroup);

    // Hex board, placed pieces, and interactive build markers
    const boardGroup = new THREE.Group();
    const piecesGroup = new THREE.Group();
    const markersGroup = new THREE.Group();
    scene.add(boardGroup);
    scene.add(piecesGroup);
    scene.add(markersGroup);
    boardGroupRef.current = boardGroup;
    piecesGroupRef.current = piecesGroup;
    markersGroupRef.current = markersGroup;

    // Populate initial tiles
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

    // Raycasting for build markers and hex tiles
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let hoveredTileId: string | null = null;
    let hoveredMarkerId: string | null = null;
    let pointerDownPos = { x: 0, y: 0 };

    const updatePointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickMarker = (): { kind: 'vertex' | 'edge'; id: string } | null => {
      if (buildModeRef.current === 'inspect') return null;
      raycaster.setFromCamera(pointer, camera);
      const hits = raycaster.intersectObjects(markersGroup.children, true);
      for (const hit of hits) {
        const kind = hit.object.userData.markerKind as 'vertex' | 'edge' | undefined;
        const id = hit.object.userData.markerId as string | undefined;
        if (kind && id) {
          return { kind, id };
        }
      }
      return null;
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
      if (buildModeRef.current !== 'inspect') {
        const marker = pickMarker();
        hoveredMarkerId = marker ? marker.id : null;
        hoveredTileId = null;
        renderer.domElement.style.cursor = hoveredMarkerId ? 'pointer' : 'grab';
      } else {
        hoveredMarkerId = null;
        hoveredTileId = pickTileId();
        renderer.domElement.style.cursor = hoveredTileId ? 'pointer' : 'grab';
      }
    };

    const handlePointerDown = (event: PointerEvent) => {
      pointerDownPos = { x: event.clientX, y: event.clientY };
    };

    const handlePointerUp = (event: PointerEvent) => {
      const dx = event.clientX - pointerDownPos.x;
      const dy = event.clientY - pointerDownPos.y;
      if (Math.hypot(dx, dy) > 5) return;

      updatePointer(event);

      if (buildModeRef.current !== 'inspect') {
        const marker = pickMarker();
        if (marker) {
          if (marker.kind === 'vertex') {
            onBuildAtVertexRef.current(marker.id);
          } else {
            onBuildAtEdgeRef.current(marker.id);
          }
        }
        return;
      }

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
      hoveredMarkerId = null;
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);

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
        const wave =
          Math.sin(x * 0.35 + t * 1.1) * 0.06 + Math.cos(z * 0.32 + t * 0.85) * 0.06;
        posAttr.setY(i, ocean.baseY[i] + wave);
      }
      posAttr.needsUpdate = true;

      // Subtle harbor bobbing
      harbors.forEach((h, idx) => {
        h.position.y = Math.sin(t * 1.4 + idx * 0.9) * 0.025;
      });

      // Smooth tile hover/select lift (only in inspect mode so buildings stay grounded)
      const isInspect = buildModeRef.current === 'inspect';
      for (const [id, runtime] of tileMapRef.current.entries()) {
        const isSelected = isInspect && id === selectedIdRef.current;
        const isHovered = isInspect && id === hoveredTileId;
        const targetY = isSelected ? 0.2 : isHovered ? 0.1 : 0;
        runtime.group.position.y += (targetY - runtime.group.position.y) * 0.14;

        const mat = runtime.highlightMesh.material as THREE.MeshBasicMaterial;
        const targetOpacity = isSelected ? 0.9 : isHovered ? 0.5 : 0;
        mat.opacity += (targetOpacity - mat.opacity) * 0.18;
      }

      // Pulse and hover-scale build markers
      const pulse = 1 + Math.sin(t * 4.2) * 0.07;
      for (const [id, marker] of markerMapRef.current.entries()) {
        const targetScale = id === hoveredMarkerId ? 1.32 : pulse;
        marker.scale.x += (targetScale - marker.scale.x) * 0.2;
        marker.scale.y += (targetScale - marker.scale.y) * 0.2;
        marker.scale.z += (targetScale - marker.scale.z) * 0.2;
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
      disposeObject3D(piecesGroup);
      disposeObject3D(markersGroup);
      disposeObject3D(beachesGroup);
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
