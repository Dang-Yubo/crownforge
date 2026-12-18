import type { HouseId } from '../../shared/keyforge-cards.ts';
import type { TutorialStep } from '../../shared/campaign-contracts.ts';
import { grantTutorialCardsToHand } from '../battle-engine.ts';
import type { BattleState } from '../battle-types.ts';

export type TutorialActionEvent =
  | TutorialStep['completeOn']
  | 'play';

export interface TutorialActionQuery {
  readonly kind:
    | 'choose-house'
    | 'play'
    | 'reap'
    | 'fight'
    | 'action'
    | 'discard'
    | 'end-turn'
    | 'target-creature';
  readonly cardNumber?: string;
  readonly house?: HouseId;
}

/**
 * Center-Screen Zero-Jargon Full Walkthrough Curriculum:
 * - `tut-1-1` (10 steps, Turn 1 -> Crown #1 Victory):
 *   Win Goal (Amber & Crown Shards) -> Play Creature #139 (free play, power=ATK/HP) -> Exhaust/Ready & End Turn
 *   -> Reap (+1 Amber + draw) -> Play Creature #144 + Flank sub-step -> End Turn
 *   -> Fight #144 vs #351 (Power clash + Skirmish) -> Reap #139 to 4/4 -> Explain Check & Auto-Forge -> End Turn -> WIN!
 * - `tut-1-2` (15 steps, Turn 1 -> Crown #1 -> Switch to Logos -> Switch to Untamed -> Crown #2 Victory):
 *   House Declaration Rule -> Action Card #338 + Top-left Amber icon + Pending Target Heal Bear (+1 bonus Amber!)
 *   -> Play #360 + Pending Flank + Pending Play: Deal 4 dmg Target Enemy! -> Play #351 (+2 printed Amber = 5/5 Check!)
 *   -> Fight #345 (Assault 2) -> End Turn -> Celebrate Crown #1 Forged! -> Switch to House 2 (Logos)
 *   -> Play Action #110 (protect) -> Play Action #122 (lock actions) -> Play Creature #139 -> End Turn
 *   -> Switch back to Untamed -> 3× Reap to 5/5 Check -> End Turn -> Crown #2 WIN!
 * - `tut-1-3` (5 steps): Artifact #129 -> End Turn -> Choose Logos -> Click Artifact Active `行动：` -> Discard #109 + 6-cost Forge.
 * - `tut-1-5` (3 steps): Mulligan & 3-Crown Standard -> Upgrade Card #370 -> Capture recovery & Elusive shield.
 * - `tut-2-1` / `tut-3-1` / `tut-4-1` / `tut-6-1` / `tut-7-1`: 1-step non-locking mechanic spotlights.
 */
