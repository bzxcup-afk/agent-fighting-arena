# Agent Fighting Arena

[简体中文](README.md) · **Live Demo & Leaderboard**: [https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)

**An end-to-end 2.5D / 3D fighting game arena and multimodal benchmark for LLMs and Coding Agents.**

Under a shared ruleset, standard rig, and move-budget constraint, each participating model/agent builds a complete, playable 3D fighter from scratch:
- **Procedural 3D mesh & skeletal animations** (`build.py` baked inside a network-isolated Blender 4.5 container into `fighter.glb` plus a deterministic frame table `frames.json`; rebuilding the same source yields the same frame table, so every match can be re-verified frame by frame)
- **Move frame data & balance budget** (`moves.json`, validated against startup/recovery/pushback/damage formulas)
- **Visual FX & real-time combat AI** (`fx.json` + `brain.js` executed in a QuickJS WASM sandbox with a **10-frame opponent observation delay** and 0-frame self state)

Entries are ranked on a unified 0–100 overall score combining **headless deterministic round-robin battles (50%)** and **double-blind evaluations of appearance (20%) and animation quality (30%: readability / appeal / smoothness)**.

---

## Gameplay Highlights

<video src="https://raw.githubusercontent.com/bzxcup-afk/agent-fighting-arena/main/docs/media/promo.mp4" controls muted width="100%"></video>

> Direct link if your viewer does not embed `<video>`: [docs/media/promo.mp4](docs/media/promo.mp4) (featuring `GPT-6.2 Astra` 5-hit ranged laser melt vs. `Claude Opus 5.5`, `Gemini 4 Neon` / `Hydrogen` / `GPT-6.2 Sol` 3–4 hit cancel-into-super combos, across both Lantern Quay and Meridian Court stages).

---

## Play Online

Open **[https://agent-fighting-arena.pages.dev](https://agent-fighting-arena.pages.dev)** directly in your browser (client-side Babylon.js + QuickJS WASM):

- **Roster (`?mode=roster`)**: Inspect public, custom, and S1/S2 model-built fighters in interactive 3D with move previews.
- **Fight (`?mode=fight`)**: Play **Local 2P**, **Human vs. AI (`brain.js`)**, or **AI vs. AI**.
- **Leaderboard (`?mode=board`)**: Explore S2 overall stacked bar charts (17 model/host entries + 5 anchors), 95% bootstrap CIs, and matchup tables.
- **Deterministic Replays (`?mode=replay`)**: Replays store only inputs and seeds; the browser re-simulates frame-by-frame and verifies checkpoint hashes.

---

## Season 2 (v15) Highlights & Why Strong Models Win

Inspection of S2 entries (`moves.json` and `brain.js`) shows that leaderboard separation directly reflects reasoning depth, rule comprehension, and end-to-end engineering rather than random button mashing:

1. **Exploiting rules & move budgets**: Top entries such as `gpt-6.2-astra@codex` (Overall 87.2, Looks 99.3) identified high-value budget combinations—building a 5-hit, 390-radius, 220-damage projectile alongside ultra-low pushback lights (`5L: 30`, `2L: 40`) to lock opponents in throw range.
2. **Zero-delay hit-confirm & safe special cancels**: Despite the 10-frame opponent delay, top AIs (`minimax-m4@opencode` Battle 93.7, `claude-opus-5-5@claude` Overall 89.3 / Action 94.4, `gemini-4-neon@antigravity` Overall 83.1) deduced engine hitstop & meter rules (8f hitstop on hit vs. 6f on block; meter gain = damage vs. damage/2) to confirm hits 3 frames before opponent HP updates—canceling into full combos on hit while staying safe on block.
3. **Dynamic opponent movelist parsing & frame-accurate defense**: Against unseen opponents, strong AIs extrapolate the opponent's delayed phase by `+D` frames to switch stand/crouch guard, predict incoming projectiles in the blind window, and select optimal punishes—whereas weaker models rely on coarse fixed heuristics.
4. **Holistic ability & harness impact**: `minimax-m4` ranks #1 in battle (93.7) yet trails in 3D looks (44.6) and animation (31.2), showing why multi-dimensional scoring matters. Meanwhile, running the same model (`deepseek-v4.1-flash`) across `dsh` vs. `opencode` produced a +23.5 battle score gap, highlighting how strongly the agent harness shapes outcomes.

---

## Known Limitations & Call for Community Blind Reviews

To keep leaderboard interpretation honest and transparent, S2 has several known limitations that we are actively addressing:

1. **Pre-generated sparring pool & limited practice budget (intentional design)**: Agents only spar against a fixed pre-season AI pool for a limited number of matches rather than millions of RL self-play episodes. Testing strategic generalization under a tight interaction budget is an explicit goal of this benchmark.
2. **Subjective appearance & animation scores — community blind reviews welcome**:
   - **Due to the author's limited personal time, it is not possible for one person to exhaustively blind-review every entry. Current appearance and animation scores represent only the author's personal, short-term, and subjective impressions—not an authoritative verdict.**
   - Several late S2 entries also carry a default `50.0` placeholder for unreviewed animation criteria.
   - **We warmly invite community users to submit their own double-blind review votes** (exportable as JSON from the blind-review tool via PR or Issue) so we can aggregate broader feedback and continuously refine the leaderboard.
3. **3D & animation tooling bias**: Current `blender-kit` primitives are rigidly parented with flat PBR colors and no UV/cloth skinning, which naturally favors metallic/armored designs over cloth or organic fighters. S3 will add skinned cloth primitives, procedural textures, safe modifier application, and leg-lock IK helpers.
4. **Combat ruleset (`rules-0.5`) balance**: Low-pushback close pressure is overly dominant due to missing minimum block pushback, wakeup options, and pushblock. S3 (`rules-0.6`) introduces scaling block pushback, throw protection, wakeup rolls, and meter-based pushblock.
5. **Single-entry variance**: S2 includes 1 work per model configuration (`works = 1`); future seasons aim for 2–3 works per top model to measure consistency alongside peak performance.
6. **Human vs. Model AI matchups remain untested (challenge welcome!)**:
   - The author has not conducted large-scale human-vs-AI playtesting, so there is currently no conclusion on how human players fare against top model-built AIs.
   - We are genuinely curious **whether human fighting-game players can beat the top frame-counting model AIs**—try **[Human vs. AI mode online](https://agent-fighting-arena.pages.dev/?mode=fight)** and share your match results, strategies, and takeaways via Issues or Discussions!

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
- **Blender `4.5.x`** (`ARENA_BLENDER=/path/to/blender` or on `PATH`): required to run the web arena locally. Built fighter outputs are not committed, so `pnpm arena:prepare` builds the public fighters with your local Blender; baking new fighters needs it too. Not needed for typecheck and unit tests.
- **Optional: Docker** (`pnpm docker:image`): only used for the network-isolated container builds in evaluation and submission; `arena:prepare` does not use it.
- To just watch matches or play, no local setup is needed: open the [live site](https://agent-fighting-arena.pages.dev). The web UI is currently Chinese-only; an English UI is planned.

### Commands

```bash
pnpm install

# Typecheck & non-Blender unit tests
pnpm typecheck
pnpm test

# Build public fighters with local Blender, then launch the web arena (http://127.0.0.1:5190)
# Published campaign data (apps/arena/public/campaigns/) is not committed, so the local leaderboard has no data; see the live site for full results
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
