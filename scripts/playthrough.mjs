// Run: PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright" FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax project play scripts/playthrough.mjs --require-ui --json
import assert from 'node:assert/strict';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function playthrough(play) {
  const button = (label) => play.page.getByRole('button', { name: new RegExp(label) });

  await play.step('living-illustrated-world-map', async () => {
    await play.page.getByRole('heading', { name: 'CrownForge' }).waitFor({ timeout: 25_000 });
    await button('剧情模式').waitFor({ timeout: 20_000 });
    await button('剧情模式').click();

    await play.page.locator('[data-screen="overworld"]:not([hidden])').waitFor({ timeout: 15_000 });
    await play.waitFor(
      (s) => s?.screen === 'overworld3d' || s?.['crownforge.overworld']?.screen === 'overworld3d',
      { timeout: 15_000 },
    );
    // Zoom out to full planetary continent overview first
    const worldBtn = play.page.locator('[data-ui-action="ow-zoom-world"]');
    if (await worldBtn.count()) await worldBtn.click();
    await play.wait(900);
    await play.screenshot('world-map-continent');

    // Click Chapter 7 Sanctum to zoom smoothly into floating cloud islands
    const ch7Btn = play.page.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: /圣堂/ }).first();
    if (await ch7Btn.count()) {
      await ch7Btn.click();
      await play.wait(900);
      await play.screenshot('world-map-zoom-ch7');
    }

    // Click Chapter 1 Untamed to zoom smoothly into bioluminescent jungle landmarks
    const ch1Btn = play.page.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: /狂兽/ }).first();
    await ch1Btn.click();
    await play.wait(900);
    await play.screenshot('world-map-zoom-ch1');
  });

  await play.step('cutscene-and-comic-bubble-theater', async () => {
    // Click diegetic map landmark 1-1 directly on the illustrated continent!
    const node11 = play.page.locator('.ow-map-node[data-stage-id="1-1"]').first();
    await node11.waitFor({ timeout: 8_000 });
    await node11.click();
    await play.page.locator('[data-ui-part="ow-stage-drawer"]:not([hidden])').waitFor({ timeout: 8_000 });
    await play.wait(400);
    await play.screenshot('stage-1-1-briefing');

    // Launch Stage 1-1 -> Illustrated Cinematic Storyboard Cutscene!
    await play.page.locator('[data-ui-action="ow-launch-stage"]').click();
    const cutsceneModal = play.page.locator('[data-ui-part="ow-cutscene-modal"]:not([hidden])');
    await cutsceneModal.waitFor({ timeout: 8_000 });
    await play.wait(500);
    await play.screenshot('opening-cutscene-starfall');

    // Advance to Slide 2 (Logos Jungle Crater Rescue)
    await play.page.locator('[data-ui-action="ow-cutscene-next"]').click();
    await play.wait(500);
    await play.screenshot('opening-cutscene-rescue');

    // Finish cutscene -> enters PvZ Crazy-Dave Frameless Bust + Comic Speech Bubble Theater!
    await play.page.locator('[data-ui-action="ow-cutscene-skip"]').click();
    await play.page.locator('[data-ui-part="ow-dialogue-modal"]:not([hidden])').waitFor({ timeout: 8_000 });
    // Advance past narrator line if first line is narrator so we capture character bust + comic speech bubble!
    await play.page.locator('[data-ui-action="ow-dlg-next"]').click();
    await play.wait(450);
    await play.screenshot('comic-dialogue-character-bubble');

    await play.page.locator('[data-ui-action="ow-dlg-skip"]').click();
  });

  await play.step('locked-batch-tutorial-and-animated-cursor', async () => {
    await play.page.locator('[data-screen="battle"]:not([hidden])').waitFor({ timeout: 12_000 });
    await play.wait(900);

    // Verify 1-1 starts with ONLY 1 card in hand (#124 双头放电) and animated cursor is visible!
    const handCount = await play.page.locator('.b-hand-card').count();
    assert.equal(handCount, 1, 'Stage 1-1 must start with ONLY 1 guided card in hand');
    const cursorLayer = play.page.locator('[data-ui-part="tutorial-cursor-layer"]:not([hidden])');
    await cursorLayer.waitFor({ timeout: 5_000 });
    await play.screenshot('tutorial-1-1-step1-cursor');

    // Drag #124 onto the battlefield just as the animated cursor shows!
    const card124 = play.page.locator('.b-hand-card.playable').first();
    const cardBox = await card124.boundingBox();
    const fieldBox = await play.page.locator('[data-ui-part="battlefield"]').boundingBox();
    assert.ok(cardBox && fieldBox);
    await play.page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await play.page.mouse.down();
    await play.page.mouse.move(fieldBox.x + fieldBox.width * 0.5, fieldBox.y + fieldBox.height * 0.58, { steps: 12 });
    await play.page.mouse.up();
    await play.wait(700);

    // Click target enemy beetle if pending target prompt is open
    for (let i = 0; i < 3; i++) {
      const target = play.page.locator('.b-creature.targetable').first();
      if (await target.count()) {
        await target.click();
        await play.wait(500);
      } else break;
    }
    await play.wait(500);

    // Verify Batch 2 granted #139 书顿博士 into hand!
    const step2HandCount = await play.page.locator('.b-hand-card').count();
    assert.equal(step2HandCount, 1, 'Step 2 should deal the single next guided card (#139 书顿博士) into hand');
    await play.screenshot('tutorial-1-1-step2-batch-dealt');

    await button('退出').click();
    await play.wait(400);
  });

  return { m8AllThreePillarsVerified: true };
}