const TUTORIAL_SCRIPTS: Readonly<Record<string, readonly TutorialStep[]>> = {
  /* ============================================================================
   * STAGE 1-1 · FULL HAND-HELD PURE-CREATURE WALKTHROUGH (10 STEPS -> VICTORY)
   * ============================================================================ */
  'tut-1-1': [
    {
      id: 'tut-1-1-0',
      turn: 1,
      phase: 'main',
      strictLock: true,
      focusHudPart: 'player-crown',
      completeOn: 'manual',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '欢迎来到熔炉世界！这游戏怎么赢？',
      bannerText: '收集金色【琥珀】并在回合初自动熔铸【王冠碎片】即可获胜！',
      whyText:
        '别被牌面吓到，胜负规则只有 3 句话：① 你的左下角有金色【琥珀】计数（现在自带 2 颗）和【当前锻造费用】（本关热身只要 4 颗，正式对战是 6 颗）；② 只要轮到你回合开始时琥珀达到锻造费用，系统就会自动花掉琥珀，为你熔铸 1 枚【王冠碎片】（左翼 → 右翼 → 中央核心）；③ 正式对战集齐 3 枚王冠碎片获胜，这关热身局只要率先铸出 1 枚就赢！',
      howText: '看一眼左下角亮框的王冠与琥珀区域，记住「凑满 4 琥珀 → 铸出 1 枚王冠」的目标，点击下方按钮开始出第一张牌！',
      ctaLabel: '明白了，开始学出牌 ▸',
    },
    {
      id: 'tut-1-1-1',
      turn: 1,
      phase: 'main',
      strictLock: true,
      cursorMode: 'drag-card-to-board',
      highlightCardNumber: '139',
      cardPreviewNumber: '139',
      highlightAction: 'play',
      focusHudPart: 'player-hand',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '认识第 1 类卡牌：【生物牌】并召唤上场',
      bannerText: '把手里唯一的生物牌『书顿博士』拖到战场上！',
      whyText:
        '手里这张『书顿博士』是【生物牌】——生物是站在战场上帮你干活的主力！记住两点：① 《王冠锻炉》打出任何卡牌都【完全免费】，不需要法力值；② 牌面左侧红色圆圈里的「5」叫【力量】，它既是攻击力、也是血量（承受满 5 点伤害才会阵亡）！',
      howText: '按住底部手牌『书顿博士』直接拖到屏幕中央战场松手（或点它再点【打出】）。',
      ctaLabel: '明白了，召唤书顿博士 ▸',
    },
    {
      id: 'tut-1-1-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'normal',
      bannerTitle: '为什么刚上场的生物歪着放？（横置与重整）',
      bannerText: '刚入场需【横置】休息一回合，点『结束回合』自动抽牌并等待下回合醒来！',
      whyText:
        '你看场上的『书顿博士』现在是斜着放的——这叫【横置】状态，意思是“刚刚出场或已经干过活，本回合需要休息”。不用担心！每当你点击【结束回合】：① 系统会自动把你的所有卡牌扶正醒来（叫【重整】）；② 自动从牌库为你免费补充新手牌！',
      howText: '点击右下角发亮的【结束回合】按钮，看看敌方怎么走，再轮回我们行动！',
      ctaLabel: '明白了，去结束回合 ▸',
    },
    {
      id: 'tut-1-1-3',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-creature-reap',
      highlightCardNumber: '139',
      cardPreviewNumber: '139',
      highlightAction: 'reap',
      focusHudPart: 'player-amber',
      completeOn: 'reap',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '生物基本功①：【收获】稳定赚琥珀！',
      bannerText: '点击竖直醒来的『书顿博士』，选择【收获】赚取 +1 琥珀并抽 1 牌！',
      whyText:
        '轮回你的回合啦！『书顿博士』已经竖直【重整】就绪。场上的生物最常用、也是最直接通向胜利的指令叫【收获】：只要把生物横置执行收获，无论什么生物都必定为你赚取 +1 颗金色琥珀！而且书顿博士牌面写着「收获：抽取 1 张卡牌」，这次收获还会顺手帮你多摸 1 张牌！',
      howText: '点击战场上的『书顿博士』，然后点击它牌面下方弹出的【收获】按钮（琥珀将从 2 颗涨到 3 颗）！',
      ctaLabel: '明白了，去执行收获 ▸',
    },
    {
      id: 'tut-1-1-4',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'drag-card-to-board',
      highlightCardNumber: '144',
      cardPreviewNumber: '144',
      highlightAction: 'play',
      completeOn: 'play-card',
      speakerName: '“冒险家”吉诃',
      speakerBust: 'bust-quixo',
      emotion: 'exclaim',
      bannerTitle: '召唤伙伴『“冒险家”吉诃』并认识【侧翼】',
      bannerText: '把『“冒险家”吉诃』拖上战场，挑选左翼或右翼入场！',
      whyText:
        '战场伙伴越多，每回合能收获的琥珀就越快！刚抽到的『“冒险家”吉诃』有 3 点力量，还自带神技【游击】（主动攻击敌人时不会挨对方反击掉血！）。现在把他免费召唤上场，准备下回合帮我们清理对面的小妖精！',
      howText: '把底部手牌『“冒险家”吉诃』拖到战场上（松手后会让你选站在队伍的左边还是右边）。',
      ctaLabel: '明白了，召唤吉诃 ▸',
      pendingGuides: [
        {
          pendingKind: 'flank',
          title: '站位规则：新生物只能放在【左翼】或【右翼】！',
          whyText:
            '在《王冠锻炉》里，战线站位非常讲究——场上已有生物时，新召唤的生物不能插进队伍中间，只能放在整条战线的最左边（左翼）或最右边（右翼），这两个最外侧位置就叫【侧翼】！',
          howText: '点击屏幕中部的【← 放入左翼】或【放入右翼 →】按钮，把『吉诃』部署到『书顿博士』身旁！',
          ctaLabel: '去选择侧翼站位 ▸',
        },
      ],
    },
    {
      id: 'tut-1-1-5',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'normal',
      bannerTitle: '结束回合：全队重整准备决胜！',
      bannerText: '目前已有 3/4 颗琥珀，点『结束回合』让两位伙伴下回合全部醒来！',
      whyText:
        '看看现在的局势：你手里攒了 3 颗琥珀（离 4 颗目标只差最后 1 颗！），场上站着『书顿博士』和『吉诃』两名伙伴。这回合两位都处于横置状态，结束回合就能让他们全部重整醒来！',
      howText: '点击右下角【结束回合】，迎来我们的决胜回合！',
      ctaLabel: '去结束回合 ▸',
    },
    {
      id: 'tut-1-1-6',
      turn: 5,
      phase: 'main',
      strictLock: true,
      cursorMode: 'drag-creature-fight',
      highlightCardNumber: '144',
      targetCardNumber: '351',
      cardPreviewNumber: '144',
      highlightAction: 'fight',
      completeOn: 'fight',
      speakerName: '“冒险家”吉诃',
      speakerBust: 'bust-quixo',
      emotion: 'laugh',
      bannerTitle: '生物基本功②：【战斗】撞击消灭敌方生物！',
      bannerText: '拖『“冒险家”吉诃』撞向敌方『花粉仙子』，发起你的第一次【战斗】！',
      whyText:
        '生物的第二个核心指令叫【战斗】——当你想消灭对手能产琥珀的生物时，就指挥己方生物撞过去！战斗时双方会按各自【力量】互造成伤害（我方吉诃 3 力 vs 敌方花粉仙子 1 力，3 ≥ 1 直接秒杀！）。更爽的是吉诃带有【游击】，主动进攻完全免受反击伤害，且他的「战斗：」技能还会白抽 1 牌！（顺手完成本关 ★3 战斗小目标！）',
      howText: '直接按住战场上的『“冒险家”吉诃』拖到敌方『花粉仙子』身上松手（或点吉诃 → 点【战斗】 → 点敌方花粉仙子）！',
      ctaLabel: '明白了，发起战斗 ▸',
      pendingGuides: [
        {
          pendingKind: 'fight-target',
          title: '选择【战斗】目标：击倒敌方『花粉仙子』！',
          whyText:
            '你已经宣布『“冒险家”吉诃』准备进攻！现在需要指明要撞击哪一个敌方生物——敌方『花粉仙子』只有 1 点力量，吉诃 3 点力量 + 【游击】可以无伤一击秒杀！',
          howText: '点击敌方战线上亮框的『花粉仙子』完成撞击！',
          ctaLabel: '去点击攻击目标 ▸',
        },
      ],
    },
    {
      id: 'tut-1-1-7',
      turn: 5,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-creature-reap',
      highlightCardNumber: '139',
      highlightAction: 'reap',
      focusHudPart: 'player-amber',
      completeOn: 'reap',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '最后 1 颗琥珀：让『书顿博士』再次【收获】！',
      bannerText: '点击『书顿博士』执行【收获】，凑齐 4/4 颗琥珀（同时达成 ★2 目标）！',
      whyText:
        '漂亮的无伤击杀！现在你的琥珀是 3/4 颗，只要让还没行动的『书顿博士』再执行一次【收获】，就能凑齐 4/4 颗琥珀——而且刚好达成右上角 ★2「收获 2/2」和 ★3「战斗 1/1」，本关稳拿满三星！',
      howText: '点击场上的『书顿博士』，然后点【收获】拿第 4 颗琥珀！',
      ctaLabel: '去收获第 4 颗琥珀 ▸',
    },
    {
      id: 'tut-1-1-8',
      turn: 5,
      phase: 'main',
      strictLock: true,
      focusHudPart: 'player-crown',
      completeOn: 'manual',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '核心规则：【报将 Check】与王冠碎片铸造时机！',
      bannerText: '琥珀已满 4/4！王冠碎片会在你【下回合开始时】自动消耗琥珀熔铸！',
      whyText:
        '恭喜凑满 4/4 颗琥珀！这里有一条全游戏最重要的规则一定要记牢：王冠碎片【不会】在凑满琥珀的这一秒立刻铸成，而是会在你回合结束时亮起金色【报将!（Check）】警报，并在【你下一个回合的第 1 步】自动消耗 4 颗琥珀为你熔铸成王冠碎片！（正式对战里，这给了对手 1 回合抢救或偷走你琥珀的博弈机会！）',
      howText: '看一眼左下角已经亮起的【报将!】标记，点击下方按钮后结束回合，亲眼见证你的第一枚王冠碎片铸造诞生！',
      ctaLabel: '懂了！准备铸造王冠 ▸',
    },
    {
      id: 'tut-1-1-9',
      turn: 5,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '结束回合，见证首枚王冠碎片熔铸获胜！',
      bannerText: '点击【结束回合】，等敌方过完回合就自动铸冠拿下首胜！',
      whyText: '敌方现在没有任何手段能拦住你的 4 颗琥珀。只要结束这个回合，轮回你的回合第 1 步就会自动触发熔铸动画，直接赢得本关 3★ 满星胜利！',
      howText: '点击右下角发亮的【结束回合】按钮！',
      ctaLabel: '去结束回合夺冠 ▸',
    },
  ],

  /* ============================================================================
   * STAGE 1-2 · FULL HAND-HELD DUAL-HOUSE + ACTION CARD WALKTHROUGH (15 STEPS -> WIN)
   * ============================================================================ */
  'tut-1-2': [
    {
      id: 'tut-1-2-1',
      turn: 1,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'untamed',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '核心铁律：每回合只能【激活 1 个势力】！',
      bannerText: '本回合只能打出和使用所选势力的牌——先激活绿色【狂兽】势力救治巨熊！',
      whyText:
        '现在你的套牌加入了第 2 个势力【狂兽】（与【逻机】合为双势力卡组）！记住《王冠锻炉》最独特的核心规则：每个回合开始，你必须从自己的势力里【任选 1 个激活】，整个回合里你【只能打出、使用这个势力的卡牌】！你看场上受了 3 点伤的『远古巨熊』和手里的治疗牌『活力恢复』都是【狂兽】，所以这回合果断选【狂兽】！',
      howText: '关闭提示后，点击屏幕中央的绿色【狂兽】徽章！',
      ctaLabel: '明白了，去激活狂兽 ▸',
    },
    {
      id: 'tut-1-2-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '338',
      targetCardNumber: '345',
      cardPreviewNumber: '338',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-friendly',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'idea',
      bannerTitle: '认识第 2 类卡牌：【行动牌】与左上角琥珀图标！',
      bannerText: '打出行动牌『活力恢复』，白赚琥珀并给受伤的『远古巨熊』治满 3 点伤！',
      whyText:
        '手牌里这张『活力恢复』没有红圈力量值，它叫【行动牌】（相当于一次性法术，发动完效果直接进入弃牌堆）。请特别留意它【左上角的金色琥珀小图标】——任何卡牌只要左上角印着琥珀图标，打出瞬间就会【直接白送你对应数量的琥珀】！而且它的『打出：』效果能治疗最多 3 点伤害，治满 3 点还会额外再奖励 1 颗琥珀！',
      howText: '把『活力恢复』拖到牌桌上打出，接下来会弹出目标选择让你指定治疗『远古巨熊』！',
      ctaLabel: '明白了，打出活力恢复 ▸',
      pendingGuides: [
        {
          pendingKind: 'creature-target',
          title: '效果触发：选择『活力恢复』的治疗目标！',
          whyText:
            '你刚刚打出了行动牌『活力恢复』！左上角的琥珀图标已经先白送你 +1 琥珀（现在 2 颗）。现在它触发了牌面上的【打出：治疗 1 个生物的最多 3 点伤害；如果治疗了 3 点，你额外获得 1 琥珀】！我方的『远古巨熊』刚好受了 3 点伤，给它治疗既能满血复活，又能再白赚 1 颗琥珀（一口气涨到 3/5 颗）！',
          howText: '点击我方战线上亮框、带着「-3 伤」的『远古巨熊』完成治疗！',
          ctaLabel: '去点击治疗远古巨熊 ▸',
        },
      ],
    },
    {
      id: 'tut-1-2-3',
      turn: 1,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['360', '351'],
      highlightCardNumber: '360',
      targetCardNumber: '136',
      cardPreviewNumber: '360',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '认识生物的『打出：』入场战吼效果！',
      bannerText: '召唤『猛力虎』，用它的入场战吼直接对 1 个敌方生物造成 4 点伤害！',
      whyText:
        '巨熊满血恢复，森林伙伴『猛力虎』也赶来助阵！仔细看它牌面文字：【打出：对 1 个敌方生物造成 4 点伤害】。凡是写着「打出：」的生物技能，会在生物落地的一瞬间【立即生效】——不需要等下回合醒来，也不会受到敌人反击！',
      howText: '把底部手牌『猛力虎』拖到战场上，依次选好侧翼站位与 4 点伤害目标！',
      ctaLabel: '明白了，召唤猛力虎 ▸',
      pendingGuides: [
        {
          pendingKind: 'flank',
          title: '第 1 步子操作：把『猛力虎』放入侧翼',
          whyText: '场上已经有『远古巨熊』，先给新来的『猛力虎』挑一个左翼或右翼站位，站稳脚跟后它就会立刻发动 4 点伤害战吼！',
          howText: '点击【← 放入左翼】或【放入右翼 →】让『猛力虎』落地！',
          ctaLabel: '去选择侧翼 ▸',
        },
        {
          pendingKind: 'creature-target',
          title: '战吼触发：『猛力虎』对 1 个敌方生物造成 4 点伤害！',
          whyText:
            '『猛力虎』刚落地就触发了它的【打出：对 1 个敌方生物造成 4 点伤害】效果！所以现在游戏暂停，等你亲自挑选要把这 4 点伤害砸向谁！看对面『蝙蝠无人机』只有 2 点力量，砸它直接瞬间秒杀，而且我方一滴血都不掉！',
          howText: '点击敌方战线上亮框的『蝙蝠无人机』，把 4 点战吼伤害砸在它身上！',
          ctaLabel: '去点击蝙蝠无人机 ▸',
        },
      ],
    },
    {
      id: 'tut-1-2-4',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '351',
      cardPreviewNumber: '351',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      focusHudPart: 'player-amber',
      completeOn: 'play-card',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '高产琥珀生物：『花粉仙子』一落地白送 2 琥珀！',
      bannerText: '打出『花粉仙子』，靠它左上角的 2 颗琥珀图标一口气凑满 5/5 报将！',
      whyText:
        '别小看只有 1 点力量的『花粉仙子』——看它左上角印着整整【2 颗金色琥珀】！记住：这个游戏不是比谁打怪多，而是比谁先铸王冠！现在你有 3 颗琥珀，只要把『花粉仙子』免费派上场，瞬间白赚 +2 琥珀直达 5/5（本关铸冠只要 5 颗）！',
      howText: '把『花粉仙子』拖到战场侧翼，拿下这 2 颗琥珀！',
      ctaLabel: '去打出花粉仙子 ▸',
      pendingGuides: [
        {
          pendingKind: 'flank',
          title: '为『花粉仙子』选择侧翼站位',
          whyText: '把『花粉仙子』放到战线最左或最右侧翼，落地瞬间左上角的 +2 琥珀就会自动入账！',
          howText: '点击【← 放入左翼】或【放入右翼 →】！',
          ctaLabel: '去选择侧翼 ▸',
        },
      ],
    },
    {
      id: 'tut-1-2-5',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '345',
      targetCardNumber: '358',
      cardPreviewNumber: '345',
      highlightAction: 'fight',
      cursorMode: 'drag-creature-fight',
      completeOn: 'fight',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '巨熊出击：认识关键词【突袭 2】！',
      bannerText: '指挥满血的『远古巨熊』撞碎敌方『嗅鼻鳄』！',
      whyText:
        '刚治好满血的『远古巨熊』是重整状态，且带有关键词【突袭 2】——意思是“主动发起战斗时，在双方互拼力量前，先白白对目标拍出 2 点先手伤害！”敌方『嗅鼻鳄』有 4 点力量，巨熊先拍 2 伤再接 5 点力量攻击，稳稳将其击碎，还能帮我们点亮本关 ★3 战斗击杀目标！',
      howText: '按住战场上的『远古巨熊』拖到敌方『嗅鼻鳄』身上松手发起战斗！',
      ctaLabel: '明白了，指挥巨熊撞击 ▸',
      pendingGuides: [
        {
          pendingKind: 'fight-target',
          title: '选择战斗目标：击碎敌方『嗅鼻鳄』',
          whyText: '『远古巨熊』自带【突袭 2】+ 5 点力量，直接点击『嗅鼻鳄』将其击溃！',
          howText: '点击敌方战线上亮框的『嗅鼻鳄』！',
          ctaLabel: '去点击嗅鼻鳄 ▸',
        },
      ],
    },
    {
      id: 'tut-1-2-6',
      turn: 1,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '5/5 琥珀达成【报将】！结束回合铸第 1 冠',
      bannerText: '本回合狂兽牌已全部打光，点『结束回合』自动补牌并在下回合初铸造第 1 枚王冠碎片！',
      whyText:
        '这一回合太完美了：救活巨熊、清光敌军、还攒满 5/5 琥珀达成【报将】！注意看手牌里还剩一张蓝色的『书顿博士』——因为本回合激活的是【狂兽】，所以蓝色【逻机】牌现在变灰不能出，等下回合咱们切换势力就能打它啦！',
      howText: '点击右下角【结束回合】，等待下回合初熔铸第 1 枚王冠碎片！',
      ctaLabel: '去结束回合 ▸',
    },
    {
      id: 'tut-1-2-7',
      turn: 3,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'logos',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      focusHudPart: 'player-crown',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '第 1 枚王冠碎片铸成！现在切换【逻机】势力！',
      bannerText: '系统已自动消耗 5 琥珀为你熔铸【左翼碎片】！本回合切【逻机】打一波蓝色手牌！',
      whyText:
        '看左下角的王冠图标——刚刚回合一开始，系统就自动消耗了 5 颗琥珀，帮你熔铸出了【第 1 枚王冠碎片（左翼）】（目前进度 1/2 冠，琥珀归零重新攒）！再看你刚补上来的手牌：『书顿博士』『朦胧雾化』『扰频风暴』全都是蓝色【逻机】牌！双势力卡组最核心的技巧就是：看手里哪个势力的牌多，就激活哪个势力！',
      howText: '点击蓝色【逻机】徽章，把手里 3 张蓝色牌一口气打光！',
      ctaLabel: '明白了，去激活逻机 ▸',
    },
    {
      id: 'tut-1-2-8',
      turn: 3,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '110',
      cardPreviewNumber: '110',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '保护型行动牌『朦胧雾化』：+1 琥珀并封锁敌攻！',
      bannerText: '打出『朦胧雾化』，直接赚 +1 琥珀且让敌方下回合无法发起战斗！',
      whyText:
        '除了治疗和伤害，【行动牌】还有强力的保护与控场效果！这张『朦胧雾化』不需要选目标，打出瞬间：① 先白拿左上角 +1 琥珀；② 让对手下回合【无法用生物发起战斗】，稳稳保住我们场上的狂兽大军！',
      howText: '把底部手牌『朦胧雾化』拖到牌桌上打出！',
      ctaLabel: '去打出朦胧雾化 ▸',
    },
    {
      id: 'tut-1-2-9',
      turn: 3,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '122',
      cardPreviewNumber: '122',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '干扰型行动牌『扰频风暴』：+1 琥珀并禁敌法术！',
      bannerText: '打出『扰频风暴』，再赚 +1 琥珀（达 2/5）并封住敌方下回合的行动牌！',
      whyText:
        '再打一张蓝色行动牌『扰频风暴』！左上角继续白送 +1 琥珀（琥珀涨到 2/5），而且让对手下回合【无法打出任何行动牌】！搭配刚才的『朦胧雾化』，下回合对手既不能打架也不能放法术，彻底拿我们没办法！',
      howText: '把『扰频风暴』拖到牌桌上打出！',
      ctaLabel: '去打出扰频风暴 ▸',
    },
    {
      id: 'tut-1-2-10',
      turn: 3,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '139',
      cardPreviewNumber: '139',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '打光当前势力手牌：把『书顿博士』也派上场！',
      bannerText: '出牌全免费，把手里最后一张逻机生物『书顿博士』拖到侧翼腾空手牌位！',
      whyText:
        '既然本回合激活了【逻机】，就尽量把手里的逻机牌全部用光——因为回合结束会自动把你的手牌补满！把我也派上战场侧翼，既增强战力，又能腾出格子抽新牌！',
      howText: '把『书顿博士』拖到战线侧翼！',
      ctaLabel: '去召唤书顿博士 ▸',
      pendingGuides: [
        {
          pendingKind: 'flank',
          title: '把『书顿博士』放入战线侧翼',
          whyText: '选左翼或右翼让『书顿博士』加入双势力战线！',
          howText: '点击【← 放入左翼】或【放入右翼 →】！',
          ctaLabel: '去选择侧翼 ▸',
        },
      ],
    },
    {
      id: 'tut-1-2-11',
      turn: 3,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'normal',
      bannerTitle: '结束逻机回合：下回合切回狂兽收官！',
      bannerText: '现在有 2/5 琥珀，场上有 3 名狂兽伙伴，点『结束回合』准备下回合一波冲线！',
      whyText:
        '算一笔简单账：我们已有 2 颗琥珀，场上站着 3 名【狂兽】伙伴（远古巨熊、猛力虎、花粉仙子）。下回合切回【狂兽】让 3 位伙伴集体【收获】+3 琥珀，就刚好 2 + 3 = 5 颗琥珀锁定第 2 枚王冠！',
      howText: '点击右下角【结束回合】！',
      ctaLabel: '去结束回合 ▸',
    },
    {
      id: 'tut-1-2-12',
      turn: 5,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'untamed',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '决胜切换：激活【狂兽】全军收获！',
      bannerText: '场上 3 名狂兽伙伴全部重整就绪——选择【狂兽】收割最后 3 颗琥珀！',
      whyText:
        '看！不仅手牌多的时候要切势力，【场上某个势力站着很多重整生物】时，激活该势力来集体【收获】冲琥珀往往比出新手牌还赚！现在切回【狂兽】，让巨熊、猛力虎、花粉仙子三人轮流收获！',
      howText: '点击绿色【狂兽】徽章！',
      ctaLabel: '去激活狂兽冲冠 ▸',
    },
    {
      id: 'tut-1-2-13',
      turn: 5,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '345',
      highlightAction: 'reap',
      cursorMode: 'click-creature-reap',
      focusHudPart: 'player-amber',
      completeOn: 'reap',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '收割冲线（1/3）：让『远古巨熊』收获！',
      bannerText: '点击『远古巨熊』→【收获】，琥珀涨至 3/5！',
      whyText: '即使敌方场上还有怪，只要我们先凑满 5 颗琥珀铸出第 2 冠就能直接赢下整局！别恋战，立刻用『远古巨熊』收获拿第 3 颗琥珀！',
      howText: '点击战场上的『远古巨熊』，再点【收获】！',
      ctaLabel: '去让巨熊收获 ▸',
    },
    {
      id: 'tut-1-2-14',
      turn: 5,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '360',
      highlightAction: 'reap',
      cursorMode: 'click-creature-reap',
      focusHudPart: 'player-amber',
      completeOn: 'reap',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '收割冲线（2/3）：让『猛力虎』收获！',
      bannerText: '点击『猛力虎』→【收获】，琥珀涨至 4/5！',
      whyText: '干得好，现在 3/5 琥珀！再点醒着的『猛力虎』执行【收获】，拿下第 4 颗琥珀！',
      howText: '点击战场上的『猛力虎』，再点【收获】！',
      ctaLabel: '去让猛力虎收获 ▸',
    },
    {
      id: 'tut-1-2-15',
      turn: 5,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '351',
      highlightAction: 'reap',
      cursorMode: 'click-creature-reap',
      focusHudPart: 'player-amber',
      completeOn: 'reap',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '收割冲线（3/3）：让『花粉仙子』收获报将！',
      bannerText: '点击『花粉仙子』→【收获】，凑齐 5/5 琥珀锁定第 2 冠！',
      whyText: '最后 1 颗琥珀！哪怕只有 1 点力量的『花粉仙子』，执行【收获】同样稳稳产 +1 琥珀——小身材照样能帮你敲定胜局！',
      howText: '点击战场上的『花粉仙子』，再点【收获】！',
      ctaLabel: '去收获最后一颗琥珀 ▸',
    },
    {
      id: 'tut-1-2-16',
      turn: 5,
      phase: 'main',
      strictLock: true,
      cursorMode: 'click-end-turn',
      highlightAction: 'end-turn',
      focusHudPart: 'end-turn',
      completeOn: 'end-turn',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '5/5 报将达成！结束回合铸造第 2 冠大获全胜！',
      bannerText: '点击【结束回合】，下回合初自动熔铸第 2 枚王冠碎片（右翼）拿下 3★ 通关！',
      whyText:
        '你已经完全掌握了双势力切换、行动牌、入场战吼与集体收获！点下【结束回合】，见证第 2 枚【王冠碎片（右翼）】熔铸完成，赢取永久可用的「狂兽 · 巨熊复苏舱」！',
      howText: '点击右下角【结束回合】迎接凯旋！',
      ctaLabel: '去结束回合夺冠 ▸',
    },
  ],

  /* ============================================================================
   * STAGE 1-3 · ARTIFACT CARD + ACTIVE `行动：` ABILITY + DISCARD CYCLING
   * ============================================================================ */
  'tut-1-3': [
    {
      id: 'tut-1-3-1',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '129',
      cardPreviewNumber: '129',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-board',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '认识第 3 类卡牌：常驻桌面的【神器牌】！',
      bannerText: '打出神器牌『喋语图书馆』，它会永久留在神器区每回合帮你抽牌！',
      whyText:
        '之前学了【生物牌】和一次性法术【行动牌】，现在认识第 3 类卡牌——【神器牌】！神器牌打出后会【一直留在你桌面下方的神器区】，不会被战斗攻击，每回合都能反复使用（刚放上去同样会横置冷却一回合）！',
      howText: '把底部手牌『喋语图书馆』拖到牌桌上打出！',
      ctaLabel: '明白了，部署神器 ▸',
    },
    {
      id: 'tut-1-3-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightAction: 'end-turn',
      cursorMode: 'click-end-turn',
      focusHudPart: 'player-forge-cost',
      completeOn: 'end-turn',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'normal',
      bannerTitle: '结束回合等神器就绪 + 正式进入【6 琥珀】标准费！',
      bannerText: '点击『结束回合』让『喋语图书馆』重整；从本关起锻造王冠恢复标准 6 琥珀！',
      whyText:
        '本回合激活的是【逻机】，手里已经没有其他逻机牌啦。点击【结束回合】让『喋语图书馆』完成冷却醒来！同时留意左下角【当前锻造费用】：从本关起正式采用标准规则——每枚王冠碎片需要 6 颗琥珀！',
      howText: '点击右下角【结束回合】！',
      ctaLabel: '去结束回合 ▸',
    },
    {
      id: 'tut-1-3-3',
      turn: 3,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'logos',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '激活【逻机】使用刚醒来的神器！',
      bannerText: '使用场上的神器同样要激活它对应的势力——点击【逻机】徽章！',
      whyText: '和生物一样，场上神器（除非写着「万能：」）也必须在激活它所属势力的回合才能点击发动！点击【逻机】徽章，来试试『喋语图书馆』的威力！',
      howText: '点击蓝色【逻机】徽章！',
      ctaLabel: '去激活逻机 ▸',
    },
    {
      id: 'tut-1-3-4',
      turn: 3,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '129',
      cardPreviewNumber: '129',
      highlightAction: 'action',
      cursorMode: 'click-artifact-action',
      completeOn: 'use-artifact',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '点击神器发动『行动：』主动异能！',
      bannerText: '点击神器区的『喋语图书馆』再点【行动】，横置它免费多抽 1 张牌！',
      whyText:
        '看『喋语图书馆』牌面写着【行动：抽取 1 张卡牌】。以后无论是神器还是生物，凡是牌面写着「行动：」的主动异能，只要在重整状态点击它并按下方【行动】按钮，就能横置发动超强效果（也顺手点亮本关 ★2 神器目标）！',
      howText: '点击下方神器区的『喋语图书馆』，再点击弹出的【行动】按钮！',
      ctaLabel: '去发动神器行动 ▸',
    },
    {
      id: 'tut-1-3-5',
      turn: 3,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['109'],
      highlightCardNumber: '109',
      cardPreviewNumber: '109',
      highlightAction: 'discard',
      cursorMode: 'click-card-discard',
      completeOn: 'discard',
      speakerName: '克劳狄乌斯',
      speakerBust: 'bust-claudius',
      emotion: 'exclaim',
      bannerTitle: '高阶基本功：主动【弃置】卡手牌免费换新牌！',
      bannerText: '选中暂时不利的『泡腾原则』点击【弃置】腾出格子，之后自由迎战赢下石碑之战！',
      whyText:
        '记住一条高手秘诀：因为回合末系统会免费把你手牌补满，手里如果卡着当下不想打的同势力牌（比如刚送来的『泡腾原则』，打出反而扣你自己的琥珀还加枷锁），千万别留着占格子——直接选中它点【弃置】扔进弃牌堆，回合末就能多摸 1 张好牌！（也顺手完成本关 ★3 弃牌目标！）',
      howText: '点击手牌中的『泡腾原则』，再点击上方弹出的【弃置】按钮！完成这步后整局完全放开由你自由发挥！',
      ctaLabel: '明白了，去弃置卡手牌 ▸',
    },
  ],

  /* ============================================================================
   * STAGE 1-4 · VAULT CRACKER (TURN-START 6-CHOOSE-3 ANCIENT POTTERY JARS)
   * ============================================================================ */
  'tut-1-4': [
    {
      id: 'tut-1-4-1',
      turn: 1,
      phase: 'main',
      strictLock: false,
      completeOn: 'manual',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'laugh',
      bannerTitle: '破框趣味关：翡翠藏库 · 每回合 6 罐选 3 敲宝！',
      bannerText: '本关取消常规抽牌！每回合初在古石台摆出 6 个古代陶罐，任选 3 个敲碎赢取秘宝卡牌与琥珀！',
      whyText:
        '欢迎体验第一场脱离常规框架的趣味玩法！① 本关【取消传统牌库抽牌】，改为每到你回合开始时，在屏幕中央古石台摆出【6 个古代陶罐】，你可以亲手【任选 3 个敲碎】！② 6 个陶罐里藏着 4 个秘宝罐（其中闪耀金光的是【黄金古坛】，必爆 +2 琥珀与强力卡牌！）和 2 个藏有敌方伏兵的暗罐（就算敲出伏兵也能捡到 +1 战利品琥珀）。③ 本关敲出的卡牌【无视势力限制】可全部自由打出和使用，6 回合内率先铸满 2 枚王冠（每枚 5 琥珀）即大获全胜！',
      howText: '点击下方按钮开启翡翠藏库石台，直接点击你心仪的 3 个古代陶罐砸碎它们吧！',
      ctaLabel: '明白了，去敲开 3 个陶罐 ▸',
    },
  ],

  /* ============================================================================
   * STAGE 1-5 · MULLIGAN + FIRST TURN RULE + UPGRADE ON READY BEAR + CAPTURE
   * ============================================================================ */
  'tut-1-5': [
    {
      id: 'tut-1-5-1',
      turn: 1,
      phase: 'choose-house',
      strictLock: true,
      requiredHouse: 'untamed',
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '首场完整【3 冠 6 费】标准赛 + 首回合规则',
      bannerText: '正式赛先手第 1 回合限打出或弃置 1 张牌——先激活【狂兽】给先遣巨熊穿戴升级牌！',
      whyText:
        '欢迎来到第一场完整的正式标准对战：① 率先熔铸全部【3 枚王冠碎片】（每枚 6 琥珀）获胜；② 正式赛新增【首回合规则】：先手玩家在第 1 回合【最多只能从手牌打出或弃置 1 张牌】（防止先手开局碾压），但场上已有的重整生物依然可以自由行动！你看你的老伙伴『远古巨熊』已经先遣站上战场，先激活【狂兽】准备给它穿戴第 4 类卡牌——【升级牌】！',
      howText: '点击绿色【狂兽】徽章，进入第 1 回合！',
      ctaLabel: '明白了，激活狂兽 ▸',
    },
    {
      id: 'tut-1-5-2',
      turn: 1,
      phase: 'main',
      strictLock: true,
      grantCardsToHand: ['370'],
      highlightCardNumber: '370',
      targetCardNumber: '345',
      cardPreviewNumber: '370',
      highlightAction: 'play',
      cursorMode: 'drag-card-to-friendly',
      completeOn: 'play-card',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'laugh',
      bannerTitle: '认识第 4 类卡牌：【升级牌】永久装备强化！',
      bannerText: '把升级牌『野狼之道』(#370) 穿戴到场上的『远古巨熊』身上（正好用掉首回合 1 张出牌名额）！',
      whyText:
        '全游戏最后一类卡牌——【升级牌】登场！记住它与前三类牌的区别：【升级牌必须附着在场上已有的生物身上】，像永久装备一样持续强化该生物（只有当生物退场时，身上的升级牌才会跟着进入弃牌堆）。把手里的『野狼之道』穿给场上的『远古巨熊』：① 左上角白送 +1 琥珀；② 巨熊永久获得【游击】（主动攻击不吃反击伤害）；③ 正好体验正式赛【首回合限出 1 张牌】的规则（穿完后其余手牌变灰属正常现象）！',
      howText: '把底部手牌『野狼之道』拖到战场上的『远古巨熊』身上（或点它打出后再点远古巨熊）！',
      ctaLabel: '明白了，给巨熊穿戴升级牌 ▸',
      pendingGuides: [
        {
          pendingKind: 'creature-target',
          title: '选择升级牌附着目标：给『远古巨熊』穿上『野狼之道』！',
          whyText:
            '你已经打出了升级牌『野狼之道』并白拿了 +1 琥珀！现在需要指定把这件永久装备穿给场上哪一名生物——穿给 5 力 + 【突袭 2】的『远古巨熊』，它就能化身「先手拍 2 伤 + 进攻免反击」的无敌战神！',
          howText: '点击我方战线上亮框的『远古巨熊』完成穿戴！',
          ctaLabel: '去点击远古巨熊 ▸',
        },
      ],
    },
    {
      id: 'tut-1-5-3',
      turn: 1,
      phase: 'main',
      strictLock: true,
      highlightCardNumber: '345',
      targetCardNumber: '363',
      cardPreviewNumber: '345',
      highlightAction: 'fight',
      cursorMode: 'drag-creature-fight',
      completeOn: 'fight',
      speakerName: '荒野森巫',
      speakerBust: 'bust-witch',
      emotion: 'exclaim',
      bannerTitle: '首回合也能用场上生物！游击【战斗】夺回【抢占】琥珀！',
      bannerText: '用穿上『野狼之道』的『远古巨熊』无伤撞碎携带琥珀的敌方『尼弗猿猴』！',
      whyText:
        '两个超实用规则一次看懂：① 【首回合限出 1 牌】只限制打手牌，【场上重整的生物依然可以战斗或收获】！② 看敌方『尼弗猿猴』身上压着 1 颗金色琥珀——这叫【抢占（Capture）】，只是暂时替敌方扣押，只要击败它，那颗琥珀就会立刻退回你的池中！（顺带留意旁边带【遁行】的『露珠妖精』，每回合第 1 次挨打免伤，实战要记得先破盾再补刀！）',
      howText: '拖动已穿戴【游击】装备的『远古巨熊』撞向身上压着琥珀的敌方『尼弗猿猴』！打完这步即完全放开自由三冠决战！',
      ctaLabel: '明白了，游击出击夺珀 ▸',
      pendingGuides: [
        {
          pendingKind: 'fight-target',
          title: '击溃携珀敌军『尼弗猿猴』夺回琥珀！',
          whyText: '『远古巨熊』穿着『野狼之道』自带【游击】+【突袭 2】，点击敌方『尼弗猿猴』无伤秒杀并立刻收回它身上的 1 颗琥珀！',
          howText: '点击敌方战线上带着琥珀图标的『尼弗猿猴』！',
          ctaLabel: '去点击尼弗猿猴 ▸',
        },
      ],
    },
  ],

  /* ==================== Chapter 2–7 First-Time Mechanic Micro-Tips (Non-Locking) ==================== */
  'tut-2-1': [
    {
      id: 'tut-2-1-1',
      phase: 'choose-house',
      strictLock: false,
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '峭壁之王',
      speakerBust: 'bust-chief',
      emotion: 'laugh',
      bannerTitle: '新阶段 · 完整三势力（36 张）统御者套牌',
      bannerText: '从本章起指挥标准的 3 大势力 × 12 张 = 36 张套牌！',
      whyText:
        '蛮族勇士已汇入你的阵列！标准的《王冠锻炉》卡组正是由【3 个不同势力 × 各 12 张 = 36 张牌】组成。每回合开始前先扫一眼手牌与战场，挑出本回合能打最多牌、或能收获最多琥珀的那个势力激活！',
      howText: '点击你本回合最想发力的势力徽章，以拳交心赢下蛮族首战！',
      ctaLabel: '明白，开始三势决斗 ▸',
    },
  ],

  'tut-3-1': [
    {
      id: 'tut-3-1-1',
      phase: 'choose-house',
      strictLock: false,
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'exclaim',
      bannerTitle: '新机制贴士 · 区分暗影【窃取】与【抢占】！',
      bannerText: '被【窃取】的琥珀会直接进对手口袋，打死小偷也不会退还！',
      whyText:
        '雾港暗影最擅长【窃取（Steal）】！它和【抢占】完全不同：被窃取的琥珀会直接从你池中划进对手的琥珀池，打死对方生物也不会还回来！当你凑到 6 琥珀报将时，如果对手是暗影，最好多留 1~2 颗余量防偷！',
      howText: '选择一个势力开局，盯紧你池中的琥珀！',
      ctaLabel: '明白了，去迎战 ▸',
    },
  ],

  'tut-4-1': [
    {
      id: 'tut-4-1-1',
      phase: 'choose-house',
      strictLock: false,
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'idea',
      bannerTitle: '新机制贴士 · 善用【归档区】秘密保险箱',
      bannerText: '归档的牌不占手牌上限，后续选完势力时可一键全部取回打大爆发！',
      whyText:
        '逻机最核心的战术叫【归档（Archive）】！把暂时用不上的王牌或同势力组件存进【归档区】，不仅不占回合末补牌上限（能白多摸牌），而且之后任意回合选完势力时，都可以一键把归档区里的牌【全部拿回手牌】打出超级连招！',
      howText: '选择一个势力，感受逻机的高速过牌与归档爆发！',
      ctaLabel: '明白了，去演算 ▸',
    },
  ],

  'tut-6-1': [
    {
      id: 'tut-6-1-1',
      phase: 'choose-house',
      strictLock: false,
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '书顿博士',
      speakerBust: 'bust-bookton',
      emotion: 'shock',
      bannerTitle: '新机制贴士 · 冥府【枷锁】减抽牌规则',
      bannerText: '背负枷锁时回合末少补手牌，且每次因枷锁少抽就会自动卸掉 1 层！',
      whyText:
        '冥府强卡常附带【枷锁（Chains）】代价：1~6 层枷锁会让你回合末补牌上限 -1（7~12 层 -2）。好消息是：每当你回合结束因为枷锁少抽了牌，身上就会自动崩断卸除 1 层枷锁，所以适当背几层枷锁换大清场往往非常划算！',
      howText: '选择一个势力，在冥府深渊中稳住手牌节奏！',
      ctaLabel: '明白了，去破局 ▸',
    },
  ],

  'tut-7-1': [
    {
      id: 'tut-7-1-1',
      phase: 'choose-house',
      strictLock: false,
      highlightAction: 'choose-house',
      cursorMode: 'click-house-orb',
      completeOn: 'choose-house',
      speakerName: '指挥官雷米尔',
      speakerBust: 'bust-remiel',
      emotion: 'exclaim',
      bannerTitle: '新机制贴士 · 圣堂【护甲】与【嘲讽】盾墙',
      bannerText: '蓝盾【护甲】每回合自动回满抵伤；必须先打倒【嘲讽】护卫才能攻击其邻居！',
      whyText:
        '圣堂骑士的两大看家本领：① 右侧蓝盾数字是【护甲】，每回合自动回满，替生命值先吃伤害——打高甲敌人切忌分散刮痧，集中火力一回合灌死！② 带【嘲讽】的骑士会护住左右相邻同伴，必须先攻打嘲讽单位才能攻击它两边的邻居！',
      howText: '选择一个势力，正面拆解天穹光桥的圣盾方阵！',
      ctaLabel: '明白了，去破阵 ▸',
    },
  ],
};

