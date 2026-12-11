import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { HouseId } from '../assets/shared/keyforge-cards.ts';
import type { StageConfig } from '../assets/shared/campaign-contracts.ts';
import {
  chooseHouse,
  createBattleState,
  discardHandCard,
  endTurn,
  evaluateCustomOutcome,
  fightWithCreature,
  getCreatureArmor,
  getCreaturePower,
  getEngineApi,
  getForgeCost,
  grantTutorialCardsToHand,
  playHandCard,
  reapWithCreature,
  resolveArchiveChoice,
  resolvePendingChoice,
  stunCreature,
  useArtifactAction,
  useCreatureAction,
} from '../assets/game/battle-engine.ts';
import { getCardByNumber, PRESET_DECKS, validateHousePod, type ArchonDeck } from '../assets/game/decks.ts';
import {
  ALL_CAMPAIGN_STAGES,
  CAMPAIGN_PODS,
  CAMPAIGN_RELICS,
  STAGE_DIALOGUES,
  VAULT_CRATE_PRICE,
  advanceTutorialOnAction,
  buildPlayerArchonDeckForStage,
  buyPod,
  buyRelic,
  buyVaultCrate,
  crackVaultCrate,
  createDefaultCampaignSave,
  deployImpOffer,
  dismissTutorialBanner,
  ensureCampaignHooksRegistered,
  finishLastStandPrep,
  getActiveTutorialStep,
  getMaxRelicSlots,
  getPuzzleHint,
  getStageById,
  getStagesByChapter,
  getTutorialSteps,
  isStageUnlocked,
  isTutorialActionAllowed,
  loadCampaignSave,
  pushMinecart,
  recordStageClear,
  resetCampaignSave,
  resolveDevilBargain,
  saveCampaignSave,
  saveCustomPodCards,
  setActiveLoadoutPods,
  setAwakenedRelic,
  toggleEquipRelic,
  useBoulderThrow,
  type BossCutscenePayload,
  type DevilBargainOffer,
  type ImpOffer,
  type VaultCrateSlot,
} from '../assets/game/campaign/index.ts';

function makeEnemyArchonDeck(stage: StageConfig): ArchonDeck {
  return {
    id: `enemy-${stage.id}`,
    name: stage.enemyName,
    subtitle: stage.enemyTitle,
    houses: stage.enemyHouses,
    cards: stage.enemyCards,
    source: 'preset',
    favorite: false,
  };
}

function createStageBattle(stageId: string, overrideMatchConfig?: Partial<StageConfig['matchConfig']>) {
  ensureCampaignHooksRegistered();
  const stage = getStageById(stageId);
  const save = createDefaultCampaignSave();
  const playerDeck = buildPlayerArchonDeckForStage(save, stage);
  const enemyDeck = makeEnemyArchonDeck(stage);
  const cfg = overrideMatchConfig ? { ...stage.matchConfig, ...overrideMatchConfig } : stage.matchConfig;
  return createBattleState(playerDeck, enemyDeck, 'player', 'pve', cfg);
}

/* ============================================================================
 * 1. Pod Legality & All 52 Stages Integrity
 * ============================================================================ */

