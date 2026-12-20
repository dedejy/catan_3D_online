import { useCallback, useMemo, useState } from 'react';
import { generateCatanBoard } from './catan/boardGenerator';
import {
  buildBoardGraph,
  getValidCityVertices,
  getValidRoadEdges,
  getValidSettlementVertices,
} from './catan/boardGraph';
import {
  BuildAction,
  BuildMode,
  getTokenPips,
  HexTileData,
  PlacedBuilding,
  PlacedRoad,
  PLAYER_MAP,
  PlayerId,
  PLAYERS,
  RESOURCE_META,
} from './catan/types';
import { CatanBoard3D } from './components/CatanBoard3D';

const MODE_HINTS: Record<BuildMode, string> = {
  inspect: '左键拖动旋转 · 滚轮缩放 · 右键平移 · 点击地块查看详情',
  settlement: '点击高亮交点建造定居点（遵循卡坦距离规则：不可紧邻已有村庄/城市）',
  city: '点击已建造的己方定居点（带光环）将其升级为城市（+2 胜利点）',
  road: '点击高亮边修建道路（需与己方建筑或道路相连，且不能穿过对手村庄）',
};

export function App() {
  const [tiles, setTiles] = useState<HexTileData[]>(() => generateCatanBoard());
  const [selectedTile, setSelectedTile] = useState<HexTileData | null>(null);
  const [showTokens, setShowTokens] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0);

  // Building state
  const [activePlayer, setActivePlayer] = useState<PlayerId>('red');
  const [buildMode, setBuildMode] = useState<BuildMode>('settlement');
  const [buildings, setBuildings] = useState<Record<string, PlacedBuilding>>({});
  const [roads, setRoads] = useState<Record<string, PlacedRoad>>({});
  const [history, setHistory] = useState<BuildAction[]>([]);

  // 54-vertex & 72-edge topology graph
  const graph = useMemo(() => buildBoardGraph(tiles), [tiles]);

  // Valid buildable spots for each mode
  const validSettlementVertices = useMemo(
    () => getValidSettlementVertices(graph, buildings),
    [graph, buildings]
  );

  const validCityVertices = useMemo(
    () => getValidCityVertices(buildings, activePlayer),
    [buildings, activePlayer]
  );

  const validRoadEdges = useMemo(
    () => getValidRoadEdges(graph, buildings, roads, activePlayer),
    [graph, buildings, roads, activePlayer]
  );

  const activeValidVertices = useMemo(() => {
    if (buildMode === 'settlement') return validSettlementVertices;
    if (buildMode === 'city') return validCityVertices;
    return new Set<string>();
  }, [buildMode, validSettlementVertices, validCityVertices]);

  const handleBuildAtVertex = useCallback(
    (vertexId: string) => {
      if (buildMode === 'settlement') {
        if (!validSettlementVertices.has(vertexId)) return;
        setBuildings((prev) => ({
          ...prev,
          [vertexId]: { vertexId, playerId: activePlayer, type: 'settlement' },
        }));
        setHistory((prev) => [
          ...prev,
          { kind: 'settlement', vertexId, playerId: activePlayer },
        ]);
      } else if (buildMode === 'city') {
        if (!validCityVertices.has(vertexId)) return;
        setBuildings((prev) => ({
          ...prev,
          [vertexId]: { vertexId, playerId: activePlayer, type: 'city' },
        }));
        setHistory((prev) => [...prev, { kind: 'city', vertexId, playerId: activePlayer }]);
      }
    },
    [buildMode, activePlayer, validSettlementVertices, validCityVertices]
  );

  const handleBuildAtEdge = useCallback(
    (edgeId: string) => {
      if (buildMode !== 'road') return;
      if (!validRoadEdges.has(edgeId)) return;
      setRoads((prev) => ({
        ...prev,
        [edgeId]: { edgeId, playerId: activePlayer },
      }));
      setHistory((prev) => [...prev, { kind: 'road', edgeId, playerId: activePlayer }]);
    },
    [buildMode, activePlayer, validRoadEdges]
  );

  const handleUndo = useCallback(() => {
    setHistory((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      if (last.kind === 'settlement') {
        setBuildings((b) => {
          const next = { ...b };
          delete next[last.vertexId];
          return next;
        });
      } else if (last.kind === 'city') {
        setBuildings((b) => ({
          ...b,
          [last.vertexId]: {
            vertexId: last.vertexId,
            playerId: last.playerId,
            type: 'settlement',
          },
        }));
      } else if (last.kind === 'road') {
        setRoads((r) => {
          const next = { ...r };
          delete next[last.edgeId];
          return next;
        });
      }
      return prev.slice(0, -1);
    });
  }, []);

  const handleClearPieces = useCallback(() => {
    setBuildings({});
    setRoads({});
    setHistory([]);
  }, []);

  const handleShuffleBoard = useCallback(() => {
    setTiles(generateCatanBoard());
    setSelectedTile(null);
    setBuildings({});
    setRoads({});
    setHistory([]);
  }, []);

  const handleResetCamera = useCallback(() => {
    setResetCameraTrigger((n) => n + 1);
  }, []);

  const handleModeChange = useCallback((mode: BuildMode) => {
    setBuildMode(mode);
    if (mode !== 'inspect') {
      setSelectedTile(null);
    }
  }, []);

  // Per-player piece & VP stats
  const playerStats = useMemo(() => {
    const stats: Record<
      PlayerId,
      { settlements: number; cities: number; roads: number; vp: number }
    > = {
      red: { settlements: 0, cities: 0, roads: 0, vp: 0 },
      blue: { settlements: 0, cities: 0, roads: 0, vp: 0 },
      orange: { settlements: 0, cities: 0, roads: 0, vp: 0 },
      white: { settlements: 0, cities: 0, roads: 0, vp: 0 },
    };
    for (const b of Object.values(buildings)) {
      if (b.type === 'settlement') {
        stats[b.playerId].settlements++;
        stats[b.playerId].vp += 1;
      } else {
        stats[b.playerId].cities++;
        stats[b.playerId].vp += 2;
      }
    }
    for (const r of Object.values(roads)) {
      stats[r.playerId].roads++;
    }
    return stats;
  }, [buildings, roads]);

  const selectedMeta = selectedTile ? RESOURCE_META[selectedTile.resource] : null;
  const selectedPips = selectedTile ? getTokenPips(selectedTile.numberToken) : 0;
  const isHotToken = selectedTile?.numberToken === 6 || selectedTile?.numberToken === 8;
  const currentPlayerMeta = PLAYER_MAP[activePlayer];

  return (
    <div className="app-shell">
      <CatanBoard3D
        tiles={tiles}
        graph={graph}
        buildings={buildings}
        roads={roads}
        buildMode={buildMode}
        activePlayer={activePlayer}
        validVertices={activeValidVertices}
        validEdges={validRoadEdges}
        selectedTileId={selectedTile?.id ?? null}
        showTokens={showTokens}
        autoRotate={autoRotate}
        resetCameraTrigger={resetCameraTrigger}
        onSelectTile={setSelectedTile}
        onBuildAtVertex={handleBuildAtVertex}
        onBuildAtEdge={handleBuildAtEdge}
      />

      {/* Top-left title badge */}
      <header className="hud-panel hud-header">
        <div className="title-row">
          <span className="title-badge">3D PROTOTYPE</span>
          <h1>卡坦岛 · CATAN</h1>
        </div>
        <p className="subtitle">19 地块 · 54 交点 · 72 边 · 城镇与道路建造</p>
      </header>

      {/* Left-side player switcher & scoreboard */}
      <aside className="hud-panel player-panel">
        <div className="panel-title">当前建造玩家</div>
        <div className="player-list">
          {PLAYERS.map((p) => {
            const st = playerStats[p.id];
            const isActive = activePlayer === p.id;
            return (
              <button
                key={p.id}
                className={`player-row ${isActive ? 'player-row-active' : ''}`}
                onClick={() => setActivePlayer(p.id)}
              >
                <span className="player-swatch" style={{ backgroundColor: p.colorHex }} />
                <span className="player-name">{p.nameZh}</span>
                <span className="player-counts" title="村庄 / 城市 / 道路">
                  🏠{st.settlements} 🏰{st.cities} 🛣️{st.roads}
                </span>
                <span className="player-vp">{st.vp} VP</span>
              </button>
            );
          })}
        </div>
      </aside>

      {/* Top-right action toolbar */}
      <div className="hud-panel hud-toolbar">
        <button className="btn btn-primary" onClick={handleShuffleBoard}>
          🎲 随机新地图
        </button>
        <button className="btn" onClick={handleResetCamera}>
          🎯 重置视角
        </button>
        <button
          className={`btn ${showTokens ? 'btn-active' : ''}`}
          onClick={() => setShowTokens((v) => !v)}
        >
          {showTokens ? '🔢 隐藏数字' : '🔢 显示数字'}
        </button>
        <button
          className={`btn ${autoRotate ? 'btn-active' : ''}`}
          onClick={() => setAutoRotate((v) => !v)}
        >
          {autoRotate ? '⏸ 停止旋转' : '🔄 自动旋转'}
        </button>
      </div>

      {/* Selected tile inspector (in inspect mode) */}
      {buildMode === 'inspect' && selectedTile && selectedMeta && (
        <aside className="hud-panel tile-inspector">
          <div className="inspector-header">
            <span className="inspector-icon">{selectedMeta.icon}</span>
            <div>
              <h2>
                {selectedMeta.terrainZh}
                <span className="en-label">{selectedMeta.terrainEn}</span>
              </h2>
              <span className="coord-label">
                坐标 ({selectedTile.q}, {selectedTile.r})
              </span>
            </div>
            <button
              className="close-btn"
              onClick={() => setSelectedTile(null)}
              aria-label="关闭"
            >
              ✕
            </button>
          </div>

          <p className="inspector-desc">{selectedMeta.description}</p>

          <div className="inspector-stats">
            <div className="stat-box">
              <span className="stat-label">产出资源</span>
              <span className="stat-value" style={{ color: selectedMeta.accentColor }}>
                {selectedMeta.nameZh}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">骰子点数</span>
              <span className={`stat-value ${isHotToken ? 'token-hot' : ''}`}>
                {selectedTile.numberToken ?? '—'}
              </span>
            </div>
            <div className="stat-box">
              <span className="stat-label">产出概率</span>
              <span className={`stat-value pips ${isHotToken ? 'token-hot' : ''}`}>
                {selectedPips > 0 ? '●'.repeat(selectedPips) : '强盗'}
              </span>
            </div>
          </div>
        </aside>
      )}

      {/* Bottom-center build mode dock */}
      <div className="hud-panel build-dock">
        <div className="dock-buttons">
          <button
            className={`btn dock-btn ${buildMode === 'inspect' ? 'btn-active' : ''}`}
            onClick={() => handleModeChange('inspect')}
          >
            👁️ 查看地块
          </button>
          <button
            className={`btn dock-btn ${buildMode === 'settlement' ? 'btn-active' : ''}`}
            onClick={() => handleModeChange('settlement')}
          >
            🏠 建村庄
            <span className="count-pill">{validSettlementVertices.size}</span>
          </button>
          <button
            className={`btn dock-btn ${buildMode === 'city' ? 'btn-active' : ''}`}
            onClick={() => handleModeChange('city')}
          >
            🏰 升级城市
            <span className="count-pill">{validCityVertices.size}</span>
          </button>
          <button
            className={`btn dock-btn ${buildMode === 'road' ? 'btn-active' : ''}`}
            onClick={() => handleModeChange('road')}
          >
            🛣️ 修道路
            <span className="count-pill">{validRoadEdges.size}</span>
          </button>

          <span className="dock-divider" />

          <button
            className="btn dock-btn"
            onClick={handleUndo}
            disabled={history.length === 0}
          >
            ↩️ 撤销
          </button>
          <button
            className="btn dock-btn"
            onClick={handleClearPieces}
            disabled={history.length === 0}
          >
            🗑️ 清空
          </button>
        </div>
        <div className="dock-hint">
          <span
            className="player-swatch-sm"
            style={{ backgroundColor: currentPlayerMeta.colorHex }}
          />
          <span>
            <strong>{currentPlayerMeta.nameZh}</strong> · {MODE_HINTS[buildMode]}
          </span>
        </div>
      </div>
    </div>
  );
}

export default App;