function ensureTutorialState(state: BattleState): Record<string, unknown> {
  if (!state.customState) {
    state.customState = {};
  }
  if (typeof state.customState.tutorialStepIndex !== 'number') {
    state.customState.tutorialStepIndex = 0;
  }
  return state.customState;
}

/** Return the ordered micro-step tutorial script for a given `tutorialId`. */
export function getTutorialSteps(tutorialId: string): readonly TutorialStep[] {
  return TUTORIAL_SCRIPTS[tutorialId] ?? [];
}

/** Return the currently active `TutorialStep` for `state`, or `null` if completed / dismissed / non-tutorial stage. */
export function getActiveTutorialStep(state: BattleState): TutorialStep | null {
  const tutorialId = state.matchConfig?.tutorialId;
  if (!tutorialId) return null;
  const bag = ensureTutorialState(state);
  if (bag.tutorialDismissed === true) return null;

  const steps = getTutorialSteps(tutorialId);
  const idx = bag.tutorialStepIndex as number;
  if (idx < 0 || idx >= steps.length) return null;
  return steps[idx] ?? null;
}

/**
 * Deal the active tutorial step's `grantCardsToHand` batch into the player's hand once,
 * tracking granted step IDs in `state.customState.grantedTutorialSteps` so cards never duplicate.
 */