describe('Gate B · Campaign Pods & 52-Stage Structural Integrity', () => {
  it('validates all 23 CAMPAIGN_PODS with 0 rule errors', () => {
    expect(CAMPAIGN_PODS).toHaveLength(23);
    const seenIds = new Set<string>();
    for (const pod of CAMPAIGN_PODS) {
      expect(seenIds.has(pod.id), `Duplicate pod id: ${pod.id}`).toBe(false);
      seenIds.add(pod.id);
      const result = validateHousePod(pod.houseId, pod.cards);
      expect(result.ok, `Pod ${pod.id} failed validation: ${result.errors.join('; ')}`).toBe(true);
      expect(result.errors).toEqual([]);
      expect(result.totalCount).toBe(12);
    }
  });

  it('contains all 52 stages (1-1..7-7 + 8-1..8-3) with unique IDs, valid prereq chain, dialogues & enemy pods', () => {
    expect(ALL_CAMPAIGN_STAGES).toHaveLength(52);

    const expectedIds: string[] = [];
    for (let ch = 1; ch <= 7; ch++) {
      for (let idx = 1; idx <= 7; idx++) {
        expectedIds.push(`${ch}-${idx}`);
      }
    }
    expectedIds.push('8-1', '8-2', '8-3');

    const actualIds = ALL_CAMPAIGN_STAGES.map((s) => s.id);
    expect(actualIds).toEqual(expectedIds);
    expect(new Set(actualIds).size).toBe(52);

    // Prereq chain forms one unbroken progression from 1-1 to 8-3
    for (let i = 0; i < ALL_CAMPAIGN_STAGES.length; i++) {
      const stage = ALL_CAMPAIGN_STAGES[i]!;
      if (i === 0) {
        expect(stage.prereqStageId).toBeNull();
      } else {
        expect(stage.prereqStageId).toBe(ALL_CAMPAIGN_STAGES[i - 1]!.id);
      }

      // Every stage has valid dialogue entries
      const dlg = STAGE_DIALOGUES[stage.id];
      expect(dlg, `Missing dialogue for stage ${stage.id}`).toBeDefined();
      expect(dlg!.preBattle.length, `Empty preBattle dialogue for ${stage.id}`).toBeGreaterThanOrEqual(2);
      expect(dlg!.postVictory?.length ?? 0, `Empty postVictory dialogue for ${stage.id}`).toBeGreaterThanOrEqual(1);

      // Normal stages strictly compose legal 12-card House pods; Boss stages use expanded asymmetric Boss decks (40..48 cards)
      if (stage.kind === 'boss') {
        expect(stage.enemyCards.length, `Boss stage ${stage.id} should have expanded asymmetric deck`).toBeGreaterThanOrEqual(40);
        expect(stage.enemyCards.length, `Boss stage ${stage.id} deck cap`).toBeLessThanOrEqual(48);
        expect(stage.matchConfig.bossTraits, `Boss stage ${stage.id} missing bossTraits`).toBeDefined();
        expect(stage.matchConfig.bossTraits?.stunImmune).toBe(true);
        for (const num of stage.enemyCards) {
          const card = getCardByNumber(num);
          expect(
            stage.enemyHouses.includes(card.houseId),
            `Boss stage ${stage.id} card #${num} (${card.houseId}) outside enemyHouses`,
          ).toBe(true);
        }
      } else {
        expect(stage.enemyCards.length).toBe(stage.enemyHouses.length * 12);
        for (const h of stage.enemyHouses) {
          const houseCards = stage.enemyCards.filter((num) => getCardByNumber(num).houseId === h);
          const check = validateHousePod(h, houseCards);
          expect(
            check.ok,
            `Stage ${stage.id} enemy pod for ${h} invalid: ${check.errors.join('; ')}`,
          ).toBe(true);
        }
      }
    }

    // Verify story cutscenes & painted bust annotations on key campaign milestones
    expect(STAGE_DIALOGUES['1-1']?.openingCutscene?.map((s) => s.image)).toEqual([
      'images/story/cutscene-starfall.webp',
      'images/story/cutscene-logos-rescue.webp',
    ]);
    expect(STAGE_DIALOGUES['1-2']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-bear-rescue.webp');
    expect(STAGE_DIALOGUES['7-1']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-horsemen-ascent.webp');
    expect(STAGE_DIALOGUES['7-7']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-horsemen-ascent.webp');
    expect(STAGE_DIALOGUES['8-3']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-starfall.webp');
    expect(STAGE_DIALOGUES['1-1']?.preBattle.some((l) => Boolean(l.bustId && l.emotion))).toBe(true);
  });

  it('maintains macro difficulty progression and undulating relief valleys at X-4 minigames', () => {
    const chAvg: number[] = [];
    for (let ch = 1; ch <= 8; ch++) {
      const stages = getStagesByChapter(ch as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8);
      const avg = stages.reduce((sum, s) => sum + s.difficulty, 0) / stages.length;
      chAvg.push(avg);
    }
    // Macro progression across chapters 1..8
    expect(chAvg[0]!).toBeLessThan(chAvg[2]!);
    expect(chAvg[2]!).toBeLessThan(chAvg[4]!);
    expect(chAvg[4]!).toBeLessThan(chAvg[6]!);
    expect(chAvg[6]!).toBeLessThanOrEqual(chAvg[7]!);

    // Every chapter 1..7 X-4 minigame is an undulating relief valley below both X-3 and X-5
    for (let ch = 1; ch <= 7; ch++) {
      const s3 = getStageById(`${ch}-3`);
      const s4 = getStageById(`${ch}-4`);
      const s5 = getStageById(`${ch}-5`);
      const s7 = getStageById(`${ch}-7`);
      expect(s4.kind).toBe('minigame');
      expect(s4.difficulty, `Stage ${ch}-4 should relieve difficulty below ${ch}-3`).toBeLessThan(s3.difficulty);
      expect(s4.difficulty, `Stage ${ch}-4 should relieve difficulty below ${ch}-5`).toBeLessThan(s5.difficulty);
      expect(s7.difficulty, `Boss ${ch}-7 should peak chapter ${ch}`).toBeGreaterThanOrEqual(s5.difficulty);
    }
  });
});

/* ============================================================================
 * 2. Campaign Storage & Progression Flow
 * ============================================================================ */

describe('Gate B · Campaign Storage & Progression Flow', () => {
  const store = new Map<string, string>();
  const origLocalStorage = globalThis.localStorage;

  beforeEach(() => {
    store.clear();
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => {
          store.set(k, v);
        },
        removeItem: (k: string) => {
          store.delete(k);
        },
        clear: () => store.clear(),
      },
    });
    resetCampaignSave();
  });

  afterEach(() => {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: origLocalStorage,
    });
  });

  it('progresses cleanly from 1-1 (1-house) -> 1-2 (2-house) -> 2-1 (3-house) -> 2-3 (shop) -> 4-3 (crate + pod tuner)', () => {
    // 1-1: 1-house deck (12 cards, Logos only)
    let save = loadCampaignSave();
    const s11 = getStageById('1-1');
    expect(isStageUnlocked(save, s11)).toBe(true);
    const deck11 = buildPlayerArchonDeckForStage(save, s11);
    expect(deck11.houses).toEqual(['logos']);
    expect(deck11.cards).toHaveLength(12);

    const c11 = recordStageClear(s11, 3, 1, 0);
    expect(c11.isFirstClear).toBe(true);
    expect(c11.stars).toBe(3);
    expect(c11.earnedAmber).toBe(s11.firstRewardAmber);

    // 1-2: 2-house deck (24 cards, Logos + Untamed) & unlocks pod-untamed-bear
    const s12 = getStageById('1-2');
    save = loadCampaignSave();
    expect(isStageUnlocked(save, s12)).toBe(true);
    const deck12 = buildPlayerArchonDeckForStage(save, s12);
    expect(deck12.houses).toEqual(['logos', 'untamed']);
    expect(deck12.cards).toHaveLength(24);

    const c12 = recordStageClear(s12, 4, 2, 0);
    expect(c12.newlyUnlockedPodId).toBe('pod-untamed-bear');
    expect(c12.save.activeLoadoutPodIds).toContain('pod-untamed-bear');

    // 2-1: 3-house deck (36 cards) & unlocks pod-brobnar-warsong -> 3-house pod assembly
    const s21 = getStageById('2-1');
    const c21 = recordStageClear(s21, 5, 3, 1);
    expect(c21.newlyUnlockedPodId).toBe('pod-brobnar-warsong');
    expect(c21.save.activeLoadoutPodIds).toHaveLength(3);

    const loadoutRes = setActiveLoadoutPods(['pod-logos-scout', 'pod-untamed-bear', 'pod-brobnar-warsong']);
    expect(loadoutRes.ok).toBe(true);
    const deck22 = buildPlayerArchonDeckForStage(loadoutRes.save, getStageById('2-2'));
    expect(deck22.houses).toEqual(['logos', 'untamed', 'brobnar']);
    expect(deck22.cards).toHaveLength(36);

    // 2-3: Unlocks Ekwidon Amber Workshop + Relic Slot 1 -> buy relic & shop pod
    const c23 = recordStageClear(getStageById('2-3'), 5, 3, 0);
    expect(c23.newlyUnlockedSystem).toBe('amber-workshop');
    expect(getMaxRelicSlots(c23.save)).toBe(1);

    // Grant sufficient amber to test shop purchases
    const funded = loadCampaignSave();
    funded.crystalAmber += 500;
    saveCampaignSave(funded);

    const buyRelicRes = buyRelic('relic-first-spark');
    expect(buyRelicRes.ok).toBe(true);
    expect(buyRelicRes.save.ownedRelicIds).toContain('relic-first-spark');
    expect(buyRelicRes.save.equippedRelicIds).toContain('relic-first-spark');

    // Unequip & re-equip
    expect(toggleEquipRelic('relic-first-spark').equipped).toBe(false);
    expect(toggleEquipRelic('relic-first-spark').equipped).toBe(true);

    // Buy a shop pod
    const buyPodRes = buyPod('pod-brobnar-dragon');
    expect(buyPodRes.ok).toBe(true);
    expect(buyPodRes.save.unlockedPodIds).toContain('pod-brobnar-dragon');

    // 4-3: Unlocks pod-tuner + Vault Crate (60 amber -> 3 bonus cards) & custom pod tuning
    const c43 = recordStageClear(getStageById('4-3'), 6, 3, 1);
    expect(c43.newlyUnlockedSystem).toBe('pod-tuner');
    const amberBeforeCrate = loadCampaignSave().crystalAmber;
    const crateRes = buyVaultCrate();
    expect(crateRes.ok).toBe(true);
    expect(crateRes.cards).toHaveLength(3);
    expect(crateRes.save.crystalAmber).toBe(amberBeforeCrate - VAULT_CRATE_PRICE);

    // Custom pod tuning validation & persistence
    const tunedCards = ['110', '114', '124', '124', '129', '129', '136', '139', '139', '144', '144', '145'];
    const tuneRes = saveCustomPodCards('pod-logos-scout', tunedCards);
    expect(tuneRes.ok).toBe(true);
    const tunedDeck = buildPlayerArchonDeckForStage(tuneRes.save, getStageById('4-2'));
    expect(tunedDeck.cards).toContain('114');

    // 6-3 unlocks relic awakening
    recordStageClear(getStageById('6-3'), 6, 3, 1);
    const awakenRes = setAwakenedRelic('relic-first-spark');
    expect(awakenRes.ok).toBe(true);
    expect(awakenRes.save.awakenedRelicId).toBe('relic-first-spark');
  });
});

/* ============================================================================
 * 3. Tutorial Coach Progression (`tut-1-1` through `tut-1-5`)
 *    Batch-Dealt Hands, drawPerTurnCap & Hard-Locked strictLock Enforcement
 * ============================================================================ */

