# CrownForge · 冠铸

**CrownForge（冠铸）** 是一款以《熔钥秘境 / KeyForge》（*执政官的召唤 Call of the Archons*）为核心规则蓝本打造的桌面策略卡牌游戏。

项目同时提供 **纯 Web 独立版（零引擎依赖、轻量秒开）** 与 **ForgeAX 3D 引擎完整版（WebGPU 3D 桌面渲染）** 两种运行与部署方式，共用同一套规则引擎、界面素材与双人实时联机服务器。

---

## 游戏介绍

### 核心玩法
- **阵营与牌库**：每副牌库由 **7 大阵营** 中的 3 个阵营组成，每个阵营 12 张，共计 **36 张卡牌**（无费出牌，每个回合只需宣告一个激活阵营，即可无限制打出、弃置并使用该阵营的卡牌与生物）。
  - 7 大阵营：**蛮族（Brobnar）**、**冥府（Dis）**、**逻机（Logos）**、**火星（Mars）**、**圣堂（Sanctum）**、**暗影（Shadows）**、**狂野（Untamed）**。
- **核心胜利目标**：通过收割（Reap）、打出带宝石图标的卡牌或窃取对手资源来收集 **琥珀（Æmber）**；每回合开始时若持有足够琥珀（默认 6 颗），将自动熔铸 **1 枚互锁王冠碎片**（顺序：**左翼 → 右翼 → 中央核心**）。**率先集齐并合一 3 枚王冠碎片者获胜！**
- **严谨规则实现**：完整覆盖 5 步回合流程、开局手牌调度（Mulligan）、首回合限 1 张规则、六次法则（Rule of Six）、嘲讽（Taunt）、隐匿（Elusive）、突袭（Skirmish）、猛攻（Assault）、危险（Hazardous）、剧毒（Poison）、击晕（Stun）、捕获（Capture）、窃取（Steal）、归档（Archive）、锁链（Chains 1–24）及护甲刷新机制。

### 核心功能
- **人机对战（PvE）**：内置自动思考节奏的 AI 对手，支持随机生成合规牌库或选择自己收藏/自组的牌库随时开战。
- **双人实时联机（2P Online PvP）**：内置零依赖权威房间服务器（SSE 实时推送），通过 **6 位房间码** 创建/加入对局；双方均以自己位于战场底部视角游玩，自动隐藏对手手牌与归档区（战争迷雾）。
- **我的卡组 & 自定义构筑**：支持牌库本地持久化保存、重命名、收藏置顶、三列极简牌表预览，以及内置严格构筑规则校验的自定义卡组编辑器（3 阵营 × 12 张、同名上限 2 张，绑定组合每种限 1 张、生物数校验及特定绑定组合校验）。
- **全 370 张卡牌图鉴（Codex）**：收录 *执政官的召唤* 全套 370 张简体中文高清卡牌原画（WebP 按需懒加载），支持按阵营、类型、稀有度与关键词检索。
- **复古熔炉 16:9 战场体验**：支持真实指针拖拽出牌（左翼/右翼幽灵占位与非法落点回弹）、拖拽生物碰撞攻击与锯齿状伤害爆发特效、琥珀晶石飞行动画、王冠碎片熔铸与三片归一终局演出、内置详细规则书与可悬停预览卡牌的战局动态日志。

---

## 两种部署方式对比

| 对比项 | 纯 Web 独立版（不带引擎） | ForgeAX 引擎完整版（带 3D 引擎） |
|:--|:--|:--|
| **适用场景** | 日常游玩、局域网/公网双人联机、手机/平板/普通浏览器 | 本地引擎开发、3D 桌面渲染体验、ForgeAX 资产编辑 |
| **依赖要求** | 仅需 **Node.js ≥ 22.6**（无需安装 `@forgeax/engine`） | Node.js ≥ 22.6 + `pnpm` + `@forgeax/engine` |
| **首次进入主菜单下载量** | **约 0.4 MB**（约 0.5 秒秒开） | **约 6 ~ 9 MB**（gzip 压缩后，约 1.3 秒） |
| **单局对战懒加载卡图** | 约 2.5 ~ 4.5 MB（按出场卡牌按需加载） | 约 2.5 ~ 4.5 MB（按出场卡牌按需加载） |
| **WebGPU / 浏览器要求** | **无要求**（Chrome / Safari / Edge / 移动端均可） | 需要支持 WebGPU 的桌面端浏览器 |
| **局域网联机协议** | 直接使用 **`http://<IP>:57590/`**（无证书警告） | 需使用 **`https://<IP>:57591/`**（WebGPU 要求安全上下文） |