export function applyTutorialStepGrants(state: BattleState): boolean {
  const step = getActiveTutorialStep(state);
  if (!step || !step.grantCardsToHand || step.grantCardsToHand.length === 0) return false;
  const bag = ensureTutorialState(state);
  if (!Array.isArray(bag.grantedTutorialSteps)) {
    bag.grantedTutorialSteps = [];
  }
  const granted = bag.grantedTutorialSteps as string[];
  if (granted.includes(step.id)) return false;

  granted.push(step.id);
  grantTutorialCardsToHand(state, step.grantCardsToHand);
  return true;
}

/**
 * Evaluate whether a player action is permitted under the active tutorial step's `strictLock`.
 * Unlocks everything when there is no active step or `step.strictLock` is falsy.
 */
export function isTutorialActionAllowed(
  state: BattleState,
  action: TutorialActionQuery,
): { allowed: boolean; reason?: string } {
  const step = getActiveTutorialStep(state);
  if (!step || !step.strictLock) {
    return { allowed: true };
  }

  // Concept/reading steps require clicking the center modal CTA first
  if (step.completeOn === 'manual') {
    if (action.kind === 'choose-house' && state.phase === 'choose-house') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `请先阅读中央教学指引并点击确认按钮（${step.bannerTitle}）！`,
    };
  }

  // House selection phase handling
  if (action.kind === 'choose-house') {
    if (step.highlightAction === 'choose-house' || step.requiredHouse) {
      if (action.house === step.requiredHouse) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请按教学指引选择指定势力（${step.bannerTitle}）！`,
      };
    }
    if (state.phase === 'choose-house') {
      return { allowed: true };
    }
    return {
      allowed: false,
      reason: `请先完成当前教学步骤：${step.bannerTitle}！`,
    };
  }

  switch (step.highlightAction) {
    case 'choose-house': {
      return {
        allowed: false,
        reason: `请先按指引选择势力（${step.bannerTitle}）！`,
      };
    }
    case 'play': {
      if (action.kind === 'play') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请先打出教学高亮的卡牌（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请选择教学指引的目标生物（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先完成当前教学出牌指引（${step.bannerTitle}）！`,
      };
    }
    case 'reap': {
      if (action.kind === 'reap') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请使用指定生物执行【收获】（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature' && state.pending !== null) {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请先按指引执行【收获】（${step.bannerTitle}）！`,
      };
    }
    case 'fight': {
      if (action.kind === 'fight') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请指挥指定生物发起【战斗】（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请选择教学指引的战斗目标（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先按指引发起【战斗】（${step.bannerTitle}）！`,
      };
    }
    case 'discard': {
      if (action.kind === 'discard') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请先弃置指定手牌（${step.bannerTitle}）！`,
        };
      }
      return {
        allowed: false,
        reason: `请先按指引执行【弃置】（${step.bannerTitle}）！`,
      };
    }
    case 'end-turn': {
      if (action.kind === 'end-turn') {
        return { allowed: true };
      }
      return {
        allowed: false,
        reason: `请先点击『结束回合』继续教学（${step.bannerTitle}）！`,
      };
    }
    case 'action': {
      if (action.kind === 'action') {
        if (!step.highlightCardNumber || action.cardNumber === step.highlightCardNumber) {
          return { allowed: true };
        }
        return {
          allowed: false,
          reason: `请发动指定卡牌的行动异能（${step.bannerTitle}）！`,
        };
      }
      if (action.kind === 'target-creature') {
        if (!step.targetCardNumber || action.cardNumber === step.targetCardNumber) {
          return { allowed: true };
        }
      }
      return {
        allowed: false,
        reason: `请先完成当前教学步骤：${step.bannerTitle}！`,
      };
    }
    default:
      return { allowed: true };
  }
}