describe('Gate B · Tutorial Coach Micro-Step Pedagogy', () => {
  it('runs 1-1 end-to-end with 1-card opening hand, strictLock, grantCardsToHand batching & drawPerTurnCap: 1', () => {
    expect(getTutorialSteps('tut-1-1')).toHaveLength(6);
    const state = createStageBattle('1-1');

    // Starts with ONLY 1 card (#124 Dual Bolt), 1 Æmber, auto-chosen Logos, and 1 AI Dust Pixie (#351) on board
    expect(state.phase).toBe('main');
    expect(state.activeHouse).toBe('logos');
    expect(state.players.player.amber).toBe(1);
    expect(state.players.player.hand.map((c) => c.card.number)).toEqual(['124']);
    expect(state.players.ai.battleline.map((c) => c.card.number)).toEqual(['351']);

    // Step 1 strictLock blocks end-turn, discard, and wrong card play
    expect(getActiveTutorialStep(state)?.highlightCardNumber).toBe('124');
    expect(getActiveTutorialStep(state)?.strictLock).toBe(true);
    expect(isTutorialActionAllowed(state, { kind: 'end-turn' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'discard', cardNumber: '124' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'play', cardNumber: '139' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'play', cardNumber: '124' }).allowed).toBe(true);

    // Engine also enforces strictLock via checkActionAttempt
    endTurn(state);
    expect(state.turn).toBe(1);

    // Play #124 Dual Bolt -> target AI's #351 -> resolves pending -> advances to Step 2 & grants #139!
    const dualBoltUid = state.players.player.hand[0]!.uid;
    expect(playHandCard(state, 'player', dualBoltUid)).toBe(true);
    expect(state.pending?.kind).toBe('creature-target');
    resolvePendingChoice(state, state.players.ai.battleline[0]!.uid);

    expect(state.players.player.amber).toBe(2);
    expect(state.players.ai.battleline).toHaveLength(0);
    expect(getActiveTutorialStep(state)?.highlightCardNumber).toBe('139');
    expect(state.players.player.hand.map((c) => c.card.number)).toEqual(['139']);
    expect(state.customState?.grantedTutorialSteps).toEqual(['tut-1-1-2']);

    // Step 2: Play #139 Doc Bookton -> advances to Step 3 (end-turn)
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid)).toBe(true);
    expect(state.players.player.battleline.map((c) => c.card.number)).toEqual(['139']);
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('end-turn');
    expect(isTutorialActionAllowed(state, { kind: 'reap', cardNumber: '139' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'end-turn' }).allowed).toBe(true);

    // Step 3: End Turn 1 -> drawPerTurnCap: 1 draws ONLY 1 card (#110) despite baseHandLimit: 3!
    endTurn(state);
    expect(state.players.player.hand.map((c) => c.card.number)).toEqual(['110']);
    expect(state.players.player.battleline[0]!.exhausted).toBe(false);
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('reap');

    // AI Turn 2 (gentle skip -> back to Player Turn 3)
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);
    expect(state.activeSide).toBe('player');
    expect(state.phase).toBe('main');

    // Step 4: strictLock requires reaping #139 (blocks playing #110 early)
    expect(isTutorialActionAllowed(state, { kind: 'play', cardNumber: '110' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'reap', cardNumber: '139' }).allowed).toBe(true);
    expect(reapWithCreature(state, 'player', state.players.player.battleline[0]!.uid)).toBe(true);
    expect(state.players.player.amber).toBe(3);
    expect(state.players.player.hand.map((c) => c.card.number)).toContain('110');
    expect(getActiveTutorialStep(state)?.highlightCardNumber).toBe('110');

    // Step 5: Play #110 Foggify -> 4 Æmber (Check!) -> advances to Step 6 (end-turn)
    const foggifyUid = state.players.player.hand.find((c) => c.card.number === '110')!.uid;
    expect(playHandCard(state, 'player', foggifyUid)).toBe(true);
    expect(state.players.player.amber).toBe(4);
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('end-turn');

    // Step 6: End Turn 3 -> Tutorial done, AI Turn 4 passes, Player Turn 5 Step 1 auto-forges Crown #1 -> WIN!
    endTurn(state);
    expect(getActiveTutorialStep(state)).toBeNull();
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);
    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(1);
  });

  it('runs 1-2 with 2-card hand, strict house/target lock, batch grant [#360, #351], plus 1-3 discard lock & 1-5 dismiss', () => {
    // tut-1-2 end-to-end
    const s12 = createStageBattle('1-2');
    expect(s12.phase).toBe('choose-house');
    expect(s12.players.player.hand.map((c) => c.card.number)).toEqual(['338', '139']);
    expect(s12.players.ai.battleline.map((c) => c.card.number)).toEqual(['136', '138']);

    // Step 1: strictLock allows ONLY 'untamed', blocks 'logos'
    expect(isTutorialActionAllowed(s12, { kind: 'choose-house', house: 'logos' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(s12, { kind: 'choose-house', house: 'untamed' }).allowed).toBe(true);
    chooseHouse(s12, 'logos');
    expect(s12.phase).toBe('choose-house');
    chooseHouse(s12, 'untamed');
    expect(s12.phase).toBe('main');

    // Step 2: Play #338 Vigor targeting injured #345 Ancient Bear -> grants ['360', '351']!
    expect(getActiveTutorialStep(s12)?.highlightCardNumber).toBe('338');
    expect(isTutorialActionAllowed(s12, { kind: 'target-creature', cardNumber: '136' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(s12, { kind: 'target-creature', cardNumber: '345' }).allowed).toBe(true);
    const vigorUid = s12.players.player.hand.find((c) => c.card.number === '338')!.uid;
    expect(playHandCard(s12, 'player', vigorUid)).toBe(true);
    const bear = s12.players.player.battleline.find((c) => c.card.number === '345')!;
    resolvePendingChoice(s12, bear.uid);
    expect(bear.damage).toBe(0);
    expect(s12.players.player.amber).toBe(3); // 1 start + 1 printed + 1 full-3-heal bonus!

    // Step 3: Batch grant delivered #360 & #351; play #360 Mighty Tiger -> blast #136
    expect(s12.players.player.hand.map((c) => c.card.number)).toEqual(['139', '360', '351']);
    expect(getActiveTutorialStep(s12)?.highlightCardNumber).toBe('360');
    const tigerUid = s12.players.player.hand.find((c) => c.card.number === '360')!.uid;
    expect(playHandCard(s12, 'player', tigerUid, 'right')).toBe(true);
    const enemy136 = s12.players.ai.battleline.find((c) => c.card.number === '136')!;
    resolvePendingChoice(s12, enemy136.uid);

    // Step 4: Fight remaining enemy #138 with Ancient Bear #345 -> unlocks free play!
    expect(getActiveTutorialStep(s12)?.highlightAction).toBe('fight');
    expect(isTutorialActionAllowed(s12, { kind: 'fight', cardNumber: '345' }).allowed).toBe(true);
    expect(isTutorialActionAllowed(s12, { kind: 'end-turn' }).allowed).toBe(false);
    const enemy138 = s12.players.ai.battleline.find((c) => c.card.number === '138')!;
    expect(fightWithCreature(s12, 'player', bear.uid, enemy138.uid)).toBe(true);
    expect(getActiveTutorialStep(s12)).toBeNull();
    expect(isTutorialActionAllowed(s12, { kind: 'end-turn' }).allowed).toBe(true);

    // tut-1-3: 3-card opening hand -> Step 1 flank play #350 -> Step 2 grants #332 & locks discard #332
    const s13 = createStageBattle('1-3');
    expect(s13.players.player.hand).toHaveLength(3);
    expect(getActiveTutorialStep(s13)?.highlightCardNumber).toBe('350');
    const dewUid = s13.players.player.hand.find((c) => c.card.number === '350')!.uid;
    expect(playHandCard(s13, 'player', dewUid, 'left')).toBe(true);
    expect(getActiveTutorialStep(s13)?.highlightAction).toBe('discard');
    expect(getActiveTutorialStep(s13)?.highlightCardNumber).toBe('332');
    const regrowth = s13.players.player.hand.find((c) => c.card.number === '332')!;
    expect(regrowth).toBeDefined();
    expect(isTutorialActionAllowed(s13, { kind: 'discard', cardNumber: '332' }).allowed).toBe(true);
    expect(isTutorialActionAllowed(s13, { kind: 'end-turn' }).allowed).toBe(false);
    expect(discardHandCard(s13, 'player', regrowth.uid)).toBe(true);
    expect(getActiveTutorialStep(s13)).toBeNull();

    // Direct helper grantTutorialCardsToHand + tut-1-5 dismissTutorialBanner
    const s15 = createStageBattle('1-5');
    const handBeforeGrant = s15.players.player.hand.length;
    grantTutorialCardsToHand(s15, ['370']);
    expect(s15.players.player.hand.length).toBe(handBeforeGrant + 1);
    expect(getActiveTutorialStep(s15)?.highlightCardNumber).toBe('370');
    expect(advanceTutorialOnAction(s15, 'play-card', '370')).toBe(true);
    expect(getActiveTutorialStep(s15)?.completeOn).toBe('fight');
    dismissTutorialBanner(s15);
    expect(getActiveTutorialStep(s15)).toBeNull();
  });
});

/* ============================================================================
 * 4. Minigames, Relics, Environments & Multi-Phase Boss Powers
 * ============================================================================ */

describe('Gate B · Minigames, Relics, Environments & Boss Phases', () => {
  it('vault-cracker initializes 9 green/gold/black crates and cracks them into hand/amber/enemy guards', () => {
    const state = createStageBattle('1-4');
    const crates = state.customState?.crates as VaultCrateSlot[];
    expect(crates).toHaveLength(9);
    expect(crates.filter((c) => c.kind === 'green').length).toBeGreaterThan(0);
    expect(crates.filter((c) => c.kind === 'gold').length).toBeGreaterThan(0);
    expect(crates.filter((c) => c.kind === 'black').length).toBeGreaterThan(0);

    const goldIdx = crates.find((c) => c.kind === 'gold')!.index;
    const blackIdx = crates.find((c) => c.kind === 'black')!.index;
    const amberBefore = state.players.player.amber;
    const aiBoardBefore = state.players.ai.battleline.length;

    const rGold = crackVaultCrate(state, goldIdx);
    expect(rGold.ok).toBe(true);
    expect(rGold.kind).toBe('gold');
    expect(state.players.player.amber).toBeGreaterThanOrEqual(amberBefore + 2);

    // Cracking same crate twice is rejected
    expect(crackVaultCrate(state, goldIdx).ok).toBe(false);

    const rBlack = crackVaultCrate(state, blackIdx);
    expect(rBlack.ok).toBe(true);
    expect(rBlack.kind).toBe('black');
    expect(state.players.ai.battleline.length).toBe(aiBoardBefore + 1);
  });

  it('boulder-bowling cascades 6-dmg overflow from flank, awards ricochet bonus amber & respawns waves', () => {
    const state = createStageBattle('2-4');
    // Set up a crisp 3-pin weak enemy line: 1-power, 2-power, 2-power (total 5 HP <= 6 boulder!)
    const api = getEngineApi();
    state.players.ai.battleline = [];
    for (const num of ['351', '350', '041']) {
      api.putCreatureIntoPlay(state, 'ai', {
        uid: `pin-${state.nextUid++}`,
        card: getCardByNumber(num),
        owner: 'ai',
      });
    }
    const amberBefore = state.players.player.amber;
    const res = useBoulderThrow(state, 'boulder', 0);
    expect(res.ok).toBe(true);
    expect(res.kills).toBe(3);
    expect(res.bonusAmber).toBeGreaterThanOrEqual(2);
    expect(state.players.player.amber).toBe(amberBefore + res.bonusAmber);
    // Clearing all pins triggers fresh wave 2 respawn
    expect(state.customState?.bowlingWave).toBe(2);
    expect(state.players.ai.battleline.length).toBeGreaterThanOrEqual(3);

    // Horn swaps two enemy creatures
    const firstUid = state.players.ai.battleline[0]!.uid;
    const secondUid = state.players.ai.battleline[1]!.uid;
    const hornRes = useBoulderThrow(state, 'horn', 0, 1);
    expect(hornRes.ok).toBe(true);
    expect(state.players.ai.battleline[0]!.uid).toBe(secondUid);
    expect(state.players.ai.battleline[1]!.uid).toBe(firstUid);
  });

  it('minecart-tug pushes cart to +6 on Æmber/steals, immediately forges a Crown & resets cart to 0', () => {
    const state = createStageBattle('3-7');
    expect(state.customState?.cartPos).toBe(0);
    const crownsBefore = state.players.player.crowns;

    // Regular +2 push
    pushMinecart(state, 'player', 2, false);
    expect(state.customState?.cartPos).toBe(2);

    // Steal of 2 applies 2x push (+4) -> hits +6 -> immediate Crown forge & reset to 0!
    pushMinecart(state, 'player', 2, true);
    expect(state.players.player.crowns).toBe(crownsBefore + 1);
    expect(state.customState?.cartPos).toBe(0);
  });

  it('time-loop preserves player.archive while resetting board/hands/amber/crowns at end of Turn 4', () => {
    const state = createStageBattle('4-4', {
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          crowns: 1,
          amber: 4,
          archive: ['153', '115'],
          battleline: [{ cardNumber: '139', exhausted: false }],
        },
        ai: {
          crowns: 1,
          amber: 3,
          battleline: [{ cardNumber: '195', exhausted: true }],
        },
      },
    });

    // Advance loopTurn to 4 so ending player's turn triggers the Time Loop reset
    state.customState!.loopTurn = 4;
    endTurn(state);

    expect(state.customState?.loopCount).toBe(1);
    expect(state.customState?.loopTurn).toBe(1);
    expect(state.players.player.crowns).toBe(0);
    expect(state.players.player.amber).toBe(0);
    expect(state.players.player.battleline).toHaveLength(0);
    expect(state.players.ai.crowns).toBe(0);
    expect(state.players.ai.amber).toBe(0);
    expect(state.players.ai.battleline).toHaveLength(0);
    // Archive cards survived the temporal rewind intact!
    expect(state.players.player.archive.map((c) => c.card.number)).toEqual(['153', '115']);
  });

  it('i-imp spends essence budget via deployImpOffer to deploy ready creatures & fire spells against Sanctum fortress', () => {
    const state = createStageBattle('6-4');
    const offers = state.customState?.impOffers as ImpOffer[];
    expect(offers).toHaveLength(6);
    expect(state.customState?.essenceBudget).toBe(10);

    // Offer 0: #070 Red-Hot Armor (cost 3) burns armored Sanctum defenders
    const r0 = deployImpOffer(state, 0);
    expect(r0.ok).toBe(true);
    expect(r0.remainingEssence).toBe(7);

    // Offer 1: #083 Dust Imp (cost 2) enters READY!
    const r1 = deployImpOffer(state, 1);
    expect(r1.ok).toBe(true);
    expect(r1.remainingEssence).toBe(5);
    const imp = state.players.player.battleline.find((c) => c.card.number === '083');
    expect(imp).toBeDefined();
    expect(imp!.exhausted).toBe(false);
  });

  it('chains-auction generates a Devil Bargain and resolves accept (boon+chains) vs refuse (AI half boon)', () => {
    const stateAccept = createStageBattle('6-6', {
      initialSetup: { startPhase: 'main', activeHouse: 'dis' },
    });
    const offerA = stateAccept.customState?.auctionOffer as DevilBargainOffer;
    expect(offerA).toBeDefined();
    expect(offerA.resolved).toBe(false);

    const pAmber0 = stateAccept.players.player.amber;
    const resAccept = resolveDevilBargain(stateAccept, true);
    expect(resAccept.ok).toBe(true);
    expect(stateAccept.players.player.amber).toBe(pAmber0 + offerA.playerAmber);
    expect(stateAccept.players.player.chains).toBe(offerA.playerChains);

    const stateRefuse = createStageBattle('6-6', {
      initialSetup: { startPhase: 'main', activeHouse: 'dis' },
    });
    const offerR = stateRefuse.customState?.auctionOffer as DevilBargainOffer;
    const aiAmber0 = stateRefuse.players.ai.amber;
    const resRefuse = resolveDevilBargain(stateRefuse, false);
    expect(resRefuse.ok).toBe(true);
    expect(stateRefuse.players.ai.amber).toBe(aiAmber0 + offerR.aiHalfAmber);
  });

  it('last-stand transitions prep -> waves 1, 2, 3 and wins after surviving Wave 3 with a forged Crown', () => {
    const state = createStageBattle('7-4');
    expect(state.customState?.wave).toBe(1);
    expect(state.customState?.prepDone).toBe(false);

    const prep = finishLastStandPrep(state);
    expect(prep.ok).toBe(true);
    expect(state.customState?.prepDone).toBe(true);

    // End player turn -> AI turn spawns Wave 2
    endTurn(state);
    expect(state.customState?.wave).toBe(2);

    // End AI turn -> player turn
    if (state.phase === 'choose-house') chooseHouse(state, state.players.ai.houses[0]!);
    endTurn(state);

    // End player turn -> AI turn spawns Wave 3
    if (state.phase === 'choose-house') chooseHouse(state, state.players.player.houses[0]!);
    endTurn(state);
    expect(state.customState?.wave).toBe(3);

    // Forge 1 crown and survive back to player turn -> custom outcome victory!
    state.players.player.crowns = 1;
    if (state.phase === 'choose-house') chooseHouse(state, state.players.ai.houses[0]!);
    endTurn(state);
    expect(state.winner).toBe('player');
  });

  it('Boss Four Horsemen (7-7) triggers Phase 2 War (#249) on Crown 1 and Phase 3 Death (#246) + revives fallen Horsemen on Crown 2', () => {
    const state = createStageBattle('7-7', {
      skipMulligan: true,
      initialSetup: { startPhase: 'main', activeHouse: 'sanctum', player: { amber: 20 } },
    });
    const api = getEngineApi();

    // Phase 1 deployed Famine (#247) & Pestilence (#248)
    expect(state.players.ai.battleline.some((c) => c.card.number === '247')).toBe(true);
    expect(state.players.ai.battleline.some((c) => c.card.number === '248')).toBe(true);

    // Defeat Famine so it sits in AI discard pile before Phase 3!
    const famine = state.players.ai.battleline.find((c) => c.card.number === '247')!;
    api.removeCreature(state, 'ai', famine, 'discard');
    expect(state.players.ai.discard.some((c) => c.card.number === '247')).toBe(true);

    // Forge Crown 1 -> Phase 2 deploys War (#249)
    expect(api.forgeKeyNow(state, 'player', 6, '测试第1冠')).toBe(true);
    expect(state.bossPhase).toBe(2);
    expect(state.players.ai.battleline.some((c) => c.card.number === '249')).toBe(true);
    expect((state.customState?.lastBossCutscene as BossCutscenePayload).phase).toBe(2);

    // Forge Crown 2 -> Phase 3 deploys Death (#246) & revives fallen Famine (#247) from discard!
    expect(api.forgeKeyNow(state, 'player', 6, '测试第2冠')).toBe(true);
    expect(state.bossPhase).toBe(3);
    expect(state.players.ai.battleline.some((c) => c.card.number === '246')).toBe(true);
    expect(state.players.ai.battleline.some((c) => c.card.number === '247')).toBe(true);
    expect((state.customState?.lastBossCutscene as BossCutscenePayload).phase).toBe(3);
  });

  it('activates relics (normal & awakened) and regional environments cleanly', () => {
    expect(CAMPAIGN_RELICS).toHaveLength(14);
    const state = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      environmentId: 'blackmarket-tax',
      playerRelics: ['relic-first-spark', 'relic-crag-anvil', 'relic-opened-eye', 'relic-shadow-cloak'],
      awakenedRelicId: 'relic-first-spark',
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'brobnar',
        player: {
          amber: 8,
          battleline: [{ cardNumber: '035', exhausted: false }],
        },
        ai: { amber: 0 },
      },
    });

    // Shadow cloak +1 amber (8 -> 9), awakened First Spark lowers first forge cost by -2 (6 -> 4)
    expect(state.players.player.amber).toBe(9);
    expect(getForgeCost(state, 'player')).toBe(4);

    // Crag Anvil (+1 flank power: 5 -> 6) & Opened Eye (+1 flank armor: 0 -> 1)
    const hh = state.players.player.battleline[0]!;
    expect(getCreaturePower(state, 'player', hh)).toBe(6);
    expect(getCreatureArmor(state, 'player', hh)).toBe(1);

    // Blackmarket Tax leaks 1 Æmber at end of turn when player has >= 8
    endTurn(state);
    expect(state.players.player.amber).toBe(8);
    expect(state.players.ai.amber).toBe(1);
    evaluateCustomOutcome(state);
  });

  it('verifies remaining minigames: conveyor-blitz, fog-of-shadows, twin-gravity, and saucer-whack trap explosion', () => {
    // conveyor-blitz (8-3): pushes up to 4 cards capped at 7
    const conv = createStageBattle('8-3', {
      initialSetup: { startPhase: 'main', activeHouse: 'logos', player: { hand: ['124', '139'] } },
    });
    expect(conv.players.player.hand.length).toBe(6); // 2 + 4

    // fog-of-shadows (3-4): damaging enemy reveals target & neighbor
    const fog = createStageBattle('3-4', {
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'shadows',
        ai: { battleline: [{ cardNumber: '314' }, { cardNumber: '306' }, { cardNumber: '315' }] },
      },
    });
    const api = getEngineApi();
    const midEnemy = fog.players.ai.battleline[1]!;
    api.dealDamage(fog, 'ai', midEnemy, 1);
    evaluateCustomOutcome(fog);
    const revealed = fog.customState?.fogRevealedUids as string[];
    expect(revealed).toContain(midEnemy.uid);
    expect(revealed).toContain(fog.players.ai.battleline[0]!.uid);
    expect(revealed).toContain(fog.players.ai.battleline[2]!.uid);

    // twin-gravity (4-7): configures dual-house, ready entry, 5-slot flank-bounce
    const twin = createStageBattle('4-7');
    expect(twin.matchConfig?.dualHousePerTurn).toBe(true);
    expect(twin.matchConfig?.creaturesEnterReady).toBe(true);
    expect(twin.matchConfig?.overflowBounceFlank).toBe(true);
    expect(twin.matchConfig?.battlelineLimit?.player).toBe(5);

    // saucer-whack (5-4): killing saucer drops +1 bounty & Grenade Snib (#034) abducted explodes (+2 player / -2 ai)!
    const saucer = createStageBattle('5-4', {
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: { amber: 0, battleline: [{ cardNumber: '034', exhausted: false }] },
        ai: { amber: 3, battleline: [{ cardNumber: '195', exhausted: true }] },
      },
    });
    api.removeCreature(saucer, 'ai', saucer.players.ai.battleline[0]!, 'discard');
    expect(saucer.players.player.amber).toBe(1); // +1 bounty

    // End player turn -> AI turn start abducts slot 0 (#034 Grenade Snib) -> explodes!
    endTurn(saucer);
    expect(saucer.players.player.amber).toBe(3); // 1 + 2 explosion
    expect(saucer.players.ai.amber).toBe(1); // 3 - 2 explosion
  });

  it('verifies remaining relics (Bear Charm, Mars Stabilizer, Hive Crystal, Chain Breaker, Soul Lantern, Babble Bookmark, Quantum Lens) & environments', () => {
    const api = getEngineApi();

    // Relics bundle test
    const rState = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      playerRelics: [
        'relic-bear-flute-charm',
        'relic-babble-bookmark',
        'relic-mars-stabilizer',
        'relic-hive-crystal',
        'relic-chain-breaker',
        'relic-soul-lantern',
        'relic-quantum-lens',
        'relic-sovereign-seal',
      ],
      awakenedRelicId: 'relic-hive-crystal',
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'sanctum',
        player: {
          amber: 0,
          hand: ['239', '235'],
          battleline: [{ cardNumber: '259', exhausted: false }],
        },
        ai: { battleline: [{ cardNumber: '315', exhausted: true }] },
      },
    });

    // Babble Bookmark (+1) + Sovereign Seal (+1) archived 2 cards at match start
    expect(rState.players.player.archive.length).toBe(2);
    // Sovereign Seal reduces first forge cost by -1 (6 -> 5)
    expect(getForgeCost(rState, 'player')).toBe(5);

    // Bear Flute Charm: first reap gains +1 extra amber (1 + 1 = 2)
    expect(reapWithCreature(rState, 'player', rState.players.player.battleline[0]!.uid)).toBe(true);
    expect(rState.players.player.amber).toBe(2);

    // Mars Stabilizer: first creature played enters READY!
    const knightUid = rState.players.player.hand.find((c) => c.card.number === '239')!.uid;
    expect(playHandCard(rState, 'player', knightUid, 'right')).toBe(true);
    const playedKnight = rState.players.player.battleline.find((c) => c.uid === knightUid)!;
    expect(playedKnight.exhausted).toBe(false);

    // Awakened Hive Crystal: playing artifact (#235 has printed +1 amber) grants +2 extra amber -> 2 + 1 + 2 = 5!
    const artUid = rState.players.player.hand.find((c) => c.card.number === '235')!.uid;
    expect(playHandCard(rState, 'player', artUid)).toBe(true);
    expect(rState.players.player.amber).toBe(5);

    // Chain Breaker: negates 2 of first 3 chains gained -> leaves 1 chain
    api.gainChains(rState, 'player', 3);
    evaluateCustomOutcome(rState);
    expect(rState.players.player.chains).toBe(1);

    // Soul Lantern: first friendly creature destroyed draws 1 card
    const handBeforeDeath = rState.players.player.hand.length;
    api.removeCreature(rState, 'player', playedKnight, 'discard');
    expect(rState.players.player.hand.length).toBe(handBeforeDeath + 1);

    // Quantum Lens: end of player turn draws up to 7 (6 base + 1 lens - 1 chain penalty = 6; clear chain -> 7!)
    rState.players.player.chains = 0;
    endTurn(rState);
    expect(rState.players.player.hand.length).toBe(7);

    // Environments: quantum-surge, holy-blessing, soul-tax, spire-allies
    const envSurge = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      environmentId: 'quantum-surge',
      initialSetup: { startPhase: 'main', activeHouse: 'sanctum', player: { hand: ['230'] } },
    });
    expect(playHandCard(envSurge, 'player', envSurge.players.player.hand[0]!.uid)).toBe(true);
    expect(envSurge.players.player.hand.length).toBe(1); // drew 1 card on first Action!

    const envHeal = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      environmentId: 'holy-blessing',
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'sanctum',
        player: { amber: 0, battleline: [{ cardNumber: '239', damage: 2 }] },
      },
    });
    api.healCreature(envHeal.players.player.battleline[0]!, 2, envHeal, 'player');
    expect(envHeal.players.player.amber).toBe(1);

    const envSoul = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      environmentId: 'soul-tax',
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'dis',
        player: { amber: 2, battleline: [{ cardNumber: '083' }] },
        ai: { amber: 0 },
      },
    });
    api.removeCreature(envSoul, 'player', envSoul.players.player.battleline[0]!, 'discard');
    // Note: #083 Dust Imp gives +2 on destroy, soul-tax removes 1 from player and gives +1 to ai
    expect(envSoul.players.ai.amber).toBe(1);

    const envSpire = createStageBattle('8-1', {
      skipMulligan: true,
      initialSetup: { startPhase: 'main', activeHouse: 'untamed', player: { amber: 0 } },
    });
    expect(envSpire.players.player.amber).toBeGreaterThanOrEqual(1); // Untamed ally blessing +1 amber on Turn 1!
  });

  it('triggers Ch2 Kelifi Dragon (#037), Ch3 Old Bruno (#295 Sting), and Ch6 Pitlord (#075/#066) boss phases', () => {
    const api = getEngineApi();

    // Ch2 Kelifi Dragon (#037) on Crown 2 (Phase 3)
    const ch2 = createStageBattle('2-7', {
      skipMulligan: true,
      initialSetup: { startPhase: 'main', activeHouse: 'brobnar', player: { amber: 20 } },
    });
    api.forgeKeyNow(ch2, 'player', 6, 'c1');
    api.forgeKeyNow(ch2, 'player', 6, 'c2');
    expect(ch2.players.ai.battleline.some((c) => c.card.number === '037')).toBe(true);

    // Ch3 Old Bruno deploys #295 The Sting on Crown 1 (Phase 2)
    const ch3 = createStageBattle('3-7', {
      skipMulligan: true,
      initialSetup: { startPhase: 'main', activeHouse: 'shadows', player: { amber: 20 } },
    });
    api.forgeKeyNow(ch3, 'player', 6, 'c1');
    expect(ch3.players.ai.artifacts.some((a) => a.card.number === '295')).toBe(true);

    // Ch6 Pitlord deploys #075 Lash (Phase 1) & adds #066 Key Hammer + raises forge cost (Phase 2)
    const ch6 = createStageBattle('6-7', {
      skipMulligan: true,
      initialSetup: { startPhase: 'main', activeHouse: 'dis', player: { amber: 20 } },
    });
    expect(ch6.players.ai.artifacts.some((a) => a.card.number === '075')).toBe(true);
    api.forgeKeyNow(ch6, 'player', 6, 'c1');
    expect(ch6.players.ai.hand.some((c) => c.card.number === '066')).toBe(true);
    expect(ch6.players.player.extraForgeCostNextTurn).toBeGreaterThanOrEqual(3);
  });

  it('enforces asymmetric bossTraits (stunImmune, wipeDamageCap, maxStealPerTurn, passiveAmberPerTurn) & playerBoons', () => {
    const api = getEngineApi();

    // 1. Boss traits on 7-7 (stunImmune, wipeDamageCap: 4, maxStealPerTurn: 2, passiveAmberPerTurn: 1, ai hand limit 8)
    const bossState = createStageBattle('7-7', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'dis',
        player: {
          amber: 0,
          hand: ['059', '356'],
          battleline: [{ cardNumber: '239', exhausted: false }],
        },
        ai: {
          amber: 4,
          battleline: [
            { cardNumber: '247', exhausted: true }, // Horseman of Famine (5 power, Boss centerpiece)
            { cardNumber: '083', exhausted: true }, // Dust Imp (2 power, regular minion)
          ],
        },
      },
    });

    const famine = bossState.players.ai.battleline.find((c) => c.card.number === '247')!;
    const dustImp = bossState.players.ai.battleline.find((c) => c.card.number === '083')!;

    // stunImmune: centerpiece ignores Stun (both direct stunCreature and card stun!), small minion can still be stunned!
    expect(stunCreature(bossState, 'ai', famine)).toBe(false);
    expect(famine.stunned).toBe(false);
    expect(bossState.log.some((l) => l.text.includes('首领霸体：免疫击晕！'))).toBe(true);
    expect(stunCreature(bossState, 'ai', dustImp)).toBe(true);
    expect(dustImp.stunned).toBe(true);

    // maxStealPerTurn: capped at 2 on 7-7 even when attempting to steal 5!
    const stolen1 = api.stealAmber(bossState, 'player', 3);
    expect(stolen1).toBe(2);
    const stolen2 = api.stealAmber(bossState, 'player', 2);
    expect(stolen2).toBe(0);
    expect(bossState.customState?.stolenFromBossThisTurn).toBe(2);
    expect(bossState.players.ai.amber).toBe(2);

    // wipeDamageCap: Gateway to Dis (#059) deals 4 damage to Famine (5 power -> survives at 4 dmg) while wiping Dust Imp!
    const gatewayUid = bossState.players.player.hand.find((c) => c.card.number === '059')!.uid;
    expect(playHandCard(bossState, 'player', gatewayUid)).toBe(true);
    expect(bossState.players.ai.battleline.some((c) => c.uid === famine.uid)).toBe(true);
    expect(famine.damage).toBe(4);
    expect(bossState.players.ai.battleline.some((c) => c.uid === dustImp.uid)).toBe(false);
    expect(bossState.log.some((l) => l.text.includes('首领结界抵御了毁灭冲击！'))).toBe(true);

    // Card-based stun (#356 Inka the Spider) also respects bossTraits.stunImmune!
    bossState.activeHouse = 'untamed';
    const inkaUid = bossState.players.player.hand.find((c) => c.card.number === '356')!.uid;
    expect(playHandCard(bossState, 'player', inkaUid, 'right')).toBe(true);
    expect(bossState.pending?.kind).toBe('creature-target');
    resolvePendingChoice(bossState, famine.uid);
    expect(famine.stunned).toBe(false);

    // passiveAmberPerTurn: ending player turn starts AI turn -> AI gains +1 passive Æmber ("王座共鸣") and resets steal counter!
    const aiAmberBeforeTurn = bossState.players.ai.amber;
    endTurn(bossState);
    expect(bossState.customState?.stolenFromBossThisTurn).toBe(0);
    expect(bossState.players.ai.amber).toBe(aiAmberBeforeTurn + 1);
    expect(bossState.log.some((l) => l.text.includes('王座共鸣'))).toBe(true);

    // 2. Player boons: startAmber, extraHandSize, bonusFightPower, knightsEnterArmored
    const boonState = createBattleState(PRESET_DECKS[0]!, PRESET_DECKS[1]!, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      playerBoons: {
        startAmber: 2,
        extraHandSize: 1,
        bonusFightPower: 2,
        knightsEnterArmored: 1,
      },
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'sanctum',
        player: {
          amber: 0,
          hand: [],
          battleline: [{ cardNumber: '241', exhausted: false }], // Remiel (3 power, 0 base armor, Knight)
        },
        ai: {
          amber: 0,
          battleline: [{ cardNumber: '035', exhausted: true }], // Headhunter (5 power)
        },
      },
    });

    // startAmber applied (+2)
    expect(boonState.players.player.amber).toBe(2);
    // knightsEnterArmored applied (0 -> 1)
    const remiel = boonState.players.player.battleline[0]!;
    expect(getCreatureArmor(boonState, 'player', remiel)).toBe(1);
    // bonusFightPower (+2) lets 3-power Remiel deal 5 damage to destroy 5-power Headhunter!
    const headhunter = boonState.players.ai.battleline[0]!;
    expect(fightWithCreature(boonState, 'player', remiel.uid, headhunter.uid)).toBe(true);
    expect(boonState.players.ai.battleline).toHaveLength(0);
    // extraHandSize (+1) draws up to 7 cards in Step 5
    endTurn(boonState);
    expect(boonState.players.player.hand.length).toBe(7);
  });
});