---

## 方式一：纯 Web 独立版（不带引擎，推荐）

不依赖 `@forgeax/engine` 与 WebGPU，构建只需百毫秒，启动即可同时提供游戏前端与双人联机房间服务。

### 1. 环境准备
- 安装 **[Node.js 22.6+](https://nodejs.org/)**（用于原生运行 TypeScript 联机服务器与构建脚本）。
- 无需运行 `pnpm install`（若未安装本地依赖，构建脚本会自动通过 `npx esbuild` 完成打包）。

### 2. 构建并启动
```bash
# 1. 构建纯静态独立版到 standalone-dist/
node scripts/build-standalone.mjs

# 2. 启动一体化游戏 + 双人联机服务器（默认监听 HTTP 57590 / HTTPS 57591）
node scripts/pvp-server.mjs --standalone
```

> 若项目已安装 pnpm 依赖，也可以使用快捷脚本：
> ```bash
> pnpm run build:standalone
> pnpm run start:standalone
> ```

### 3. 本机游玩与局域网双人联机
启动后终端会打印本机与局域网地址，例如：
```text
CrownForge Gateway + PvP Server [Standalone (Engine-Free, HTTP direct)]
  Local HTTP: http://127.0.0.1:57590/
  LAN HTTP:   http://192.168.1.100:57590/
```

- **本机单人/测试**：打开 `http://127.0.0.1:57590/`。
- **局域网双人联机**：
  1. 将 `http://<你的局域网IP>:57590/` 发给同一 Wi-Fi / 局域网内的朋友（无需 HTTPS，浏览器无任何安全拦截）。
  2. 房主进入 **双人对战** → 选牌组 → 点击 **创建房间**，把生成的 **6 位房间码** 发给对方。
  3. 对方进入 **双人对战** → 选牌组 → 输入 6 位房间码 → 点击 **加入房间**，立即开始实时对局。

### 4. 异地 / 公网双人联机（可选）
如需与不在同一局域网的朋友联机，保持 `scripts/pvp-server.mjs --standalone` 运行，再另开一个终端使用 Cloudflare Quick Tunnel 暴露公网 HTTPS 地址：

```bash
brew install cloudflared          # macOS（其他平台见 Cloudflare 官网）
cloudflared tunnel --url http://127.0.0.1:57590
```

将终端生成的 `https://xxxx.trycloudflare.com` 直接发给对方即可（游戏页面与联机接口自动走同源地址，无需任何额外配置）。

---

## 方式二：ForgeAX 引擎完整版（带 3D 桌面引擎）

保留完整的 `@forgeax/engine` 3D 桌面渲染、资产管线与开发工具链。

### 1. 环境准备
- **Node.js ≥ 22.6**
- **pnpm 12.15+**（可通过 `corepack enable` 自动启用）
- 支持 **WebGPU** 的现代桌面浏览器（推荐 Chrome / Edge 最新版）

### 2. 安装依赖
```bash
pnpm install
```

### 3. 本地开发模式（带热更新）
需要分别启动游戏开发服务器与双人联机房间服务（仅玩人机模式可不启联机服务）：

```bash
# 终端 1：启动 ForgeAX 开发服务器（默认 http://127.0.0.1:57580/）
pnpm run dev

# 终端 2（可选，双人联机需要）：启动联机房间服务（默认端口 57590）
pnpm run start:pvp
```

打开终端输出的地址（通常为 `http://127.0.0.1:57580/`）即可游玩。

### 4. 构建生产发布包 & 局域网 HTTPS 联机
引擎版使用 WebGPU 与多线程 Worker（`SharedArrayBuffer`），局域网其他设备访问时浏览器要求 **HTTPS 安全上下文**。`scripts/pvp-server.mjs --engine` 会自动使用 `openssl` 生成本地自签名证书并托管生产静态包：

```bash
# 1. 构建 ForgeAX 静态生产包到 release/
pnpm run build:release

# 2. 启动引擎版局域网 HTTPS 网关 + 联机房间服务
pnpm run start:engine-lan
```

- **本机访问**：`http://127.0.0.1:57590/` 或 `https://<你的局域网IP>:57591/`。
- **局域网其他设备**：访问 **`https://<你的局域网IP>:57591/`**（首次打开因本地自签名证书需点击浏览器的「高级 → 继续前往」以启用 WebGPU），随后同样通过 **双人对战 → 6 位房间码** 即可联机。
- 如需单纯静态预览生产包（不含 PvP 服务器），也可运行：
  ```bash
  pnpm exec forgeax project preview --dist release
  ```

---

## 项目目录结构

```text
├── assets/
│   ├── game/                  # 纯 TypeScript 游戏核心（零引擎依赖）
│   │   ├── battle-engine.ts   # 完整 KeyForge 规则引擎与卡牌效果实现
│   │   ├── battle-types.ts    # 对局状态与特效队列类型定义
│   │   ├── ai-player.ts       # 人机对战 AI 决策器
│   │   ├── decks.ts           # 合规牌库生成器与构筑规则校验
│   │   ├── deck-storage.ts    # 本地卡组收藏与持久化管理
│   │   └── pvp-client.ts      # 前端双人联机客户端（HTTP + SSE）
│   ├── shared/
│   │   └── keyforge-cards.ts  # 执政官的召唤 370 张全卡牌中文数据库
│   ├── ui/                    # 游戏界面（主菜单、16:9 战场、图鉴、卡组、规则书）
│   │   ├── guide.ui.html      # UI 结构模板
│   │   ├── guide.ui.css       # 熔炉主题样式与动画
│   │   ├── images/            # 自绘 SVG 特效/边框/图标 + 370 张高清 WebP 卡图
│   │   └── *.ts               # 各界面交互控制器
│   ├── scene.pack.ts          # ForgeAX 3D 桌面背景场景（仅引擎版使用）
│   ├── geometry.pack.ts       # ForgeAX 3D 几何体资产（仅引擎版使用）
│   ├── materials.pack.ts      # ForgeAX 3D 材质资产（仅引擎版使用）
│   └── game.pack.ts           # ForgeAX 引擎入口插件
├── standalone/
│   └── entry.ts               # 纯 Web 独立版 Shadow DOM 轻量挂载入口
├── scripts/
│   ├── build-standalone.mjs   # 独立版构建脚本 -> standalone-dist/
│   └── pvp-server.mjs         # 一体化静态网关（HTTP/HTTPS）+ 权威双人联机房间服务
├── docs/
│   ├── crownforge-rules-kb.md # 完整游戏规则知识库
│   └── keyforge-cards-kb.json # 370 张卡牌结构化原始数据
├── forge.json                 # ForgeAX 工程配置
└── package.json               # 项目脚本与依赖清单
```

---

## 常用命令速查

| 命令 | 说明 |
|:--|:--|
| `node scripts/build-standalone.mjs` | 构建纯 Web 独立版（输出到 `standalone-dist/`） |
| `node scripts/pvp-server.mjs --standalone` | 启动独立版游戏 + 双人联机服务（HTTP `57590`） |
| `pnpm run dev` | 启动 ForgeAX 引擎本地开发服务（端口 `57580`） |
| `pnpm run build:release` | 构建 ForgeAX 引擎生产静态包（输出到 `release/`） |
| `pnpm run start:engine-lan` | 托管引擎生产包 + 双人联机服务（HTTPS `57591`） |
| `pnpm run doctor` | 运行 ForgeAX 工程与资产健康检查 |
| `pnpm run typecheck` | 执行全局 TypeScript 类型检查 |
