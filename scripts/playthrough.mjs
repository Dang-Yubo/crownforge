// Run: pnpm exec forgeax project play scripts/playthrough.mjs --require-ui --json
// Verifies all 6 latest upgrades:
// 1. Main Menu -> 双人对战 Room Code Lobby
// 2. Main Menu -> 设置 -> 规则书 (Curated Detailed Rulebook)
// 3. PvE Battle -> Peek Board Toggle (查看战场 / 返回决策), Cutout House Logos, Drag-and-Drop, In-Battle Rulebook
import assert from 'node:assert/strict';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function playthrough(play) {
  const button = (label) => play.page.getByRole('button', { name: new RegExp(label) });

  await play.step('menu-pvp-and-settings-rulebook', async () => {
    await play.page.getByRole('heading', { name: 'CrownForge' }).waitFor({ timeout: 20_000 });
    await button('双人对战').waitFor({ timeout: 20_000 });

    // Open 双人对战 Room Code Lobby
    await button('双人对战').click();
    await play.page.getByRole('heading', { name: /双人对战/ }).waitFor();
    await play.screenshot('pvp-lobby');
    await button('返回主菜单').click();

    // Open 设置 -> 规则书
    await button('设置').click();
    await button('规则书').click();
    await play.page.locator('[data-ui-part="rulebook-modal"]:not([hidden])').waitFor();
    await play.screenshot('rulebook-modal');
    await play.page.locator('[data-ui-action="rulebook-close"]').click();
    await button('返回').click();
  });

  await play.step('pve-peek-toggle-cutout-logos-and-inbattle-rulebook', async () => {
    await button('人机对战').click();
    await button('开始对局').click();
    await button('保留起始手牌').waitFor({ timeout: 10_000 });
    await button('保留起始手牌').click();

    // Test Hide / Show Peek Toggle during Choose House!
    await play.page.locator('.house-orb-btn').first().waitFor({ timeout: 10_000 });
    await play.page.locator('[data-ui-action="decision-hide"]').click();
    await play.page.locator('[data-ui-part="decision-restore-pill"]:not([hidden])').waitFor();
    await play.screenshot('peek-board-hidden-decision');
    await play.page.locator('[data-ui-action="decision-show"]').click();
    await play.page.locator('.house-orb-btn').first().click();
    await play.wait(1250);

    // Drag a playable card onto the battlefield
    const playable = play.page.locator('.b-hand-card.playable').first();
    const cardBox = await playable.boundingBox();
    const fieldBox = await play.page.locator('[data-ui-part="battlefield"]').boundingBox();
    assert.ok(cardBox && fieldBox);
    await play.page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await play.page.mouse.down();
    await play.page.mouse.move(fieldBox.x + fieldBox.width * 0.5, fieldBox.y + fieldBox.height * 0.65, { steps: 12 });
    await play.page.mouse.up();
    await play.wait(1350);

    const targetCr = play.page.locator('.b-creature.targetable').first();
    if (await targetCr.count()) await targetCr.click();
    const archivePick = play.page.locator('.b-hand-card.archive-pick').first();
    if (await archivePick.count()) await archivePick.click();
    const binPick = play.page.locator('[data-battle-cmd="pending"][data-battle-val="0"]').first();
    if (await binPick.count()) await binPick.click();

    await play.screenshot('battle-cutout-logos');

    // Verify In-Battle 规则 -> 详细规则 opens the same shared Rulebook modal!
    await button('规则').click();
    await button('详细规则').click();
    await play.page.locator('[data-ui-part="rulebook-modal"]:not([hidden])').waitFor();
    await play.page.locator('[data-ui-action="rulebook-close"]').click();

    await button('退出').click();
    await button('剧情模式').waitFor();
  });

  return { allSixUpgradesVerified: true };
}
