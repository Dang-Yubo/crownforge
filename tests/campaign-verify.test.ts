import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { KEYFORGE_CARDS, type HouseId } from '../assets/shared/keyforge-cards.ts';
import type { StageConfig } from '../assets/shared/campaign-contracts.ts';
import {
  canCreatureAction,
  canCreatureFight,
  canCreatureReap,
  cancelPendingChoice,
  chooseHouse,
  createBattleState,
  discardHandCard,
  endTurn,
  evaluateCustomOutcome,
  fightWithCreature,
  getBattleMatchStats,
  getCreatureArmor,
  getCreaturePower,
  getEngineApi,
  getForgeCost,
  isBossCenterpieceCreature,
  grantTutorialCardsToHand,
  markPuzzleHintUsed,
  playHandCard,
  reapWithCreature,
  resolveArchiveChoice,
  resolveMulligan,
  resolvePendingChoice,
  stunCreature,
  useArtifactAction,
  useCreatureAction,
} from '../assets/game/battle-engine.ts';
import {
  canAddPodCard, editPodCard, generateRandomHousePod, getCardByNumber,
  PRESET_DECKS, validateHousePod, type ArchonDeck,
} from '../assets/game/decks.ts';
import { getAllDecks, getPlayableDecks, saveOrUpdateDeck } from '../assets/game/deck-storage.ts';
import { deckCopyError, bundleError, CARD_BUNDLES, DIS_SIN_LORDS_BUNDLE } from '../assets/shared/card-bundles.ts';
import {
  isCreatureHiddenByFog,
  maskLogTextForFog,
  shouldMaskVisualCardEvent,
} from '../assets/ui/fog-mask.ts';
import { UNLOCK_TOUR_SCRIPTS } from '../assets/ui/overworld-unlock-tour.ts';
import { cardTier, rarityLabel } from '../assets/shared/card-rarity.ts';
import { getTemporaryStatuses } from '../assets/game/temp-status-projector.ts';
import {
  ALL_CAMPAIGN_STAGES,
  CAMPAIGN_PODS,
  CAMPAIGN_RELICS,
  CHAPTER_META,
  DIS_LEGENDARY_POD_ID,
  MASTER_TRIAL_STAGES,
  MAX_OWNED_CARD_COPIES,
  STAGE_DIALOGUES,
  VAULT_CRATE_PRICE,
  VAULT_EPIC_PITY_LIMIT,
  VAULT_ODDS,
  advanceTutorialOnAction,
  buildPlayerArchonDeckForStage,
  buyPod,
  buyRelic,
  buyVaultCrate,
  claimChapterStarChest,
  claimStarMilestone,
  claimVaultCards,
  getVaultMastery,
  takeOverflowReceipt,
  CHAPTER_STAR_CHESTS,
  STAR_MILESTONES,
  resolvePodCards,
  crackVaultCrate,
  createDefaultCampaignSave,
  createEmptyMatchStats,
  deployImpOffer,
  dismissTutorialBanner,
  drawRandomVaultCardsForSave,
  ensureCampaignHooksRegistered,
  evaluateStageObjectives,
  finishLastStandPrep,
  getActiveTutorialStep,
  getAwakenedRelicIds,
  getDiscoveredCards,
  getMaxAwakenedRelics,
  getMaxRelicSlots,
  getOwnedCardCount,
  getOwnedCardCounts,
  getPodById,
  getPuzzleHint,
  getRelicAwakenPrice,
  getRelicById,
  getRelicHudStatus,
  getStageById,
  getStageLoadoutMode,
  getStageStarRewards,
  getStagesByChapter,
  getStageUnlockStatus,
  getTotalCampaignStars,
  getTunerAvailableCardCaps,
  getTutorialSteps,
  getVaultEpicPity,
  getVaultHouses,
  getVaultPoolStats,
  isStageUnlocked,
  isRelicAwakeningUnlocked,
  isTutorialActionAllowed,
  loadCampaignSave,
  pushMinecart,
  recordSeenCards,
  recordStageClear,
  resetCampaignSave,
  revealVaultCard,
  revealVaultCards,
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
  it('keeps all special groups indivisible in both editors and in random pods', () => {
    for (const bundle of CARD_BUNDLES) {
      const { house, cards } = bundle;
      const filled = generateRandomHousePod(house, () => 0);
      expect(validateHousePod(house, filled).ok).toBe(true);
      expect(filled.filter((n) => cards.includes(n))).toEqual(cards);
      expect(generateRandomHousePod(house, () => 0.99).some((n) => cards.includes(n))).toBe(false);
      for (const number of cards) {
        const draft = [...filled];
        editPodCard(draft, number, 'remove');
        expect(draft.length).toBe(12 - cards.length);
        expect(bundleError(draft)).toBeUndefined();
        expect(canAddPodCard([...draft, draft[0]!], number)).toBe(false);
        editPodCard(draft, number, 'add');
        expect(draft).toEqual(filled);
        draft.pop();
        expect(canAddPodCard(draft, number)).toBe(false);
        expect(bundleError([...filled, number])).toContain(bundle.name);
        expect(bundleError(filled.filter((n) => n !== number))).toContain(bundle.name);
      }
    }
    for (const deck of PRESET_DECKS) expect(deckCopyError(deck.cards), deck.id).toBeUndefined();
    for (const stage of [...ALL_CAMPAIGN_STAGES, ...MASTER_TRIAL_STAGES]) {
      expect(deckCopyError(stage.enemyCards), stage.id).toBeUndefined();
      const traits = stage.matchConfig.bossTraits;
      if (traits?.stunImmune || typeof traits?.wipeDamageCap === 'number') {
        expect(
          traits.coreCreatureNumbers?.length ?? 0,
          `${stage.id} enables core-only boss traits without coreCreatureNumbers`,
        ).toBeGreaterThan(0);
        for (const num of traits.coreCreatureNumbers ?? []) {
          expect(getCardByNumber(num).type, `${stage.id} core #${num} must be a creature`).toBe('生物');
        }
      }
    }
  });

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
      const spoken = [
        ...dlg!.preBattle,
        ...(dlg!.postVictory ?? []),
      ];
      for (const line of spoken) {
        expect(line.text.startsWith('（'), `${stage.id} dialogue should be spoken, not a stage direction: ${line.text}`).toBe(false);
      }
      for (const slide of [...(dlg!.openingCutscene ?? []), ...(dlg!.victoryCutscene ?? [])]) {
        expect(slide.caption, `${stage.id} cutscene caption`).not.toMatch(/反转|悬念|闭环/);
        expect(slide.subcaption ?? '', `${stage.id} cutscene subcaption`).not.toMatch(/反转|闭环/);
      }

      // Normal stages strictly compose legal 12-card House pods; Ch1 Boss is a balanced 2-house 24-card deck, Ch2–Ch8 Bosses expand to 40..48 cards
      if (stage.kind === 'boss') {
        const minBossDeck = stage.chapter === 1 ? 24 : 40;
        expect(stage.enemyCards.length, `Boss stage ${stage.id} deck size`).toBeGreaterThanOrEqual(minBossDeck);
        expect(stage.enemyCards.length, `Boss stage ${stage.id} deck cap`).toBeLessThanOrEqual(48);
        expect(stage.matchConfig.bossTraits, `Boss stage ${stage.id} missing bossTraits`).toBeDefined();
        expect(stage.matchConfig.bossTraits?.stunImmune).toBe(true);
        expect(
          stage.matchConfig.bossTraits?.coreCreatureNumbers?.length ?? 0,
          `Boss stage ${stage.id} must declare coreCreatureNumbers`,
        ).toBeGreaterThan(0);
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

    // Verify v3.0 literary script comic cutscenes across all 8 chapters (zero prologue spoilers!)
    expect(STAGE_DIALOGUES['1-1']?.openingCutscene?.map((s) => s.image)).toEqual([
      'images/story/cutscene-prologue-rift.webp',
      'images/story/cutscene-logos-rescue.webp',
    ]);
    expect(STAGE_DIALOGUES['1-1']?.openingCutscene?.[0]?.subcaption).not.toContain('原初');
    expect(STAGE_DIALOGUES['1-1']?.openingCutscene?.[0]?.subcaption).not.toContain('真王冠');
    expect(STAGE_DIALOGUES['1-2']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-bear-rescue.webp');
    expect(STAGE_DIALOGUES['1-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch1-worldtree.webp');
    expect(STAGE_DIALOGUES['2-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch2-dragon-forge.webp');
    expect(STAGE_DIALOGUES['3-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch3-empty-vault.webp');
    expect(STAGE_DIALOGUES['4-5']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch4-future-self.webp');
    expect(STAGE_DIALOGUES['5-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch5-ufo-crash.webp');
    expect(STAGE_DIALOGUES['6-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch6-airship-ascent.webp');
    expect(STAGE_DIALOGUES['7-1']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-ch6-airship-ascent.webp');
    expect(STAGE_DIALOGUES['7-7']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch7-horsemen-twist.webp');
    expect(STAGE_DIALOGUES['8-1']?.openingCutscene?.[0]?.image).toBe('images/story/cutscene-ch8-seven-allies.webp');
    expect(STAGE_DIALOGUES['8-3']?.victoryCutscene?.[0]?.image).toBe('images/story/cutscene-ch8-amber-rain.webp');
    expect(STAGE_DIALOGUES['1-1']?.preBattle.some((l) => Boolean(l.bustId && l.emotion))).toBe(true);

    // Verify all 52 main stages + 5 exclusive Star Trials (57 total) have bespoke 3-star objectives & progressive rewards
    expect(MASTER_TRIAL_STAGES).toHaveLength(5);
    for (const stage of [...ALL_CAMPAIGN_STAGES, ...MASTER_TRIAL_STAGES]) {
      expect(stage.starObjectives, `Stage ${stage.id} missing starObjectives`).toBeDefined();
      expect(stage.starObjectives).toHaveLength(3);
      expect(stage.starObjectives![0]!.star).toBe(1);
      expect(stage.starObjectives![0]!.rule.kind).toBe('win');
      expect(stage.starObjectives![1]!.star).toBe(2);
      expect(stage.starObjectives![2]!.star).toBe(3);
      expect(stage.star2RewardAmber, `Stage ${stage.id} missing star2RewardAmber`).toBeGreaterThan(0);
      expect(stage.star3RewardAmber, `Stage ${stage.id} missing star3RewardAmber`).toBeGreaterThan(stage.star2RewardAmber!);
      if (stage.star3BonusCard) {
        expect(getCardByNumber(stage.star3BonusCard).number).toBe(stage.star3BonusCard);
      }
    }

    // Chapter 1 has zero star gates; Chapters 2..8 & Master Trials have ascending star gates
    for (const ch1Stage of getStagesByChapter(1)) {
      expect(ch1Stage.requiredStars ?? 0).toBe(0);
    }
    expect(getStageById('2-6').requiredStars).toBe(16);
    expect(getStageById('2-7').requiredStars).toBe(20);
    expect(getStageById('8-1').requiredStars).toBe(105);
    expect(getStageById('8-3').requiredStars).toBe(115);
    expect(MASTER_TRIAL_STAGES.map((t) => t.requiredStars)).toEqual([undefined, 40, 60, 95, 130]);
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
    expect(c11.earnedAmber).toBe(getStageStarRewards(s11).total3StarAmber);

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

    // 2-1: Player still fights with 2-house deck (24 cards) against pure Brobnar+Untamed sentries to EARN Brobnar's pod -> unlocks 3-house 36-card assembly for 2-2!
    const s21 = getStageById('2-1');
    expect(s21.enemyHouses).toEqual(['brobnar', 'untamed']);
    const deck21 = buildPlayerArchonDeckForStage(loadCampaignSave(), s21);
    expect(deck21.houses).toEqual(['logos', 'untamed']);
    expect(deck21.cards).toHaveLength(24);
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
    expect(buyVaultCrate().reason).toContain('4-3');

    // Grant sufficient amber to test shop purchases & chapter/stage gates
    const funded = loadCampaignSave();
    funded.crystalAmber += 900;
    saveCampaignSave(funded);

    // Chapter-gated relics: 2-3 relic succeeds, Ch3/Ch7 relics blocked until cleared!
    expect(buyRelic('relic-shadow-cloak').ok).toBe(false);
    expect(buyRelic('relic-sovereign-seal').ok).toBe(false);
    const buyRelicRes = buyRelic('relic-first-spark');
    expect(buyRelicRes.ok).toBe(true);
    expect(buyRelicRes.save.ownedRelicIds).toContain('relic-first-spark');
    expect(buyRelicRes.save.equippedRelicIds).toContain('relic-first-spark');

    // Unequip & re-equip
    expect(toggleEquipRelic('relic-first-spark').equipped).toBe(false);
    expect(toggleEquipRelic('relic-first-spark').equipped).toBe(true);

    // Advanced pod requires clearing X-5; Legendary pod requires clearing Chapter Final Boss X-7!
    expect(buyPod('pod-brobnar-cannon').ok).toBe(false);
    expect(buyPod('pod-brobnar-dragon').ok).toBe(false);
    expect(getStageUnlockStatus(loadCampaignSave(), getStageById('2-6')).starsMet).toBe(false);
    for (const st of ALL_CAMPAIGN_STAGES.slice(0, 12)) {
      recordStageClear(st, st.kind === 'puzzle' ? 1 : 5, 3, 0);
    }
    expect(getTotalCampaignStars(loadCampaignSave())).toBeGreaterThanOrEqual(32);
    expect(getStageUnlockStatus(loadCampaignSave(), getStageById('2-6')).unlocked).toBe(true);
    // 2-5 is now cleared -> advanced pod unlocked, but 2-7 not yet cleared -> legendary pod STILL locked!
    expect(buyPod('pod-brobnar-cannon').ok).toBe(true);
    expect(buyPod('pod-brobnar-dragon').ok).toBe(false);
    recordStageClear(getStageById('2-7'), 7, 3, 0);
    const buyPodRes = buyPod('pod-brobnar-dragon');
    expect(buyPodRes.ok).toBe(true);
    expect(buyPodRes.save.unlockedPodIds).toContain('pod-brobnar-dragon');

    // 4-3: Unlocks pod-tuner + Vault Crate (50 amber -> pick three of five)
    const c43 = recordStageClear(getStageById('4-3'), 6, 3, 1);
    expect(c43.newlyUnlockedSystem).toBe('pod-tuner');
    const amberBeforeCrate = loadCampaignSave().crystalAmber;
    const crateRes = buyVaultCrate();
    expect(crateRes.ok).toBe(true);
    expect(crateRes.cards).toHaveLength(5);
    expect(crateRes.save.crystalAmber).toBe(amberBeforeCrate - VAULT_CRATE_PRICE);
    expect(crateRes.save.ownedBonusCards).toEqual(c43.save.ownedBonusCards);
    for (const number of crateRes.cards) expect(revealVaultCard(number).ok).toBe(true);
    expect(claimVaultCards(crateRes.cards.slice(0, 3)).save.ownedBonusCards).toEqual([...c43.save.ownedBonusCards, ...crateRes.cards.slice(0, 3)]);

    // Custom pod tuning strictly requires owning each copy used
    const tunedCards = ['110', '114', '124', '124', '129', '129', '136', '139', '139', '144', '144', '145'];
    expect(saveCustomPodCards('pod-logos-scout', tunedCards).ok).toBe(false);
    recordStageClear(getStageById('4-1'), 6, 3, 1); // Unlocks pod-logos-archive containing '114'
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

  it('only adds a house to the vault after its own boss, regardless of starter or purchased pods', () => {
    const save = createDefaultCampaignSave();
    save.unlockedPodIds = CAMPAIGN_PODS.map((pod) => pod.id);
    const clear = { stars: 1, bestTurns: 8, clears: 1 } as const;
    expect(getVaultHouses(save)).toEqual([]);
    const eligible: HouseId[] = [];
    for (const { id, houseId } of CHAPTER_META) {
      save.clearedStages[`${id}-3`] = clear;
      expect(getVaultHouses(save)).toEqual(eligible);
      if (houseId === 'spire') break;
      save.clearedStages[`${id}-7`] = clear;
      eligible.push(houseId);
      expect(getVaultHouses(save)).toEqual(eligible);
      const cards = drawRandomVaultCardsForSave(save, 3, () => 0.99999);
      expect(new Set(cards).size).toBe(3);
      for (const n of cards) {
        expect(eligible).toContain(getCardByNumber(n).houseId);
        expect(CARD_BUNDLES.flatMap((b) => b.cards)).not.toContain(n);
      }
    }
  });

  it('uses the printed diamond and star tiers and the same 70/25/5 odds before and after Dis', () => {
    const save = recordStageClear(getStageById('1-7'), 6, 3, 0).save;
    expect(rarityLabel(getCardByNumber('345'))).toBe('● 普通');
    expect(rarityLabel(getCardByNumber('307'))).toBe('◆ 稀有');
    expect(rarityLabel(getCardByNumber('037'))).toBe('★ 史诗');
    expect(VAULT_ODDS).toEqual({ 普通: 70, 稀有: 25, 史诗: 5 });
    const tier = (roll: number) => cardTier(getCardByNumber(drawRandomVaultCardsForSave(save, 1, () => roll)[0]!));
    for (const chapter of ['1-7', '6-7']) {
      save.clearedStages[chapter] = save.clearedStages['1-7']!;
      expect([0, 0.69999, 0.7, 0.94999, 0.95, 0.99999].map(tier))
        .toEqual(['普通', '普通', '稀有', '稀有', '史诗', '史诗']);
    }
  });

  it('keeps the first Sin Lord and Timetraveller epic but excludes both from even all-epic draws', () => {
    expect(rarityLabel(getCardByNumber('089'))).toBe('★ 史诗');
    expect(rarityLabel(getCardByNumber('153'))).toBe('★ 史诗');
    for (const n of ['090', '091', '111', '246', '247', '248', '249']) {
      expect(cardTier(getCardByNumber(n))).toBe('传说');
    }
    const save = createDefaultCampaignSave();
    save.clearedStages['4-7'] = { stars: 1, bestTurns: 8, clears: 1 };
    save.clearedStages['6-7'] = { stars: 1, bestTurns: 8, clears: 1 };
    const epic = drawRandomVaultCardsForSave(save, 120, () => 0.99);
    expect(epic.length).toBeGreaterThan(0);
    expect(epic).not.toContain('089');
    expect(epic).not.toContain('153');
  });

  it('exhausts all three vault pools with all chapters cleared, excluding exactly nine bundled cards', () => {
    const save = createDefaultCampaignSave();
    for (let chapter = 1; chapter <= 7; chapter++) {
      save.clearedStages[`${chapter}-7`] = { stars: 1, bestTurns: 8, clears: 1 };
    }
    expect(getVaultPoolStats(save).total).toBe(356); // Five pairs in the starter pod.
    save.unlockedPodIds = [];
    const pool = [0.25, 0.8, 0.99].flatMap((roll) => drawRandomVaultCardsForSave(save, 370, () => roll));
    expect(new Set(pool).size).toBe(361);
    for (const n of ['089', '090', '091', '111', '153', '246', '247', '248', '249']) {
      expect(pool).not.toContain(n);
    }
  });

  it('refunds a legacy paid offer containing a special card once without granting it', () => {
    const save = createDefaultCampaignSave();
    save.pendingVaultCrate = { cards: ['090', '345', '307'], revealed: ['345'] };
    saveCampaignSave(save);
    const updated = loadCampaignSave();
    expect(updated.pendingVaultCrate).toBeUndefined();
    expect(updated.seenCardNumbers).toContain('345');
    expect(updated.ownedBonusCards).toEqual([]);
    saveCampaignSave(updated);
    expect(loadCampaignSave().crystalAmber).toBe(60);
  });

  it('shares the Sin Lords pod with 6-7 and sells it only after the clear', () => {
    const boss = getStageById('6-7');
    const pod = getPodById(DIS_LEGENDARY_POD_ID);
    expect(boss.enemyCards).toHaveLength(44);
    expect(boss.enemyCards.slice(0, 12)).toEqual(pod.cards);
    expect(pod.tier).toBe('legendary');
    for (const n of DIS_SIN_LORDS_BUNDLE) {
      expect(boss.enemyCards.filter((c) => c === n)).toHaveLength(1);
      const partial = pod.cards.map((c) => c === n ? '092' : c);
      expect(validateHousePod('dis', partial).ok).toBe(false);
      const duplicate = pod.cards.map((c) => c === '100' ? n : c);
      expect(validateHousePod('dis', duplicate).ok).toBe(false);
    }
    const save = createDefaultCampaignSave();
    save.crystalAmber = 900;
    save.unlockedPodIds.push('pod-dis-reaper');
    saveCampaignSave(save);
    expect(buyPod(pod.id).ok).toBe(false);
    expect(saveCustomPodCards('pod-dis-reaper', pod.cards).ok).toBe(false);
    const clear = recordStageClear(boss, 8, 3, 1);
    expect(clear.save.unlockedPodIds).not.toContain(pod.id);
    const purchase = buyPod(pod.id);
    expect(purchase.ok).toBe(true);
    expect(purchase.save.crystalAmber).toBe(clear.save.crystalAmber - 440);
    expect(buyPod(pod.id).ok).toBe(false);
    expect(saveCustomPodCards('pod-dis-reaper', pod.cards).ok).toBe(true);
    for (const n of DIS_SIN_LORDS_BUNDLE) expect(getDiscoveredCards(loadCampaignSave()).has(n)).toBe(true);
  });

  it('enforces owned single-card counts in the Pod Tuner (0 hidden/blocked, 1..2 capped by ownership & max 2)', () => {
    const save = createDefaultCampaignSave();
    // Initial save owns only pod-logos-scout: 110×2, 124×2, 129×2, 136×1, 139×2, 144×2, 145×1
    const baseCaps = getTunerAvailableCardCaps(save, 'logos');
    expect(baseCaps['110']).toBe(2);
    expect(baseCaps['136']).toBe(1);
    expect(baseCaps['114']).toBeUndefined();
    expect(baseCaps['111']).toBeUndefined();

    // Trying to slot a 3rd copy of '110' (only 2 owned) or unowned '114' must fail
    const overOwned = ['110', '110', '110', '124', '129', '129', '136', '139', '139', '144', '144', '145'];
    expect(saveCustomPodCards('pod-logos-scout', overOwned).ok).toBe(false);

    // Gaining 2 extra bonus copies of '110' keeps legal copies at 2, and 1 copy of '114' unlocks cap 1
    save.ownedBonusCards.push('110', '110', '114');
    saveCampaignSave(save);
    const nextCaps = getTunerAvailableCardCaps(loadCampaignSave(), 'logos');
    expect(nextCaps['110']).toBe(2);
    expect(nextCaps['114']).toBe(1);
    expect(saveCustomPodCards('pod-logos-scout', overOwned).ok).toBe(false);

    // Full Mastery sandbox (156★) unlocks all legal cards of the house at full legal cap
    const s2 = loadCampaignSave();
    s2.sandboxTunerUnlocked = true;
    saveCampaignSave(s2);
    const sbCaps = getTunerAvailableCardCaps(loadCampaignSave(), 'logos');
    expect(sbCaps['115']).toBe(2);
    expect(sbCaps['111']).toBe(1);
  });

  it('preserves legacy incomplete decks for repair but excludes them from match selection', () => {
    const base = PRESET_DECKS.find((d) => d.houses.includes('dis'))!;
    const deck = { ...base, id: 'old-dis', source: 'custom' as const, cards: base.cards.map((n) => n === '092' ? '089' : n) };
    localStorage.setItem('crownforge:saved-decks:v1', JSON.stringify({ saved: [deck] }));
    expect(getAllDecks().some((d) => d.id === deck.id)).toBe(true);
    expect(getPlayableDecks().some((d) => d.id === deck.id)).toBe(false);
    expect(() => saveOrUpdateDeck(deck)).toThrow('宗罪之主');
  });

  it('recovers known cards from old saves without treating presets or locked pods as owned', () => {
    const save = createDefaultCampaignSave();
    delete save.seenCardNumbers;
    save.ownedBonusCards.push('037');
    save.customPodCards['pod-logos-scout'] = ['114'];
    save.customPodCards['pod-untamed-bear'] = ['345'];
    save.pendingVaultCrate = { cards: ['300', '302', '307'], revealed: ['302'] };
    saveCampaignSave(save);
    const seen = getDiscoveredCards(loadCampaignSave(), [
      ...PRESET_DECKS, { ...PRESET_DECKS[0]!, source: 'custom', cards: ['033'] },
    ]);
    for (const n of ['110', '114', '037', '302', '033']) expect(seen.has(n)).toBe(true);
    for (const n of ['001', '345', '300', '307']) expect(seen.has(n)).toBe(false);
    recordSeenCards(['002', '002', 'invalid']);
    expect(loadCampaignSave().seenCardNumbers).toEqual(['002']);
    expect(loadCampaignSave().ownedBonusCards).toEqual(['037']);
    expect(loadCampaignSave().pendingVaultCrate).toEqual(save.pendingVaultCrate);
  });

  it('discovers only turned faces until the full offer is seen, then keeps unchosen cards discovered', () => {
    const save = createDefaultCampaignSave();
    const cards = ['345', '037', '307'];
    save.pendingVaultCrate = { cards, revealed: [] };
    saveCampaignSave(save);
    expect(cards.some((n) => getDiscoveredCards(loadCampaignSave()).has(n))).toBe(false);
    revealVaultCard('037');
    expect(loadCampaignSave().seenCardNumbers).toEqual(['037']);
    revealVaultCard('307');
    revealVaultCard('345');
    claimVaultCards(['307']);
    expect(loadCampaignSave().ownedBonusCards).toEqual(['307']);
    expect(loadCampaignSave().seenCardNumbers?.sort()).toEqual([...cards].sort());
  });

  it('persists a paid offer through reloads and rejects early, foreign or repeated rewards', () => {
    const save = recordStageClear(getStageById('3-7'), 6, 3, 0).save;
    save.crystalAmber = VAULT_CRATE_PRICE * 2;
    saveCampaignSave(save);
    expect(buyVaultCrate().ok).toBe(false);
    save.unlockedSystems.push('pod-tuner');
    saveCampaignSave(save);
    const { cards } = buyVaultCrate();
    const [a, b, c] = cards;
    expect(cards.every((n) => getCardByNumber(n).houseId === 'shadows')).toBe(true);
    expect(revealVaultCard('345').ok).toBe(false);
    expect(revealVaultCard(b!).ok).toBe(true);
    expect(revealVaultCard(b!).ok).toBe(false);
    expect(revealVaultCards([a!, b!, c!]).ok).toBe(false);
    expect(revealVaultCards([a!, a!]).ok).toBe(false);
    expect(buyVaultCrate().ok).toBe(false);
    expect(loadCampaignSave().pendingVaultCrate).toEqual({ cards, revealed: [b], pityBefore: 0, pickCount: 3 });
    expect(loadCampaignSave().crystalAmber).toBe(VAULT_CRATE_PRICE);
    expect(revealVaultCard(c!).ok).toBe(true);
    expect(claimVaultCards([a!, b!, c!]).ok).toBe(false);
    expect(revealVaultCard(a!).ok).toBe(true);
    expect(revealVaultCards(cards.slice(3)).ok).toBe(true);
    for (const invalid of [[a], [a,b], [a,b,b], [a,b,'345'], cards]) {
      expect(claimVaultCards(invalid).ok).toBe(false);
    }
    expect(claimVaultCards([a,b,c]).ok).toBe(true);
    expect(claimVaultCards([a,b,c]).ok).toBe(false);
    expect(loadCampaignSave().ownedBonusCards).toEqual([...save.ownedBonusCards, a,b,c]);
    expect(loadCampaignSave().pendingVaultCrate).toBeUndefined();
    expect(buyVaultCrate().ok).toBe(true);
    for (const n of loadCampaignSave().pendingVaultCrate!.cards) revealVaultCard(n);
    expect(claimVaultCards(loadCampaignSave().pendingVaultCrate!.cards.slice(0, 3)).ok).toBe(true);
    expect(buyVaultCrate().ok).toBe(false);
    expect(loadCampaignSave().crystalAmber).toBe(0);
  });

  it('counts cards across unlocked pods + bonus cards, caps at 2, and excludes 2-copy cards from vault draws', () => {
    const save = createDefaultCampaignSave();
    save.clearedStages['1-7'] = { stars: 3, bestTurns: 6, clears: 1 };
    save.unlockedSystems.push('pod-tuner');
    // Starter pod-untamed-bear has 338×2, 345×2, 350×2, 351×2, 332×1, 340×1, 360×1, 370×1
    save.unlockedPodIds.push('pod-untamed-bear');
    expect(getOwnedCardCount(save, '345')).toBe(2);
    expect(getOwnedCardCount(save, '360')).toBe(1);
    expect(getOwnedCardCount(save, '347')).toBe(0);

    // Adding a 3rd copy of 345 via ownedBonusCards cannot increase the cap of 2
    save.ownedBonusCards.push('345', '345');
    expect(getOwnedCardCount(save, '345')).toBe(MAX_OWNED_CARD_COPIES);
    expect(getOwnedCardCounts(save)['345']).toBe(MAX_OWNED_CARD_COPIES);

    // Unlocking pod-untamed-witch adds 338 (making 2+1=3) and 350 (2+1=3)
    save.unlockedPodIds.push('pod-untamed-witch');
    expect(getOwnedCardCount(save, '338')).toBe(2);
    expect(getOwnedCardCount(save, '350')).toBe(2);

    // Exhausting the entire Untamed vault pool must NEVER draw 345, 338, or 350
    const drawnAll = drawRandomVaultCardsForSave(save, 100, () => 0.1);
    expect(drawnAll).not.toContain('345');
    expect(drawnAll).not.toContain('338');
    expect(drawnAll).not.toContain('350');
    expect(drawnAll).toContain('360');

    // Maxing out every eligible Untamed card disables opening a crate without spending amber
    for (const card of KEYFORGE_CARDS) {
      if (card.houseId !== 'untamed') continue;
      while (getOwnedCardCount(save, card.number) < MAX_OWNED_CARD_COPIES) {
        save.ownedBonusCards.push(card.number);
      }
    }
    expect(getVaultPoolStats(save).total).toBe(0);
    save.crystalAmber = VAULT_CRATE_PRICE;
    saveCampaignSave(save);
    const fullRes = buyVaultCrate();
    expect(fullRes.ok).toBe(false);
    expect(fullRes.reason).toContain('2 张');
    expect(loadCampaignSave().crystalAmber).toBe(VAULT_CRATE_PRICE);
  });

  it('guarantees an Epic card on the 10th vault draw and resets pity early when an Epic appears', () => {
    const save = createDefaultCampaignSave();
    save.clearedStages['1-7'] = { stars: 3, bestTurns: 6, clears: 1 };
    save.unlockedSystems.push('pod-tuner');
    save.crystalAmber = VAULT_CRATE_PRICE * 20;
    saveCampaignSave(save);

    const openAndClaim = (rng: () => number) => {
      const bought = buyVaultCrate(rng);
      expect(bought.ok).toBe(true);
      for (const n of bought.cards) expect(revealVaultCard(n).ok).toBe(true);
      expect(claimVaultCards(bought.cards.slice(0, 3)).ok).toBe(true);
      return bought.cards;
    };

    // 9 consecutive Common-only draws advance pity 0 -> 9
    for (let i = 1; i <= VAULT_EPIC_PITY_LIMIT - 1; i++) {
      const cards = openAndClaim(() => 0);
      expect(cards.some((n) => cardTier(getCardByNumber(n)) === '史诗')).toBe(false);
      expect(getVaultEpicPity(loadCampaignSave())).toBe(i);
    }

    // 10th draw forces at least 1 Epic even when RNG always rolls 0 (Common), then resets pity to 0
    const tenthCards = openAndClaim(() => 0);
    expect(tenthCards.some((n) => cardTier(getCardByNumber(n)) === '史诗')).toBe(true);
    expect(getVaultEpicPity(loadCampaignSave())).toBe(0);

    // 3 non-epic draws raise pity to 3, then an early Epic on draw 4 resets pity back to 0
    for (let i = 1; i <= 3; i++) {
      openAndClaim(() => 0);
      expect(getVaultEpicPity(loadCampaignSave())).toBe(i);
    }
    const earlyEpicCards = openAndClaim(() => 0.99);
    expect(earlyEpicCards.some((n) => cardTier(getCardByNumber(n)) === '史诗')).toBe(true);
    expect(getVaultEpicPity(loadCampaignSave())).toBe(0);

    // If every Epic in unlocked houses is already maxed at 2 copies, pity stays armed at 9
    // and draws still succeed from remaining Common/Rare pools without throwing or losing pity
    const maxedEpics = loadCampaignSave();
    for (const card of KEYFORGE_CARDS) {
      if (card.houseId === 'untamed' && cardTier(card) === '史诗') {
        maxedEpics.ownedBonusCards.push(card.number, card.number);
      }
    }
    maxedEpics.vaultEpicPity = VAULT_EPIC_PITY_LIMIT - 1;
    maxedEpics.crystalAmber = VAULT_CRATE_PRICE * 2;
    saveCampaignSave(maxedEpics);
    const noEpicLeft = openAndClaim(() => 0.99);
    expect(noEpicLeft).toHaveLength(5);
    expect(noEpicLeft.every((n) => cardTier(getCardByNumber(n)) !== '史诗')).toBe(true);
    expect(getVaultEpicPity(loadCampaignSave())).toBe(VAULT_EPIC_PITY_LIMIT - 1);

    // Unlocking Chapter 2 immediately consumes the armed pity for a guaranteed Brobnar Epic
    const withCh2 = loadCampaignSave();
    withCh2.clearedStages['2-7'] = { stars: 3, bestTurns: 6, clears: 1 };
    saveCampaignSave(withCh2);
    const ch2Pity = openAndClaim(() => 0);
    expect(ch2Pity.some((n) => cardTier(getCardByNumber(n)) === '史诗' && getCardByNumber(n).houseId === 'brobnar')).toBe(true);
    expect(getVaultEpicPity(loadCampaignSave())).toBe(0);
  });

  it('keeps triple-copy decks editable but prevents using or saving them', () => {
    const base = PRESET_DECKS[0]!;
    const deck = { ...base, id: 'legacy-triple', cards: [...base.cards] };
    deck.cards[1] = deck.cards[2] = deck.cards[0]!;
    localStorage.setItem('crownforge:saved-decks:v1', JSON.stringify({ saved: [deck] }));
    expect(getAllDecks().some(d => d.id === deck.id)).toBe(true);
    expect(getPlayableDecks().some(d => d.id === deck.id)).toBe(false);
    expect(() => saveOrUpdateDeck(deck)).toThrow('2 张');
    expect(canAddPodCard(['110', '110'], '110', 99)).toBe(false);
    for (const house of CHAPTER_META) {
      if (house.houseId === 'spire') continue;
      for (const rng of [0, 0.99]) {
        expect(validateHousePod(house.houseId, generateRandomHousePod(house.houseId, () => rng)).ok).toBe(true);
      }
    }
  });

  it('counts non-consecutive fully starred chapters including the spire, independent of chest claims', () => {
    const save = createDefaultCampaignSave();
    save.clearedStages['trial-3'] = { stars: 3, bestTurns: 1, clears: 1 };
    for (const [i, chapter] of ([8, 1, 6, 2, 7, 5, 4, 3] as const).entries()) {
      for (const stage of getStagesByChapter(chapter)) {
        save.clearedStages[stage.id] = { stars: 3, bestTurns: 1, clears: 1 };
      }
      expect(getVaultMastery(save).guaranteedNew).toBe([0,0,1,1,2,2,3,3][i]);
    }
    expect(CHAPTER_STAR_CHESTS.map(ch => ch.rewardAmber)).toEqual(Array(8).fill(300));
    save.unlockedSystems.push('pod-tuner');
    save.crystalAmber = 50;
    save.vaultEpicPity = 9;
    // Own every Epic once. New-card and Epic promises need separate slots.
    for (const card of KEYFORGE_CARDS) {
      if (cardTier(card) === '史诗' && !getOwnedCardCount(save, card.number)) save.ownedBonusCards.push(card.number);
    }
    saveCampaignSave(save);
    const paid = buyVaultCrate(() => 0.999);
    expect(paid.save.crystalAmber).toBe(0);
    expect(new Set(paid.cards).size).toBe(5);
    expect(paid.cards.filter(n => !getOwnedCardCount(save, n)).length).toBeGreaterThanOrEqual(3);
    expect(paid.cards.some(n => cardTier(getCardByNumber(n)) === '史诗')).toBe(true);
    expect(getVaultEpicPity(paid.save)).toBe(0);
  });

  it('includes the last two unowned cards even with only duplicates in the rolled tier', () => {
    const save = createDefaultCampaignSave();
    for (const stage of ALL_CAMPAIGN_STAGES) save.clearedStages[stage.id] = { stars: 3, bestTurns: 1, clears: 1 };
    save.unlockedSystems.push('pod-tuner');
    save.crystalAmber = 50;
    for (const card of KEYFORGE_CARDS) {
      if (!['002', '003'].includes(card.number) && !getOwnedCardCount(save, card.number)) {
        save.ownedBonusCards.push(card.number);
      }
    }
    saveCampaignSave(save);
    const paid = buyVaultCrate(() => 0);
    expect(getVaultPoolStats(save).missing).toBe(2);
    expect(paid.cards).toHaveLength(5);
    expect(paid.cards).toEqual(expect.arrayContaining(['002', '003']));
  });

  it('uses the same fallback for old illegal pod edits in previews and matches', () => {
    const save = createDefaultCampaignSave();
    const pod = getPodById('pod-logos-scout');
    const invalid = [...pod.cards];
    invalid[1] = invalid[2] = invalid[0]!;
    save.customPodCards[pod.id] = invalid;
    expect(resolvePodCards(save, pod)).toBe(pod.cards);
    expect(buildPlayerArchonDeckForStage(save, getStageById('2-2')).cards.slice(0, 12)).toEqual(pod.cards);
  });

  it('balances a 156-star campaign with all pods, all chests, then milestones', () => {
    for (const stage of ALL_CAMPAIGN_STAGES) recordStageClear(stage, 1, 3, 0);
    for (const pod of CAMPAIGN_PODS) {
      if (pod.shopPrice && pod.id !== 'pod-sanctum-horsemen') expect(buyPod(pod.id).ok, pod.id).toBe(true);
    }
    for (const chest of CHAPTER_STAR_CHESTS) expect(claimChapterStarChest(chest.chapter).ok).toBe(true);
    // Claim the guaranteed grants first to keep the balance independent of random cards.
    for (const ms of [...STAR_MILESTONES].sort((a, b) => Number(!!a.randomVaultDraws) - Number(!!b.randomVaultDraws))) {
      expect(claimStarMilestone(ms.id).ok, ms.id).toBe(true);
    }
    const save = loadCampaignSave();
    expect(save.unlockedPodIds).toHaveLength(CAMPAIGN_PODS.length);
    expect(getVaultMastery(save).chapters).toBe(8);
    expect(save.crystalAmber).toBe(6700 + 2400 + 1250 + 690 - 3780);
    expect(takeOverflowReceipt()).toHaveLength(27);
    expect(takeOverflowReceipt()).toHaveLength(0);
    const copies = Object.values(getOwnedCardCounts(save));
    expect(copies.reduce((sum, n) => sum + n, 0)).toBe(314);
    expect(Math.max(...copies)).toBe(2);
  });

  it('offers only remaining distinct cards, pays exactly once and stops at a full pool', () => {
    const save = createDefaultCampaignSave();
    save.unlockedSystems.push('pod-tuner');
    save.crystalAmber = 150;
    for (const st of getStagesByChapter(1)) save.clearedStages[st.id] = { stars: 3, bestTurns: 1, clears: 1 };
    for (const card of KEYFORGE_CARDS.filter(c => c.houseId === 'untamed')) {
      save.ownedBonusCards.push(card.number);
      if (!['345','347'].includes(card.number)) save.ownedBonusCards.push(card.number);
    }
    saveCampaignSave(save);
    const offer = buyVaultCrate();
    expect([...offer.cards].sort()).toEqual(['345','347']);
    for (const n of offer.cards) revealVaultCard(n);
    expect(claimVaultCards(['345','347']).ok).toBe(true);
    expect(buyVaultCrate().ok).toBe(false);
    expect(loadCampaignSave().crystalAmber).toBe(100);
  });

  it('settles a third copy acquired between payment and claim without refunding unselected cards', () => {
    const save = createDefaultCampaignSave();
    for (const stage of getStagesByChapter(1)) save.clearedStages[stage.id] = { stars: 3, bestTurns: 1, clears: 1 };
    save.ownedBonusCards = ['347', '349'];
    const cards = ['347', '349', '350', '351', '362'];
    save.pendingVaultCrate = { cards, revealed: [], pickCount: 3 };
    saveCampaignSave(save);
    expect(claimChapterStarChest(1).ok).toBe(true);
    expect(takeOverflowReceipt()).toEqual([]);
    expect(revealVaultCards(cards).ok).toBe(true);
    const result = claimVaultCards(['347', '350', '351']);
    expect(result.ok).toBe(true);
    expect(getOwnedCardCount(result.save, '347')).toBe(2);
    expect(result.save.crystalAmber).toBe(350);
    expect(takeOverflowReceipt()).toEqual(['347']);
    expect(claimVaultCards(['347', '350', '351']).ok).toBe(false);
    expect(loadCampaignSave().crystalAmber).toBe(350);
  });

  it('settles old triples once, with a separate receipt and no sale of held cards', () => {
    const save = createDefaultCampaignSave();
    delete save.collectionVersion;
    save.ownedBonusCards = ['345','037','307'].flatMap(n => [n,n,n]);
    saveCampaignSave(save);
    expect(loadCampaignSave().crystalAmber).toBe(80);
    expect(takeOverflowReceipt()).toEqual(['345','037','307']);
    expect(takeOverflowReceipt()).toEqual([]);
    expect(loadCampaignSave().crystalAmber).toBe(80);
    expect(loadCampaignSave().ownedBonusCards).toHaveLength(6);
  });

  it('converts excess pod, milestone, stage and chest copies once, including pod-first overlap', () => {
    const save = createDefaultCampaignSave();
    save.unlockedPodIds.push('pod-untamed-bear');
    save.crystalAmber = 500;
    for (const st of getStagesByChapter(1)) save.clearedStages[st.id] = { stars: 3, bestTurns: 1, clears: 1 };
    save.ownedBonusCards = ['347','347','037','037'];
    saveCampaignSave(save);
    expect(claimChapterStarChest(1).ok).toBe(true);
    expect(claimChapterStarChest(1).ok).toBe(false);
    expect(loadCampaignSave().crystalAmber).toBe(850);
    expect(takeOverflowReceipt()).toEqual(['347']);
    expect(claimStarMilestone('ms-8').ok).toBe(true);
    expect(takeOverflowReceipt()).toContain('350');
    expect(buyPod('pod-untamed-witch').ok).toBe(true);
    expect(takeOverflowReceipt()).toEqual(expect.arrayContaining(['338','350']));
    expect(buyPod('pod-untamed-witch').ok).toBe(false);
    expect(takeOverflowReceipt()).toEqual([]);
    const stage = { ...getStageById('2-1'), star3BonusCard: '037' };
    recordStageClear(stage, 4, 3, 0);
    expect(takeOverflowReceipt()).toEqual(['037']);
    recordStageClear(stage, 4, 3, 0);
    expect(takeOverflowReceipt()).toEqual([]);
  });

  it('supports cumulative star objective completion, retro-diff payouts, Star Milestones, Chapter Chests & Dual Awakening', () => {
    const stage: StageConfig = {
      ...getStageById('1-1'),
      id: '1-1',
      firstRewardAmber: 40,
      repeatRewardAmber: 15,
      star2RewardAmber: 20,
      star3RewardAmber: 30,
      star3BonusCard: '145',
      starObjectives: [
        { star: 1, label: '通关获胜', rule: { kind: 'win' } },
        { star: 2, label: '收获至少 2 次', rule: { kind: 'reap-at-least', target: 2 } },
        { star: 3, label: '发起至少 1 次战斗', rule: { kind: 'fight-at-least', target: 1 } },
      ],
    };

    // Run 1: Win with only ★2 objective met (reap=2, fight=0) -> 2★ (40 + 20 = 60 amber)
    const run1Stats = { ...createEmptyMatchStats(), reapCount: 2, fightCount: 0 };
    const r1 = recordStageClear(stage, 7, 1, 0, run1Stats);
    expect(r1.isFirstClear).toBe(true);
    expect(r1.runStars).toBe(2);
    expect(r1.stars).toBe(2);
    expect(r1.objectiveMask).toEqual([true, true, false]);
    expect(r1.earnedAmber).toBe(60);
    expect(r1.newlyGrantedBonusCard).toBeNull();

    // Run 2: Replay focusing ONLY on ★3 objective (reap=0, fight=1) -> merges to [true,true,true] = 3★!
    const run2Stats = { ...createEmptyMatchStats(), reapCount: 0, fightCount: 1 };
    const r2 = recordStageClear(stage, 7, 1, 0, run2Stats);
    expect(r2.isFirstClear).toBe(false);
    expect(r2.runStars).toBe(2);
    expect(r2.stars).toBe(3);
    expect(r2.objectiveMask).toEqual([true, true, true]);
    // Replay base (15) + Star 3 retro-diff (30) = 45 amber, plus bonus card '145'!
    expect(r2.earnedAmber).toBe(45);
    expect(r2.newlyGrantedBonusCard).toBe('145');
    expect(r2.save.ownedBonusCards).toContain('145');

    // Clear all Ch1 stages at 3★ (7 × 3 = 21★) -> claim ms-8, ms-18 & Ch1 Full-Star Chest!
    for (const st of getStagesByChapter(1)) {
      recordStageClear(st, st.kind === 'puzzle' ? 1 : 5, 3, 0);
    }
    expect(getTotalCampaignStars(loadCampaignSave())).toBe(21);

    const ms8 = claimStarMilestone('ms-8');
    expect(ms8.ok).toBe(true);
    expect(ms8.grantedCards).toHaveLength(3);
    expect(claimStarMilestone('ms-8').ok).toBe(false); // no double claim

    const ms18 = claimStarMilestone('ms-18');
    expect(ms18.ok).toBe(true);
    expect(ms18.grantedRelicId).toBe('relic-bear-flute-charm');

    const ch1Chest = claimChapterStarChest(1);
    expect(ch1Chest.ok).toBe(true);
    expect(claimChapterStarChest(1).ok).toBe(false);

    // Dual relic awakening unlocked via ms-125
    const richSave = loadCampaignSave();
    for (const st of ALL_CAMPAIGN_STAGES.slice(0, 44)) {
      richSave.clearedStages[st.id] = { stars: 3, bestTurns: 5, clears: 1 };
    }
    richSave.unlockedSystems.push('relic-awaken');
    richSave.ownedRelicIds.push('relic-first-spark', 'relic-bear-flute-charm');
    saveCampaignSave(richSave);

    expect(getTotalCampaignStars(loadCampaignSave())).toBeGreaterThanOrEqual(125);
    const ms125 = claimStarMilestone('ms-125');
    expect(ms125.ok).toBe(true);
    expect(getMaxAwakenedRelics(ms125.save)).toBe(2);

    setAwakenedRelic('relic-first-spark');
    const aw2 = setAwakenedRelic('relic-bear-flute-charm');
    expect(getAwakenedRelicIds(aw2.save)).toEqual(['relic-first-spark', 'relic-bear-flute-charm']);
  });

  it('charges half of base price to permanently unlock a Relic Awakening, then allows free toggling', () => {
    const drum = getRelicById('relic-volcanic-drum'); // price 200 -> awaken 100
    expect(getRelicAwakenPrice(drum)).toBe(100);
    for (const r of CAMPAIGN_RELICS) {
      expect(getRelicAwakenPrice(r)).toBe(Math.round(r.price / 2));
    }

    const save = createDefaultCampaignSave();
    save.unlockedSystems.push('relic-awaken');
    save.ownedRelicIds.push('relic-volcanic-drum');
    save.crystalAmber = 99;
    saveCampaignSave(save);

    // Insufficient amber (<100) must fail cleanly without deducting amber
    const failRes = setAwakenedRelic('relic-volcanic-drum');
    expect(failRes.ok).toBe(false);
    expect(failRes.reason).toContain('100');
    expect(loadCampaignSave().crystalAmber).toBe(99);
    expect(isRelicAwakeningUnlocked(loadCampaignSave(), 'relic-volcanic-drum')).toBe(false);

    // With 150 amber, first awakening deducts 100 -> 50 remaining and permanently unlocks
    save.crystalAmber = 150;
    saveCampaignSave(save);
    const okRes = setAwakenedRelic('relic-volcanic-drum');
    expect(okRes.ok).toBe(true);
    expect(okRes.paidAmber).toBe(100);
    expect(okRes.save.crystalAmber).toBe(50);
    expect(isRelicAwakeningUnlocked(okRes.save, 'relic-volcanic-drum')).toBe(true);
    expect(getAwakenedRelicIds(okRes.save)).toEqual(['relic-volcanic-drum']);

    // Deactivating and re-activating an already-unlocked Awakening costs 0 amber!
    const offRes = setAwakenedRelic('relic-volcanic-drum');
    expect(offRes.ok).toBe(true);
    expect(offRes.paidAmber).toBe(0);
    expect(getAwakenedRelicIds(offRes.save)).toEqual([]);

    const onAgain = setAwakenedRelic('relic-volcanic-drum');
    expect(onAgain.ok).toBe(true);
    expect(onAgain.paidAmber).toBe(0);
    expect(onAgain.save.crystalAmber).toBe(50);
    expect(getAwakenedRelicIds(onAgain.save)).toEqual(['relic-volcanic-drum']);
  });
});

/* ============================================================================
 * 3. Tutorial Coach Progression (`tut-1-1` through `tut-1-5` + Ch2–7 Micro-Tips)
 *    Zero-Jargon Pure-Creature 1-1 -> House & Action 1-2 -> Artifact & Discard 1-3 -> Upgrade 1-5
 * ============================================================================ */

describe('Gate B · Tutorial Coach Micro-Step Pedagogy', () => {
  it('runs 1-1 end-to-end as a 10-step center-modal pure-creature walkthrough earning 3★', () => {
    expect(getTutorialSteps('tut-1-1')).toHaveLength(10);
    const state = createStageBattle('1-1');

    expect(state.phase).toBe('main');
    expect(state.activeHouse).toBe('logos');
    expect(state.players.player.amber).toBe(2);
    expect(state.players.player.hand.map((c) => c.card.number)).toEqual(['139']);
    expect(state.players.ai.battleline.map((c) => c.card.number)).toEqual(['351']);

    // Step 0: Manual concept briefing ("怎么赢？琥珀与王冠碎片") blocks actions until acknowledged
    expect(getActiveTutorialStep(state)?.completeOn).toBe('manual');
    expect(isTutorialActionAllowed(state, { kind: 'play', cardNumber: '139' }).allowed).toBe(false);
    expect(advanceTutorialOnAction(state, 'manual')).toBe(true);

    // Step 1: Play #139 Doc Bookton
    expect(getActiveTutorialStep(state)?.highlightCardNumber).toBe('139');
    expect(isTutorialActionAllowed(state, { kind: 'end-turn' }).allowed).toBe(false);
    expect(isTutorialActionAllowed(state, { kind: 'play', cardNumber: '139' }).allowed).toBe(true);
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid)).toBe(true);
    expect(state.players.player.battleline.map((c) => c.card.number)).toEqual(['139']);

    // Step 2: End Turn 1 -> draws #144 Quixo and readies #139
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('end-turn');
    endTurn(state);
    expect(state.players.player.hand.map((c) => c.card.number)).toEqual(['144']);
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);

    // Step 3: Reap #139 Doc Bookton (+1 amber -> 3)
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('reap');
    const docUid = state.players.player.battleline.find((c) => c.card.number === '139')!.uid;
    expect(reapWithCreature(state, 'player', docUid)).toBe(true);
    expect(state.players.player.amber).toBe(3);

    // Step 4: Deploy #144 Quixo onto flank (includes flank pendingGuide)
    expect(getActiveTutorialStep(state)?.highlightCardNumber).toBe('144');
    expect(getActiveTutorialStep(state)?.pendingGuides?.some((g) => g.pendingKind === 'flank')).toBe(true);
    const quixoHandUid = state.players.player.hand.find((c) => c.card.number === '144')!.uid;
    expect(playHandCard(state, 'player', quixoHandUid, 'right')).toBe(true);

    // Step 5: End Turn 3 -> AI Turn 4 -> Player Turn 5
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('end-turn');
    endTurn(state);
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);

    // Step 6: Fight AI's #351 Dust Pixie with #144 Quixo
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('fight');
    const quixoBoardUid = state.players.player.battleline.find((c) => c.card.number === '144')!.uid;
    expect(fightWithCreature(state, 'player', quixoBoardUid, state.players.ai.battleline[0]!.uid)).toBe(true);

    // Step 7: Reap #139 -> 4/4 Amber
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('reap');
    expect(reapWithCreature(state, 'player', docUid)).toBe(true);
    expect(state.players.player.amber).toBe(4);

    // Step 8: Manual Check & Auto-Forge explanation -> Step 9: End Turn -> WIN with 3/3 ★!
    expect(getActiveTutorialStep(state)?.completeOn).toBe('manual');
    expect(advanceTutorialOnAction(state, 'manual')).toBe(true);
    expect(getActiveTutorialStep(state)?.highlightAction).toBe('end-turn');
    endTurn(state);
    expect(getActiveTutorialStep(state)).toBeNull();
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(1);
    expect(evaluateStageObjectives(getStageById('1-1'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
  });

  it('runs 1-2 ALL THE WAY to 2-Crown 3★ Victory (16 guided steps + pendingGuides), plus 1-3, 1-5 & Ch2–7 micro-tips', () => {
    expect(getTutorialSteps('tut-1-2')).toHaveLength(16);
    const s12 = createStageBattle('1-2');
    expect(s12.phase).toBe('choose-house');

    // Turn 1: Step 1 Choose Untamed
    expect(isTutorialActionAllowed(s12, { kind: 'choose-house', house: 'logos' }).allowed).toBe(false);
    chooseHouse(s12, 'untamed');

    // Step 2: Play #338 Vigor (has creature-target pendingGuide) -> Heal #345 Ancient Bear -> 3 Amber
    expect(getActiveTutorialStep(s12)?.pendingGuides?.some((g) => g.pendingKind === 'creature-target')).toBe(true);
    const vigorUid = s12.players.player.hand.find((c) => c.card.number === '338')!.uid;
    expect(playHandCard(s12, 'player', vigorUid)).toBe(true);
    const bear = s12.players.player.battleline.find((c) => c.card.number === '345')!;
    resolvePendingChoice(s12, bear.uid);
    expect(bear.damage).toBe(0);
    expect(s12.players.player.amber).toBe(3);

    // Step 3: Play #360 Mighty Tiger (has BOTH flank & creature-target 4-dmg pendingGuides!) -> blast #136
    const step3 = getActiveTutorialStep(s12)!;
    expect(step3.highlightCardNumber).toBe('360');
    expect(step3.pendingGuides?.map((g) => g.pendingKind)).toEqual(['flank', 'creature-target']);
    expect(playHandCard(s12, 'player', s12.players.player.hand.find((c) => c.card.number === '360')!.uid, 'right')).toBe(true);
    resolvePendingChoice(s12, s12.players.ai.battleline.find((c) => c.card.number === '136')!.uid);

    // Step 4: Play #351 Dust Pixie (+2 printed amber -> 5/5 Check!)
    expect(getActiveTutorialStep(s12)?.highlightCardNumber).toBe('351');
    expect(playHandCard(s12, 'player', s12.players.player.hand.find((c) => c.card.number === '351')!.uid, 'right')).toBe(true);
    expect(s12.players.player.amber).toBe(5);

    // Step 5: Fight #358 with #345 Ancient Bear (Assault 2)
    expect(getActiveTutorialStep(s12)?.highlightAction).toBe('fight');
    expect(fightWithCreature(s12, 'player', bear.uid, s12.players.ai.battleline.find((c) => c.card.number === '358')!.uid)).toBe(true);

    // Step 6: End Turn 1 -> AI Turn 2 -> Player Turn 3 AUTO-FORGES CROWN #1!
    expect(getActiveTutorialStep(s12)?.highlightAction).toBe('end-turn');
    endTurn(s12);
    if (s12.phase === 'choose-house') chooseHouse(s12, 'untamed');
    endTurn(s12);
    expect(s12.players.player.crowns).toBe(1);
    expect(s12.players.player.amber).toBe(0);

    // Turn 3: Step 7 Switch to House 2 (Logos!)
    expect(getActiveTutorialStep(s12)?.requiredHouse).toBe('logos');
    chooseHouse(s12, 'logos');

    // Step 8: Play #110 Foggify (+1 amber) -> Step 9: Play #122 Scrambler Storm (+1 amber -> 2) -> Step 10: Play #139 Doc Bookton
    expect(playHandCard(s12, 'player', s12.players.player.hand.find((c) => c.card.number === '110')!.uid)).toBe(true);
    expect(playHandCard(s12, 'player', s12.players.player.hand.find((c) => c.card.number === '122')!.uid)).toBe(true);
    expect(playHandCard(s12, 'player', s12.players.player.hand.find((c) => c.card.number === '139')!.uid, 'right')).toBe(true);
    expect(s12.players.player.amber).toBe(2);

    // Step 11: End Turn 3 -> AI Turn 4 -> Player Turn 5
    expect(getActiveTutorialStep(s12)?.highlightAction).toBe('end-turn');
    endTurn(s12);
    if (s12.phase === 'choose-house') chooseHouse(s12, 'untamed');
    endTurn(s12);

    // Turn 5: Step 12 Switch back to Untamed -> Steps 13..15 Reap Bear, Tiger, Pixie -> 5/5 Check!
    expect(getActiveTutorialStep(s12)?.requiredHouse).toBe('untamed');
    chooseHouse(s12, 'untamed');
    expect(reapWithCreature(s12, 'player', s12.players.player.battleline.find((c) => c.card.number === '345')!.uid)).toBe(true);
    expect(reapWithCreature(s12, 'player', s12.players.player.battleline.find((c) => c.card.number === '360')!.uid)).toBe(true);
    expect(reapWithCreature(s12, 'player', s12.players.player.battleline.find((c) => c.card.number === '351')!.uid)).toBe(true);
    expect(s12.players.player.amber).toBe(5);

    // Step 16: End Turn 5 -> AI Turn 6 -> Player Turn 7 AUTO-FORGES CROWN #2 -> 3/3 ★ VICTORY!
    expect(getActiveTutorialStep(s12)?.highlightAction).toBe('end-turn');
    endTurn(s12);
    expect(getActiveTutorialStep(s12)).toBeNull();
    if (s12.phase === 'choose-house') chooseHouse(s12, 'untamed');
    endTurn(s12);
    expect(s12.winner).toBe('player');
    expect(s12.players.player.crowns).toBe(2);
    expect(evaluateStageObjectives(getStageById('1-2'), getBattleMatchStats(s12), true).map((o) => o.met)).toEqual([true, true, true]);

    // tut-1-3: Artifact #129 play -> End Turn -> Choose Logos -> Use Artifact #129 -> Discard granted #109!
    const s13 = createStageBattle('1-3');
    expect(s13.activeHouse).toBe('logos');
    expect(getActiveTutorialStep(s13)?.highlightCardNumber).toBe('129');
    const libUid = s13.players.player.hand.find((c) => c.card.number === '129')!.uid;
    expect(playHandCard(s13, 'player', libUid)).toBe(true);
    expect(s13.players.player.artifacts.map((a) => a.card.number)).toEqual(['129']);

    expect(getActiveTutorialStep(s13)?.highlightAction).toBe('end-turn');
    endTurn(s13);
    if (s13.phase === 'choose-house') chooseHouse(s13, 'untamed');
    endTurn(s13);

    expect(getActiveTutorialStep(s13)?.requiredHouse).toBe('logos');
    chooseHouse(s13, 'logos');
    expect(getActiveTutorialStep(s13)?.completeOn).toBe('use-artifact');
    const boardLib = s13.players.player.artifacts[0]!;
    expect(useArtifactAction(s13, 'player', boardLib.uid)).toBe(true);
    expect(getBattleMatchStats(s13).artifactActivations).toBe(1);

    // Step 5 grants #109 Effervescent Principle and teaches discarding situational cards
    expect(getActiveTutorialStep(s13)?.highlightAction).toBe('discard');
    expect(getActiveTutorialStep(s13)?.highlightCardNumber).toBe('109');
    const effCard = s13.players.player.hand.find((c) => c.card.number === '109')!;
    expect(effCard).toBeDefined();
    expect(discardHandCard(s13, 'player', effCard.uid)).toBe(true);
    expect(getBattleMatchStats(s13).cardsDiscarded).toBe(1);
    expect(getActiveTutorialStep(s13)).toBeNull();

    // tut-1-4: dedicated center modal intro for 6-choose-3 jar altar
    expect(getTutorialSteps('tut-1-4')).toHaveLength(1);

    // tut-1-5: starts with ready #345 Ancient Bear on board + enemy #363 holding 1 captured Amber + Mulligan!
    const s15 = createStageBattle('1-5');
    expect(s15.phase).toBe('mulligan');
    expect(s15.players.player.battleline.map((c) => c.card.number)).toEqual(['345']);
    expect(s15.players.ai.battleline[0]!.capturedAmber).toBe(1);
    resolveMulligan(s15, false, 'player');
    expect(s15.phase).toBe('choose-house');

    // Step 1: Choose Untamed -> Step 2 deals #370 Way of the Wolf upgrade onto ready #345 Bear (uses Turn 1 card play!)
    chooseHouse(s15, 'untamed');
    expect(getActiveTutorialStep(s15)?.highlightCardNumber).toBe('370');
    const wolfUid = s15.players.player.hand.find((c) => c.card.number === '370')!.uid;
    expect(playHandCard(s15, 'player', wolfUid)).toBe(true);
    const s15Bear = s15.players.player.battleline.find((c) => c.card.number === '345')!;
    if (s15.pending) resolvePendingChoice(s15, s15Bear.uid);
    expect(s15Bear.upgrades.some((u) => u.card.number === '370')).toBe(true);
    // First-turn rule now blocks playing a 2nd card from hand, while board Bear CAN still fight!
    expect(s15.turn1CardsPlayedOrDiscarded).toBe(1);

    // Step 3: Upgraded Skirmish Bear fights enemy #363 Niffle Ape -> takes 0 counter dmg & recovers captured Amber!
    expect(getActiveTutorialStep(s15)?.highlightAction).toBe('fight');
    const ape = s15.players.ai.battleline.find((c) => c.card.number === '363')!;
    expect(fightWithCreature(s15, 'player', s15Bear.uid, ape.uid)).toBe(true);
    expect(s15Bear.damage).toBe(0); // Skirmish from #370 prevented counter-damage!
    expect(getBattleMatchStats(s15).capturedAmberRecovered).toBe(1);
    expect(getActiveTutorialStep(s15)).toBeNull();

    // Non-locking 1-step micro-tips exist on 2-1, 3-1, 4-1, 6-1, 7-1
    for (const id of ['tut-2-1', 'tut-3-1', 'tut-4-1', 'tut-6-1', 'tut-7-1']) {
      const steps = getTutorialSteps(id);
      expect(steps).toHaveLength(1);
      expect(steps[0]!.strictLock).toBe(false);
    }
  });
});

/* ============================================================================
 * 4. Minigames, Relics, Environments & Multi-Phase Boss Powers
 * ============================================================================ */

describe('Gate B · Minigames, Relics, Environments & Boss Phases', () => {
  it('vault-cracker replaces player draw with turn-start 6-choose-3 ancient jars (4 treasure / 2 ambush) & refreshes next turn', () => {
    const state = createStageBattle('1-4');
    // Player opens with 0 cards from deck; hand comes purely from cracking jars!
    expect(state.players.player.hand).toHaveLength(0);
    const crates = state.customState?.crates as VaultCrateSlot[];
    expect(crates).toHaveLength(6);
    expect(crates.filter((c) => c.kind === 'green')).toHaveLength(2);
    expect(crates.filter((c) => c.kind === 'gold')).toHaveLength(1);
    expect(crates.filter((c) => c.kind === 'blessing')).toHaveLength(1);
    expect(crates.filter((c) => c.kind === 'black')).toHaveLength(2);

    const goldIdx = crates.find((c) => c.kind === 'gold')!.index;
    const greenIdx = crates.find((c) => c.kind === 'green')!.index;
    const blackIdx = crates.find((c) => c.kind === 'black')!.index;
    const extraIdx = crates.find((c) => c.index !== goldIdx && c.index !== greenIdx && c.index !== blackIdx)!.index;
    const amberBefore = state.players.player.amber;
    const aiBoardBefore = state.players.ai.battleline.length;

    const rGold = crackVaultCrate(state, goldIdx);
    expect(rGold.ok).toBe(true);
    expect(rGold.kind).toBe('gold');
    expect(rGold.picksLeft).toBe(2);
    expect(state.players.player.amber).toBeGreaterThanOrEqual(amberBefore + 2);

    // Cracking same jar twice is rejected
    expect(crackVaultCrate(state, goldIdx).ok).toBe(false);

    const rGreen = crackVaultCrate(state, greenIdx);
    expect(rGreen.ok).toBe(true);
    expect(rGreen.picksLeft).toBe(1);

    const rBlack = crackVaultCrate(state, blackIdx);
    expect(rBlack.ok).toBe(true);
    expect(rBlack.kind).toBe('black');
    expect(rBlack.picksLeft).toBe(0);
    expect(state.players.ai.battleline.length).toBe(aiBoardBefore + 1);

    // 4th pick in the same turn is blocked (6-choose-3 cap!)
    expect(crackVaultCrate(state, extraIdx).ok).toBe(false);

    // Ending player turn draws 0 cards from deck, and next player turn refreshes a brand-new 6-jar wave!
    const handAfterPicks = state.players.player.hand.length;
    endTurn(state);
    expect(state.players.player.hand.length).toBe(handAfterPicks);
    if (state.phase === 'choose-house') chooseHouse(state, 'untamed');
    endTurn(state);
    expect(state.customState?.vaultWave).toBe(2);
    expect(state.customState?.vaultPicksThisTurn).toBe(0);
    expect((state.customState?.crates as VaultCrateSlot[]).every((c) => !c.opened)).toBe(true);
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

  it('time-loop preserves player.archive while resetting board/hands/amber/crowns at end of Turn 4 and excludes Time Bundle from 4-4', () => {
    const stage44 = getStageById('4-4');
    const deck44 = buildPlayerArchonDeckForStage(createDefaultCampaignSave(), stage44);
    expect(deck44.cards).not.toContain('111');
    expect(deck44.cards).not.toContain('153');
    expect(stage44.enemyCards).not.toContain('111');
    expect(stage44.enemyCards).not.toContain('153');

    const state = createStageBattle('4-4', {
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          crowns: 1,
          amber: 4,
          archive: ['113', '115'],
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
    expect(state.players.player.archive.map((c) => c.card.number)).toEqual(['113', '115']);
  });

  it('6-4 i-imp uses a pure-Dis squad where Imps enter ready against an active 4-unit Sanctum dual-vault fortress', () => {
    const stage64 = getStageById('6-4');
    const deck64 = buildPlayerArchonDeckForStage(createDefaultCampaignSave(), stage64);
    expect(deck64.houses).toEqual(['dis']);
    expect(deck64.cards.every((n) => getCardByNumber(n).houseId === 'dis')).toBe(true);

    const state = createStageBattle('6-4', {
      initialSetup: {
        ...stage64.matchConfig.initialSetup,
        player: {
          ...stage64.matchConfig.initialSetup?.player,
          hand: ['085', '092'], // 085 余烬小鬼 (小鬼) vs 092 深渊恶魔 (非小鬼)
        },
      },
    });
    // Enemy starts with 4 Sanctum garrison units (2 vault keepers holding 3+3=6 amber) and a real hand!
    expect(state.players.ai.battleline).toHaveLength(4);
    expect(state.players.ai.battleline.reduce((s, c) => s + c.capturedAmber, 0)).toBe(6);
    expect(state.players.ai.hand.length).toBeGreaterThanOrEqual(6);

    // Playing an Imp (#085 余烬小鬼) enters READY via i-imp special rule
    const impUid = state.players.player.hand.find((c) => c.card.number === '085')!.uid;
    expect(playHandCard(state, 'player', impUid, 'right')).toBe(true);
    expect(state.players.player.battleline.find((c) => c.uid === impUid)!.exhausted).toBe(false);

    // Playing a non-Imp Dis creature (#092 深渊恶魔) enters normally EXHAUSTED
    const demonUid = state.players.player.hand.find((c) => c.card.number === '092')!.uid;
    expect(playHandCard(state, 'player', demonUid, 'right')).toBe(true);
    expect(state.players.player.battleline.find((c) => c.uid === demonUid)!.exhausted).toBe(true);
  });

  it('chains-auction generates a Devil Bargain, blocks chooseHouse until resolved, and resolves accept (boon+chains) vs refuse (AI half boon)', () => {
    const stateAccept = createStageBattle('6-6');
    const offerA = stateAccept.customState?.auctionOffer as DevilBargainOffer;
    expect(offerA).toBeDefined();
    expect(offerA.resolved).toBe(false);
    expect(stateAccept.phase).toBe('choose-house');

    // Trying to choose a house before deciding on the Devil's Bargain must be blocked!
    chooseHouse(stateAccept, stateAccept.players.player.houses[0]!);
    expect(stateAccept.phase).toBe('choose-house');
    expect(stateAccept.activeHouse).toBeNull();

    const pAmber0 = stateAccept.players.player.amber;
    const resAccept = resolveDevilBargain(stateAccept, true);
    expect(resAccept.ok).toBe(true);
    expect(stateAccept.players.player.amber).toBe(pAmber0 + offerA.playerAmber);
    expect(stateAccept.players.player.chains).toBe(offerA.playerChains);

    // Once resolved, choosing a house proceeds normally!
    chooseHouse(stateAccept, stateAccept.players.player.houses[0]!);
    expect(stateAccept.activeHouse).toBe(stateAccept.players.player.houses[0]!);

    const stateRefuse = createStageBattle('6-6');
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
            { cardNumber: '239', exhausted: true }, // Champion Anaphiel (6 power, NOT a 7-7 core)
            { cardNumber: '093', exhausted: true }, // Pitlord (9 power, core only on Dis/final stages)
          ],
        },
      },
    });

    const famine = bossState.players.ai.battleline.find((c) => c.card.number === '247')!;
    const dustImp = bossState.players.ai.battleline.find((c) => c.card.number === '083')!;
    const anaphiel = bossState.players.ai.battleline.find((c) => c.card.number === '239')!;
    const pitlordOnHorsemen = bossState.players.ai.battleline.find((c) => c.card.number === '093')!;

    expect(isBossCenterpieceCreature(bossState, 'ai', famine)).toBe(true);
    expect(isBossCenterpieceCreature(bossState, 'ai', dustImp)).toBe(false);
    expect(isBossCenterpieceCreature(bossState, 'ai', anaphiel)).toBe(false);
    expect(isBossCenterpieceCreature(bossState, 'ai', pitlordOnHorsemen)).toBe(false);

    // stunImmune: only declared cores ignore Stun; high-power non-cores can still be stunned!
    expect(stunCreature(bossState, 'ai', famine)).toBe(false);
    expect(famine.stunned).toBe(false);
    expect(bossState.log.some((l) => l.text.includes('首领霸体：免疫击晕！'))).toBe(true);
    expect(stunCreature(bossState, 'ai', dustImp)).toBe(true);
    expect(dustImp.stunned).toBe(true);
    expect(stunCreature(bossState, 'ai', anaphiel)).toBe(true);
    expect(anaphiel.stunned).toBe(true);
    expect(stunCreature(bossState, 'ai', pitlordOnHorsemen)).toBe(true);
    expect(pitlordOnHorsemen.stunned).toBe(true);

    // maxStealPerTurn: capped at 2 on 7-7 even when attempting to steal 5!
    const stolen1 = api.stealAmber(bossState, 'player', 3);
    expect(stolen1).toBe(2);
    const stolen2 = api.stealAmber(bossState, 'player', 2);
    expect(stolen2).toBe(0);
    expect(bossState.customState?.stolenFromBossThisTurn).toBe(2);
    expect(bossState.players.ai.amber).toBe(2);

    // wipeDamageCap: Gateway converts destroy into 4 damage only for declared cores.
    const gatewayUid = bossState.players.player.hand.find((c) => c.card.number === '059')!.uid;
    expect(playHandCard(bossState, 'player', gatewayUid)).toBe(true);
    expect(bossState.players.ai.battleline.some((c) => c.uid === famine.uid)).toBe(true);
    expect(famine.damage).toBe(4);
    expect(bossState.players.ai.battleline.some((c) => c.uid === dustImp.uid)).toBe(false);
    expect(bossState.players.ai.battleline.some((c) => c.uid === anaphiel.uid)).toBe(false);
    expect(bossState.players.ai.battleline.some((c) => c.uid === pitlordOnHorsemen.uid)).toBe(false);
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

    // 1b. Hades finale cores are Pitlord + Sin Lords; other high-power creatures are ordinary.
    const hadesState = createStageBattle('6-7', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'dis',
        player: { amber: 0, hand: ['059'] },
        ai: {
          amber: 3,
          battleline: [
            { cardNumber: '093', exhausted: true },
            { cardNumber: '089', exhausted: true },
            { cardNumber: '206', exhausted: true },
          ],
        },
      },
    });
    const hadesPitlord = hadesState.players.ai.battleline.find((c) => c.card.number === '093')!;
    const sinLord = hadesState.players.ai.battleline.find((c) => c.card.number === '089')!;
    const zorg = hadesState.players.ai.battleline.find((c) => c.card.number === '206')!;
    expect(isBossCenterpieceCreature(hadesState, 'ai', hadesPitlord)).toBe(true);
    expect(isBossCenterpieceCreature(hadesState, 'ai', sinLord)).toBe(true);
    expect(isBossCenterpieceCreature(hadesState, 'ai', zorg)).toBe(false);
    expect(stunCreature(hadesState, 'ai', hadesPitlord)).toBe(false);
    expect(stunCreature(hadesState, 'ai', sinLord)).toBe(false);
    expect(stunCreature(hadesState, 'ai', zorg)).toBe(true);
    const hadesGateway = hadesState.players.player.hand.find((c) => c.card.number === '059')!.uid;
    expect(playHandCard(hadesState, 'player', hadesGateway)).toBe(true);
    expect(hadesState.players.ai.battleline.some((c) => c.uid === hadesPitlord.uid)).toBe(true);
    expect(hadesPitlord.damage).toBe(4);
    expect(hadesState.players.ai.battleline.some((c) => c.uid === zorg.uid)).toBe(false);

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
    expect(evaluateStageObjectives(getStageById('1-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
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
    expect(evaluateStageObjectives(getStageById('2-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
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
    expect(evaluateStageObjectives(getStageById('3-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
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
    expect(evaluateStageObjectives(getStageById('4-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
  });

  it('Puzzle 5-6 (定向诱拐斩): solves in 1 turn from 0 amber with pure-Mars hand via Crystal Hive -> Blypyp -> Tunk -> John Smyth -> Tunk -> Yxilo -> Key Abduction (exact 11/11)', () => {
    const state = createStageBattle('5-6');
    expect(state.players.player.amber).toBe(0);
    expect(state.players.player.hand.every((c) => c.card.houseId === 'mars')).toBe(true);

    // 1. Activate Crystal Hive (#182)
    const hive = state.players.player.artifacts.find((a) => a.card.number === '182')!;
    expect(useArtifactAction(state, 'player', hive.uid)).toBe(true);

    const smyth = state.players.player.battleline.find((c) => c.card.number === '195')!;
    const blypyp = state.players.player.battleline.find((c) => c.card.number === '190')!;
    const tunk = state.players.player.battleline.find((c) => c.card.number === '199')!;

    // 2. Reap Blypyp (+2 -> 2, grants next-mars-ready), Tunk (+2 -> 4), John Smyth (+2 -> 6, readies Tunk)
    expect(reapWithCreature(state, 'player', blypyp.uid)).toBe(true);
    expect(reapWithCreature(state, 'player', tunk.uid)).toBe(true);
    expect(reapWithCreature(state, 'player', smyth.uid)).toBe(true);
    resolvePendingChoice(state, tunk.uid);

    // 3. Reap readied Tunk (+2 -> 8), play Yxilo Bolter (#204 enters ready!) and reap (+2 -> 10)
    expect(reapWithCreature(state, 'player', tunk.uid)).toBe(true);
    const yxiloUid = findHandUid(state, '204');
    expect(playHandCard(state, 'player', yxiloUid, 'right')).toBe(true);
    const yxilo = state.players.player.battleline.find((c) => c.uid === yxiloUid)!;
    expect(yxilo.exhausted).toBe(false);
    expect(reapWithCreature(state, 'player', yxilo.uid)).toBe(true);
    if (state.pending) resolvePendingChoice(state, state.players.ai.battleline[0]!.uid);
    expect(state.players.player.amber).toBe(10);

    // 4. Play Key Abduction (#166: +1 -> 11, bounces 4 friendly Mars + AI Jammer -> cost 6+9-4 = 11 == 11!)
    expect(playHandCard(state, 'player', findHandUid(state, '166'))).toBe(true);
    expect(state.pending?.kind).toBe('choice-binary');
    resolvePendingChoice(state, '0');

    expect(state.winner).toBe('player');
    expect(state.players.player.crowns).toBe(3);
    expect(state.players.player.amber).toBe(0); // Exact 11/11 lethal with 0 spare amber!
    expect(evaluateStageObjectives(getStageById('5-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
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
    expect(evaluateStageObjectives(getStageById('7-6'), getBattleMatchStats(state), true).map((o) => o.met)).toEqual([true, true, true]);
  });

  it('enforces strict turnLimit: 1 on puzzle-lethal when ending Turn 1 without winning', () => {
    const state = createStageBattle('1-6');
    endTurn(state);
    expect(state.winner).toBe('ai');
    expect(state.phase).toBe('game-over');
  });

  it('respects player Pod Warehouse swaps on pre-2-2 non-scripted stages (1-7, 2-1) and keeps tutorials fixed', () => {
    const save = loadCampaignSave();
    save.unlockedPodIds = ['pod-logos-scout', 'pod-untamed-bear', 'pod-untamed-swarm'];
    save.activeLoadoutPodIds = ['pod-logos-scout', 'pod-untamed-swarm'];

    // 1-7 and 2-1 should pick up the player's swapped pod-untamed-swarm (#364 Niffle Queen) instead of starter pod-untamed-bear!
    const deck17 = buildPlayerArchonDeckForStage(save, getStageById('1-7'));
    expect(deck17.houses).toEqual(['logos', 'untamed']);
    expect(deck17.cards).toHaveLength(24);
    expect(deck17.cards).toContain('364');
    expect(deck17.cards).not.toContain('345');

    const deck21 = buildPlayerArchonDeckForStage(save, getStageById('2-1'));
    expect(deck21.houses).toEqual(['logos', 'untamed']);
    expect(deck21.cards).toHaveLength(24);
    expect(deck21.cards).toContain('364');

    // Scripted tutorial 1-2 still keeps its exact scenario deck
    const deck12 = buildPlayerArchonDeckForStage(save, getStageById('1-2'));
    expect(deck12.cards).toContain('345');
  });

  it('Stage 2-4 uses boulder-bowling minigame without blocking wall-of-text tutorial modal', () => {
    const stage24 = getStageById('2-4');
    expect(stage24.matchConfig.minigameId).toBe('boulder-bowling');
    expect(stage24.matchConfig.tutorialId).toBeUndefined();
    const state = createStageBattle('2-4');
    expect(getActiveTutorialStep(state)).toBeNull();
    expect(state.customState?.bowlingHand).toEqual(['boulder', 'barrel', 'horn']);
  });

  it('Relentless Assault (#013) keeps original action card UID as sourceUid on chained ally picks and enforces mandatory fight when enemy exists', () => {
    const state = createStageBattle('2-4');
    chooseHouse(state, 'brobnar');
    state.players.player.battleline = [];
    state.players.ai.battleline = [];
    const api = getEngineApi();
    const ally1 = api.putCreatureIntoPlay(state, 'player', { uid: 'ally-1', card: getCardByNumber('030'), owner: 'player' }, { ready: false })!;
    const ally2 = api.putCreatureIntoPlay(state, 'player', { uid: 'ally-2', card: getCardByNumber('035'), owner: 'player' }, { ready: false })!;
    const enemy1 = api.putCreatureIntoPlay(state, 'ai', { uid: 'enemy-1', card: getCardByNumber('351'), owner: 'ai' }, { ready: false })!;
    const assaultUid = 'hand-013-card';
    state.players.player.hand.push({ uid: assaultUid, card: getCardByNumber('013'), owner: 'player' });

    // Play #013 -> Step 1 ally pick originates from the played action card in hand!
    expect(playHandCard(state, 'player', assaultUid)).toBe(true);
    expect(state.pending?.effectKey).toBe('assault-pick');
    expect(state.pending?.sourceUid).toBe(assaultUid);

    // Pick ally1 -> ally1 readies and MUST fight enemy1 (sourceUid = ally1, non-cancellable!)
    resolvePendingChoice(state, ally1.uid);
    expect(ally1.exhausted).toBe(false);
    expect(state.pending?.kind).toBe('fight-target');
    expect(state.pending?.sourceUid).toBe(ally1.uid);
    expect(state.pending?.optional).toBe(false);
    cancelPendingChoice(state);
    expect(state.pending?.kind).toBe('fight-target'); // Mandatory fight cannot be cancelled!

    // Resolve fight against enemy1 (kills enemy1, leaving enemy board empty) -> Step 2 ally pick MUST originate from assaultUid (hand), NOT ally1!
    resolvePendingChoice(state, enemy1.uid);
    expect(state.players.ai.battleline).toHaveLength(0);
    expect(state.pending?.effectKey).toBe('assault-pick');
    expect(state.pending?.sourceUid).toBe(assaultUid);

    // Pick ally2 while enemy board is empty -> ally2 readies and STAYS READY (can reap since activeHouse is brobnar!)
    resolvePendingChoice(state, ally2.uid);
    expect(state.pending).toBeNull();
    expect(ally2.exhausted).toBe(false);
    expect(reapWithCreature(state, 'player', ally2.uid)).toBe(true);
  });

  it('Ready-and-Fight (#001 Anger) readies friendly creature even with no enemies: active-house can reap, off-house stays ready but cannot reap', () => {
    const state = createStageBattle('2-4');
    chooseHouse(state, 'brobnar');
    state.players.player.battleline = [];
    state.players.ai.battleline = [];
    const api = getEngineApi();
    const activeHouseAlly = api.putCreatureIntoPlay(state, 'player', { uid: 'brob-ally', card: getCardByNumber('030'), owner: 'player' }, { ready: false })!;
    const offHouseAlly = api.putCreatureIntoPlay(state, 'player', { uid: 'unt-ally', card: getCardByNumber('345'), owner: 'player' }, { ready: false })!;

    // Anger #1 on active-house Brobnar ally with empty enemy line -> stays ready & CAN reap!
    state.players.player.hand.push({ uid: 'anger-1', card: getCardByNumber('001'), owner: 'player' });
    expect(playHandCard(state, 'player', 'anger-1')).toBe(true);
    expect(state.pending?.handlerCardNumber).toBe('001');
    resolvePendingChoice(state, activeHouseAlly.uid);
    expect(activeHouseAlly.exhausted).toBe(false);
    expect(state.pending).toBeNull();
    expect(reapWithCreature(state, 'player', activeHouseAlly.uid)).toBe(true);

    // Anger #2 on off-house Untamed ally with empty enemy line -> stays ready, CANNOT reap because off-house!
    state.players.player.hand.push({ uid: 'anger-2', card: getCardByNumber('001'), owner: 'player' });
    expect(playHandCard(state, 'player', 'anger-2')).toBe(true);
    resolvePendingChoice(state, offHouseAlly.uid);
    expect(offHouseAlly.exhausted).toBe(false);
    expect(reapWithCreature(state, 'player', offHouseAlly.uid)).toBe(false);
  });

  it('Shield of Justice (#225) prevents all combat, Hazardous, Poison, and ignore-armor damage for the rest of the turn and emits shieldImmune FX', () => {
    const state = createStageBattle('7-4');
    if (state.customState) state.customState.lastStandPrepDone = true;
    chooseHouse(state, 'sanctum');
    state.players.player.battleline = [];
    state.players.ai.battleline = [];
    const api = getEngineApi();
    const ally = api.putCreatureIntoPlay(state, 'player', { uid: 'sj-ally', card: getCardByNumber('239'), owner: 'player' }, { ready: true })!;
    const poisonEnemy = api.putCreatureIntoPlay(state, 'ai', { uid: 'sj-ep', card: getCardByNumber('304'), owner: 'ai' }, { ready: true })!;
    const hazEnemy = api.putCreatureIntoPlay(state, 'ai', { uid: 'sj-eh', card: getCardByNumber('352'), owner: 'ai' }, { ready: true })!;
    state.players.player.hand.push({ uid: 'sj-225', card: getCardByNumber('225'), owner: 'player' });

    expect(playHandCard(state, 'player', 'sj-225')).toBe(true);
    expect(state.players.player.shieldOfJusticeActive).toBe(true);
    state.fxQueue = [];

    // Fight Poison enemy -> 0 damage, 0 armor used, Poison does NOT kill, emits shieldImmune FX!
    expect(fightWithCreature(state, 'player', ally.uid, poisonEnemy.uid)).toBe(true);
    expect(ally.damage).toBe(0);
    expect(ally.armorUsed).toBe(0);
    expect(state.players.player.battleline).toContain(ally);
    expect(state.fxQueue.some((e) => e.kind === 'damage' && e.targetUid === ally.uid && e.shieldImmune === true)).toBe(true);

    // Ready and fight Hazardous enemy + direct ignoreArmor damage -> still 0 damage!
    ally.exhausted = false;
    expect(fightWithCreature(state, 'player', ally.uid, hazEnemy.uid)).toBe(true);
    api.dealDamage(state, 'player', ally, 5, { ignoreArmor: true });
    expect(ally.damage).toBe(0);
    expect(ally.armorUsed).toBe(0);

    // After endTurn, Shield of Justice expires as per "本回合剩余时间内"
    endTurn(state);
    expect(state.players.player.shieldOfJusticeActive).toBe(false);
  });

  it('Decoupled TurnEffects stack properly: 2x Full Moon (#323), 2x Crystal Hive (#182), 2x Soft Landing (#177), 2x Charge (#214)', () => {
    // 1. Two copies of Full Moon (#323) stack independently (+2 Æmber per creature played!)
    const state = createStageBattle('1-7');
    state.turn = 3;
    chooseHouse(state, 'untamed');
    state.players.player.amber = 0;
    state.players.player.hand = [
      { uid: 'fm-1', card: getCardByNumber('323'), owner: 'player' },
      { uid: 'fm-2', card: getCardByNumber('323'), owner: 'player' },
      { uid: 'cr-1', card: getCardByNumber('345'), owner: 'player' }, // Ancient Bear (0 printed amber)
      { uid: 'cr-2', card: getCardByNumber('358'), owner: 'player' }, // Snufflegator (0 printed amber)
    ];
    expect(playHandCard(state, 'player', 'fm-1')).toBe(true);
    expect(playHandCard(state, 'player', 'fm-2')).toBe(true);
    const amberBeforeCreatures = state.players.player.amber; // Full Moon has 0 printed amber
    expect(amberBeforeCreatures).toBe(0);

    expect(playHandCard(state, 'player', 'cr-1', 'right')).toBe(true);
    expect(state.players.player.amber).toBe(amberBeforeCreatures + 2); // Triggered TWICE!
    expect(playHandCard(state, 'player', 'cr-2', 'right')).toBe(true);
    expect(state.players.player.amber).toBe(amberBeforeCreatures + 4); // Triggered TWICE again!

    // Clears cleanly at end of turn
    endTurn(state);
    expect(state.players.player.turnEffects).toEqual({});

    // 2. Two copies of Soft Landing (#177) grant 2 consumable ready charges; 2x Crystal Hive (#182) grant +2 reap bonus!
    const marsSt = createStageBattle('5-1');
    if (marsSt.phase === 'mulligan') resolveMulligan(marsSt, false, 'player');
    marsSt.turn = 3;
    marsSt.players.player.artifacts.push(
      { uid: 'hive-1', card: getCardByNumber('182'), owner: 'player', exhausted: false },
      { uid: 'hive-2', card: getCardByNumber('182'), owner: 'player', exhausted: false },
    );
    chooseHouse(marsSt, 'mars');
    marsSt.players.player.amber = 0;
    marsSt.players.player.battleline = [];
    const api = getEngineApi();
    expect(useArtifactAction(marsSt, 'player', 'hive-1')).toBe(true);
    expect(useArtifactAction(marsSt, 'player', 'hive-2')).toBe(true);

    marsSt.players.player.hand = [
      { uid: 'sl-1', card: getCardByNumber('177'), owner: 'player' },
      { uid: 'sl-2', card: getCardByNumber('177'), owner: 'player' },
      { uid: 'm-1', card: getCardByNumber('195'), owner: 'player' },
      { uid: 'm-2', card: getCardByNumber('199'), owner: 'player' },
      { uid: 'm-3', card: getCardByNumber('193'), owner: 'player' },
    ];
    expect(playHandCard(marsSt, 'player', 'sl-1')).toBe(true);
    expect(playHandCard(marsSt, 'player', 'sl-2')).toBe(true);
    expect(playHandCard(marsSt, 'player', 'm-1', 'right')).toBe(true);
    expect(playHandCard(marsSt, 'player', 'm-2', 'right')).toBe(true);
    expect(playHandCard(marsSt, 'player', 'm-3', 'right')).toBe(true);
    expect(marsSt.players.player.battleline[0]!.exhausted).toBe(false); // 1st charge consumed
    expect(marsSt.players.player.battleline[1]!.exhausted).toBe(false); // 2nd charge consumed
    expect(marsSt.players.player.battleline[2]!.exhausted).toBe(true);  // no charges left!

    const beforeReap = marsSt.players.player.amber;
    expect(reapWithCreature(marsSt, 'player', 'm-2')).toBe(true);
    expect(marsSt.players.player.amber).toBe(beforeReap + 3); // 1 base + 2 from 2x Crystal Hive!

    // 3. Two copies of Charge! (#214) trigger 2 separate 2-damage strikes per creature played!
    const sancSt = createStageBattle('7-1');
    if (sancSt.phase === 'mulligan') resolveMulligan(sancSt, false, 'player');
    sancSt.turn = 3;
    sancSt.players.player.artifacts.push({ uid: 'sanc-anchor', card: getCardByNumber('235'), owner: 'player', exhausted: true });
    chooseHouse(sancSt, 'sanctum');
    sancSt.players.player.battleline = [];
    sancSt.players.ai.battleline = [];
    const enemy = api.putCreatureIntoPlay(sancSt, 'ai', { uid: 'ch-e1', card: getCardByNumber('037'), owner: 'ai' }, { ready: false })!;
    sancSt.players.player.hand = [
      { uid: 'chg-1', card: getCardByNumber('214'), owner: 'player' },
      { uid: 'chg-2', card: getCardByNumber('214'), owner: 'player' },
      { uid: 'k-1', card: getCardByNumber('239'), owner: 'player' },
    ];
    expect(playHandCard(sancSt, 'player', 'chg-1')).toBe(true);
    expect(playHandCard(sancSt, 'player', 'chg-2')).toBe(true);
    expect(playHandCard(sancSt, 'player', 'k-1', 'right')).toBe(true);
    expect(sancSt.pending?.handlerCardNumber).toBe('214');
    resolvePendingChoice(sancSt, enemy.uid);
    expect(enemy.damage).toBe(2);
    expect(sancSt.pending?.handlerCardNumber).toBe('214'); // 2nd Charge! stack prompts cleanly!
    resolvePendingChoice(sancSt, enemy.uid);
    expect(enemy.damage).toBe(4);
    expect(sancSt.pending).toBeNull();
  });

  it('supports stacking Full Moon up to 6 times and strictly enforces Rule of Six across hand plays, free direct plays, and ready-and-fight', () => {
    const state = createStageBattle('1-7');
    state.turn = 3;
    chooseHouse(state, 'untamed');
    state.players.player.amber = 0;
    state.players.player.battleline = [];
    state.players.player.hand = Array.from({ length: 7 }, (_, i) => ({
      uid: `fm-${i + 1}`,
      card: getCardByNumber('323'),
      owner: 'player' as const,
    }));

    // Plays 1..6 succeed and stack to 6!
    for (let i = 1; i <= 6; i += 1) {
      expect(playHandCard(state, 'player', `fm-${i}`)).toBe(true);
    }
    expect(state.players.player.turnEffects['full-moon']).toBe(6);

    // 7th Full Moon from hand is strictly blocked by Rule of Six!
    expect(playHandCard(state, 'player', 'fm-7')).toBe(false);
    // 7th Full Moon via free direct play (e.g. Wild Wormhole) is ALSO strictly blocked by Rule of Six!
    const api = getEngineApi();
    expect(api.playCardDirectly(state, 'player', { uid: 'fm-free-7', card: getCardByNumber('323'), owner: 'player' }, { free: true })).toBe(false);
    expect(state.players.player.turnEffects['full-moon']).toBe(6);

    // Playing 2 creatures triggers all 6 active Full Moon stacks per creature (+6 each = +12 total, passive triggers do NOT violate Rule of Six!)
    state.players.player.hand.push(
      { uid: 'bear-a', card: getCardByNumber('345'), owner: 'player' },
      { uid: 'bear-b', card: getCardByNumber('358'), owner: 'player' },
    );
    expect(playHandCard(state, 'player', 'bear-a', 'right')).toBe(true);
    expect(state.players.player.amber).toBe(6);
    expect(playHandCard(state, 'player', 'bear-b', 'right')).toBe(true);
    expect(state.players.player.amber).toBe(12);

    // Rule of Six also blocks readyAndFight on a creature already played/used 6 times this turn (stays ready!)
    const bear = state.players.player.battleline[0]!;
    state.ruleOfSixCounts[bear.card.name] = 6;
    const dummyEnemy = api.putCreatureIntoPlay(state, 'ai', { uid: 'r6-enemy', card: getCardByNumber('351'), owner: 'ai' }, { ready: false })!;
    expect(dummyEnemy).toBeTruthy();
    bear.exhausted = true;
    api.readyAndFight(state, 'player', bear);
    expect(bear.exhausted).toBe(false); // Readied, but cannot fight a 7th time!
    expect(state.pending).toBeNull();

    // Wild Wormhole (#125) hitting a Rule-of-Six-blocked card leaves that card safely on top of deck (never vanishes!)
    state.players.player.deck.push({ uid: 'fm-top-7', card: getCardByNumber('323'), owner: 'player' });
    const deckLenBefore = state.players.player.deck.length;
    state.players.player.hand.push({ uid: 'ww-1', card: getCardByNumber('125'), owner: 'player' });
    expect(api.playCardDirectly(state, 'player', { uid: 'ww-direct', card: getCardByNumber('125'), owner: 'player' }, { free: true })).toBe(true);
    expect(state.players.player.deck.length).toBe(deckLenBefore);
    expect(state.players.player.deck[state.players.player.deck.length - 1]!.uid).toBe('fm-top-7');
  });

  it('Star Trials Hall hosts 5 exclusive non-main-story trials with trial-0 immediately playable after 3-3', () => {
    expect(MASTER_TRIAL_STAGES.map((s) => s.id)).toEqual(['trial-0', 'trial-0b', 'trial-1', 'trial-2', 'trial-3']);
    const store = new Map<string, string>();
    const prevDesc = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => { store.set(k, v); },
        removeItem: (k: string) => { store.delete(k); },
      },
    });
    try {
      const save = loadCampaignSave();
      expect(getStageUnlockStatus(save, getStageById('trial-0')).unlocked).toBe(false);

      // Clearing 3-3 unlocks arcade-hall AND immediately unlocks trial-0 (0 extra stars required!)
      const c33 = recordStageClear(getStageById('3-3'), 7, 3, 1);
      expect(c33.newlyUnlockedSystem).toBe('arcade-hall');
      expect(getStageUnlockStatus(c33.save, getStageById('trial-0')).unlocked).toBe(true);
      // Replay of 3-3 does NOT re-trigger newlyUnlockedSystem (first clear only!)
      const replay33 = recordStageClear(getStageById('3-3'), 6, 3, 0);
      expect(replay33.newlyUnlockedSystem).toBeNull();
      // 40★ trial-0b stays locked until 40★ reached
      expect(getStageUnlockStatus(replay33.save, getStageById('trial-0b')).unlocked).toBe(false);
    } finally {
      if (prevDesc) Object.defineProperty(globalThis, 'localStorage', prevDesc);
    }
  });

  it('Fog-of-Shadows (3-4) completely masks unrevealed AI creatures across board, card-play animation, and battle log', () => {
    const state = createStageBattle('3-4');
    const api = getEngineApi();
    state.players.ai.battleline = [];
    const hiddenCr = api.putCreatureIntoPlay(state, 'ai', { uid: 'fog-noddy', card: getCardByNumber('306'), owner: 'ai' }, { ready: false })!;
    expect(isCreatureHiddenByFog(state, 'ai', hiddenCr)).toBe(true);

    // Card-play animation event for AI creature must be masked
    expect(
      shouldMaskVisualCardEvent(
        state,
        { id: 1, kind: 'card-play', side: 'ai', cardNumber: '306', title: '敌方打出「窃贼诺迪」', subtitle: '暗影 · 生物' },
        (n) => getCardByNumber(n),
      ),
    ).toBe(true);
    // AI action cards are NOT masked
    expect(
      shouldMaskVisualCardEvent(
        state,
        { id: 2, kind: 'card-play', side: 'ai', cardNumber: '267', title: '敌方打出「诱导消费」', subtitle: '暗影 · 行动' },
        (n) => getCardByNumber(n),
      ),
    ).toBe(false);

    // Battle log text replaces hidden creature names with 迷雾潜影 & strips summon amber leak
    const maskedSummon = maskLogTextForFog(state, '敌方打出了生物「窃贼诺迪」（+1 琥珀）。');
    expect(maskedSummon).not.toContain('窃贼诺迪');
    expect(maskedSummon).toContain('迷雾战线');
    const maskedReap = maskLogTextForFog(state, '敌方「窃贼诺迪」收获并获得 1 琥珀！');
    expect(maskedReap).toBe('敌方「迷雾潜影」收获并获得 1 琥珀！');

    // Once lightning activates, creature reveals cleanly and logs un-mask!
    state.customState!.lightningActive = true;
    expect(isCreatureHiddenByFog(state, 'ai', hiddenCr)).toBe(false);
    expect(maskLogTextForFog(state, '敌方「窃贼诺迪」收获并获得 1 琥珀！')).toContain('窃贼诺迪');
  });

  it('Every campaign stage that unlocks a system (1-3 through 8-3) has a complete multi-step guided unlock tour', () => {
    const unlockStages = ALL_CAMPAIGN_STAGES.filter((s) => Boolean(s.unlockSystem));
    expect(unlockStages.map((s) => s.id)).toEqual(['1-3', '2-3', '3-3', '4-3', '5-3', '6-3', '7-3', '8-3']);
    for (const stage of unlockStages) {
      const script = UNLOCK_TOUR_SCRIPTS[stage.unlockSystem!];
      expect(script, `Missing unlock tour for ${stage.id} (${stage.unlockSystem})`).toBeDefined();
      expect(script.steps.length, `Tour for ${stage.id} must have entry spotlight + inside-hub guide`).toBeGreaterThanOrEqual(2);
      expect(script.steps[0]!.burst).toBe(true);
      expect(script.steps[0]!.selector).toContain('ow-open-');
      for (const step of script.steps.slice(1)) {
        expect(step.beforeShow, `Inside-hub step "${step.title}" must open its target hub`).toBeTypeOf('function');
        expect(step.desc.length).toBeGreaterThan(10);
      }
    }
    // 4-3 Pod Tuner specifically guides both the Pod Tuner workspace AND the Vault Crate in Workshop
    expect(UNLOCK_TOUR_SCRIPTS['pod-tuner'].steps.length).toBe(4);
    expect(UNLOCK_TOUR_SCRIPTS['pod-tuner'].entryHub).toBe('pods');
  });

  it('Neutron Shark (#146) lets the player choose enemy & friendly creatures/artifacts, emits deck-top discard FX, chains on non-Logos, and stops on Logos or self-destruction', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      preserveDeckOrder: { player: true, ai: true },
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          hand: ['146'],
          battleline: [
            { cardNumber: '139', exhausted: false },
            { cardNumber: '142', exhausted: false },
          ],
          artifacts: [{ cardNumber: '129', exhausted: false }],
          // index 0 = next popped from deck (top of deck!) -> round 1 non-Logos ('345'), round 2 Logos ('114')
          deckOrder: ['345', '114', '115'],
        },
        ai: {
          battleline: [
            { cardNumber: '350', exhausted: false },
            { cardNumber: '345', exhausted: false },
          ],
          artifacts: [{ cardNumber: '340', exhausted: false }],
        },
      },
    });

    // Play Neutron Shark (#146) -> first asks flank if >=2 friendly creatures, pick left flank
    const sharkUid = state.players.player.hand.find((c) => c.card.number === '146')!.uid;
    expect(playHandCard(state, 'player', sharkUid)).toBe(true);
    if (state.pending?.kind === 'flank') {
      resolvePendingChoice(state, 'left');
    }

    // Round 1 (1/2): Must prompt player to choose ANY enemy creature OR artifact
    expect(state.pending?.kind).toBe('permanent-target');
    expect(state.pending?.effectKey).toBe('ns-enemy');
    const enemyArt = state.players.ai.artifacts[0]!;
    const enemyBear = state.players.ai.battleline.find((c) => c.card.number === '345')!;
    expect(state.pending?.validArtifactUids).toContain(enemyArt.uid);
    expect(state.pending?.validCreatureUids).toContain(enemyBear.uid);

    // Choose enemy artifact specifically (verifies artifact targeting works!)
    resolvePendingChoice(state, enemyArt.uid);
    expect(state.players.ai.artifacts).toHaveLength(0);
    expect(state.players.ai.battleline).toHaveLength(2);

    // Round 1 (2/2): Must prompt player to choose ANY friendly creature (incl. Shark) OR artifact
    expect(state.pending?.kind).toBe('permanent-target');
    expect(state.pending?.effectKey).toBe('ns-friendly');
    const myArt = state.players.player.artifacts[0]!;
    expect(state.pending?.validArtifactUids).toContain(myArt.uid);
    expect(state.pending?.validCreatureUids).toContain(sharkUid);

    state.fxQueue.length = 0;
    // Sacrifice our artifact -> top of deck is '345' (Untamed, non-Logos) -> emits deck-top-fx & chains to Round 2!
    resolvePendingChoice(state, myArt.uid);
    expect(state.players.player.artifacts).toHaveLength(0);
    expect(state.players.player.discard.some((c) => c.card.number === '345')).toBe(true);
    const fx1 = state.fxQueue.find((e) => e.kind === 'deck-top-fx');
    expect(fx1).toMatchObject({ kind: 'deck-top-fx', side: 'player', cardNumber: '345', mode: 'discard' });

    // Round 2 (1/2): Automatically chained! Now pick enemy Bear ('345')
    expect(state.pending?.kind).toBe('permanent-target');
    expect(state.pending?.effectKey).toBe('ns-enemy');
    resolvePendingChoice(state, enemyBear.uid);
    expect(state.players.ai.battleline.some((c) => c.uid === enemyBear.uid)).toBe(false);

    // Round 2 (2/2): Sacrifice 139 -> top of deck is '114' (Logos) -> stops chain!
    expect(state.pending?.kind).toBe('permanent-target');
    expect(state.pending?.effectKey).toBe('ns-friendly');
    const bookton = state.players.player.battleline.find((c) => c.card.number === '139')!;
    state.fxQueue.length = 0;
    resolvePendingChoice(state, bookton.uid);
    expect(state.players.player.discard.some((c) => c.card.number === '114')).toBe(true);
    expect(state.fxQueue.find((e) => e.kind === 'deck-top-fx')).toMatchObject({
      kind: 'deck-top-fx',
      side: 'player',
      cardNumber: '114',
      mode: 'discard',
    });
    expect(state.pending).toBeNull();

    // FAQ p35: Self-destroying Neutron Shark stops the chain immediately even when top card is non-Logos!
    const state2 = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      preserveDeckOrder: { player: true, ai: true },
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          hand: [],
          battleline: [{ cardNumber: '146', exhausted: false }],
          deckOrder: ['345', '350'],
        },
        ai: {
          battleline: [{ cardNumber: '350', exhausted: false }],
        },
      },
    });
    const shark2 = state2.players.player.battleline[0]!;
    expect(reapWithCreature(state2, 'player', shark2.uid)).toBe(true);
    expect(state2.pending?.effectKey).toBe('ns-enemy');
    resolvePendingChoice(state2, state2.players.ai.battleline[0]!.uid);
    expect(state2.pending?.effectKey).toBe('ns-friendly');
    resolvePendingChoice(state2, shark2.uid); // self-destroy!
    expect(state2.players.player.battleline).toHaveLength(0);
    expect(state2.players.player.discard.some((c) => c.card.number === '345')).toBe(true);
    expect(state2.pending).toBeNull(); // Must NOT repeat after Shark left play!
  });

  it('strictly enforces Rule of Six across copies, plays, reaps, fights, forceFightTarget, and bounds 4-7 Library Access + overflowBounceFlank', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'untamed',
        player: {
          hand: ['345', '345'],
          battleline: [{ cardNumber: '345', exhausted: false }],
        },
        ai: {
          battleline: [{ cardNumber: '037', exhausted: true }], // 12-power dragon survives fights
        },
      },
    });
    const api = getEngineApi();
    const bearOnBoard = state.players.player.battleline[0]!;
    const dragon = state.players.ai.battleline[0]!;

    // 1. Play 2 other copies of 远古巨熊 (counts 1, 2)
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(state.ruleOfSixCounts['远古巨熊']).toBe(2);

    // 2. Reap with first copy 3 times (readying between uses -> counts 3, 4, 5)
    for (let i = 0; i < 3; i++) {
      bearOnBoard.exhausted = false;
      expect(reapWithCreature(state, 'player', bearOnBoard.uid)).toBe(true);
    }
    expect(state.ruleOfSixCounts['远古巨熊']).toBe(5);

    // 3. 6th use via forceFightTarget succeeds (count -> 6)
    bearOnBoard.exhausted = false;
    api.forceFightTarget(state, 'player', bearOnBoard, dragon);
    expect(state.ruleOfSixCounts['远古巨熊']).toBe(6);

    // 4. 7th attempt by ANY copy or action (reap, fight, forceFightTarget, playHandCard) is strictly blocked!
    const otherBear = state.players.player.battleline.find((c) => c.card.number === '345')!;
    otherBear.exhausted = false;
    expect(reapWithCreature(state, 'player', otherBear.uid)).toBe(false);
    expect(fightWithCreature(state, 'player', otherBear.uid, dragon.uid)).toBe(false);
    const dmgBefore = dragon.damage;
    api.forceFightTarget(state, 'player', otherBear, dragon);
    expect(dragon.damage).toBe(dmgBefore);
    expect(state.ruleOfSixCounts['远古巨熊']).toBe(6);

    state.players.player.hand.push({ uid: 'bear-7th', card: getCardByNumber('345'), owner: 'player' });
    expect(playHandCard(state, 'player', 'bear-7th', 'right')).toBe(false);

    // 5. Stage 4-7 twin-gravity overflowBounceFlank sends the opposite flank to Archive (not Hand),
    // preventing infinite hand-bounce loops with Library Access (#115)
    const twin = createStageBattle('4-7', {
      skipMulligan: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          hand: ['139'],
          battleline: [
            { cardNumber: '142', exhausted: false },
            { cardNumber: '144', exhausted: false },
            { cardNumber: '145', exhausted: false },
            { cardNumber: '150', exhausted: false },
            { cardNumber: '154', exhausted: false },
          ],
        },
      },
    });
    expect(playHandCard(twin, 'player', twin.players.player.hand[0]!.uid, 'left')).toBe(true);
    expect(twin.players.player.battleline).toHaveLength(5);
    expect(twin.players.player.hand).toHaveLength(0); // NOT bounced back to hand!
    expect(twin.players.player.archive.map((c) => c.card.number)).toEqual(['154']); // Ejected to Archive!
  });

  it('5-2 orbital-scan readies the first creature played only when holding >=4 same-house cards', () => {
    // 3 same-house cards in hand -> does NOT trigger ready entry
    const s3 = createStageBattle('5-2', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: { hand: ['139', '114', '124', '345', '350'] }, // 3 Logos, 2 Untamed
      },
    });
    expect(playHandCard(s3, 'player', s3.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(s3.players.player.battleline[0]!.exhausted).toBe(true);

    // 4 same-house cards in hand -> triggers orbital-scan ready entry!
    const s4 = createStageBattle('5-2', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: { hand: ['139', '114', '124', '144', '345'] }, // 4 Logos, 1 Untamed
      },
    });
    expect(playHandCard(s4, 'player', s4.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(s4.players.player.battleline[0]!.exhausted).toBe(false);
    expect(getBattleMatchStats(s4).orbitalScanReadies).toBe(1);
  });

  it('5-4 saucer-whack only grants ready entry to player creatures, not enemy saucers or AI creatures', () => {
    const s54 = createStageBattle('5-4');
    // Player creature enters ready
    const tiger = s54.players.player.hand.find((c) => c.card.number === '360')!;
    expect(playHandCard(s54, 'player', tiger.uid, 'right')).toBe(true);
    expect(s54.players.player.battleline[0]!.exhausted).toBe(false);

    // AI spawned saucer via putCreatureIntoPlay enters exhausted
    const api = getEngineApi();
    const spawned = api.putCreatureIntoPlay(s54, 'ai', { uid: 'ai-saucer-test', card: getCardByNumber('195'), owner: 'ai' });
    expect(spawned?.exhausted).toBe(true);
  });

  it('relic-mars-stabilizer skips already-ready creatures (Silvertooth) and reports live remaining/spent HUD status', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      ignoreHouseRestriction: true,
      playerRelics: ['relic-mars-stabilizer'],
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'shadows',
        player: { hand: ['311', '137', '139'] }, // 311 银齿 (naturally ready), 137 食脑兽, 139 书顿博士
      },
    });
    expect(getRelicHudStatus(state, 'relic-mars-stabilizer')).toMatchObject({ badge: '1/1', spent: false });

    // Playing Silvertooth (#311, enters ready on its own) must NOT waste Mars Stabilizer's 1/1 charge!
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(state.players.player.battleline[0]!.exhausted).toBe(false);
    expect(getRelicHudStatus(state, 'relic-mars-stabilizer')).toMatchObject({ badge: '1/1', spent: false });

    // Next normally-exhausted creature (食脑兽) consumes Mars Stabilizer -> enters READY and marks pill spent!
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(state.players.player.battleline[1]!.exhausted).toBe(false);
    expect(getRelicHudStatus(state, 'relic-mars-stabilizer')).toMatchObject({ badge: '本局已用', spent: true });

    // Subsequent creature (书顿博士) enters normally EXHAUSTED
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(state.players.player.battleline[2]!.exhausted).toBe(true);
  });

  it('enforces Cannot > Must/Permission: Ember Imp (#085) blocks Wild Wormhole (#125) from playing a 3rd card and leaves deck-top intact', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      preserveDeckOrder: { player: true, ai: true },
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          hand: ['137', '125'], // 1st: 食脑兽, 2nd: 狂野虫洞
          deckOrder: ['153', '114'], // top of deck: 时间旅行者
        },
        ai: {
          battleline: [{ cardNumber: '085', exhausted: true }], // 余烬小鬼: opponent cannot play >2 cards/turn
        },
      },
    });

    // Play 1st card: 食脑兽
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid, 'right')).toBe(true);
    expect(state.players.player.cardsPlayedThisTurn).toBe(1);

    // Play 2nd card: 狂野虫洞 -> attempts to play 3rd card (#153) from deck top, MUST be blocked by Ember Imp!
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid)).toBe(true);
    expect(state.players.player.cardsPlayedThisTurn).toBe(2);
    expect(state.players.player.battleline.map((c) => c.card.number)).toEqual(['137']);
    expect(state.players.player.deck[state.players.player.deck.length - 1]!.card.number).toBe('153');

    // Also verify Lifeward (cantPlayCreaturesThisTurn) blocks Wild Wormhole from playing a creature on card #1
    const s2 = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      preserveDeckOrder: { player: true, ai: true },
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: { hand: ['125'], deckOrder: ['153'] },
      },
    });
    s2.players.player.cantPlayCreaturesThisTurn = true;
    expect(playHandCard(s2, 'player', s2.players.player.hand[0]!.uid)).toBe(true);
    expect(s2.players.player.battleline).toHaveLength(0);
    expect(s2.players.player.deck[s2.players.player.deck.length - 1]!.card.number).toBe('153');

    // Also verify cantFightThisTurn blocks forceFightTarget ("Cannot > Must/Permission")
    const s3 = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: { battleline: [{ cardNumber: '139', exhausted: false }] },
        ai: { battleline: [{ cardNumber: '037', exhausted: true }] },
      },
    });
    s3.players.player.cantFightThisTurn = true;
    getEngineApi().forceFightTarget(s3, 'player', s3.players.player.battleline[0]!, s3.players.ai.battleline[0]!);
    expect(s3.players.ai.battleline[0]!.damage).toBe(0);
  });

  it('projects real-time temporary buffs, debuffs, next-turn locks, and live board auras accurately for both sides and clears them when turn ends', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      ignoreHouseRestriction: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos',
        player: {
          hand: ['115', '117', '152', '275'], // 图书馆通行证, 相位变换, 时间跃迁猪, 瘴气
        },
        ai: {
          battleline: [{ cardNumber: '085', exhausted: true }], // 余烬小鬼
        },
      },
    });

    // Initially player sees Ember Imp aura (0/2), AI has no temp statuses
    expect(getTemporaryStatuses(state, 'player').map((b) => b.id)).toEqual(['aura-ember-imp']);
    expect(getTemporaryStatuses(state, 'player')[0]!.label).toContain('0/2');
    expect(getTemporaryStatuses(state, 'ai')).toEqual([]);

    // Play Library Access (#115) -> player gains 通行证 buff, Ember Imp counter updates to 1/2
    expect(playHandCard(state, 'player', state.players.player.hand[0]!.uid)).toBe(true);
    const p1 = getTemporaryStatuses(state, 'player');
    expect(p1.some((b) => b.id === 'te-library-access' && b.tone === 'buff')).toBe(true);
    expect(p1.find((b) => b.id === 'aura-ember-imp')?.label).toContain('1/2');

    // Play Time-Skip Pig (#152) -> AI immediately shows 下回合禁用牌 debuff
    const pig = state.players.player.hand.find((c) => c.card.number === '152')!;
    expect(playHandCard(state, 'player', pig.uid, 'right')).toBe(true);
    expect(getTemporaryStatuses(state, 'ai').some((b) => b.id === 'nt-cant-use' && b.tone === 'debuff')).toBe(true);

    // End player turn -> player's per-turn buff disappears; AI's next-turn lock promotes to active-turn debuff!
    endTurn(state);
    expect(getTemporaryStatuses(state, 'player').some((b) => b.id === 'te-library-access')).toBe(false);
    expect(getTemporaryStatuses(state, 'ai').some((b) => b.id === 'db-cant-use' && b.tone === 'debuff')).toBe(true);

    // Destroying AI's Ember Imp removes player's aura-ember-imp immediately
    getEngineApi().removeCreature(state, 'ai', state.players.ai.battleline[0]!, 'discard');
    expect(getTemporaryStatuses(state, 'player').some((b) => b.id === 'aura-ember-imp')).toBe(false);
  });

  it('Omni (万能) on an off-house creature (#299 餐会间谍大师) permits ONLY the Omni ability, NEVER off-house Reap or Fight', () => {
    const pDeck = PRESET_DECKS[0]!;
    const aDeck = PRESET_DECKS[1]!;
    const state = createBattleState(pDeck, aDeck, 'player', 'pve', {
      skipMulligan: true,
      disableFirstTurnRule: true,
      initialSetup: {
        startPhase: 'main',
        activeHouse: 'logos', // Active house is Logos; #299 is Shadows!
        player: {
          battleline: [
            { cardNumber: '299', exhausted: false }, // 餐会间谍大师 (Shadows, Omni)
            { cardNumber: '345', exhausted: false }, // 远古巨熊 (Untamed)
          ],
        },
        ai: {
          battleline: [{ cardNumber: '139', exhausted: true }],
        },
      },
    });
    const spy = state.players.player.battleline[0]!;
    const bear = state.players.player.battleline[1]!;
    const enemy = state.players.ai.battleline[0]!;

    // On a Logos turn: Shadows Spymaster can ONLY use its Omni ability — CANNOT Reap or Fight!
    expect(canCreatureAction(state, 'player', spy)).toBe(true);
    expect(canCreatureReap(state, 'player', spy)).toBe(false);
    expect(canCreatureFight(state, 'player', spy)).toBe(false);
    expect(reapWithCreature(state, 'player', spy.uid)).toBe(false);
    expect(fightWithCreature(state, 'player', spy.uid, enemy.uid)).toBe(false);

    // Using its Omni ability works and unlocks Untamed Bear for full use (Reap + Fight) this turn!
    expect(useCreatureAction(state, 'player', spy.uid)).toBe(true);
    expect(state.pending?.kind).toBe('creature-target');
    resolvePendingChoice(state, bear.uid);
    expect(spy.exhausted).toBe(true);
    expect(canCreatureReap(state, 'player', bear)).toBe(true);
    expect(canCreatureFight(state, 'player', bear)).toBe(true);

    // On a Shadows turn: Spymaster belongs to active house, so Reap, Fight, and Omni are ALL allowed!
    spy.exhausted = false;
    state.activeHouse = 'shadows';
    expect(canCreatureReap(state, 'player', spy)).toBe(true);
    expect(canCreatureFight(state, 'player', spy)).toBe(true);
    expect(canCreatureAction(state, 'player', spy)).toBe(true);
  });

  it('every fixed-deck campaign stage defines fixedPlayerPods and matches its live battle houses & decklist', () => {
    const save = createDefaultCampaignSave();
    save.unlockedPodIds = ['pod-shadows-heist', 'pod-untamed-bear', 'pod-logos-scout'];
    save.activeLoadoutPodIds = ['pod-shadows-heist', 'pod-untamed-bear', 'pod-logos-scout'];

    for (const stage of ALL_CAMPAIGN_STAGES) {
      if (getStageLoadoutMode(stage) !== 'fixed') continue;
      expect(stage.fixedPlayerPods?.length, `${stage.id} must define fixedPlayerPods`).toBeGreaterThan(0);
      const deck = buildPlayerArchonDeckForStage(save, stage);
      const state = createStageBattle(stage.id);
      const liveCards = [
        ...state.players.player.battleline.map((c) => c.card.number),
        ...state.players.player.artifacts.map((a) => a.card.number),
        ...state.players.player.hand.map((c) => c.card.number),
        ...state.players.player.archive.map((c) => c.card.number),
        ...state.players.player.deck.map((c) => c.card.number),
      ];
      for (const n of liveCards) {
        expect(state.players.player.houses, `${stage.id} card ${n} house must be in player.houses`).toContain(getCardByNumber(n).houseId);
      }
      if (stage.id === '7-4') {
        expect(deck.houses).toEqual(['sanctum']);
        expect(state.players.player.houses).toEqual(['sanctum']);
        expect(state.players.player.deckRecord.houses).toEqual(['sanctum']);
        expect(state.players.player.deckRecord.cards).toHaveLength(17);
      }
    }
  });
});
