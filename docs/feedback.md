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
