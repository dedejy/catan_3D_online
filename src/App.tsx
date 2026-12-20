import { useCallback, useMemo, useState } from 'react';
import { generateCatanBoard } from './catan/boardGenerator';
import { getTokenPips, HexTileData, RESOURCE_META, ResourceType } from './catan/types';
import { CatanBoard3D } from './components/CatanBoard3D';

const RESOURCE_ORDER: ResourceType[] = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'desert'];

export function App() {
  const [tiles, setTiles] = useState<HexTileData[]>(() => generateCatanBoard());
  const [selectedTile, setSelectedTile] = useState<HexTileData | null>(null);
  const [showTokens, setShowTokens] = useState(true);
  const [autoRotate, setAutoRotate] = useState(false);
  const [resetCameraTrigger, setResetCameraTrigger] = useState(0);

  const handleShuffleBoard = useCallback(() => {
    setTiles(generateCatanBoard());
    setSelectedTile(null);
  }, []);

  const handleResetCamera = useCallback(() => {
    setResetCameraTrigger((n) => n + 1);
  }, []);

  const resourceCounts = useMemo(() => {
    const counts: Record<ResourceType, number> = {
      wood: 0,
      brick: 0,
      sheep: 0,
      wheat: 0,
      ore: 0,
      desert: 0,
    };
    for (const tile of tiles) {
      counts[tile.resource]++;
    }
    return counts;
  }, [tiles]);

  const selectedMeta = selectedTile ? RESOURCE_META[selectedTile.resource] : null;
  const selectedPips = selectedTile ? getTokenPips(selectedTile.numberToken) : 0;
  const isHotToken = selectedTile?.numberToken === 6 || selectedTile?.numberToken === 8;

  return (
    <div className="app-shell">
      <CatanBoard3D
        tiles={tiles}
        selectedTileId={selectedTile?.id ?? null}
        showTokens={showTokens}
        autoRotate={autoRotate}
        resetCameraTrigger={resetCameraTrigger}
        onSelectTile={setSelectedTile}
      />

      {/* Top-left title badge */}
      <header className="hud-panel hud-header">
        <div className="title-row">
          <span className="title-badge">3D PROTOTYPE</span>
          <h1>卡坦岛 · CATAN</h1>
        </div>
        <p className="subtitle">19 格标准六边形低多边形岛屿地图</p>
      </header>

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

      {/* Selected tile inspector */}
      {selectedTile && selectedMeta && (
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

      {/* Bottom-left resource legend & controls hint */}
      <footer className="hud-panel hud-footer">
        <div className="legend-row">
          {RESOURCE_ORDER.map((res) => {
            const meta = RESOURCE_META[res];
            return (
              <span key={res} className="legend-item">
                <span className="legend-dot" style={{ backgroundColor: meta.accentColor }} />
                {meta.terrainZh} ×{resourceCounts[res]}
              </span>
            );
          })}
        </div>
        <div className="controls-hint">
          左键拖动旋转 · 滚轮缩放 · 右键平移 · 点击地块查看详情
        </div>
      </footer>
    </div>
  );
}

export default App;
