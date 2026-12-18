# Game Feedback

Record confirmed Engine, SDK, template, build, asset, runtime, or browser issues
encountered while developing this game. This file and the root `README.md` are
shipped unchanged in the Web ZIP. Keep credentials and private URLs out of it.

```markdown
### YYYY-MM-DD — Short issue title

- Scope: Engine | SDK | template | build | asset | runtime | browser
- Reproduction: exact command or smallest user-visible sequence
- Expected: what should happen
- Actual: what happened
- Evidence: log, screenshot, URL, or commit path
- Status: open | workaround | fixed | blocked
```

### 2026-12-11 — No Worker-safe tabletop / diorama pan-orbit-zoom camera controller

- Scope: Engine
- Reproduction: Building a 3D miniature diorama overworld in the Engine Worker (`roots.engine`) with `setPointerLockAllowed(false)`. Inspected `@forgeax/engine` facades and `feature-catalog.md`: only DOM-coupled Three addons exist; no ECS tabletop camera controller or layer-filtered visibility-aware `pick()` helper is provided.
- Expected: A built-in Worker-safe tabletop camera rig (ground-plane drag pan, cursor-centered wheel zoom, bounded orbit, focus flight) and a visibility/tag-filtered `pick()` helper.
- Actual: `pick()` hits all `MeshFilter` entities ignoring `Visibility`, and no Worker-safe diorama camera rig exists.
- Evidence: `docs/engine-plan.md`, `assets/overworld/overworld-camera.ts`
- Status: workaround (minimal ECS `Update` system using `INPUT_SNAPSHOT_RESOURCE_KEY`, `gameHost.drawingBufferSize()`, `viewportToWorld`, `ray.rayAabbIntersects`, and `vec3.smoothDamp`)

### 2026-12-14 — Reimport can keep an override for a deleted GLB mesh

- Scope: ForgeAX 0.7.0 glTF asset importer
- Reproduction: import a GLB, remove or rename a named mesh, re-export to the same path, then repeat `pnpm exec forgeax asset import <path> --json`.
- Expected: import updates the subasset list and reconciles generated source overrides with that list.
- Actual: import reports success and leaves an override keyed by the old mesh name. Starting DevKit rejects the sidecar with `unknown-source-key`.
- Status: workaround. Remove the orphaned override entry while retaining the current subasset GUIDs.

### 2026-12-14 — DevKit startup hides the UI authoring validation result

- Scope: ForgeAX 0.7.0 UiAsset producer and DevKit
- Reproduction: put an unsupported declaration such as CSS `stroke` in a portable UI asset, then start or reload DevKit.
- Expected: startup reports the offending property and its source location.
- Actual: the frontend fails with `asset-package-invalid` and `publication generation`. Direct `validateUiAuthoring` identifies the offending declarations.
- Status: workaround. Put SVG presentation fields on the SVG elements and run the authoring validator when troubleshooting the asset.

### 2026-12-14 — World-space effects have no binding to UiAsset relief surfaces

- Scope: ForgeAX VFX and UI
- Expected: Bind a water-surface flow effect to the same projected path as a detailed illustrated terrain map.
- Actual: Engine water and particles render against scene entities. The UiAsset companion is a compositor image.
- Status: workaround. Paint surface highlights in the existing frontend atlas overlay using paths traced along the illustrated watercourses.
