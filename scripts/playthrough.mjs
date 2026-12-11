// Run: FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax project play scripts/playthrough.mjs --require-ui --json
// End-to-end Story Mode + 3D Miniature Diorama Overworld + Ch1 Tutorial + Lore Codex + PvE verification.
import assert from 'node:assert/strict';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function playthrough(play) {
  const button = (label) => play.page.getByRole('button', { name: new RegExp(label) });

  await play.step('menu-to-3d-overworld', async () => {
    await play.page.getByRole('heading', { name: 'CrownForge' }).waitFor({ timeout: 25_000 });
    await button('剧情模式').waitFor({ timeout: 20_000 });
    await button('剧情模式').click();

    await play.page.locator('[data-screen="overworld"]:not([hidden])').waitFor({ timeout: 15_000 });
    // Wait for 3D overworld engine state to settle into overworld3d
    await play.waitFor(
      (s) => s?.screen === 'overworld3d' || s?.['crownforge.overworld']?.screen === 'overworld3d',
      { timeout: 15_000 },
    );
    await play.wait(1200);
    await play.screenshot('overworld-3d-overview');

    // Focus Chapter 7 (Floating Sanctum Islands) and verify camera flight
    const ch7Btn = play.page.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: /圣堂/ }).first();
    if (await ch7Btn.count()) {
      await ch7Btn.click();
      await play.wait(1300);
      await play.screenshot('overworld-3d-sanctum');
    }

    // Focus Chapter 8 (Central Forgespire)
    const ch8Btn = play.page.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: /尖塔/ }).first();
    if (await ch8Btn.count()) {
      await ch8Btn.click();
      await play.wait(1300);
      await play.screenshot('overworld-3d-spire');
    }

    // Return to Chapter 1 (Untamed Basin) & open 1-1 briefing drawer
    const ch1Btn = play.page.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: /狂兽/ }).first();
    await ch1Btn.click();
    await play.wait(900);
  });

  await play.step('overworld-modals-and-lore-codex', async () => {
    // Open Pod Library modal
    await play.page.locator('[data-ui-action="ow-open-pods"]').click();
    await play.page.locator('[data-ui-part="ow-pods-modal"]:not([hidden])').waitFor({ timeout: 8_000 });
    await play.screenshot('overworld-pods-modal');
    await play.page.locator('[data-ui-part="ow-pods-modal"] [data-ui-action="ow-modal-close"]').click();

    // Open Crucible Lore Codex from Overworld and switch to 七族风物志 tab
    await play.page.locator('[data-ui-action="ow-open-lore"]').click();
    await play.page.locator('[data-screen="codex"]:not([hidden])').waitFor({ timeout: 8_000 });
    const loreTab = play.page.locator('[data-screen="codex"] button', { hasText: /七族风物志/ }).first();
    if (await loreTab.count()) {
      await loreTab.click();
      await play.wait(400);
    }
    await play.screenshot('codex-lore-encyclopedia');
    await play.page.locator('[data-screen="codex"] [data-ui-action="codex-back"]').click();
    await play.page.locator('[data-screen="overworld"]:not([hidden])').waitFor({ timeout: 8_000 });
  });

  await play.step('stage-1-1-dialogue-and-tutorial-battle', async () => {
    // Select stage 1-1 from quick-select strip
    const stage11Btn = play.page.locator('[data-ui-part="ow-stage-strip"] [data-stage-id="1-1"]').first();
    await stage11Btn.waitFor({ timeout: 8_000 });
    await stage11Btn.click();
    await play.page.locator('[data-ui-part="ow-stage-drawer"]:not([hidden])').waitFor({ timeout: 8_000 });
    await play.screenshot('overworld-stage-1-1-drawer');

    // Launch Stage 1-1 -> Pre-Battle Visual Novel Dialogue Theater
    await play.page.locator('[data-ui-action="ow-launch-stage"]').click();
    await play.page.locator('[data-ui-part="ow-dialogue-modal"]:not([hidden])').waitFor({ timeout: 8_000 });
    await play.screenshot('story-dialogue-1-1');

    // Advance one line then skip to battle
    await play.page.locator('[data-ui-action="ow-dlg-next"]').click();
    await play.wait(300);
    await play.page.locator('[data-ui-action="ow-dlg-skip"]').click();

    // Enter Stage 1-1 Battle with Spotlight Tutorial Coach!
    await play.page.locator('[data-screen="battle"]:not([hidden])').waitFor({ timeout: 12_000 });
    await play.wait(700);
    await play.screenshot('story-battle-1-1-tutorial');

    // Verify spotlight playable card exists and play 1 card
    const playable = play.page.locator('.b-hand-card.playable').first();
    assert.ok((await playable.count()) > 0, 'Stage 1-1 should have playable Logos scout cards immediately');
    await playable.click();
    await play.wait(300);
    const playBtn = play.page.locator('[data-battle-cmd="play"]').first();
    if (await playBtn.count()) {
      await playBtn.click();
      await play.wait(600);
    }
    // Resolve any target choice if Dual Bolt #124 was played
    for (let i = 0; i < 3; i++) {
      const target = play.page.locator('.b-creature.targetable').first();
      if (await target.count()) {
        await target.click();
        await play.wait(350);
      } else break;
    }
    await play.screenshot('story-battle-1-1-after-play');

    // Exit back to Overworld / Menu cleanly
    await button('退出').click();
    await play.wait(500);
  });

  const owState = await play.state();
  assert.ok(owState && (owState.screen || owState['crownforge.overworld']), 'crownforge.overworld projection should be registered');

  return {
    storyModeVerified: true,
    overworldProjection: owState,
  };
}