function doesActionMatchStep(
  step: TutorialStep,
  eventKind: TutorialActionEvent,
  cardNumber?: string,
): boolean {
  switch (step.completeOn) {
    case 'play-card': {
      const isPlay = eventKind === 'play-card' || eventKind === 'play' || eventKind === 'any-play';
      if (!isPlay) return false;
      const expected = step.highlightCardNumber;
      if (expected && cardNumber !== expected) return false;
      return true;
    }
    case 'any-play': {
      const isPlay = eventKind === 'any-play' || eventKind === 'play-card' || eventKind === 'play';
      if (!isPlay) return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'reap': {
      if (eventKind !== 'reap') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'fight': {
      if (eventKind !== 'fight') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'discard': {
      if (eventKind !== 'discard') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'choose-house': {
      if (eventKind !== 'choose-house') return false;
      const expectedHouse = step.requiredHouse ?? step.targetCardNumber;
      if (expectedHouse && cardNumber && cardNumber !== expectedHouse) return false;
      return true;
    }
    case 'use-artifact': {
      if (eventKind !== 'use-artifact') return false;
      if (step.highlightCardNumber && cardNumber && cardNumber !== step.highlightCardNumber) return false;
      return true;
    }
    case 'end-turn':
    case 'forge':
    case 'manual':
      return eventKind === step.completeOn;
  }
}

/**
 * Evaluate a player action against the current tutorial step.
 * Advances `state.customState.tutorialStepIndex`, automatically delivers the next step's
 * `grantCardsToHand` batch (once per step ID), and returns `true` when the active step completes.
 */
export function advanceTutorialOnAction(
  state: BattleState,
  eventKind: TutorialActionEvent,
  cardNumber?: string,
): boolean {
  const step = getActiveTutorialStep(state);
  if (!step) return false;
  if (!doesActionMatchStep(step, eventKind, cardNumber)) return false;

  const bag = ensureTutorialState(state);
  const currentIdx = bag.tutorialStepIndex as number;
  bag.tutorialStepIndex = currentIdx + 1;
  applyTutorialStepGrants(state);
  return true;
}

/** Dismiss the active tutorial banner for the remainder of the match. */
export function dismissTutorialBanner(state: BattleState): void {
  const bag = ensureTutorialState(state);
  bag.tutorialDismissed = true;
}
