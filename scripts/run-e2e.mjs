import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const CHROME_PATH = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function startStaticServer(rootDir) {
  const indexPath = path.join(rootDir, 'index.html');
  await fs.access(indexPath);

  const server = http.createServer(async (req, res) => {
    try {
      const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');
      let relPath = decodeURIComponent(reqUrl.pathname);
      if (relPath === '/' || relPath === '') relPath = '/index.html';

      const safePath = path.normalize(path.join(rootDir, relPath));
      if (!safePath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      let data;
      try {
        data = await fs.readFile(safePath);
      } catch {
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(safePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch (err) {
      res.writeHead(500);
      res.end(String(err));
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });

  const addr = server.address();
  return {
    server,
    port: addr.port,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

class CDPClient {
  constructor(wsUrl) {
    this.wsUrl = wsUrl;
    this.ws = null;
    this.nextId = 1;
    this.pending = new Map();
    this.eventHandlers = new Map();
  }

  async connect() {
    this.ws = new WebSocket(this.wsUrl);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener('open', resolve, { once: true });
      this.ws.addEventListener(
        'error',
        (e) => reject(new Error(`WebSocket error: ${e.message ?? 'failed'}`)),
        { once: true }
      );
    });

    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data));
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.error) {
          entry.reject(
            new Error(`CDP ${entry.method} error: ${JSON.stringify(msg.error)}`)
          );
        } else {
          entry.resolve(msg.result);
        }
      } else if (msg.method) {
        const handlers = this.eventHandlers.get(msg.method);
        if (handlers) {
          for (const h of handlers) h(msg.params);
        }
      }
    });
  }

  on(method, handler) {
    let list = this.eventHandlers.get(method);
    if (!list) {
      list = [];
      this.eventHandlers.set(method, list);
    }
    list.push(handler);
  }

  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evaluate(expression) {
    const res = await this.send('Runtime.evaluate', {
      expression,
      returnByValue: true,
      awaitPromise: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        `Page evaluation exception: ${JSON.stringify(res.exceptionDetails)}`
      );
    }
    return res.result?.value;
  }

  async close() {
    if (this.ws) {
      this.ws.close();
    }
  }
}

