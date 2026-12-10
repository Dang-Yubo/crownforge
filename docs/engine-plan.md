Need: Hearthstone-inspired ornate tavern-chest start screen titled CrownForge in crimson, mahogany brown, and burnished gold with KeyForge-inspired sculpted logo typography and five entries (story, PvP, PvE, decks, settings).
Use: Frontend UiAsset mounted with mountUi, with streamed SVG companion illustrations and icons (assets/ui/images/*.svg). Pointer lock stays closed so the menu keeps the cursor.
Entry: assets/ui/guide.ui.html, assets/ui/guide.ui.css, assets/ui/main-menu.ts, assets/ui/images/*.svg; assets/camera/camera.pack.ts calls setPointerLockAllowed(false). Skills: forgeax-engine-ui, forgeax-engine-app.
Proof: validateUiAuthoring passes with zero errors, dev server serves live UI, all SVG companions load, screenshots pass visual review, and all five entries + back navigation work.
Defer: Card gameplay loop, matchmaking, deck builder, settings persistence, and replacing the template 3D scene behind the menu.
Gap: None for the start screen. Each entry opens a themed placeholder panel until that mode is implemented.
