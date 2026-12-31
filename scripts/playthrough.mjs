// Run: PLAYWRIGHT_BROWSERS_PATH="$HOME/Library/Caches/ms-playwright" FORGEAX_HISTORY_DIR=.forgeax/history ./node_modules/.bin/forgeax project play scripts/playthrough.mjs --require-ui --json
import assert from 'node:assert/strict';

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function playthrough(play) {
  const button = (label) => play.page.getByRole('button', { name: new RegExp(label) });

  await play.step('workshop-vault', async () => {
    const { page } = play;
    const key = 'crownforge:campaign:v1';
    const read = () => page.evaluate((k) => JSON.parse(localStorage.getItem(k)), key);
    await page.getByRole('heading', { name: 'CrownForge' }).waitFor({ timeout: 25_000 });
    const previous = await read();
    try {
      // Isolate the 4-3 fixture from the fresh-save campaign journey below.
      await page.evaluate((k) => {
        const clearedStages = {};
        for (let chapter = 1; chapter <= 4; chapter++) {
          for (let i = 1; i <= (chapter === 4 ? 3 : 7); i++) {
            clearedStages[`${chapter}-${i}`] = { stars: 3, bestTurns: 6, clears: 1 };
          }
        }
        localStorage.setItem(k, JSON.stringify({
          version: 1, crystalAmber: 50, clearedStages,
          unlockedSystems: ['codex-lore', 'amber-workshop', 'arcade-hall', 'pod-tuner'],
        }));
      }, key);
      await button('剧情模式').click();
      const workshop = page.locator('[data-ui-action="ow-open-workshop"]');
      const close = page.locator('[data-ui-part="ow-workshop-modal"] [data-ui-action="ow-modal-close"]');
      const slots = page.locator('.vault-card');
      const claim = page.locator('[data-ui-action="ow-claim-crate"]');
      const openCodex = async () => {
        await page.locator('[data-ui-action="ow-open-lore"]').click();
        await page.locator('[data-codex-tab="cards"]').click();
      };
      const tile = n => page.locator(`.card-tile[data-card-number="${n}"]`);
      const back = page.locator('[data-ui-action="codex-back"]');
      await openCodex();
      assert.equal(await page.locator('.card-tile').count(), 370);
      await tile('110').click();
      assert.ok(await page.locator('[data-ui-part="detail-art"]').isVisible());
      await tile('002').click();
      assert.equal(await page.locator('[data-ui-part="detail-art"]').getAttribute('src'), null);
      assert.ok(await page.locator('[data-ui-part="detail-sealed"]').isVisible());
      assert.equal(await tile('002').locator('.tile-rarity').textContent(), '★ 史诗');
      await play.screenshot('codex-unseen');
      await back.click();
      await workshop.click();
      await page.locator('[data-shop-tab="crate"]').click();
      assert.deepEqual(await page.locator('.vault-odds span').allTextContents(), ['●普通 70%', '◆稀有 25%', '★史诗 5%']);
      const buy = page.locator('[data-ui-action="ow-buy-crate"]');
      assert.match(await buy.textContent(), /5 选 3/);
      assert.match(await page.locator('.vault-mastery').textContent(), /新卡保底 1 张/);
      await play.wait(320);
      await play.screenshot('vault-preview');
      await buy.click();
      const paid = await read();
      assert.equal(paid.crystalAmber, 0);
      assert.deepEqual(paid.ownedBonusCards, []);
      assert.equal(new Set(paid.pendingVaultCrate.cards).size, 5);
      assert.equal(paid.pendingVaultCrate.pickCount, 3);
      await play.wait(350);
      await play.screenshot('vault-ignite');
      await play.wait(1350);
      assert.equal(await slots.locator('.vault-front img').count(), 0);
      await slots.first().hover();
      await play.wait(600);
      await play.screenshot('vault-backs');
      await slots.first().click();
      await close.click();
      await openCodex();
      for (const [i, number] of paid.pendingVaultCrate.cards.entries()) {
        await tile(number).click();
        assert.equal(await page.locator('[data-ui-part="detail-art"]').isVisible(), i === 0);
      }
      await back.click();
      await workshop.click();
      assert.equal(await slots.locator('.vault-front img').count(), 1);
      assert.ok(await claim.isHidden());
      await slots.nth(1).click();
      await page.locator('.vault-flip-all').click();
      await claim.waitFor({ state: 'visible' });
      assert.ok(await claim.isDisabled());
      await slots.nth(1).hover();
      await page.mouse.down();
      await page.locator('.vault-magnifier img').waitFor({ state: 'visible', timeout: 3000 });
      await page.mouse.up();
      assert.equal(await page.locator('.vault-card.is-selected').count(), 0);
      assert.ok(await page.locator('.vault-magnifier').isHidden());
      await slots.nth(1).click();
      await slots.nth(2).click();
      assert.ok(await claim.isDisabled());
      await slots.nth(3).click();
      assert.ok(await claim.isEnabled());
      await slots.nth(3).click();
      assert.ok(await claim.isDisabled());
      await slots.nth(3).click();
      await slots.locator('.vault-front img').evaluateAll((imgs) => Promise.all(imgs.map((img) => img.decode())));
      await play.wait(400);
      await play.screenshot('vault-choice');
      const viewport = page.viewportSize();
      try {
        await page.setViewportSize({ width: 390, height: 844 });
        await play.wait(350);
        await play.screenshot('vault-portrait');
      } finally {
        if (viewport) await page.setViewportSize(viewport);
      }
      await claim.click();
      const received = await read();
      assert.deepEqual(received.ownedBonusCards, paid.pendingVaultCrate.cards.slice(1, 4));
      assert.deepEqual(received.seenCardNumbers.sort(), [...paid.pendingVaultCrate.cards].sort());
      assert.equal(received.pendingVaultCrate, undefined);
      await play.wait(950);
      await play.screenshot('vault-reward');
      await close.click();
      // Receive a third copy of #347 through a fixed reward, outside the random pool.
      await page.evaluate((k) => {
        const save = JSON.parse(localStorage.getItem(k));
        save.ownedBonusCards = ['347', '347'];
        localStorage.setItem(k, JSON.stringify(save));
      }, key);
      await page.locator('[data-ui-action="ow-open-starroad"]').click();
      await page.locator('[data-claim-chest="1"]').click();
      const receipt = page.locator('[data-ui-part="ow-overflow"]');
      await receipt.waitFor({ state: 'visible', timeout: 3000 });
      assert.match(await receipt.textContent(), /已满 2 张 · 超出的 1 张自动分解/);
      assert.match(await receipt.textContent(), /\+50 晶珀/);
      assert.equal((await read()).crystalAmber, 350);
      await play.wait(400);
      await play.screenshot('vault-extra-card');
      await play.wait(1350);
      await play.screenshot('vault-overflow');
      await receipt.locator('button').click();
      await page.locator('[data-ui-part="ow-starroad-modal"] [data-ui-action="ow-modal-close"]').click();
      await workshop.click();
      await page.locator('[data-shop-tab="crate"]').click();
      await buy.click();
      await close.click(); // Interrupt the opening animation after payment.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await workshop.click();
      await page.locator('.vault-flip-all').click();
      for (const i of [0, 1, 2]) await slots.nth(i).click();
      await claim.click();
      assert.equal((await read()).crystalAmber, 300);
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await close.click();
      await page.locator('[data-ui-action="ow-back-menu"]').click();
    } finally {
      await page.evaluate(({ key, previous }) => {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(previous));
      }, { key, previous });
    }
  });

  await play.step('campaign-landmark-stars', async () => {
    const { page } = play;
    const key = 'crownforge:campaign:v1';
    const previous = await page.evaluate(k => localStorage.getItem(k), key);
    const clearedStages = {};
    for (let ch = 1; ch <= 8; ch++) {
      for (let n = 1; n <= (ch === 8 ? 3 : 7); n++) {
        const id = ch + '-' + n;
        clearedStages[id] = { stars: id === '6-1' ? 1 : id === '6-7' ? 2 : 3, bestTurns: 5, clears: 1 };
      }
    }
    try {
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.evaluate(({ key, clearedStages }) => {
        localStorage.setItem(key, JSON.stringify({ version: 1, collectionVersion: 2, clearedStages }));
      }, { key, clearedStages });
      await button('剧情模式').click();
      const ribbon = page.locator('[data-ui-part="ow-chapter-ribbon"] button');
      const active = page.locator('.ow-map-node.is-active-chapter');
      assert.equal(await page.locator('.ow-frontier-marker').count(), 0, 'No next challenge after the final clear');
      for (const ch of [1, 2, 3, 4, 5, 7, 8, 6]) {
        await ribbon.nth(ch - 1).click();
        await page.locator('[data-ui-part="ow-map-zoom-val"]', { hasText: ch === 7 ? '205%' : '185%' }).waitFor();
        await play.wait(80);
        const labels = await active.evaluateAll(nodes => nodes.map(node => {
          const site = node.getBoundingClientRect();
          const heading = node.querySelector('.ow-node-heading').getBoundingClientRect();
          const stars = node.querySelectorAll('.ow-node-stars i');
          const targets = [node, node.querySelector('.ow-node-seal'), node.querySelector('.ow-node-name'), ...stars];
          const reachable = targets.every(el => {
            const b = el.getBoundingClientRect();
            if (!b.width) return el.classList.contains('ow-node-name');
            return node.getRootNode().elementFromPoint(b.x + b.width/2, b.y + b.height/2)?.closest('.ow-map-node') === node;
          });
          return { id: node.dataset.stageId, number: node.querySelector('.ow-node-seal').textContent,
            stars: stars.length, below: stars[0]?.getBoundingClientRect().top >= heading.bottom - 4,
            belowSite: heading.top >= site.bottom - 1, reachable };
        }));
        assert.equal(labels.length, ch === 8 ? 3 : 7);
        for (const label of labels) {
          assert.equal(label.number, label.id.split('-')[1]);
          assert.equal(label.stars, clearedStages[label.id].stars);
          assert.ok(label.below && label.reachable, 'Check label and landmark placement for ' + label.id);
          if (label.id === '7-6') assert.ok(label.belowSite, 'The cathedral entrance label belongs below the doorway');
        }
      }
      await play.screenshot('world-map-earned-stars');
      await page.locator('[data-stage-id="6-7"] .ow-node-stars').click();
      assert.equal(await page.locator('[data-ui-part="ow-drawer-id"]').textContent(), '6-7');
      await page.locator('[data-ui-action="ow-drawer-close"]').click();
      await page.locator('[data-ui-action="ow-back-menu"]').click();
    } finally {
      await page.evaluate(({ key, previous }) => {
        if (previous === null) localStorage.removeItem(key);
        else localStorage.setItem(key, previous);
      }, { key, previous });
      await page.emulateMedia({ reducedMotion: 'no-preference' });
    }
  });

  await play.step('campaign-atlas', async () => {
    const page = play.page;
    const screen = page.locator('[data-screen="overworld"]:not([hidden])');
    const map = screen.locator('[data-ui-part="ow-map-transform"]');
    const mapImage = map.locator('[data-ui-part="ow-map-img"]');
    const worldButton = screen.locator('[data-ui-action="ow-zoom-world"]');
    const chapter = (name) => screen.locator('[data-ui-part="ow-chapter-ribbon"] button', { hasText: name });
    const state = { read: 'crownforge.overworld', timeoutMs: 20_000 };

    await page.getByRole('heading', { name: 'CrownForge' }).waitFor({ timeout: 25_000 });
    await button('剧情模式').click();
    await screen.waitFor();
    await play.waitFor((s) => s?.screen === 'overworld' && s.currentStageId === '1-1', state);
    const art = await mapImage.evaluate(async (image) => {
      await image.decode();
      const { width, height } = image.getBoundingClientRect();
      return { natural: [image.naturalWidth, image.naturalHeight], ratio: width / height };
    });
    assert.deepEqual(art.natural, [4096, 2304]);
    assert.ok(Math.abs(art.ratio - 16 / 9) < .01, 'Map and landmark coordinates must share an unstretched frame');
    assert.equal(await map.locator('.ow-map-node').count(), 52);
    assert.equal(await map.locator('.ow-node-stars').count(), 0, 'Uncleared sites have no earned stars');
    assert.equal(await screen.locator('[data-ui-action="ow-toggle-map-mode"]').count(), 0);
    assert.equal(await map.locator('.ow-map-node svg, .ow-node-icon').count(), 0);
    const sites = await map.locator('.ow-map-node').evaluateAll((nodes) =>
      nodes.map((node) => ({ id: node.dataset.stageId, width: parseFloat(node.style.width), height: parseFloat(node.style.height) })));
    assert.equal(new Set(sites.map((site) => site.id)).size, 52);
    assert.ok(sites.every((site) => site.width > 0 && site.height > 0), 'Every painted site has its own hit area');
    assert.equal(await map.locator('.ow-map-node canvas, .ow-site-light').count(), 0);
    const pennant = map.locator('.ow-frontier-pennant');
    assert.equal(await pennant.count(), 1);
    assert.equal(await pennant.evaluate(async (img) => {
      await img.decode();
      return img.closest('button').dataset.stageId;
    }), '1-1');
    const marker = map.locator('.ow-frontier-marker');
    const guidance = () => marker.evaluate(el => {
      const flag = getComputedStyle(el.querySelector('img'));
      return {
        lit: flag.filter.includes('drop-shadow'),
        moving: flag.animationName !== 'none',
        decorative: flag.pointerEvents === 'none',
      };
    });
    assert.deepEqual(await guidance(), { lit: true, moving: true, decorative: true });
    assert.equal(await map.locator('.ow-node-label:visible').count(), 1, 'Only the next challenge is signed on the world map');
    assert.equal(await map.locator('[data-stage-id="1-1"] .ow-node-name').textContent(), '翡翠浅滩');
    assert.match(await map.locator('[data-stage-id="3-7"]').getAttribute('aria-label'), /毒刺号/);
    const canvas = map.locator('[data-ui-part="ow-map-fx-canvas"] canvas');
    const firstEffects = await canvas.evaluate((layer) => layer.toDataURL());
    await play.wait(220);
    assert.notEqual(await canvas.evaluate((layer) => layer.toDataURL()), firstEffects, 'Atlas effects must animate');
    await play.screenshot('world-map-continent');

    await chapter('圣堂').click();
    await screen.locator('[data-ui-part="ow-map-zoom-val"]', { hasText: '205%' }).waitFor();
    assert.equal(await map.locator('.ow-map-node[data-chapter="7"].is-active-chapter').count(), 7);
    await play.wait(450);
    await play.screenshot('world-map-zoom-ch7');
    // Freeze ambience so a pixel difference verifies the opt-in ground route itself.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    assert.deepEqual(await guidance(), { lit: true, moving: false, decorative: true });
    await play.wait(100);
    const quietMap = await canvas.evaluate((layer) => layer.toDataURL());
    const route = screen.locator('[data-ui-action="ow-toggle-route"]');
    await route.click();
    await play.wait(100);
    assert.equal(await route.getAttribute('aria-pressed'), 'true');
    assert.notEqual(await canvas.evaluate((layer) => layer.toDataURL()), quietMap);
    await route.click();
    await play.wait(100);
    assert.equal(await canvas.evaluate((layer) => layer.toDataURL()), quietMap);
    await page.emulateMedia({ reducedMotion: 'no-preference' });

    const sanctuary = map.locator('[data-stage-id="7-7"]');
    await sanctuary.click();
    await screen.locator('[data-ui-part="ow-stage-drawer"]:not([hidden])').waitFor();
    assert.equal(await screen.locator('[data-ui-part="ow-drawer-id"]').textContent(), '7-7');
    assert.ok(await screen.locator('[data-ui-part="ow-launch-btn"]').isDisabled(), 'Uncleared prerequisite still gates launch');
    await screen.locator('[data-ui-action="ow-drawer-close"]').click();
    await chapter('圣堂').click();
    await play.wait(750);
    const transform = await map.evaluate((el) => el.style.transform);
    const viewport = await screen.locator('[data-ui-part="ow-map-viewport"]').boundingBox();
    assert.ok(viewport);
    const dragStart = { x: viewport.x + viewport.width * .36, y: viewport.y + viewport.height * .45 };
    await page.mouse.move(dragStart.x, dragStart.y);
    await page.mouse.down();
    await page.mouse.move(dragStart.x + 90, dragStart.y + 25, { steps: 10 });
    await page.mouse.up();
    assert.notEqual(await map.evaluate((el) => el.style.transform), transform, 'Dragging must pan the atlas');
    await play.wait(65);
    await worldButton.click();
    await screen.locator('[data-ui-part="ow-map-zoom-val"]', { hasText: '100%' }).waitFor();

    const chapters = ['狂兽', '蛮族', '暗影', '逻机', '火星', '冥府', '圣堂', '熔炉'];
    for (const [index, name] of chapters.entries()) {
      await chapter(name).click();
      await screen.locator('[data-ui-part="ow-map-zoom-val"]', { hasText: index === 6 ? '205%' : '185%' }).waitFor();
      await play.wait(950);
      const landmarks = map.locator('.ow-map-node.is-active-chapter');
      assert.equal(await landmarks.locator('.ow-node-label:visible').count(), await landmarks.count());
      const covered = await landmarks.evaluateAll((nodes) => nodes.filter((node) => {
        const box = node.getBoundingClientRect();
        const root = node.getRootNode();
        const top = root.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
        return top?.closest('.ow-map-node') !== node;
      }).map((node) => node.dataset.stageId));
      assert.deepEqual(covered, [], 'Unreachable landmarks in ' + name);
      if ([1, 2, 3, 4, 5, 7].includes(index)) {
        await play.screenshot('world-map-zoom-ch' + (index + 1));
      }
      const landmark = landmarks.last();
      const stageId = await landmark.getAttribute('data-stage-id');
      await landmark.locator('.ow-node-label').click();
      assert.equal(await screen.locator('[data-ui-part="ow-drawer-id"]').textContent(), stageId);
      await screen.locator('[data-ui-action="ow-drawer-close"]').click();
    }

    await chapter('狂兽').click();
    await screen.locator('[data-ui-part="ow-map-zoom-val"]', { hasText: '185%' }).waitFor();
    await play.screenshot('world-map-zoom-ch1');
    // Hit the tree itself with the keyboard, then return to the landing site.
    const tree = map.locator('[data-stage-id="1-7"]');
    await tree.focus();
    await page.keyboard.press('Enter');
    await screen.locator('[data-ui-part="ow-drawer-id"]', { hasText: '1-7' }).waitFor();
    await screen.locator('[data-ui-action="ow-drawer-close"]').click();
    await chapter('狂兽').click();
  });

  await play.step('cutscene-and-comic-bubble-theater', async () => {
    // Open Star Road modal from top bar & verify 10 milestones + 8 chapter chests
    await play.page.locator('[data-ui-action="ow-open-starroad"]').click();
    await play.page.locator('[data-ui-part="ow-starroad-modal"]:not([hidden])').waitFor({ timeout: 8_000 });
    assert.equal(await play.page.locator('[data-claim-milestone]').count(), 10, 'Star Road must list 10 milestones');
    assert.equal(await play.page.locator('[data-claim-chest]').count(), 8, 'Star Road must list 8 chapter chests');
    await play.wait(300);
    await play.screenshot('star-road-milestones');
    await play.page.locator('[data-ui-part="ow-starroad-modal"] [data-ui-action="ow-modal-close"]').click();

    // Click diegetic map landmark 1-1 directly on the illustrated continent!
    const node11 = play.page.locator('.ow-map-node[data-stage-id="1-1"]').first();
    await node11.waitFor({ timeout: 8_000 });
    await node11.click();
    await play.page.locator('[data-ui-part="ow-stage-drawer"]:not([hidden])').waitFor({ timeout: 8_000 });
    assert.equal(await play.page.locator('[data-ui-part="ow-drawer-star-goals"] .ow-stars-goal-row').count(), 3);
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
    await play.page.locator('[data-ui-action="ow-dlg-next"]').click();
    await play.wait(450);
    await play.screenshot('comic-dialogue-character-bubble');

    await play.page.locator('[data-ui-action="ow-dlg-skip"]').click();
  });

  await play.step('pure-creature-onboarding-and-live-star-goals', async () => {
    await play.page.locator('[data-screen="battle"]:not([hidden])').waitFor({ timeout: 12_000 });
    await play.wait(700);

    // Verify 1-1 starts with CENTER-SCREEN blocking tutorial modal explaining Amber & Crown Shards!
    const tutModal = play.page.locator('[data-ui-part="tutorial-modal"]:not([hidden])');
    await tutModal.waitFor({ timeout: 5_000 });
    assert.equal(await play.page.locator('[data-ui-part="battle-star-goals"]:not([hidden]) .bsg-star').count(), 3);
    await play.screenshot('tutorial-1-1-center-modal-welcome');

    // Click CTA on Step 0 (Win goal) -> immediately opens Step 1 center modal showcasing #139 书顿博士 card!
    await play.page.locator('[data-ui-action="tutorial-modal-ack"]').click();
    await play.wait(350);
    await tutModal.waitFor({ timeout: 5_000 });
    await play.screenshot('tutorial-1-1-center-modal-card-preview');

    // Click CTA on Step 1 -> modal collapses to top reminder strip & golden gauntlet guides dragging #139!
    await play.page.locator('[data-ui-action="tutorial-modal-ack"]').click();
    await play.wait(450);
    const cursorLayer = play.page.locator('[data-ui-part="tutorial-cursor-layer"]:not([hidden])');
    await cursorLayer.waitFor({ timeout: 5_000 });
    await play.screenshot('tutorial-1-1-step1-cursor');

    // Drag #139 书顿博士 onto the battlefield!
    const card139 = play.page.locator('.b-hand-card.playable').first();
    const cardBox = await card139.boundingBox();
    const fieldBox = await play.page.locator('[data-ui-part="battlefield"]').boundingBox();
    assert.ok(cardBox && fieldBox);
    await play.page.mouse.move(cardBox.x + cardBox.width / 2, cardBox.y + cardBox.height / 2);
    await play.page.mouse.down();
    await play.page.mouse.move(fieldBox.x + fieldBox.width * 0.5, fieldBox.y + fieldBox.height * 0.62, { steps: 12 });
    await play.page.mouse.up();
    await play.wait(500);

    // Step 2 center modal pops up explaining Exhausted/Ready -> acknowledge & click End Turn!
    await tutModal.waitFor({ timeout: 5_000 });
    await play.page.locator('[data-ui-action="tutorial-modal-ack"]').click();
    await play.wait(300);
    assert.equal(await play.page.locator('[data-ui-part="player-battleline"] .b-creature').count(), 1);
    await play.page.locator('[data-ui-part="end-turn-btn"]').click();

    // Wait for AI gentle Turn 2 -> Turn 3 Step 3 center modal explains 【收获】!
    await play.page.locator('[data-ui-part="tutorial-modal"]:not([hidden]) [data-ui-part="tutorial-modal-title"]', { hasText: /收获/ }).waitFor({ timeout: 20_000 });
    await play.wait(300);
    await play.screenshot('tutorial-1-1-center-modal-reap');
    await play.page.locator('[data-ui-action="tutorial-modal-ack"]').click();
    await play.wait(300);

    // Execute guided Reap -> ticks ★2 to 1/2 -> opens Step 4 center modal for #144 吉诃 -> acknowledge before exiting!
    await play.page.locator('[data-ui-part="player-battleline"] .b-creature').first().click();
    await play.page.locator('[data-ui-part="card-action-dock"] button', { hasText: /收获/ }).click();
    await tutModal.waitFor({ timeout: 5_000 });
    await play.page.locator('[data-ui-action="tutorial-modal-ack"]').click();
    await play.wait(300);

    await button('退出').click();
    await play.wait(400);
  });

  return { stageAnchors: 52, chaptersChecked: 8, starMilestones: 10, openingStage: '1-1' };
}
