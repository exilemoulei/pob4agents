---
name: pob-poe2
description: PoE2 (流放之路2/降临) headless PoB2 (`pob2`): diagnose, what-if, craft, securable trade, tablet/relic, WeGame, Spirit/instill/rune. 精魂 护符 涂灌 符文 PoE2做装 PoE2市集 碑牌 石板 圣物 预兆 Waystone Charm Omen 开荒 练级.
---

# PoE2 Headless PoB2 Skill (`pob4agents2`, `pob2`)

> **首屏红线**
> 1. **默认 Markdown 优先**：`load`/`diagnose`/`skills`/`items`/`spirit` 直读 Markdown；展全红字用 `diagnose --all-red`，禁 `export --xml` 手解。
> 2. **禁 `/tmp` 拆 JSON**：禁 `--json`/`--fields` 重定向 `/tmp/*.json` 用 `python -c`/`node -e` 拆解（易路径错位/猜错字段）。
> 3. **体检限 5–8 步**：`load`→`diagnose`→`items`/`skills`/`spirit` 即答；命中 `RED-TEXT-GATE` 按已有 Markdown 停闸确认，禁续跑 `summary`/`audit`/`--help` 或遍历 `item inspect`（初诊至多 1–2 槽）。
> 4. **禁 `;`/`&&` 串烧**：每条 `pob2` 单跑；`load <url>`/`diagnose --node-power`/`trade recommend` 等慢命令务必单跑。
> 5. **禁整块回读截断文件**：落盘（`output.txt`）禁整块 `read_file`，改 Markdown、`--fields`/`--section` 或极小切片。
> 6. **禁复写长码 + 权限逃生**：`>4,096` 字符走 `--clipboard`/`@file`/`-`，禁回显原文/Cookie；`POE2-RUNTIME-DIR-PERMISSION`/`EACCES` 设 `POB2_RUNTIME_DIR=<工作区>/.pob2-runtime`。
> 7. **纯中文汇报**：中文提问最终回复须全中文——技能、辅助、暗金/装备、天赋大点、机制术语（如 Presence→存在范围、Shock Effect→感电效果）与红字词条一律用中文，禁原样粘贴英文词条或中英混杂；仅用户索要英文原名或国际服市集/PoB 检索时附英文；禁为单译名额外跑命令，缺译名或整句词条直接通顺意译。

## 1. 实证执行红线
1. **禁翻源码/裸 `--json`**：取字段用 `--json --fields`/`--section` 或查 `references/`，禁裸 `--json` 与读 `node_modules`/源码。
2. **两查无果标 `[PoB2未模拟]`**：`ground`/`item inspect`/`db` 查 2 次无建模即标 `[PoB2未模拟]` 仅列事实、禁盲探；缺文件试 1 次即停。
3. **CoW `restoreFallback`**：`what-if` 默认 `applied=false` 试算；非空 `restoreFallback` 必原样转述。
4. **信封与错误码**：成功 `{"ok":true,"game":"poe2"}`（`rc=0`）；失败 `{"ok":false,"game":"poe2","errorKind","code":"POE2-...","error"}`（`rc=1`）。
   - `rc=1`：`POE2-{REQUEST-ERROR,INVALID-ARGS,INVALID-FIELD,NO-BUILD,CLI-MIGRATION}`/`POE2-UNKNOWN-BASE`/`POE2-CROSS-GAME-BLOCK`/`POE2-NO-OP`；`rc=5` 引擎故障（`status`/`stop`/`bootstrap`）。
5. **红字闸门**：`redTextGate.required=true` 先停问，禁跑 `instill rank`/`rune rank`/`diagnose --node-power`/`fix-gaps`/换装/市集，禁自填 `--red-text-ack`/`--custom-mods`。