/* ============================================================================
 * 5. LIVE DETERMINISTIC ENGINE SIMULATION OF ALL 6 PUZZLES
 *    (`1-6`, `2-6`, `3-6`, `4-6`, `5-6`, `7-6`)
 * ============================================================================ */

describe('Gate B · Live Deterministic Simulation of ALL 6 Puzzles', () => {
  const findHandUid = (state: ReturnType<typeof createBattleState>, cardNumber: string): string => {
    const found = state.players.player.hand.find((c) => c.card.number === cardNumber);
    expect(found, `Expected card #${cardNumber} in player hand`).toBeDefined();
    return found!.uid;
  };

  it('Puzzle 1-6 (满月残局): solves in 1 turn via Full Moon -> Hunting Witch -> Dust Pixie -> Dew Faerie Reap -> Key Charge', () => {
    const state = createStageBattle('1-6');
    expect(getPuzzleHint(state)).toBeTruthy();

    expect(playHandCard(state, 'player', findHandUid(state, '323'))).toBe(true); // 满月
    expect(playHandCard(state, 'player', findHandUid(state, '367'), 'right')).toBe(true); // 猎手森巫 (+1)
    expect(playHandCard(state, 'player', findHandUid(state, '351'), 'right')).toBe(true); // 花粉仙子 (+4 => 5)

    const dew = state.players.player.battleline.find((c) => c.card.number === '350')!;
    expect(reapWithCreature(state, 'player', dew.uid)).toBe(true); // 露珠妖精收获 (+2 => 7)
    expect(state.players.player.amber).toBe(7);

    expect(playHandCard(state, 'player', findHandUid(state, '325'))).toBe(true); // 钥匙充电 (-1 => 6, prompt forge)
    expect(state.pending?.kind).toBe('choice-binary');
    resolvePendingChoice(state, '0');

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('Puzzle 2-6 (战歌残局): solves in 1 turn via Warsong -> 3x Headhunter fights (Gauntlet + Anger) -> Witch off-house Key Charge', () => {
    const state = createStageBattle('2-6');
    expect(getPuzzleHint(state)).toBeTruthy();

    // 1. Play Warsong (#018)
    expect(playHandCard(state, 'player', findHandUid(state, '018'))).toBe(true);

    const hh = state.players.player.battleline.find((c) => c.card.number === '035')!;
    const pixies = state.players.ai.battleline.filter((c) => c.card.number === '351');
    expect(pixies).toHaveLength(3);

    // 2. Natural fight #1 (+2 amber)
    expect(fightWithCreature(state, 'player', hh.uid, pixies[0]!.uid)).toBe(true);
    expect(state.players.player.amber).toBe(2);

    // 3. Gauntlet of Command (#022) -> ready & fight #2 (+2 amber => 4)
    const gauntlet = state.players.player.artifacts.find((a) => a.card.number === '022')!;
    expect(useArtifactAction(state, 'player', gauntlet.uid)).toBe(true);
    resolvePendingChoice(state, hh.uid);
    resolvePendingChoice(state, pixies[1]!.uid);
    expect(state.players.player.amber).toBe(4);

    // 4. Anger (#001: +1 printed amber => 5) -> ready & fight #3 (+2 amber => 7)
    expect(playHandCard(state, 'player', findHandUid(state, '001'))).toBe(true);
    resolvePendingChoice(state, hh.uid);
    resolvePendingChoice(state, pixies[2]!.uid);
    expect(state.players.player.amber).toBe(7);

    // 5. Off-house Key Charge (#325) via Witch of the Wilds (#347) -> forge Crown 3!
    expect(playHandCard(state, 'player', findHandUid(state, '325'))).toBe(true);
    expect(state.pending?.kind).toBe('choice-binary');
    resolvePendingChoice(state, '0');

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('Puzzle 3-6 (暗巷残局): solves in 1 turn via Bait & Switch -> Magda -> Ghostly Hand -> Key of Darkness (8 cost)', () => {
    const state = createStageBattle('3-6');
    expect(getPuzzleHint(state)).toBeTruthy();

    expect(playHandCard(state, 'player', findHandUid(state, '267'))).toBe(true); // 诱导消费 (1:5 -> 3:3)
    expect(state.players.player.amber).toBe(3);
    expect(state.players.ai.amber).toBe(3);

    expect(playHandCard(state, 'player', findHandUid(state, '303'), 'right')).toBe(true); // 老鼠麦格达 (5:1)
    expect(state.players.player.amber).toBe(5);
    expect(state.players.ai.amber).toBe(1);

    expect(playHandCard(state, 'player', findHandUid(state, '270'))).toBe(true); // 天降贼手 (+2 & steal 1 => 8:0)
    expect(state.players.player.amber).toBe(8);
    expect(state.players.ai.amber).toBe(0);

    expect(playHandCard(state, 'player', findHandUid(state, '273'))).toBe(true); // 黑暗钥匙 (6+2=8 -> auto forge!)
    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('Puzzle 4-6 (量子残局): solves in 1 turn via Transposition Sandals on Titan Mechanic -> swap Dew Faerie -> Reap -> Phase Shift -> Key Charge (5 cost)', () => {
    const state = createStageBattle('4-6');
    expect(getPuzzleHint(state)).toBeTruthy();

    const dew = state.players.player.battleline.find((c) => c.card.number === '350')!;
    const titan = state.players.player.battleline.find((c) => c.card.number === '154')!;

    // 1. Attach Transposition Sandals (#159, +1 amber => 4) to Titan Mechanic (#154)
    expect(playHandCard(state, 'player', findHandUid(state, '159'))).toBe(true);
    resolvePendingChoice(state, titan.uid);
    expect(state.players.player.amber).toBe(4);

    // 2. Activate Titan Mechanic's Sandals action to swap with flank Dew Faerie -> Titan on flank (cost 5) & Dew usable!
    expect(useCreatureAction(state, 'player', titan.uid)).toBe(true);
    resolvePendingChoice(state, dew.uid);
    expect(getForgeCost(state, 'player')).toBe(5);

    // 3. Reap Dew Faerie (+2 amber => 6)
    expect(reapWithCreature(state, 'player', dew.uid)).toBe(true);
    expect(state.players.player.amber).toBe(6);

    // 4. Phase Shift (#117) -> Key Charge (#325: -1 => 5, forge at 5!)
    expect(playHandCard(state, 'player', findHandUid(state, '117'))).toBe(true);
    expect(playHandCard(state, 'player', findHandUid(state, '325'))).toBe(true);
    expect(state.pending?.kind).toBe('choice-binary');
    resolvePendingChoice(state, '0');

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('Puzzle 5-6 (定向诱拐斩): solves in 1 turn via Crystal Hive -> 3x Mars Reap -> Key Abduction (bounce Jammer & hand=7, cost 8 <= 10)', () => {
    const state = createStageBattle('5-6');
    expect(getPuzzleHint(state)).toBeTruthy();

    // 1. Activate Crystal Hive (#182)
    const hive = state.players.player.artifacts.find((a) => a.card.number === '182')!;
    expect(useArtifactAction(state, 'player', hive.uid)).toBe(true);

    // 2. Reap John Smyth (#195), Blypyp (#190), Tunk (#199) (+2 each => 3 + 6 = 9)
    const smyth = state.players.player.battleline.find((c) => c.card.number === '195')!;
    const blypyp = state.players.player.battleline.find((c) => c.card.number === '190')!;
    const tunk = state.players.player.battleline.find((c) => c.card.number === '199')!;

    expect(reapWithCreature(state, 'player', smyth.uid)).toBe(true);
    expect(reapWithCreature(state, 'player', blypyp.uid)).toBe(true);
    expect(reapWithCreature(state, 'player', tunk.uid)).toBe(true);
    expect(state.players.player.amber).toBe(9);

    // 3. Play Key Abduction (#166: +1 => 10, bounces 3 friendly Mars + AI Grabber Jammer -> cost 6+9-7 = 8 <= 10!)
    expect(playHandCard(state, 'player', findHandUid(state, '166'))).toBe(true);
    expect(state.pending?.kind).toBe('choice-binary');
    resolvePendingChoice(state, '0');

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('Puzzle 7-6 (史诗七圣咏): solves in 1 turn despite 12-cost Jammer lock via 7 Sanctum plays + Epic Quest Omni', () => {
    const state = createStageBattle('7-6');
    expect(getPuzzleHint(state)).toBeTruthy();
    expect(getForgeCost(state, 'player')).toBe(12);

    // 1. Choose Sanctum & pick up 3 archived knights
    chooseHouse(state, 'sanctum');
    expect(state.phase).toBe('archive-choice');
    resolveArchiveChoice(state, true);
    expect(state.phase).toBe('main');

    // 2. Play all 7 Sanctum cards in hand
    for (const num of ['230', '216', '225', '235', '238', '239', '259']) {
      expect(playHandCard(state, 'player', findHandUid(state, num), 'right')).toBe(true);
    }
    expect(state.players.player.sanctumCardsPlayedThisTurn).toBe(7);

    // 3. Activate Epic Quest (#231) Omni -> 0-cost forge Crown 3!
    const quest = state.players.player.artifacts.find((a) => a.card.number === '231')!;
    expect(useArtifactAction(state, 'player', quest.uid)).toBe(true);

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
  });

  it('enforces strict turnLimit: 1 on puzzle-lethal when ending Turn 1 without winning', () => {
    const state = createStageBattle('1-6');
    endTurn(state);
    expect(state.winner).toBe('ai');
    expect(state.phase).toBe('game-over');
  });
});