async function launchChrome(userDataDir) {
  const args = [
    '--headless=new',
    '--no-sandbox',
    '--disable-dev-shm-usage',
    '--enable-webgl',
    '--use-gl=angle',
    '--use-angle=swiftshader',
    '--enable-unsafe-swiftshader',
    '--remote-debugging-port=0',
    '--window-size=1440,960',
    `--user-data-dir=${userDataDir}`,
    'about:blank',
  ];

  const proc = spawn(CHROME_PATH, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  try {
    const wsBrowserUrl = await new Promise((resolve, reject) => {
      let stderrBuf = '';
      const timer = setTimeout(() => {
        reject(
          new Error(
            `Timed out waiting for Chrome DevTools URL. Stderr:\n${stderrBuf}`
          )
        );
      }, 15000);

      proc.stderr.on('data', (chunk) => {
        stderrBuf += String(chunk);
        const match = stderrBuf.match(/DevTools listening on (ws:\/\/[^\s]+)/);
        if (match) {
          clearTimeout(timer);
          resolve(match[1]);
        }
      });

      proc.once('exit', (code) => {
        clearTimeout(timer);
        reject(
          new Error(
            `Chrome exited prematurely with code ${code}. Stderr:\n${stderrBuf}`
          )
        );
      });
    });

    const portMatch = wsBrowserUrl.match(/:(\d+)\//);
    const debugPort = Number(portMatch[1]);

    let pageWsUrl = null;
    for (let i = 0; i < 30; i++) {
      const res = await fetch(`http://127.0.0.1:${debugPort}/json/list`);
      const targets = await res.json();
      const page = targets.find((t) => t.type === 'page');
      if (page && page.webSocketDebuggerUrl) {
        pageWsUrl = page.webSocketDebuggerUrl;
        break;
      }
      await sleep(100);
    }
    assert.ok(pageWsUrl, 'Could not find Chrome page target WebSocket URL');

    return { proc, pageWsUrl };
  } catch (err) {
    proc.kill('SIGKILL');
    throw err;
  }
}

async function waitFor(
  fn,
  timeoutMs = 10000,
  intervalMs = 50,
  label = 'condition'
) {
  const start = Date.now();
  let lastErr;
  while (Date.now() - start < timeoutMs) {
    try {
      const val = await fn();
      if (val) return val;
    } catch (err) {
      lastErr = err;
    }
    await sleep(intervalMs);
  }
  throw new Error(
    `Timed out waiting for ${label} after ${timeoutMs}ms${lastErr ? `: ${lastErr.message}` : ''}`
  );
}

async function clickTestId(cdp, testId) {
  const clicked = await cdp.evaluate(`(() => {
    const el = document.querySelector('[data-testid="${testId}"]');
    if (!el) return { found: false };
    if (el.disabled) return { found: true, disabled: true };
    el.click();
    return { found: true, disabled: false };
  })()`);
  assert.equal(
    clicked.found,
    true,
    `Expected element [data-testid="${testId}"] to exist`
  );
  assert.equal(
    clicked.disabled,
    false,
    `Expected element [data-testid="${testId}"] to be enabled`
  );
}

async function readViewingHandSnapshot(cdp) {
  return cdp.evaluate(`(() => {
    const summary = window.__CATAN_TEST_API__.getPublicStateSummary();
    const cards = Array.from(document.querySelectorAll('[data-testid="hand-card"]')).map((c) => ({
      id: c.getAttribute('data-card-id'),
      resource: c.getAttribute('data-resource'),
    }));
    const counts = {};
    for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
      counts[r] = Number(document.querySelector('[data-testid="resource-count-' + r + '"]')?.textContent?.trim() ?? -1);
    }
    return {
      viewingPlayerId: summary.viewingPlayerId,
      activePlayer: summary.activePlayer,
      turnPhase: summary.turnPhase,
      cards,
      counts,
      summary,
    };
  })()`);
}

async function rollWithCupVerification(cdp, dicePair) {
  await cdp.evaluate(`(() => {
    window.__CATAN_TEST_API__.queueDiceRolls([${JSON.stringify(dicePair)}]);
    window.__E2E_DICE_LOG__ = [];
    if (window.__E2E_DICE_OBS__) {
      window.__E2E_DICE_OBS__.disconnect();
    }
    const capture = () => {
      const ov = document.querySelector('[data-testid="dice-cup-overlay"]');
      if (!ov) return;
      const cup = document.querySelector('[data-testid="wooden-dice-cup"]');
      window.__E2E_DICE_LOG__.push({
        phase: ov.getAttribute('data-dice-phase'),
        cupVisible: cup?.getAttribute('data-cup-visible') ?? null,
        d1: document.querySelector('[data-testid="dice-value-1"]')?.getAttribute('data-value') ?? null,
        d2: document.querySelector('[data-testid="dice-value-2"]')?.getAttribute('data-value') ?? null,
        total: document.querySelector('[data-testid="dice-total"]')?.textContent?.trim() ?? null,
      });
    };
    const obs = new MutationObserver(() => capture());
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-dice-phase', 'data-cup-visible'] });
    window.__E2E_DICE_OBS__ = obs;
  })()`);

  await clickTestId(cdp, 'roll-dice-btn');

  await waitFor(
    async () => {
      const done = await cdp.evaluate(`(() => {
        const log = window.__E2E_DICE_LOG__ || [];
        const hasSettled = log.some((e) => e.phase === 'settled');
        const phase = window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase;
        if (hasSettled) {
          const btn = document.querySelector('[data-testid="dice-continue-btn"]');
          if (btn) btn.click();
        }
        return hasSettled && phase !== 'rolling';
      })()`);
      return done;
    },
    6000,
    40,
    'dice cup settled phase and roll resolution'
  );

  const diceLog = await cdp.evaluate(`(() => {
    if (window.__E2E_DICE_OBS__) {
      window.__E2E_DICE_OBS__.disconnect();
      window.__E2E_DICE_OBS__ = null;
    }
    return window.__E2E_DICE_LOG__ || [];
  })()`);

  const sawCupVisible = diceLog.some((e) => e.cupVisible === 'true');
  const intermediate = diceLog.some(
    (e) => e.phase === 'shaking-1' || e.phase === 'shaking-2' || e.phase === 'throwing'
  );
  const settledEntry = diceLog.find((e) => e.phase === 'settled');

  assert.equal(
    sawCupVisible,
    true,
    `Expected wooden cup to be visible during shake/throw; log=${JSON.stringify(diceLog)}`
  );
  assert.equal(
    intermediate,
    true,
    `Expected intermediate cup animation phases; log=${JSON.stringify(diceLog)}`
  );
  assert.ok(settledEntry, `Expected settled dice phase; log=${JSON.stringify(diceLog)}`);
  assert.equal(settledEntry.cupVisible, 'false', 'Wooden cup must disappear in settled phase');
  assert.equal(settledEntry.d1, String(dicePair[0]));
  assert.equal(settledEntry.d2, String(dicePair[1]));
  assert.equal(settledEntry.total, String(dicePair[0] + dicePair[1]));

  const persistent = await cdp.evaluate(`(() => ({
    d1: document.querySelector('[data-testid="last-roll-die-1"]')?.textContent?.trim(),
    d2: document.querySelector('[data-testid="last-roll-die-2"]')?.textContent?.trim(),
    total: document.querySelector('[data-testid="last-roll-total"]')?.textContent?.trim(),
  }))()`);
  assert.equal(persistent.d1, String(dicePair[0]));
  assert.equal(persistent.d2, String(dicePair[1]));
  assert.equal(persistent.total, String(dicePair[0] + dicePair[1]));
}

async function handleRobberDiscardIfNeeded(cdp) {
  for (let guard = 0; guard < 4; guard++) {
    const phase = await cdp.evaluate(
      `window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase`
    );
    if (phase !== 'robber_discard') break;

    const ok = await cdp.evaluate(`(() => {
      const modal = document.querySelector('[data-testid="robber-discard-modal"]');
      if (!modal) return false;
      const btn = document.querySelector('[data-testid="confirm-discard-btn"]');
      const match = (btn?.textContent ?? '').match(/\\/(\\d+)\\)/);
      const needed = Number(match?.[1] ?? 1);
      const choices = Array.from(document.querySelectorAll('[data-testid="discard-card-choice"]'));
      for (let i = 0; i < needed; i++) choices[i]?.click();
      return true;
    })()`);
    assert.equal(ok, true, 'Expected robber-discard-modal to be active');
    await sleep(40);
    await clickTestId(cdp, 'confirm-discard-btn');
    await sleep(40);
  }
}

async function main() {
  const serverInfo = await startStaticServer(DIST_DIR);
  const userDataDir = await fs.mkdtemp(path.join(os.tmpdir(), 'catan-e2e-'));
  let chromeProc = null;
  let cdp = null;

  try {
    const launched = await launchChrome(userDataDir);
    chromeProc = launched.proc;
    cdp = new CDPClient(launched.pageWsUrl);
    await cdp.connect();

    const pageErrors = [];
    const consoleErrors = [];

    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('DOM.enable');
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });

    cdp.on('Runtime.exceptionThrown', (params) => {
      pageErrors.push(JSON.stringify(params.exceptionDetails));
    });
    cdp.on('Runtime.consoleAPICalled', (params) => {
      if (params.type === 'error') {
        consoleErrors.push(
          params.args.map((a) => a.value ?? a.description).join(' ')
        );
      }
    });

    const targetUrl = `http://127.0.0.1:${serverInfo.port}/?testMode=1`;
    await cdp.send('Page.navigate', { url: targetUrl });
    await cdp.send('Page.bringToFront');

    await waitFor(
      () =>
        cdp.evaluate(
          `Boolean(window.__CATAN_TEST_API__ && document.querySelector('[data-testid="build-cost-panel"]'))`
        ),
      10000,
      50,
      'app boot and build-cost-panel'
    );

    // ---------------------------------------------------------
    // Layout Non-Overlap Check (1440x960 and 1280x800)
    // ---------------------------------------------------------
    const checkViewportOverlap = async (vpName) => {
      const layoutCheck = await cdp.evaluate(`(() => {
        const box = (sel) => {
          const r = document.querySelector(sel)?.getBoundingClientRect();
          return r ? { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height } : null;
        };
        return {
          dock: box('.build-dock'),
          tray: box('[data-testid="player-hand-tray"]'),
          topBar: box('[data-testid="top-status-bar"]'),
          costPanel: box('[data-testid="build-cost-panel"]'),
        };
      })()`);
      assert.ok(layoutCheck.dock && layoutCheck.tray && layoutCheck.topBar && layoutCheck.costPanel);
      assert.ok(
        layoutCheck.dock.bottom <= layoutCheck.tray.top + 2,
        `[${vpName}] build-dock (${layoutCheck.dock.bottom}) must sit above player-hand-tray (${layoutCheck.tray.top})`
      );
      assert.ok(
        layoutCheck.topBar.bottom <= layoutCheck.dock.top,
        `[${vpName}] top-status-bar must not overlap bottom dock`
      );
      const rectsOverlap = (a, b) =>
        a.left < b.right - 1 && a.right > b.left + 1 && a.top < b.bottom - 1 && a.bottom > b.top + 1;
      assert.equal(
        rectsOverlap(layoutCheck.costPanel, layoutCheck.tray),
        false,
        `[${vpName}] build-cost-panel (${JSON.stringify(layoutCheck.costPanel)}) must not overlap player-hand-tray (${JSON.stringify(layoutCheck.tray)})`
      );
      assert.equal(
        rectsOverlap(layoutCheck.costPanel, layoutCheck.dock),
        false,
        `[${vpName}] build-cost-panel (${JSON.stringify(layoutCheck.costPanel)}) must not overlap build-dock (${JSON.stringify(layoutCheck.dock)})`
      );
    };

    await checkViewportOverlap('1440x960');

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(120);
    await checkViewportOverlap('1280x800');

    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 1440,
      height: 960,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await sleep(120);

    // ---------------------------------------------------------
    // R4: Default-open BuildCostGuide & toggle
    // ---------------------------------------------------------
    const r4Initial = await cdp.evaluate(`(() => {
      const panel = document.querySelector('[data-testid="build-cost-panel"]');
      const toggle = document.querySelector('[data-testid="build-cost-toggle-btn"]');
      const rect = panel.getBoundingClientRect();
      const style = getComputedStyle(panel);
      return {
        visible: rect.width > 0 && rect.height > 0 && style.display !== 'none' && style.visibility !== 'hidden',
        expanded: toggle.getAttribute('aria-expanded'),
        road: document.querySelector('[data-testid="cost-row-road"]')?.textContent ?? '',
        settlement: document.querySelector('[data-testid="cost-row-settlement"]')?.textContent ?? '',
        city: document.querySelector('[data-testid="cost-row-city"]')?.textContent ?? '',
        devCard: document.querySelector('[data-testid="cost-row-dev_card"]')?.textContent ?? '',
      };
    })()`);
    assert.equal(r4Initial.visible, true, 'BuildCostGuide must be open by default');
    assert.equal(r4Initial.expanded, 'true');
    assert.ok(r4Initial.road.includes('×1'), 'Road cost must list ×1');
    assert.ok(r4Initial.settlement.includes('×1'), 'Settlement cost must list ×1');
    assert.ok(
      r4Initial.city.includes('×2') && r4Initial.city.includes('×3'),
      'City cost must list ×2 wheat and ×3 ore'
    );
    assert.ok(r4Initial.devCard.includes('×1'), 'Dev card cost must list ×1');

    await clickTestId(cdp, 'build-cost-close-btn');
    const r4Closed = await cdp.evaluate(`(() => ({
      panelPresent: Boolean(document.querySelector('[data-testid="build-cost-panel"]')),
      expanded: document.querySelector('[data-testid="build-cost-toggle-btn"]')?.getAttribute('aria-expanded'),
    }))()`);
    assert.equal(r4Closed.panelPresent, false, 'BuildCostGuide must close');
    assert.equal(r4Closed.expanded, 'false');

    await clickTestId(cdp, 'build-cost-toggle-btn');
    const r4Reopened = await cdp.evaluate(`(() => ({
      panelPresent: Boolean(document.querySelector('[data-testid="build-cost-panel"]')),
      expanded: document.querySelector('[data-testid="build-cost-toggle-btn"]')?.getAttribute('aria-expanded'),
    }))()`);
    assert.equal(r4Reopened.panelPresent, true, 'BuildCostGuide must reopen');
    assert.equal(r4Reopened.expanded, 'true');
    console.log('✓ R4: BuildCostGuide default-open, costs, and toggle verified');

    // ---------------------------------------------------------
    // R3: TopStatusBar initial state
    // ---------------------------------------------------------
    const r3Initial = await cdp.evaluate(`(() => {
      const bar = document.querySelector('[data-testid="top-status-bar"]');
      if (!bar) return null;
      return ['red', 'blue', 'orange', 'white'].map((id) => {
        const card = document.querySelector('[data-testid="status-player-' + id + '"]');
        return {
          id,
          exists: Boolean(card),
          activeTurn: card?.getAttribute('data-active-turn'),
          vp: document.querySelector('[data-testid="status-vp-' + id + '"]')?.textContent?.trim(),
          longestRoad: document.querySelector('[data-testid="status-longest-road-' + id + '"]')?.getAttribute('data-has-longest-road'),
          knights: document.querySelector('[data-testid="status-knights-' + id + '"]')?.textContent?.trim(),
          cards: document.querySelector('[data-testid="status-cards-' + id + '"]')?.textContent?.trim(),
        };
      });
    })()`);
    assert.ok(
      r3Initial && r3Initial.every((p) => p.exists),
      'All 4 player badges must render in TopStatusBar'
    );
    assert.equal(r3Initial[0].activeTurn, 'true');
    assert.equal(r3Initial[1].activeTurn, 'false');

    // ---------------------------------------------------------
    // R1: awaiting_roll gating + R2 Hand inspection & Hover Zoom
    // ---------------------------------------------------------
    const gating = await cdp.evaluate(`(() => ({
      turnPhase: window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase,
      endTurnDisabled: document.querySelector('[data-testid="end-turn-btn"]')?.disabled,
      settDisabled: document.querySelector('[data-testid="build-mode-settlement"]')?.disabled,
      cityDisabled: document.querySelector('[data-testid="build-mode-city"]')?.disabled,
      roadDisabled: document.querySelector('[data-testid="build-mode-road"]')?.disabled,
      buyDevDisabled: document.querySelector('[data-testid="buy-dev-card-btn"]')?.disabled,
    }))()`);
    assert.equal(gating.turnPhase, 'awaiting_roll');
    assert.equal(gating.endTurnDisabled, true);
    assert.equal(gating.settDisabled, true);
    assert.equal(gating.cityDisabled, true);
    assert.equal(gating.roadDisabled, true);
    assert.equal(gating.buyDevDisabled, true);

    const handCheck = await cdp.evaluate(`(() => {
      const box = (el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: r.width, height: r.height };
      };
      const rZone = document.querySelector('[data-testid="resource-hand-zone"]');
      const dZone = document.querySelector('[data-testid="dev-card-zone"]');
      const cards = Array.from(document.querySelectorAll('[data-testid="hand-card"]'));
      const counts = {};
      for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
        counts[r] = Number(document.querySelector('[data-testid="resource-count-' + r + '"]')?.textContent?.trim() ?? -1);
      }
      return {
        rRect: box(rZone),
        dRect: box(dZone),
        counts,
        cardResources: cards.map((c) => c.getAttribute('data-resource')),
        cardIds: cards.map((c) => c.getAttribute('data-card-id')),
      };
    })()`);
    assert.ok(handCheck.rRect.width > 0 && handCheck.dRect.width > 0);
    assert.ok(
      handCheck.rRect.right <= handCheck.dRect.left + 2 ||
        handCheck.dRect.right <= handCheck.rRect.left + 2,
      'Resource hand zone and dev card zone must be visually separated'
    );
    for (const r of ['wood', 'brick', 'sheep', 'wheat', 'ore']) {
      assert.equal(
        handCheck.counts[r],
        handCheck.cardResources.filter((x) => x === r).length
      );
    }

    if (handCheck.cardIds.length > 0) {
      await cdp.send('Page.bringToFront');
      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: 1,
        y: 1,
      });
      await sleep(50);

      const box = await cdp.evaluate(`(() => {
        const el = document.querySelector('[data-testid="hand-card"]');
        el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      })()`);

      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: Math.round(box.x),
        y: Math.round(box.y),
      });

      const parseScale = (t) => {
        if (!t || t === 'none') return 1;
        const m = t.match(/matrix\(([^)]+)\)/);
        if (!m) return 1;
        const nums = m[1].split(',').map((n) => Number(n.trim()));
        return Math.hypot(nums[0], nums[1]);
      };

      await waitFor(
        async () => {
          const hovered = await cdp.evaluate(`(() => {
            const el = document.querySelector('[data-testid="hand-card"]');
            const s = getComputedStyle(el);
            return { transform: s.transform, zIndex: s.zIndex };
          })()`);
          return parseScale(hovered.transform) > 1.05 && Number(hovered.zIndex) >= 20;
        },
        1200,
        50,
        'hovered hand-card transform scale > 1.05 and zIndex >= 20'
      );

      await cdp.send('Input.dispatchMouseEvent', {
        type: 'mouseMoved',
        x: 10,
        y: 10,
      });
    }

    // Reorder Red's initial hand and capture ordered hands per player across 1 full round
    let redOrderedPrefix = handCheck.cardIds;
    if (redOrderedPrefix.length >= 2) {
      await clickTestId(cdp, 'move-card-right-0');
      const afterReorder = await readViewingHandSnapshot(cdp);
      assert.equal(afterReorder.cards[0].id, redOrderedPrefix[1]);
      assert.equal(afterReorder.cards[1].id, redOrderedPrefix[0]);
      redOrderedPrefix = afterReorder.cards.map((c) => c.id);
    }

    const handSnapshots = {};
    const roundDice = [
      ['red', [3, 3]], // 6
      ['blue', [4, 4]], // 8
      ['orange', [2, 3]], // 5
      ['white', [4, 5]], // 9
    ];

    let sawResourceIncrease = false;
    for (const [expectedPlayer, dice] of roundDice) {
      const preSummary = await cdp.evaluate(
        `window.__CATAN_TEST_API__.getPublicStateSummary()`
      );
      assert.equal(preSummary.activePlayer, expectedPlayer);
      const preTotalCards = preSummary.players.reduce(
        (acc, p) => acc + p.resourceCount,
        0
      );

      await rollWithCupVerification(cdp, dice);

      const postSnap = await readViewingHandSnapshot(cdp);
      assert.equal(postSnap.turnPhase, 'action');
      const postTotalCards = postSnap.summary.players.reduce(
        (acc, p) => acc + p.resourceCount,
        0
      );
      if (postTotalCards > preTotalCards) {
        sawResourceIncrease = true;
        // Verify TopStatusBar DOM card counts match summary
        for (const p of postSnap.summary.players) {
          const domCardsText = await cdp.evaluate(
            `document.querySelector('[data-testid="status-cards-${p.playerId}"]')?.textContent ?? ''`
          );
          assert.ok(
            domCardsText.includes(String(p.resourceCount)),
            `TopStatusBar card count for ${p.playerId} must reflect ${p.resourceCount}`
          );
        }
      }

      // If this player now has >= 2 cards and didn't reorder yet, record snapshot
      if (expectedPlayer === 'red' && redOrderedPrefix.length >= 2) {
        assert.deepEqual(
          postSnap.cards.slice(0, redOrderedPrefix.length).map((c) => c.id),
          redOrderedPrefix,
          'Reordered Red hand order must persist after draw'
        );
      }
      handSnapshots[expectedPlayer] = postSnap.cards;

      await clickTestId(cdp, 'end-turn-btn');
    }

    assert.equal(
      sawResourceIncrease,
      true,
      'Expected at least one high-pip roll (6/8/5/9) to distribute resources'
    );

    // Back on Red's turn: verify reordered hand persisted across all 4 turn transitions!
    const redTurn2Snap = await readViewingHandSnapshot(cdp);
    assert.equal(redTurn2Snap.activePlayer, 'red');
    if (redOrderedPrefix.length >= 2) {
      assert.deepEqual(
        redTurn2Snap.cards.slice(0, redOrderedPrefix.length).map((c) => c.id),
        redOrderedPrefix,
        'Reordered Red hand must persist across full turn rotation'
      );
    }
    handSnapshots.red = redTurn2Snap.cards;

    // Advance Red to Blue (using a low roll [1,1] = 2) so Blue can roll 7 and steal!
    await rollWithCupVerification(cdp, [1, 1]);
    handSnapshots.red = (await readViewingHandSnapshot(cdp)).cards;
    await clickTestId(cdp, 'end-turn-btn');

    // Verify TopStatusBar active turn switched to Blue
    const blueActiveAttr = await cdp.evaluate(
      `document.querySelector('[data-testid="status-player-blue"]')?.getAttribute('data-active-turn')`
    );
    assert.equal(blueActiveAttr, 'true');
    console.log(
      '✓ R1/R2/R3: Non-7 distribution, persistent reorder, hover zoom & TopStatusBar verified'
    );

    // ---------------------------------------------------------
    // R1 + R2: Roll 7 -> Robber flow -> Zero-leak Card-Back Steal of index k
    // ---------------------------------------------------------
    let stoleVerified = false;
    for (let attempt = 0; attempt < 4 && !stoleVerified; attempt++) {
      const preSummary = await cdp.evaluate(
        `window.__CATAN_TEST_API__.getPublicStateSummary()`
      );
      const thiefId = preSummary.activePlayer;

      await rollWithCupVerification(cdp, [3, 4]); // sum = 7
      await handleRobberDiscardIfNeeded(cdp);

      const movePhase = await cdp.evaluate(
        `window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase`
      );
      assert.equal(movePhase, 'robber_move');

      // Prefer a #6 or #8 tile from robber-move-tile-select (highest chance of adjacent opponent settlements)
      const chosenTile = await cdp.evaluate(`((attemptIdx) => {
        const select = document.querySelector('[data-testid="robber-move-tile-select"]');
        if (!select) return null;
        const hotOpts = Array.from(select.options).filter((o) => o.textContent.includes('#6') || o.textContent.includes('#8'));
        const pick = hotOpts[attemptIdx % Math.max(1, hotOpts.length)] ?? select.options[0];
        if (pick) {
          select.value = pick.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        return pick?.value ?? null;
      })(${attempt})`);
      assert.ok(chosenTile, 'Expected destination tile in robber-move-tile-select');
      await clickTestId(cdp, 'robber-move-confirm-btn');

      const postMovePhase = await cdp.evaluate(
        `window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase`
      );
      if (postMovePhase !== 'robber_steal') {
        await clickTestId(cdp, 'end-turn-btn');
        continue;
      }

      // If multiple steal targets, pick first target button
      await cdp.evaluate(`(() => {
        const targetBtn = document.querySelector('[data-testid^="steal-target-"]');
        if (targetBtn) targetBtn.click();
      })()`);

      await waitFor(
        () =>
          cdp.evaluate(
            `document.querySelectorAll('[data-testid="steal-card-back"]').length > 0`
          ),
        3000,
        50,
        'steal-card-back elements'
      );

      // Strict DOM security audit on robber-steal-modal
      const modalAudit = await cdp.evaluate(`(() => {
        const modal = document.querySelector('[data-testid="robber-steal-modal"]');
        const backs = Array.from(document.querySelectorAll('[data-testid="steal-card-back"]'));
        return {
          html: modal.innerHTML,
          text: modal.textContent,
          backCount: backs.length,
          hasDataResource: Boolean(modal.querySelector('[data-resource]')),
        };
      })()`);
      assert.equal(
        modalAudit.hasDataResource,
        false,
        'robber-steal-modal must have zero [data-resource] attributes'
      );
      const lowered = `${modalAudit.html} ${modalAudit.text}`.toLowerCase();
      for (const word of [
        'wood',
        'brick',
        'sheep',
        'wheat',
        'ore',
        'lumber',
        'grain',
        'wool',
        '木材',
        '砖块',
        '羊毛',
        '小麦',
        '矿石',
        'rc-',
      ]) {
        assert.equal(
          lowered.includes(word),
          false,
          `robber-steal-modal leaked "${word}"`
        );
      }

      // Pick positional index k (k = 1 if >= 2 cards, else 0)
      const k = modalAudit.backCount > 1 ? 1 : 0;
      const preCounts = Object.fromEntries(
        preSummary.players.map((p) => [p.playerId, p.resourceCount])
      );

      await cdp.evaluate(
        `document.querySelectorAll('[data-testid="steal-card-back"]')[${k}].click()`
      );

      await waitFor(
        () =>
          cdp.evaluate(
            `window.__CATAN_TEST_API__.getPublicStateSummary().turnPhase === 'action'`
          ),
        3000,
        50,
        'returning to action after steal'
      );

      const postStealSnap = await readViewingHandSnapshot(cdp);
      const postCounts = Object.fromEntries(
        postStealSnap.summary.players.map((p) => [p.playerId, p.resourceCount])
      );
      assert.equal(
        postCounts[thiefId],
        preCounts[thiefId] + 1,
        'Thief resource count must increase by 1'
      );

      const victims = Object.keys(preCounts).filter(
        (id) => id !== thiefId && postCounts[id] === preCounts[id] - 1
      );
      assert.equal(victims.length, 1, 'Exactly one victim must lose 1 card');
      const victimId = victims[0];

      // Note: if any cards were discarded on the 7 roll, handSnapshots[victimId] may differ;
      // on turn 2 hands are < 7 so no discards occurred and exact k-th card matches!
      if (handSnapshots[victimId] && handSnapshots[victimId].length === preCounts[victimId]) {
        const expectedStolen = handSnapshots[victimId][k];
        const actualStolen = postStealSnap.cards[postStealSnap.cards.length - 1];
        assert.equal(
          actualStolen.id,
          expectedStolen.id,
          `Expected stolen card id ${expectedStolen.id} at index ${k}, got ${actualStolen.id}`
        );
        assert.equal(
          actualStolen.resource,
          expectedStolen.resource,
          `Expected stolen resource ${expectedStolen.resource}, got ${actualStolen.resource}`
        );
      }

      stoleVerified = true;
      console.log(
        `✓ R2: Robber steal modal zero-leak audit & positional card-back steal (index ${k} from ${victimId}) verified`
      );
    }

    assert.equal(
      stoleVerified,
      true,
      'Expected to trigger robber_steal on at least one #6/#8 tile'
    );
    assert.equal(
      pageErrors.length,
      0,
      `Uncaught page errors:\n${pageErrors.join('\n')}`
    );
    assert.equal(
      consoleErrors.length,
      0,
      `Console errors:\n${consoleErrors.join('\n')}`
    );
    console.log('✓ E2E suite completed with 0 page/console errors');
  } finally {
    if (cdp) {
      await cdp.close().catch(() => {});
    }
    if (chromeProc) {
      chromeProc.kill('SIGKILL');
    }
    await serverInfo.close().catch(() => {});
    await fs.rm(userDataDir, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
