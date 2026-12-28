# CrownForge Story Campaign Harness Ledger (`feat/story-campaign`)

> **★ Narrative & World Map v2.0 Master Harness**: See [`docs/narrative-harness/00-INDEX-HARNESS.md`](narrative-harness/00-INDEX-HARNESS.md) for the complete v2.0 World Map Topography Blueprint (`01-world-map-blueprint.md` + rendered PNG sketches), Millennium Worldview & Faction Web (`02-worldview-and-factions.md`), Full Literary Script (`03-literary-script-full.md`), and 52-Stage Story-to-Level Mapping (`04-stage-level-mapping.md`).

## 1. Architecture, Decoupling Principle & Context Discipline
- **Core Coding Principle — Feature Decoupling & Isolation（功能解耦与独立性总纲）**:
  - **高内聚、低耦合**：每个功能模块（规则引擎、六次规则、回合叠加效果、卡牌处理器、远古圣物、环境法则、小游戏模式、UI 面板与动画）必须保持相对独立与边界清晰，通过显式窄接口（`assets/shared/*`、`CardEngineApi`、`ScenarioHook`、只读投影函数）协作，禁止跨模块直接耦合内部私有状态。
  - **修改隔离（零波及原则）**：修复 Bug 或新增功能时，严禁通过宽泛的全局开关或顺手改动牵连无关功能；任何参数、钩子或样式作用域都必须精确限定在所属功能边界内，确保「改一处、不伤他处」。
  - **灵活可扩展**：新增圣物、关卡机制、卡牌规则或 UI 区块时，应优先通过注册表/独立策略扩展而非在主循环堆砌耦合分支，并配合独立单元测试验证自身行为与回归安全。
- **Single Source of Truth**: `assets/shared/campaign-contracts.ts` (all cross-module types, 52-stage schema, 12 minigame IDs, `BattleMatchConfig`, `OverworldPortMessage`).
- **Rule**: Subagents read `campaign-contracts.ts` + their assigned files ONLY, fix all errors inside their own context via Gate A/B/C, and return <= 30-line summaries to the orchestrator.
- **Campaign Structure**: `7 Houses × 7 Stages (49) + Chapter 8 Forgespire (3) = 52 Stages`.
  - Chapter Order: `1 Untamed (start with 12-card Logos pod -> 1-2 rescue Bear adds Untamed 24-card) -> 2 Brobnar (unlock 3-house 36-card) -> 3 Shadows -> 4 Logos -> 5 Mars -> 6 Dis -> 7 Sanctum (Four Horsemen climax) -> 8 Central Forgespire (Left/Right/Core)`.

## 2. Difficulty Pacing Curve (Progressive + Undulating Relief)
- **Within every 7-stage chapter (`X-1..X-7`)**:
  - `X-1` Intro (Base `D`): gentle onboarding to chapter house & rule.
  - `X-2` Biome (`D + 0.5`): adds regional environment twist.
  - `X-3` Unlock (`D + 0.5`): story encounter, rewards permanent meta-system unlock (emotional high).
  - `X-4` Minigame (`D - 1` relief valley): off-framework PvZ-style fun break, instant dopamine.
  - `X-5` Elite (`D + 1.5` spike): smart Elite AI Lieutenant testing pod assembly & counterplay.
  - `X-6` Puzzle (`D` cerebral breather): deterministic 1-turn lethal / reverse puzzle with 1-click reset.
  - `X-7` Boss (`D + 2` climax): multi-phase Boss or high-spectacle Conveyor/Tug/Gravity climax.
- **Macro arc**: Ch1 (`1..3`) -> Ch2 (`3..5`) -> Ch3 (`4..6`) -> Ch4 (`5..7`) -> Ch5 (`6..8`) -> Ch6 (`7..9`) -> Ch7 (`8..10`, Four Horsemen) -> Ch8 (`8 -> 9 -> 10`).

## 3. Milestone Status & Verification Gates
- **Gate A** (fast sandbox-safe): `./node_modules/.bin/tsc --noEmit && FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax project check --json`
- **Gate B**: `./node_modules/.bin/vitest run tests/campaign-verify.test.ts` (validates 23 pods, 52 stage schemas, 1-1/1-2/2-1 progression, and deterministic golden solutions for all puzzles)
- **Gate C**: `FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax dev look --hide-ui true --json` visual self-review (orthographic relief and campaign UI)
- **Gate D**: `FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax project play scripts/playthrough.mjs --json` end-to-end acceptance

| Milestone | Scope / Owned Files | Status | Commit |
|:--|:--|:--|:--|
| M0 | Branch `feat/story-campaign`, `docs/engine-plan.md`, `docs/feedback.md`, `assets/shared/campaign-contracts.ts`, `docs/campaign-harness.md` | DONE | M0 commit |
| M1 | `assets/game/battle-types.ts`, `assets/game/decks.ts`, `assets/game/battle-engine.ts`, `assets/game/ai-player.ts` | DONE | M1 commit |
| M2-A | `assets/game/campaign/campaign-pods.ts`, `campaign-relics.ts`, `campaign-storage.ts`, `stages-ch1-4.ts` | DONE | M2 commit |
| M2-B | `assets/game/campaign/stages-ch5-8.ts`, `campaign-dialogues.ts`, `index.ts` | DONE | M2 commit |
| M3 | `assets/game/campaign/tutorial-coach.ts`, `minigame-modes.ts`, `tests/campaign-verify.test.ts` | DONE | M3 commit |
| M4 | `assets/overworld/*`, `assets/game.pack.ts`, `assets/world/world.pack.ts` | DONE | M4 commit |
| M5 | `assets/ui/overworld-hud.ts`, `main-menu.ts`, `battle-ui.ts`, `codex.ts`, `guide-controller.ts`, `guide.ui.html`, `guide.ui.css` | DONE | M5 commit |
| M6 | `scripts/playthrough.mjs`, full E2E screenshots & final branch polish | DONE | M6 commit |
| M7 | 21 custom-painted WebP art assets (`crucible-world-map`, 4 `cutscene-*`, 16 alpha-matted `bust-*`) + `guide.ui.html.meta.json` | DONE | M8 commit |
| M8 | Living Illustrated World Map (`overworld-hud.ts`), Comic Bubble Theater + Cutscenes, Hard-Locked Batch Tutorials + Animated Gauntlet Cursor (`battle-ui.ts`, `tutorial-coach.ts`), Asymmetric Boss Traits & Boons (`battle-engine.ts`) | DONE | M8 commit |
| M9 | 52-Stage Bespoke 3-Star Objectives + Cumulative Retro-Diff Rewards + Star Gates (`16★..115★`) + 10-Tier Star Road & Dual Relic Awakening + 3 Arcade Master Trials (`60★/95★/130★`) + Zero-Jargon Beginner Tutorial Overhaul (`1-1` pure creature -> `1-2` house/action -> `1-3` artifact/discard -> `1-5` upgrade/capture) | DONE | M9 commit |