## 2. PoE2 `0.5.5+` / `1.0` 核心铁律
- **实测唯一真源**：DPS/EHP/抗性/精魂/做装概率/开荒阶段必出自 `pob2`，禁估算或套 PoE1。
- **反 PoE1 脑补**：`pob2 items` 仅含名；未用 `item inspect`/`pob2 ground` 读原文的暗金/新基底（如 `Mageblood`/`Headhunter`/`Runeforged`/`Runemastered`）只列名，禁按 PoE1 或字面脑补。
- **防御/转化/辅助**：护甲先于元素抗；格挡 50%；偏转；混沌对 ES 2x；流血/中毒穿 ES；两步终态转化；品质=1% MORE；常规辅助（如 Rapid Attacks II）仅同组同族限 1、跨组共用；全构筑限 1 仅血脉辅助（Lineage Support）与全局保留。
- **抗性**：满抗+溢抗冗余（`--overcap 20`/`--chaos-floor`/`--chaos-target`），禁三抗配平。
- **精魂与双武器组**：未保留精魂 `< 0` 不可进图（先核 WS1/WS2 光环与重复组），做切套审计（`allocMode 0|1|2`, `set1`/`set2`, `Charm 1..3`）。
- **做装**：`T1` 最强；高阶/完美地板（蜕变·增幅 `55/70`，富豪·崇高·混沌 `35/50`）；点金白→4 词稀有；单件 1 `Crafted`（破裂占槽，`Desecrated` 限 1）；无重铸/改造/同化预兆/合成器；`Sanctified` `0.78-1.22x`。
- **WeGame/Trade2**：WeGame 转述 `warnings`（断连/主技能/非萨满 Bonded/API 缺项）；`trade`/`tablet` 锁 `securable` 禁密语/`--status`；Cookie 用 `POB2_POESESSID`/`POB2_CN_POESESSID`。

## 3. 核心命令速查（`--target` 构筑槽，`--slot` 装备槽）
- 迁移：`uniques->item db`｜`rank-instill->instill rank`｜`what-if <equip|tree|skill|config|apply>`｜`craft --want`。
```powershell
pob2 load <src> [--target main|ref] | pob2 import <src> [--load] [--xml-out f] # --clipboard/@file/-/URL/WeGame
pob2 diagnose [--overcap 20] [--chaos-floor 0] [--node-power] [--all-red] [--section S] [--fields F]
pob2 summary [--section S] [--fields F] | pob2 audit [--overcap 20] [--chaos-floor 0]
pob2 compare [REF] [--ref-target ref] | pob2 diff <src> | pob2 ground "<kw>" [--limit 10]
pob2 items [--slot S] | pob2 skills | pob2 tree | pob2 config | pob2 notes | pob2 export [--xml]
pob2 what-if <equip|tree|skill|config|apply> ... [--apply] # CoW 默认回滚; undo/redo 撤销
pob2 item inspect [--slot S|--text T|--file f] [--base B] [--ilvl 82] | pob2 item db --slot S [--limit 15]
pob2 instill <rank|lookup|bridge> | pob2 rune <rank|inspect> --slot S
pob2 fix-gaps [--overcap 20] [--chaos-target 0] [--apply] | pob2 spirit [--budget 220] [--apply]
pob2 trade <link|recommend> --slot S [--league L] [--budget N] [--ehp-weight W]
pob2 tablet <plan|inspect|regex> [--realm intl|tw|cn] | pob2 regex waystone --avoid "<词>" | --list # 无需 --target
pob2 craft <inspect|odds|plan|plan-v2> --base "<Base>" --ilvl 82 --want "<mod>" | pob2 craft <next|next-v2> --file f --want "<mod>"
pob2 bootstrap [--proxy URL] [--mirror URL] | pob2 update [--check [--cli]] | pob2 status [--no-start] | pob2 lang [zh-CN|zh-TW|en] | pob2 stop
```

## 4. 按需参考（不预读）
- I/O、CoW `what-if`、`restoreFallback`、WeGame `warnings`、求解器与沙箱：`references/audit-and-whatif.md`
- `pob2 item`/`craft`、`0.2.1+` 词级地板、`0.5.5+` 合法性与 `stale-base`：`references/craft-and-items.md`
- `pob2 trade`（`--ehp-weight`、`securable`、`POB2_*`）与 `pob2 tablet`/圣物：`references/trade-and-tablets.md`
- 开荒：`references/lv.md`
