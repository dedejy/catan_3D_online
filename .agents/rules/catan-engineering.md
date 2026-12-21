# Catan 3D Engineering Rules

These project-scoped rules are automatically active in every conversation for this repository. They combine lightweight `pstack`-style engineering discipline with Three.js performance guardrails.

## 1. Architecture & Separation of Concerns

- **Pure Game Logic (`src/catan/`)**: Keep board generation, graph topology, rules, turn state, trading, and scoring as pure TypeScript modules with **zero React or Three.js dependencies**. This keeps rules unit-testable and ready for future multiplayer server sharing.
- **3D Rendering (`src/catan/*Geometry.ts`, `src/components/CatanBoard3D.tsx`)**: Keep Three.js scene management, mesh builders, and raycasting cleanly separated from game state.
- **Plan Before Large Changes**: For multi-file features (e.g., dice/resources, turn engine, trading, multiplayer), briefly outline the data model and file changes before writing code.

## 2. Three.js Performance Guardrails (Low Heat / Cool CPU)

- **Render-on-Demand Only**: Never reintroduce an unconditional 60fps `requestAnimationFrame` loop when the scene is idle. Render only on camera movement (`OrbitControls` `change`), active hover/selection transitions, or when `autoRotate` is explicitly enabled. Stop rendering when `document.hidden` is true.
- **No Per-Frame CPU Vertex Loops**: Never mutate high-vertex meshes (like ocean grids) every frame on the CPU. Prefer compact low-triangle meshes and procedural textures.
- **Static Shadow Map Updates**: Keep `renderer.shadowMap.autoUpdate = false` and set `renderer.shadowMap.needsUpdate = true` only when tiles, tokens, buildings, or roads change. Keep shadow map size ≤ `1024×1024`, `devicePixelRatio` capped at `1.5`, and `powerPreference: 'default'`.
- **No GPU Memory Leaks**: Always dispose geometries, materials, and `CanvasTexture` instances when clearing or unmounting 3D groups.

## 3. Internationalization (20 Languages)

- Never hardcode user-facing UI strings directly in `src/App.tsx`.
- Every new UI label, button, tooltip, or status message must be added to all 20 languages in `src/i18n/translations.ts`.

## 4. Verification & Deployment Discipline

- **Always Verify Before Finishing**: Run `npm run build` (`tsc -b && vite build`) after every code change and resolve all TypeScript and bundle errors before reporting done.
- **Test Game Rules**: When implementing gameplay mechanics (dice rolls, resource distribution, robber, longest road, largest army, trading), add unit tests for the pure logic and verify they pass.
- **GitHub Pages Deployment**: Deploy static builds by pushing `dist/` (with `.nojekyll` and `base: './'`) to the `gh-pages` branch. Do not push `.github/workflows/` unless the user's GitHub token includes the `workflow` scope.

## 5. Lessons Learned (Append New Corrections Here)

- **Ocean & CPU Heat**: Replacing the 3,872-triangle per-frame animated ocean grid with a 36-triangle radial gradient lagoon disc + render-on-demand loop eliminated idle CPU/GPU heat.
- **Art Style Preferences**:
  - Pasture (Sheep) & Forest: User loves the clean meadow + sheep + fence and layered pine trees; avoid lumpy green blobs on pasture.
  - Wheat (Fields): Bright yellow base with low rectangular crop rows + harvested gaps holding round hay bales (no yellow cones).
  - Hills (Brick): Boxy terraced clay quarry + brick kiln + neat red brick stacks (no pointed brown pyramids).
  - Mountains (Ore): Snow-capped peaks framing a stone quarry with crane + rock-filled haul truck.
  - Desert: Sculpted sand dune ridges + sandstone rocks with mineral veins (no flattened spheres).
  - Buildings: Tier 1 = multi-element miniature village cluster; Tier 2 = walled metropolis with dense blocks and tall twin spires.
