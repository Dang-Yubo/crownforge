# CrownForge engine plan

| Need | Engine capability | Entry point | Limit / evidence |
| --- | --- | --- | --- |
| One relief atlas with close inspection | Continuous 2D environment illustration, ForgeAX UI asset companions | `assets/ui/images/story/forgespire-atlas.webp`, `assets/ui/story-atlas-layout.json` | Bridges, ferry slips and lift landings establish the crossings. Chapter trails trace visible ground and deck sections, with breaks at cover, water and changes of level. |
| Direct interaction with individual sites | ForgeAX UiAsset image companions and native landmark buttons | `assets/ui/overworld-hud.ts`, `assets/ui/story-atlas-layout.json`, `assets/ui/guide.ui.css` | Hit areas follow painted locations. The next challenge flies a pennant. Chapter close-ups reveal ink-brush place names. Completed sites carry a progress seal. |
| Waterfall, spray, embers and canopy life | Existing 2D atlas overlay in the ForgeAX UI | `assets/ui/story-atlas-fx.ts` | Gap: world-space ForgeAX VFX cannot bind to a projected UI companion. Restrict Canvas highlights to watercourses traced on the finished illustration. Honor reduced motion and pause when hidden. |
| Campaign lifecycle and acceptance | `GameHost.port`, `gameHost.gameProjection.registerRead`, ForgeAX DevKit | `assets/overworld/overworld.pack.ts`, `scripts/playthrough.mjs` | The projection reports campaign navigation and progress. Real input verifies map and battle entry. |
| Existing battle rules and campaign save | Existing TypeScript gameplay and frontend UI | `assets/game/battle-engine.ts`, `assets/game/campaign/` | Verify campaign rules and enter the opening tutorial through the new relief. |

The v4 position sketch and elevation profile in `docs/narrative-harness/` establish the relative heights and chapter entrances. Use the final story in 00–04 for the route from the wreck on the forest–Logos border, through the harbor railway and Mars mine, to the ascent above Dis. Stage hit areas, chapter views and environmental effects in `story-atlas-layout.json` refer to percentages of the complete image, measured from its upper-left corner.
