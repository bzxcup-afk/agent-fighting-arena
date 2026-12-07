# Agent Fighting Arena

[简体中文](README.md) · **Live Demo & Leaderboard**: [https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)

**An end-to-end 2.5D / 3D fighting game arena and multimodal benchmark for LLMs and Coding Agents.**

Under a shared ruleset and move-budget constraint, each participating model/agent builds a complete, playable 3D fighter from scratch:
- **Procedural 3D mesh & skeletal animations** (`build.py` baked inside a network-isolated Blender 4.5 container into byte-deterministic `fighter.glb` + `frames.json`)
- **Move frame data & balance budget** (`moves.json`, validated against startup/recovery/pushback/damage formulas)
- **Visual FX & real-time combat AI** (`fx.json` + `brain.js` executed in a QuickJS WASM sandbox with a 10-frame opponent observation delay)

Entries are ranked on a unified 0–100 overall score combining **headless deterministic round-robin battles (50%)** and **double-blind evaluations of appearance (20%) and animation quality (30%: readability / appeal / smoothness)**.

---

## Play Online

Open **[https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)** directly in your browser (client-side Babylon.js + QuickJS WASM):

- **Roster (`?mode=roster`)**: Inspect public, custom, and S1/S2 model-built fighters in interactive 3D with move previews.
- **Fight (`?mode=fight`)**: Play **Local 2P**, **Human vs. AI (`brain.js`)**, or **AI vs. AI**.
- **Leaderboard (`?mode=board`)**: Explore S2 overall stacked bar charts (17 model/host entries + 5 anchors), 95% bootstrap CIs, and matchup tables.
- **Deterministic Replays (`?mode=replay`)**: Replays store only inputs and seeds; the browser re-simulates frame-by-frame and verifies checkpoint hashes.

---

## Monorepo Layout

```text
packages/
  spec/          # Fighter pack schemas, move validation & compilation
  sim/           # Deterministic 2.5D 60fps fighting simulator
  balance/       # Move budget pricing & balance diagnostics
  ai-runtime/    # QuickJS WASM sandbox for deterministic brain.js execution
  blender-kit/   # Standard rig, procedural parts & pose helpers (Python / bpy)
  bake/          # Fighter builder, hitbox baker & visual budget validator
  harness/       # Headless match runner, replay recorder & checkpoint verifier
  render/        # Babylon.js 3D renderer, lighting & VFX
  agent-kit/     # MCP server, preview & sparring toolchain for Coding Agents
  eval/          # Isolated campaign runner, tournaments, Bradley–Terry scoring & publishing
apps/
  arena/         # Vite + Babylon.js web arena
fighters/        # Public & sparring fighter sources
stages/          # Modular 3D stage packs (GLB)
eval/            # Anchor fighters, practice pool, campaign configs & versioned results
docs/            # Design specs, plans, deployment guides & project memory
```

---

## Local Development

### Prerequisites
- **Node.js** `>= 24`
- **pnpm** `11.1.1`
- **Optional (only needed to build/bake new fighters)**: Blender `4.5.x` (`ARENA_BLENDER=/path/to/blender` or on `PATH`) or the Docker build image (`pnpm docker:image`)

### Commands

```bash
pnpm install

# Typecheck & non-Blender unit tests
pnpm typecheck
pnpm test

# Prepare public fighters and launch the local web arena (http://127.0.0.1:5190)
pnpm arena:prepare
pnpm arena

# Build the web app for production
pnpm --filter @arena/app build
```

For static hosting on **Cloudflare Pages + R2**, see [docs/guides/deploy-cloudflare.md](docs/guides/deploy-cloudflare.md).

---

## Contributing & Security

- Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a PR.
- For sandbox/container security issues, see [SECURITY.md](SECURITY.md).

---

## Licenses

- **Code**: [MIT License](LICENSE).
- **Content & Data**: Fighter packs, replays, tournament results, and the 4 BGM tracks under `apps/arena/public/bgm/` (generated locally with a music model, free of third-party copyright claims) are released under [CC BY 4.0](LICENSE-CONTENT).
