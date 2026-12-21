import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { axialToWorld, getStandardHarbors } from '../catan/boardGenerator';
import {
  createCoastalBeachesGroup,
  createHarborGroup,
  createHexTileGroup,
  createLowPolyOcean,
  createRobberMesh,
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

export interface CatanBoard3DProps {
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
  robberTileId?: string;
  isMovingRobber?: boolean;
  onSelectTile: (tile: HexTileData | null) => void;
  onBuildAtVertex: (vertexId: string) => void;
  onBuildAtEdge: (edgeId: string) => void;
  onMoveRobber?: (tileId: string) => void;
}

const DEFAULT_CAMERA_POS = new THREE.Vector3(0, 12.5, 13.5);
const DEFAULT_TARGET = new THREE.Vector3(0, 0, 0);
const SURFACE_Y = 0.21;
const ROBBER_TOKEN_OFFSET_X = 0.48;
const ROBBER_TOKEN_OFFSET_Z = -0.38;

function getRobberWorldPos(
  tileId: string,
  tiles: HexTileData[]
): { x: number; y: number; z: number } | null {
  const tile =
    tiles.find((t) => t.id === tileId) ??
    tiles.find((t) => t.resource === 'desert') ??
    tiles[0];
  if (!tile) return null;
  const { x, z } = axialToWorld(tile.q, tile.r);
  const isDesert = tile.resource === 'desert';
  return {
    x: x + (isDesert ? 0 : ROBBER_TOKEN_OFFSET_X),
    y: SURFACE_Y,
    z: z + (isDesert ? 0 : ROBBER_TOKEN_OFFSET_Z),
  };
}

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
  robberTileId,
  isMovingRobber = false,
  onSelectTile,
  onBuildAtVertex,
  onBuildAtEdge,
  onMoveRobber,
}: CatanBoard3DProps) {
  const effectiveRobberTileId =
    robberTileId ?? tiles.find((t) => t.resource === 'desert')?.id ?? tiles[0]?.id ?? '';

  const containerRef = useRef<HTMLDivElement | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const boardGroupRef = useRef<THREE.Group | null>(null);
  const piecesGroupRef = useRef<THREE.Group | null>(null);
  const markersGroupRef = useRef<THREE.Group | null>(null);
  const robberMeshRef = useRef<THREE.Group | null>(null);
  const tileMapRef = useRef<Map<string, TileRuntime>>(new Map());
  const markerMapRef = useRef<Map<string, THREE.Group>>(new Map());
  const requestRenderRef = useRef<() => void>(() => {});

  const selectedIdRef = useRef<string | null>(selectedTileId);
  const showTokensRef = useRef<boolean>(showTokens);
  const buildModeRef = useRef<BuildMode>(buildMode);
  const autoRotateRef = useRef<boolean>(autoRotate);
  const robberTileIdRef = useRef<string>(effectiveRobberTileId);
  const isMovingRobberRef = useRef<boolean>(isMovingRobber);
  const tilesRef = useRef<HexTileData[]>(tiles);
  const onSelectTileRef = useRef(onSelectTile);
  const onBuildAtVertexRef = useRef(onBuildAtVertex);
  const onBuildAtEdgeRef = useRef(onBuildAtEdge);
  const onMoveRobberRef = useRef(onMoveRobber);

  selectedIdRef.current = selectedTileId;
  showTokensRef.current = showTokens;
  buildModeRef.current = buildMode;
  autoRotateRef.current = autoRotate;
  robberTileIdRef.current = effectiveRobberTileId;
  isMovingRobberRef.current = isMovingRobber;
  tilesRef.current = tiles;
  onSelectTileRef.current = onSelectTile;
  onBuildAtVertexRef.current = onBuildAtVertex;
  onBuildAtEdgeRef.current = onBuildAtEdge;
  onMoveRobberRef.current = onMoveRobber;

  // Trigger render when selection changes
  useEffect(() => {
    requestRenderRef.current();
  }, [selectedTileId]);

  // Toggle token visibility
  useEffect(() => {
    for (const runtime of tileMapRef.current.values()) {
      if (runtime.tokenMesh) {
        runtime.tokenMesh.visible = showTokens;
      }
    }
    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [showTokens]);

  // Toggle OrbitControls autoRotate
  useEffect(() => {
    if (controlsRef.current) {
      controlsRef.current.autoRotate = autoRotate;
      requestRenderRef.current();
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
    requestRenderRef.current();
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

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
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
      mesh.rotation.y = Math.atan2(-vertex.x, -vertex.z);
      piecesGroup.add(mesh);
    }

    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [graph, buildings, roads]);

  // Reposition 3D robber pawn whenever robberTileId or board tiles change
  useEffect(() => {
    const robberMesh = robberMeshRef.current;
    if (!robberMesh) return;
    const pos = getRobberWorldPos(effectiveRobberTileId, tiles);
    if (pos) {
      robberMesh.position.set(pos.x, pos.y, pos.z);
    }
    if (rendererRef.current) {
      rendererRef.current.shadowMap.needsUpdate = true;
    }
    requestRenderRef.current();
  }, [tiles, effectiveRobberTileId]);

  // Rebuild interactive placement markers whenever build mode, robber-move mode, active player, or valid spots change
  useEffect(() => {
    const markersGroup = markersGroupRef.current;
    if (!markersGroup) return;

    clearGroup(markersGroup);
    markerMapRef.current.clear();

    if (!isMovingRobber && buildMode !== 'inspect') {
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
    }

    requestRenderRef.current();
  }, [graph, buildMode, isMovingRobber, activePlayer, validVertices, validEdges]);

  // Initialize Three.js scene once with low-power render-on-demand loop
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0f2538);

    const camera = new THREE.PerspectiveCamera(
      42,
      container.clientWidth / container.clientHeight,
      0.2,
      90
    );
    camera.position.copy(DEFAULT_CAMERA_POS);
    cameraRef.current = camera;

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'default',
    });
    renderer.setSize(container.clientWidth, container.clientHeight);
    // Cap DPR at 1.5 to keep Retina GPUs cool while staying crisp
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    // Only re-render shadow map when geometry actually changes (huge GPU savings!)
    renderer.shadowMap.autoUpdate = false;
    renderer.shadowMap.needsUpdate = true;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    container.appendChild(renderer.domElement);
    rendererRef.current = renderer;

    // OrbitControls for mouse rotation, zoom, and pan
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.09;
    controls.rotateSpeed = 0.78;
    controls.zoomSpeed = 0.95;
    controls.panSpeed = 0.7;
    controls.minDistance = 6.5;
    controls.maxDistance = 26;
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
    sunLight.shadow.mapSize.width = 1024;
    sunLight.shadow.mapSize.height = 1024;
    sunLight.shadow.camera.near = 2;
    sunLight.shadow.camera.far = 42;
    const shadowBound = 11.5;
    sunLight.shadow.camera.left = -shadowBound;
    sunLight.shadow.camera.right = shadowBound;
    sunLight.shadow.camera.top = shadowBound;
    sunLight.shadow.camera.bottom = -shadowBound;
    sunLight.shadow.bias = -0.0006;
    scene.add(sunLight);

    const rimLight = new THREE.DirectionalLight(0x7cc4ff, 0.55);
    rimLight.position.set(-12, 8, -10);
    scene.add(rimLight);

    // Compact smooth ocean lagoon disc (no expensive per-frame vertex loop)
    const oceanMesh = createLowPolyOcean();
    scene.add(oceanMesh);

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

    // Hex board, placed pieces, interactive build markers, and dynamic robber pawn
    const boardGroup = new THREE.Group();
    const piecesGroup = new THREE.Group();
    const markersGroup = new THREE.Group();
    const robberMesh = createRobberMesh();
    const initialRobberPos = getRobberWorldPos(robberTileIdRef.current, tilesRef.current);
    if (initialRobberPos) {
      robberMesh.position.set(initialRobberPos.x, initialRobberPos.y, initialRobberPos.z);
    }
    scene.add(boardGroup);
    scene.add(piecesGroup);
    scene.add(markersGroup);
    scene.add(robberMesh);
    boardGroupRef.current = boardGroup;
    piecesGroupRef.current = piecesGroup;
    markersGroupRef.current = markersGroup;
    robberMeshRef.current = robberMesh;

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

    // Raycasting state
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2(-99, -99);
    let hoveredTileId: string | null = null;
    let hoveredMarkerId: string | null = null;
    let pointerDownPos = { x: 0, y: 0 };

    // Render-on-demand loop: renders smoothly during interaction/transitions, sleeps at 0% CPU when idle
    let frameId: number | null = null;
    let dampingFrames = 0;

    const scheduleFrame = () => {
      if (frameId === null && !document.hidden) {
        frameId = requestAnimationFrame(renderTick);
      }
    };

    const requestRender = () => {
      dampingFrames = Math.max(dampingFrames, 20);
      scheduleFrame();
    };
    requestRenderRef.current = requestRender;

    const renderTick = () => {
      frameId = null;
      if (document.hidden) return;

      let needsMoreFrames = false;

      if (autoRotateRef.current) {
        needsMoreFrames = true;
      }

      if (dampingFrames > 0) {
        dampingFrames--;
        needsMoreFrames = true;
      }

      controls.update();

      // Smooth tile hover/select lift & highlights (robber-move mode overrides buildMode)
      const movingRobber = isMovingRobberRef.current;
      const isInspect = !movingRobber && buildModeRef.current === 'inspect';
      for (const [id, runtime] of tileMapRef.current.entries()) {
        const isValidRobberDest = movingRobber && id !== robberTileIdRef.current;
        const isHoveredRobberDest = isValidRobberDest && id === hoveredTileId;
        const isSelected = isInspect && id === selectedIdRef.current;
        const isHovered = isInspect && id === hoveredTileId;

        const targetY = movingRobber
          ? isHoveredRobberDest
            ? 0.14
            : 0
          : isSelected
            ? 0.2
            : isHovered
              ? 0.1
              : 0;
        const dy = targetY - runtime.group.position.y;
        if (Math.abs(dy) > 0.002) {
          runtime.group.position.y += dy * 0.2;
          needsMoreFrames = true;
        } else {
          runtime.group.position.y = targetY;
        }

        const mat = runtime.highlightMesh.material as THREE.MeshBasicMaterial;
        mat.color.setHex(movingRobber ? 0xff7a45 : 0xffd56b);
        const targetOpacity = movingRobber
          ? isHoveredRobberDest
            ? 0.85
            : isValidRobberDest
              ? 0.32
              : 0
          : isSelected
            ? 0.9
            : isHovered
              ? 0.5
              : 0;
        const dop = targetOpacity - mat.opacity;
        if (Math.abs(dop) > 0.005) {
          mat.opacity += dop * 0.22;
          needsMoreFrames = true;
        } else {
          mat.opacity = targetOpacity;
        }
      }

      // Smooth hover-scale for build markers (no continuous idle pulsing)
      for (const [id, marker] of markerMapRef.current.entries()) {
        const targetScale = id === hoveredMarkerId ? 1.3 : 1.0;
        const ds = targetScale - marker.scale.x;
        if (Math.abs(ds) > 0.003) {
          const next = marker.scale.x + ds * 0.24;
          marker.scale.set(next, next, next);
          needsMoreFrames = true;
        } else {
          marker.scale.set(targetScale, targetScale, targetScale);
        }
      }

      renderer.render(scene, camera);

      if (needsMoreFrames) {
        scheduleFrame();
      }
    };

    // Wake up renderer whenever user rotates, zooms, or pans
    const handleControlsChange = () => {
      requestRender();
    };
    controls.addEventListener('change', handleControlsChange);

    const updatePointer = (event: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
    };

    const pickMarker = (): { kind: 'vertex' | 'edge'; id: string } | null => {
      if (isMovingRobberRef.current || buildModeRef.current === 'inspect') return null;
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
      if (isMovingRobberRef.current) {
        hoveredMarkerId = null;
        const hitTileId = pickTileId();
        const nextTileId =
          hitTileId && hitTileId !== robberTileIdRef.current ? hitTileId : null;
        if (nextTileId !== hoveredTileId) {
          hoveredTileId = nextTileId;
          renderer.domElement.style.cursor = hoveredTileId ? 'pointer' : 'grab';
          scheduleFrame();
        }
        return;
      }

      if (buildModeRef.current !== 'inspect') {
        const marker = pickMarker();
        const nextMarkerId = marker ? marker.id : null;
        if (nextMarkerId !== hoveredMarkerId) {
          hoveredMarkerId = nextMarkerId;
          renderer.domElement.style.cursor = hoveredMarkerId ? 'pointer' : 'grab';
          scheduleFrame();
        }
        hoveredTileId = null;
      } else {
        hoveredMarkerId = null;
        const nextTileId = pickTileId();
        if (nextTileId !== hoveredTileId) {
          hoveredTileId = nextTileId;
          renderer.domElement.style.cursor = hoveredTileId ? 'pointer' : 'grab';
          scheduleFrame();
        }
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

      if (isMovingRobberRef.current) {
        const clickedId = pickTileId();
        if (clickedId && clickedId !== robberTileIdRef.current) {
          onMoveRobberRef.current?.(clickedId);
        }
        return;
      }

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
      if (hoveredTileId !== null || hoveredMarkerId !== null) {
        hoveredTileId = null;
        hoveredMarkerId = null;
        renderer.domElement.style.cursor = 'grab';
        scheduleFrame();
      }
    };

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        requestRender();
      }
    };

    renderer.domElement.addEventListener('pointermove', handlePointerMove);
    renderer.domElement.addEventListener('pointerdown', handlePointerDown);
    renderer.domElement.addEventListener('pointerup', handlePointerUp);
    renderer.domElement.addEventListener('pointerleave', handlePointerLeave);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', handleResize);

    // Initial render
    requestRender();

    return () => {
      if (frameId !== null) cancelAnimationFrame(frameId);
      controls.removeEventListener('change', handleControlsChange);
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      renderer.domElement.removeEventListener('pointermove', handlePointerMove);
      renderer.domElement.removeEventListener('pointerdown', handlePointerDown);
      renderer.domElement.removeEventListener('pointerup', handlePointerUp);
      renderer.domElement.removeEventListener('pointerleave', handlePointerLeave);
      controls.dispose();
      disposeObject3D(boardGroup);
      disposeObject3D(piecesGroup);
      disposeObject3D(markersGroup);
      if (robberMeshRef.current) {
        scene.remove(robberMeshRef.current);
        disposeObject3D(robberMeshRef.current);
        robberMeshRef.current = null;
      }
      disposeObject3D(beachesGroup);
      disposeObject3D(harborGroup);
      disposeObject3D(oceanMesh);
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return <div ref={containerRef} className="catan-canvas-container" />;
}
