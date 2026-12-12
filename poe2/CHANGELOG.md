# Changelog (`pob4agents2` / `pob2`)

## v0.2.2

### 中文

- 引擎钉到 PoB2 `dev` 的 `76a451c4`，把 1.0 导出之后暴露的一串问题一并带进包：被 1.0 导出弄坏的触发器计算恢复正常（#2747）、技能石 / 搜索 / Charm Limit 的五处崩溃不再触发（#2745）、底材隐含技能导出纠正（#2744）、新盾类符文数据补齐（#2748）。
- 1.0 汉化跟进 poe2db.tw：`wegame_runes_gems` 与 `poe2db_reference` 的简繁缺口一次补完（宝石 `zh_cn` 301→0、`zh_tw` 299→7，符文 `zh_cn` 33→0、`zh_tw` 17→0，参考卡 `nameZh` 312→0），后续同步走新增的可复现管线（#298）。

### English

- Engine pinned to PoB2 `dev` `76a451c4`, pulling the post-1.0-export fixes into the bundle: trigger calculations broken by the 1.0 export work again (#2747), the five skill gem / search / Charm Limit crashes no longer fire (#2745), base item implicit skill export is corrected (#2744), and rune data for the new shield types is filled in (#2748).
- 1.0 localization follows poe2db.tw: `wegame_runes_gems` and `poe2db_reference` lose their CN/TW gaps in one pass (gems `zh_cn` 301 -> 0, `zh_tw` 299 -> 7; runes `zh_cn` 33 -> 0, `zh_tw` 17 -> 0; reference `nameZh` 312 -> 0), and future syncs run through the new reproducible pipeline (#298).

## v0.2.1
<!-- announce -->

### 中文

- 开服热修：默认 `--source github` 下，`pob2 bootstrap` / `pob2 update` 与守护进程的 update RPC 改走 Ed25519 签名的 Release 双包，不再现场依赖上游 `manifest.xml` 拼装；`--engine-ref` 与 `POB2_USE_RELEASE_BUNDLES=0` 保留为逃生口（#292）。
- 交易查询更少踩坑：`pob2 trade search --query` 保留调用方自定义 `sort`（`securable` 仍硬锁），`tw` / `cn` 的暗金与基底名跨服自动转译，`--query @file` 与 `trade price --file` 会剥掉 UTF-8 BOM（#293）。
- 1.0 导入与载入修复：Split Personality 不再把断开起点的树裁回原职业起点；`zh-rCN/stats.json` 两处错译加固防污染；WeGame `From Nothing` 泛化单行翻译、`Megalomaniac` 告警与解析、5 项 P1 漏译词缀、灵核与 2 颗 1.0 辅助宝石一并补齐（#296）。
- 引擎钉到 PoB2 `dev` 的 `63297b17`（含 #2741 恢复干净 `TreeData/0_5/tree.lua`、#2737 与 `mainSkill` 双层加载崩溃护盾），`pob2 diff` 的 `pointsBefore` / `pointsAfter` 键序确定，CI 增加真引擎 0-skip 门禁（#295）。
- 内容侧：菜谱 12 条机制卡按 1.0 源码复验抬戳（`staleByPatch` 12 → 0），PoE2DB 1.0 离线核心机制参考卡 1,211 条进 `pob2 ground` SSOT 并纠偏 `Mageblood` 的 1.0 规则（#291、#294）；README 与 PoE1 / PoE2 Skill 补上 `p4a` / `p4a2` / `pob4agents2` 别名与触发词。

### English

- Launch hotfix: under the default `--source github`, `pob2 bootstrap` / `pob2 update` and the daemon update RPC now consume the Ed25519-signed release bundle pair instead of assembling from the upstream `manifest.xml` on the spot; `--engine-ref` and `POB2_USE_RELEASE_BUNDLES=0` remain as escape hatches (#292).
- Fewer trade dead ends: `pob2 trade search --query` keeps a caller-supplied `sort` (`securable` stays hard-locked), `tw` / `cn` unique and base names are translated across realms, and `--query @file` plus `trade price --file` strip the UTF-8 BOM (#293).
- 1.0 import and load fixes: Split Personality no longer prunes a disconnected-start tree back to the original class start; two mistranslations in `zh-rCN/stats.json` are shielded against contamination; the WeGame `From Nothing` over-generic single-line translation, `Megalomaniac` warnings and parsing, five P1 missing mods, soul cores and two 1.0 support gems are filled in (#296).
- Engine pinned to PoB2 `dev` `63297b17` (including the clean `TreeData/0_5/tree.lua` restore from #2741 and the #2737 / `mainSkill` double-load crash shield), `pob2 diff` emits deterministic `pointsBefore` / `pointsAfter` key order, and CI gained a real-engine zero-skip gate (#295).
- Content side: all 12 cookbook mechanics cards are re-verified on 1.0 source (`staleByPatch` 12 -> 0), 1,211 PoE2DB 1.0 offline core-mechanics reference cards land in the `pob2 ground` SSOT with the `Mageblood` 1.0 rule corrected (#291, #294), and the README plus the PoE1 / PoE2 skills pick up the `p4a` / `p4a2` / `pob4agents2` aliases and trigger words.

## v0.2.0
<!-- announce -->

### 中文

- 引擎打包改成钉上游提交，不再等 PoB2 `master` 发版：`pob2-engine.zip` 现在直接取自 PoB2 `dev` 的 `dcfa74d1`（PoE2 1.0.0 完整游戏数据导出 #2725 及其后续修正），包内带自洽的 `PoE2/manifest.xml` 与 `PoE2/.pob2_upstream_pin.json`（`version=0.25.0+dev.dcfa74d121b8`）。引擎包由 6,601,182 B 变为 7,263,520 B（1,287 个文件），发版侧与客户端读同一份 pin，`poe2/apps/cli/engine-upstream.json` 是唯一真源。
- 版本戳正式解锁到 1.0：`TARGET_GAME_PATCH` 与默认树版本改为 `1.0.0` / `1_0`（analyzer 版本戳、core 天赋树选择、lua-bridge 树发现三处一致），运行期的 1.0 天赋树覆盖层随之自退场（`tree10OverlayRetired`），引擎里原生的 `TreeData/1_0/tree.lua` 直接生效，不再需要叠加。
- 1.0 游戏数据真正进包：`Data/Misc.lua` 已是 1.0 数值（点燃 5 秒、中毒 4 秒、流血 8 秒且玩家首次 5 秒、流血伤害每分钟 1800‰），机制计算与事实卡不再按 0.5.5 的旧值猜。
- 菜谱 12 条机制卡按 1.0 复验抬戳：`patch_verified` 统一为 `1.0.0`，证据取自 PoB2 `dev` `dcfa74d1` 的 `文件:行` 与 `pn-1.0.0` 补丁说明，而不是仅凭 `TreeData/1_0` 在场推断。`meta-energy-trigger-rate-unsimulated` 因 1.0 已由 `Modules/CalcTriggers.lua` 完整模拟转为 `upstream_fixed`（active 13 → 12、`staleByPatch` 12 → 0），其余 11 条结论在 1.0 口径下仍成立并按新数值改写正文（盾墙基础攻时 `1.25s → 1.0s`、横冲直撞怒气 `5 → 4/秒` 与约 `+6% more`、`Slim Mace 1.45 APS` vs `Morning Star 1.35 APS`、虚空魅影禁获蓝球与前 `500ms` 减伤）；绑定资产 `assets/data/mechanics_cookbook.json.gz` 与 `assets/manifest.json` 同步重建。
- 老用户升级不会被旧引擎拽回去：从 0.24.0 / 0.25.0 升到本版之后，`pob2 update` 面对上游 `master` 的 0.25.0 会三重拦截（天赋树时代、archive pin、semver），`--json` 输出里能看到 `engineDowngradeBlocked` 与跳过原因，中文包照常增量更新；等上游 `master` 发布高于 0.25.0 且带 `TreeData/1_0` 时自动解冻；`--force` 或显式 `--engine-ref` 可手动覆盖，`--from-dir` 会保留 `.pob2_upstream_pin.json`。
- 1.0 内容一并合入：WeGame 1.0 珠宝半径与词缀类型、Runic Ward、第三套武器组、Chakra 符文与 6 个护符（#285），Trade2 1.0 元数据、8 位永恒征服者与 1.0 stat ID 正则（#288），以及 1.0 Lua ABI 与 SSOT 刷新（#287）。
- 逃生口：发版与本地打包都可 `-f engine_ref=manifest` / `--engine-ref manifest` 回到旧的 `master` manifest 模式；汉化数据可用 `--zh-data-tag` / `zh_data_tag` 钉版（默认仍自动前进到已签名的 `data-<n>`，本版为 `data-29`）。

### English

- Engine packing is now pinned to an upstream commit instead of waiting for a PoB2 `master` release: `pob2-engine.zip` is taken directly from PoB2 `dev` at `dcfa74d1` (the PoE2 1.0.0 full game-data export #2725 plus its follow-up fixes) and carries a self-consistent `PoE2/manifest.xml` alongside `PoE2/.pob2_upstream_pin.json` (`version=0.25.0+dev.dcfa74d121b8`). The engine bundle grows from 6,601,182 B to 7,263,520 B (1,287 files); the release side and the client read the same pin, with `poe2/apps/cli/engine-upstream.json` as the single source of truth.
- The version stamp is unlocked to 1.0: `TARGET_GAME_PATCH` and the default tree version become `1.0.0` / `1_0` (consistent across the analyzer stamp, the core tree selection and lua-bridge tree discovery), so the runtime 1.0 tree overlay retires itself (`tree10OverlayRetired`) and the engine's native `TreeData/1_0/tree.lua` takes effect directly.
- The 1.0 game data is really in the bundle: `Data/Misc.lua` now carries the 1.0 values (ignite 5s, poison 4s, bleeding 8s with a 5s player first hit, 1800 per-mille bleeding damage per minute), so mechanics and fact cards stop guessing from the old 0.5.5 numbers.
- All 12 cookbook mechanics entries are re-verified on 1.0 and stamped `patch_verified: "1.0.0"`, each backed by `file:line` evidence from PoB2 `dev` `dcfa74d1` and the `pn-1.0.0` patch notes instead of inferring the patch from `TreeData/1_0` being present. `meta-energy-trigger-rate-unsimulated` becomes `upstream_fixed` because `Modules/CalcTriggers.lua` now simulates Meta Energy end to end (active 13 -> 12, `staleByPatch` 12 -> 0), while the other 11 conclusions still hold and are rewritten to 1.0 numbers (Shield Wall base attack time `1.25s -> 1.0s`, Rampage rage `5 -> 4/s` with roughly `+6% more` damage, `Slim Mace 1.45 APS` vs `Morning Star 1.35 APS`, and Hollow Form's no-Power-Charge and first-`500ms` damage rules); the bound `assets/data/mechanics_cookbook.json.gz` and `assets/manifest.json` are rebuilt to match.
- Existing installs cannot be dragged back to the old engine: after upgrading from 0.24.0 / 0.25.0, `pob2 update` blocks upstream `master` 0.25.0 through three guards (tree era, archive pin, semver) and reports `engineDowngradeBlocked` plus the skip reason in `--json`, while the Chinese pack keeps updating incrementally. It unfreezes automatically once upstream `master` publishes above 0.25.0 with `TreeData/1_0`; `--force` or an explicit `--engine-ref` overrides it by hand, and `--from-dir` preserves `.pob2_upstream_pin.json`.
- 1.0 content lands with it: WeGame 1.0 jewel radii and mod types, Runic Ward, the third weapon set, Chakra runes and 6 charms (#285), Trade2 1.0 metadata with 8 Timeless conquerors and 1.0 stat-ID regexes (#288), plus the 1.0 Lua ABI and SSOT refresh (#287).
- Escape hatches: releases and local packing can both go back to the legacy `master` manifest mode with `-f engine_ref=manifest` / `--engine-ref manifest`, and the Chinese data can be pinned with `--zh-data-tag` / `zh_data_tag` (the default still walks forward to signed `data-<n>` releases, `data-29` for this build).

## v0.1.19
<!-- announce -->

### 中文

- 汉化数据跟上上游 1.0：`pob2-zh-pack.zip` 与客户端自更新现在会顺序前进到已签名的 `data-<n>`（`data-28` → `data-29`），不再被 `v1.8.16` 清单里钉死的 `dataTag: data-28` 卡住。`data-29` 是 PobTools-zh 第一份真正面向 PoE2 `1.0.0.1` 的汉化数据，补进 267 条打造、渎灵与情绪词缀的繁體中文，并校正 Time-Lost 半径珠宝的措辞。
- 前向探测最多前进 16 步，每一份 `data-<k>` 清单都要通过 ECDSA P-256 验签、`tag`/`line` 身份核对与文件名加 SHA-256 校验才会被采用；任何一份不过关就停下并保留已核验的上一份（失败即封闭），`404` 或 `minApp` 高于当前版本才算正常停步，临时网络与 HTTP 抖动不会冲掉已核验基线。
- 发版侧同源：`pob2-engine.zip` / `pob2-zh-pack.zip` 打包脚本用同一套顺序前进与失败即封闭规则解析上游，`--self-test` 补上真实回环 HTTP 用例，覆盖前进步进、`minApp` 门控、坏签名、重放与身份不符、503 响应。

### English

- The Chinese pack follows upstream 1.0 data: `pob2-zh-pack.zip` and the client self-updater now walk forward to signed `data-<n>` releases (`data-28` → `data-29`) instead of stopping at the `dataTag: data-28` pinned inside the `v1.8.16` manifest. `data-29` is the first PobTools-zh dataset aimed at PoE2 `1.0.0.1`, adding 267 Traditional Chinese crafting, desecrated and emotion mod labels and correcting the Time-Lost radius jewel wording.
- Forward probing is capped at 16 steps, and every `data-<k>` manifest must pass ECDSA P-256 signature verification, a `tag`/`line` identity check and filename plus SHA-256 validation before it is used; anything that fails stops the walk and keeps the last verified baseline (fail-closed), while a `404` or a `minApp` above the current version ends it cleanly and transient transport or HTTP errors never discard a verified baseline.
- The release side matches: the `pob2-engine.zip` / `pob2-zh-pack.zip` packers resolve upstream with the same forward walk and fail-closed rules, and `--self-test` gained real loopback HTTP cases covering the advance, the `minApp` gate, bad signatures, replay and identity mismatches, and 503 responses.

## v0.1.18
<!-- announce -->

### 中文

- 引擎升级到 PoB2 master `0.25.0`：`pob2-engine.zip` 现在直接带原生 `TreeData/1_0`（1.0 天赋树 `tree.lua` 2,800,245 B），不再需要运行期覆盖层，引擎包由 6,181,566 B 增大到 6,601,182 B。
- 同一份构建在 PoB2 `0.23.1` / `0.24.0` / `0.25.0` 上都能跑（双 ABI 兼容）：Time-Lost 重叠盾与其他 Lua 桥不再假定 `calcs.buildModListForNode` 只有 4 个参数（`0.25.0` 新增了第 3 个 reuse 参数，桥按引擎实际签名调用）；武器套探针改读 `activeItemSet.weaponSet`（1|2|3，包含 1.0 的第三套），旧引擎自动回落到 `useSecondWeaponSet`；`pob2 ground --verify` 不再仅凭 `TreeData/1_0` 在场就判定为 1.0 全量解包（上游 `Data/Misc.lua` 仍是 0.5.5，混合解包会被如实标注）。
- 1.0 内容一并进仓：官方 PoE2DB build-share 导出（#276）、2026-12-11 NZT 官方补丁说明勘误（#277）、带可追溯事实的 1.0 补丁说明存档（#278）、技能文案清洗与风险措辞修正（#279）、`pob2 tree plan` 验收缺陷修复与 LaunchServer 引擎闸门（#280、21770a15）、PoB2 0.25.0 双 ABI 适配（#281）。
- 明确不在本版：`version_stamp` 仍是 0.5.5 / 树 `0_5`；1.0 版本标记要等 12/12 完整 1.0 客户端解包后才解锁；中文包继续锁定冻结的 PobTools-zh `v1.8.16` / data-28。

### English

- The engine is upgraded to PoB2 master `0.25.0`: `pob2-engine.zip` now ships native `TreeData/1_0` (the 1.0 passive tree `tree.lua`, 2,800,245 B) instead of relying on a runtime overlay, which grows the engine bundle from 6,181,566 B to 6,601,182 B.
- One build now runs on PoB2 `0.23.1` / `0.24.0` / `0.25.0` (dual ABI compatibility): the Time-Lost overlap shield and the other Lua bridges no longer assume the old four-argument `calcs.buildModListForNode` (`0.25.0` adds a third reuse parameter, and the bridges call whatever signature the engine actually carries); weapon-set probes read `activeItemSet.weaponSet` (1|2|3, covering the 1.0 third set) with `useSecondWeaponSet` kept as the legacy fallback; and `pob2 ground --verify` no longer treats the mere presence of `TreeData/1_0` as a fully unpacked 1.0 game (upstream `Data/Misc.lua` is still 0.5.5, and hybrid unpacks are reported as such).
- The 1.0 content carried in: the official PoE2DB build-share export (#276), the 2026-12-11 NZT official patch-notes corrections (#277), the 1.0 patch-notes archive with traceable facts (#278), the skill copy sweep and risk wording fixes (#279), the `pob2 tree plan` acceptance fixes plus the LaunchServer engine gate (#280, 21770a15), and the PoB2 0.25.0 dual ABI adaptation (#281).
- Explicitly not in this release: `version_stamp` stays at 0.5.5 / tree `0_5`; the 1.0 version-stamp unlock still waits for the full 1.0 client unpack on 12/12; and the Chinese pack stays pinned to the frozen PobTools-zh `v1.8.16` / data-28.

## v0.1.17
<!-- announce -->

### 中文

- 新增一站式 `pob2 tree plan`：一次给出四段结论——安全修剪与废点清理（空珠宝孔 → 枯枝 → 低 ROI 绕路，受保护的生命/防御/属性分支单独标注）、按引擎真实 `node_power` 排序的全局核心天赋（`balanced` 合并 `CombinedDPS` 与 `TotalEHP`，其余指标按具体 stat 百分比打分，并按距离近 ≤4 / 中 5–9 / 远 ≥10 分档，远处建议改用 `pob2 instill` 或跳跃珠宝而不是硬走）、近期最高 ROI 星团（最小有效大点包批量实算，标注 `[1.0 +1pt Socket]` 与 `[1.0 +1pt Bridge Socket]`）、珠宝孔 ROI 红绿灯（基于 PoB2 `Data/ModJewel.lua` 稀有珠宝模板的 `[Proxy Benchmark]`，六大专精零未解析行，混合池如实标注，并对高跑路成本发出 `[High Travel Cost Warning]`）。默认 `diagnose` 与 `tree inspect` 只在确有废点时追加 1–2 行树健康提示，不额外发起 RPC。
- 引擎侧适配 1.0 拓扑：新增批量写时复制内核 `eval_node_paths` 与严格 RPC 契约（一次批算 add/remove 与 `extraModLines`，支持武器套 `allocMode`、重复 id 去重、逐候选错误隔离与零残留克隆），`pob2 tree rank-wheels` 改用引擎实算评分；求解器新增 1.0 精确 Steiner 收缩（>2,200 节点天赋树仍是毫秒级精确解）、多根 `From Nothing` 桥接的割点与悬挂子树剪枝、嵌套安全子枝去重，默认 `maxClusterSize` 由 6 提到 14，并对属性、元素抗上限、`SpiritUnreserved`、生命/法力保留与 EHP/DPS 掉落做硬护栏（`[Defense/Spirit/Attr protected]`）。
- `pob2 ground --verify` 的探针改为感知 1.0 树覆盖层，`knowledge status` 同时披露当前生效的天赋树版本；对无法解析的 proxy 珠宝词缀行给出告警而不是静默计分。
- 1.0 复查硬化：`pathofexile.com` 上未标版本的天赋树链接现在会明确提示 PoE1/PoE2 共用前缀，并在引擎可用时按节点命中率（<50%）追加 `[CROSS-GAME WARNING]`（合法 PoB2 导出不会被拦）；显式 `1.0.0` 链接遇到没有 `TreeData/1_0` 的引擎会直接报 `POE2-IMPORT-ERROR`，不再静默退回 `0_5`；同时加固凭证脱敏，并支持识别游戏内构筑规划导出的 `.build` JSON。
- 补上上一版的两处交付缺口：`pob2 summary` / `pob2 diagnose` 的人类可读文本末尾现在会打出与 `--json` 完全同源的 `[待复核] <reviewReason>` 过渡边界说明（`0_5` 构筑的文本输出逐字节不变）；`bootstrap --from-dir` 的离线 seed 报错与三份文档写明必须把 `pob2-engine.zip` 与 `pob2-zh-pack.zip` 解压到同一目录（`PoE2/` 与 `Data/bridge` 必须同时在场，POSIX 另需 `bin/luajit`，SEA 安装从执行体旁 `runtime/bin/luajit` 取用），`--target-dir` 也补进了 `bootstrap --help`。

### English

- New one-stop `pob2 tree plan`: four sections in one call — safe prune and waste cleanup (empty sockets, then dead twigs, then low-ROI detours, with protected life/defence/attribute branches called out separately), global core passives ranked by engine-real `node_power` (`balanced` merges `CombinedDPS` and `TotalEHP`, every other metric scores concrete stat percentages, tiered into near ≤4 / mid 5–9 / far ≥10 with a hint to use `pob2 instill` or jump jewels instead of walking), nearest high-ROI wheels (minimal effective notable packages batch-evaluated for real, tagged `[1.0 +1pt Socket]` and `[1.0 +1pt Bridge Socket]`), and a jewel-socket ROI traffic light (`[Proxy Benchmark]` built on PoB2 `Data/ModJewel.lua` rare-jewel templates with zero unparsed lines across the six archetypes, hybrid pools labelled, and a `[High Travel Cost Warning]` where walking costs too much). Default `diagnose` and `tree inspect` append only 1–2 tree-health lines when waste really exists, with no extra RPCs.
- Engine-side 1.0 topology support: a zero-residue batch copy-on-write `eval_node_paths` kernel with a strict RPC contract (batched add/remove plus `extraModLines`, weapon-set `allocMode`, duplicate-id deduplication, per-candidate error isolation, cloning that leaves no residue), with `pob2 tree rank-wheels` now scored by the engine; the solver gains exact 1.0 Steiner contraction (still exact and sub-millisecond on >2,200-node trees), articulation-point and pendant-subtree pruning for multi-root `From Nothing` bridges, nested safe sub-branch deduplication, a default `maxClusterSize` raised from 6 to 14, and hard guardrails on attributes, elemental resistance caps, `SpiritUnreserved`, life/mana reservations and EHP/DPS drops (`[Defense/Spirit/Attr protected]`).
- `pob2 ground --verify` probes are now overlay-aware for the 1.0 tree and `knowledge status` also discloses which passive tree version is active; proxy jewel modifier lines that cannot be parsed are reported instead of silently scored.
- 1.0 review hardening: an unversioned `pathofexile.com` passive-tree URL now says plainly that PoE1 and PoE2 share that prefix, and — when the engine is available — prepends `[CROSS-GAME WARNING]` below a 50% node-hit rate without ever blocking a valid PoB2 export; an explicit `1.0.0` link against an engine without `TreeData/1_0` now raises `POE2-IMPORT-ERROR` instead of silently falling back to `0_5`; credential redaction is hardened and in-game Build Planner `.build` JSON is now recognised.
- Two delivery gaps from the previous release are closed: the human-readable `pob2 summary` / `pob2 diagnose` text now ends with the very same `[待复核] <reviewReason>` transition boundary the `--json` envelope carries (`0_5` build text stays byte-identical), and the `bootstrap --from-dir` offline-seed error plus all three docs now state that `pob2-engine.zip` and `pob2-zh-pack.zip` must be extracted into the same directory where both `PoE2/` and `Data/bridge` exist (POSIX additionally needs `bin/luajit`, which a SEA install takes from `runtime/bin/luajit` next to the binary); `--target-dir` is now listed in `bootstrap --help`.

## v0.1.16
<!-- announce -->

### 中文

- 同步 PoE2 1.0 官方天赋树：`1_0` 树共 5,425 节点 / 1,326 大点 / 38 基石 / 67 珠宝孔，覆盖 10 个既有职业与 Duelist（Master at Arms、Knight）、Shadow（Assassin、Infiltrator）4 个新升华；珠宝半径统一 `-30%`，并补 67 孔珠宝雷达。1.0 英文机制卡、做装、红字与 Skill / MCP 规则一并全量对齐。
- 新建构筑默认落到 `1_0` 天赋树；既有 `0_5` 构筑照常运行，导入导出与诊断结果均不受影响。
- 打包与让位：`tree_1_0.lua.gz`（263,634 B）随 `assets/data` 打进全部 5 平台产物，运行期原子解压到内容寻址独立缓存并经 `POB2_TREE_1_0_LUA_PATH` 交给引擎，零写入上游 `engine/PoE2/`；一旦引擎目录出现原生 `TreeData/1_0/tree.lua`，覆盖层自动静默退场、不再注入任何环境变量。
- 过渡边界：1.0 宝石、装备与约 15.8% 新增天赋词缀的 ModParser 行待开服后客户端完整解包补齐（`poe2-v0.2.0`），`1_0` 构筑诊断会自动打 `[待复核]` 过渡边界说明。

### English

- The PoE2 1.0 official passive tree is in: 5,425 nodes, 1,326 notables, 38 keystones and 67 jewel sockets, covering the 10 existing classes plus 4 new ascendancies (Duelist's Master at Arms and Knight, Shadow's Assassin and Infiltrator); jewel radius is a uniform `-30%` and a 67-socket jewel radar is included. The 1.0 English mechanics cards, crafting, red-text warnings and Skill / MCP rules are aligned in the same pass.
- New builds default to the `1_0` tree; existing `0_5` builds keep running unchanged, with imports, exports and diagnoses unaffected.
- Packaging and hand-off: `tree_1_0.lua.gz` (263,634 B) ships inside `assets/data` in all five platform artifacts, is unpacked at runtime into an atomically written, content-addressed cache and handed to the engine through `POB2_TREE_1_0_LUA_PATH`, writing nothing into the upstream `engine/PoE2/`; as soon as the engine directory carries a native `TreeData/1_0/tree.lua`, the overlay retires silently and injects nothing.
- Transitional bound: 1.0 gems, items and roughly 15.8% of new passive ModParser lines wait for the full post-launch client unpack (`poe2-v0.2.0`), and `1_0` build diagnoses flag that boundary with `[待复核]`.

## v0.1.15

### 中文

- `ground` 支持原生批量查询：`pob2 ground -q "<词1>" -q "<词2>"`（`-q` / `--query`，最多 10 个自动去重），MCP 侧对应 `poe2_ground({ queries: [...] })`。一次调用返回逐词 `hit`/`miss` 状态、`missedQueries`、`hitQueryCount` 与 `activeEnginePatch`，结果在词间公平分配后按引用完整性裁剪；与位置参数或 `--verify` 混用即拒绝，超出 10 词提示分批。紧凑预算下批量元数据不再被截断丢弃。另需注意：`ground` 之后的 `-q` 是 `--query` 的简写，要安静输出请用 `--quiet` 或把 `-q` 放在 `ground` 之前。
- 新增版本落差止损规则（token guard）：技能文档与 MCP 下发指令都要求，当工具返回的 `enginePatch` / `activeEnginePatch` 低于玩家提问的版本时，新版本专属内容跨主题查 1–2 次无果即停手标 `[PoB2未模拟]`，改用玩家提供的 PN/截图推演，不再换近义词空转。同时把「慢命令必须单跑」的适用范围收紧到真正会拉起 Daemon 的命令（含 `ground --verify`），无 Daemon 的 `ground` 与 `data` 允许串跑，多词查询优先走原生批量。
- 修掉 GGG 限流头记到错误策略键的根因：`X-Rate-Limit-*` 规则、当前命中数与 `Retry-After` 过去按响应头里的 policy 名（`trade-search-request-limit` / `trade-fetch-request-limit`）落盘，而发请求前读的是调用方键（`search` / `fetch`），服务器的惩罚与已用计数因此从未被下一次请求看到，冷却期内仍会继续发包。现在一律并入调用方键，search 与 fetch 各补了回归用例。
- 同一处还修掉一个反向隐患：只带 `X-Rate-Limit-<rule>-State` 而没有对应限值头的响应，过去会把默认滑动窗口整体替换成空限值、让限流形同关闭；现在只有在至少一条规则带真实限值时才替换策略并重锚状态时间戳，`Retry-After` 仍单独生效。
- Trade2 的通用 `code 2` 不再注销会话：`/fetch` 阶段只有 HTTP 401/403、`code 8` 或带登录/授权措辞的 `code 2` 才算会话被拒，未知词缀、非法查询一类纯查询错误只把当次调用降级成 L0，本地配置的 cookie 继续有效。
- 会话过期判定与 `/search` 契约对齐：`/search` 与 `/fetch` 共用同一分类器，`code 2` 的登录/授权措辞覆盖英文与简繁中文（「未登录」「请先登录」「登录已过期」「未授权」），错误文本先脱敏、折成单行并按 240 码点截断后才写进 `warnings[]`。多批取回中后续批次失败时不再丢弃已成功批次，返回部分 L1 条目并在 `warnings[]` 写明保留条数与请求条数；一条都未取到才降级 L0。

### English

- `ground` gains native batch queries: `pob2 ground -q "<term1>" -q "<term2>"` (`-q` / `--query`, up to 10 deduplicated terms), mirrored by MCP `poe2_ground({ queries: [...] })`. One call returns per-term `hit`/`miss` status, `missedQueries`, `hitQueryCount` and `activeEnginePatch`, with results shared fairly across terms and then trimmed under referential integrity; mixing batch terms with positionals or `--verify` is rejected, and more than 10 terms returns a split-the-batch hint. Batch metadata is no longer the first thing dropped when the response has to fit a tight budget. Note that after `ground`, `-q` is shorthand for `--query`; for quiet output use `--quiet` or put `-q` before `ground`.
- New version-lag stop-loss rules (token guard): the skill docs and the MCP-delivered instructions now both require that, when the tool's `enginePatch` / `activeEnginePatch` is lower than the patch the player asked about, content specific to the newer version is dropped after 1-2 misses across topics and marked `[PoB2未模拟]`, falling back to the player's patch notes or screenshots instead of rotating through synonyms. The "slow commands must run alone" rule is narrowed to the commands that really bring up the Daemon (including `ground --verify`); daemon-free `ground` and `data` may be chained, and multi-term lookups should use the native batch form.
- Fixes the root cause behind GGG rate-limit headers landing under the wrong policy key: the `X-Rate-Limit-*` rules, current hit counts and `Retry-After` were stored under the policy name in the response header (`trade-search-request-limit` / `trade-fetch-request-limit`), while the pre-request check reads the caller's key (`search` / `fetch`), so the server's penalty and hit counts were never seen by the next request and the client kept sending through an active timeout. Everything now merges into the caller's key, with regression tests for both the search and fetch policies.
- The same code fixes the opposite hazard: a reply carrying `X-Rate-Limit-<rule>-State` without the matching limit header used to replace the default sliding windows with empty limits, quietly switching rate limiting off. Policy rules are now replaced only when at least one parsed rule carries real limits (and only then is the state timestamp re-anchored); `Retry-After` still applies on its own.
- A generic Trade2 `code 2` no longer expires the session: during `/fetch` only HTTP 401/403, `code 8`, or a `code 2` whose message carries login/authorization wording counts as a rejected session, while pure query errors (unknown stat filter, invalid query) only degrade that single call to L0 and leave the configured cookie alive.
- Session-expiry detection now matches the `/search` contract: `/search` and `/fetch` share one classifier, `code 2` login/authorization wording covers English and Simplified/Traditional Chinese ("未登录", "请先登录", "登录已过期", "未授权"), and error text is redacted, folded to one line and bounded to 240 codepoints before it reaches `warnings[]`. When a later batch of a multi-batch fetch fails, the listings from earlier successful batches are kept and `warnings[]` states how many of the requested ids survived; only a total miss still degrades to L0.

## v0.1.14

### 中文

- 仓库搬到 `Path-of-Agents/pob4agents`：四个安装脚本、`bucket/pob.json` 与 `bucket/pob2.json`、PoE1 与 PoE2 的自更新常量、发版工具链、Issue 模板与全部 README/文档里的 GitHub 侧地址一次性改到新 slug，不再依赖旧路径的 301 重定向（旧名一旦被新仓占用，重定向即永久失效）。GitCode 镜像侧仍指向 `gitcode.com/exilemoulei/pob4agents`，不重建、不弃用。
- `poe1` 的官方构建标记（`guardrails/warnings.py` 的 `_RELEASE_MARK`）按新的 manifest 与下载基址常量重新计算，避免搬仓后新装用户三天后被告知「非官方构建」；`install.ps1` 内嵌的中文首装提示同步换成新地址并保持纯 ASCII。
- Trade2 元数据改为实时取：`leagues` 不再走磁盘缓存，新区/新挑战联赛立刻可见；物品与词缀仍按 TTL 缓存，任一项取到陈旧数据即不复用（不再静默回退到 stale_cache）。`pob2 trade recommend` 输出补一行快照时间戳，标注该结果是 live point-in-time、不可缓存或复用。
- 新增敌方抗性反转反协同审计：识别「把敌人抗性堆成负值以吃暴露/穿透」与正抗性收益互斥的构筑写反情形，纯 DoT 构筑与阈值以下不误报。
- 品质断点审计新增负向协同条目（`negativeSynergies`）：暴露类品质在存在抗性反转时按 `lower_quality_or_0q` 报出，并标注品质来源是固有品质还是古灵异质品质。
- 引擎侧新增 `enemy_resist_probe.lua`，`builds inspect` 与 MCP 的 inspect/diagnose 投影在既有 24 KB / 2.5 KB 预算内透出敌方抗性与 statSet 可见性；新的真引擎用例已并入 `ci-ts.yml` 的 live 引擎门禁。

### English

- The repository moved to `Path-of-Agents/pob4agents`: all four installers, `bucket/pob.json` and `bucket/pob2.json`, the PoE1 and PoE2 self-update constants, the release tooling, the issue templates and every README/doc reference now point at the new slug instead of relying on the old path's 301 redirect (which dies for good if the old name is ever reused). The GitCode mirror side still targets `gitcode.com/exilemoulei/pob4agents` and is neither rebuilt nor retired.
- The PoE1 official-build mark (`_RELEASE_MARK` in `guardrails/warnings.py`) is recomputed from the new manifest and download-base constants, so users are not told their build is unofficial three days after installing it; the embedded Chinese welcome tip in `install.ps1` carries the new address and the file stays pure ASCII.
- Trade2 metadata is fetched live: `leagues` no longer goes through the disk cache, so a new league or challenge league is visible immediately; items and stats keep their TTL cache, and any stale result is no longer reused (no silent `stale_cache` fallback). `pob2 trade recommend` now prints a snapshot timestamp marking the result as a live point-in-time that must not be cached or reused.
- A new enemy resistance inversion anti-synergy audit flags builds where pushing enemy resistance negative for exposure/penetration contradicts positive-resistance scaling; pure-DoT builds and values below the threshold are not reported.
- Quality-breakpoint audits gain negative-synergy entries (`negativeSynergies`): exposure-type quality is reported with `lower_quality_or_0q` when resistance inversion is present, tagged with whether the source is inherent or Gemling alternate quality.
- The engine side adds `enemy_resist_probe.lua`; `builds inspect` and the MCP inspect/diagnose projections surface enemy resistances and statSet visibility inside the existing 24 KB and 2.5 KB budgets, and the new real-engine test joins the live-engine gate in `ci-ts.yml`.

## v0.1.13

### 中文

- 修掉 PoE2 技能品质误报的根因：古灵军团（Gemling Legionnaire）升华专属的异质品质 `altQualityStats`（`Advanced Thaumaturgy`）不再被混进技能固有品质，`pob2 skills` 把 `inherent Q` 与仅在升华生效时的 `gemling alt Q` 分开列出，未点升华时该组恒为 0 并标注未激活。
- 补齐弩弹与多效果宝石：解析 `additionalGrantedEffectId1..N` 并对隐藏子效果做反向聚合，`Ice Shards`、`Galvanic Shards` 一类此前丢掉固有品质的宝石现在固有与异质品质都能正常报出。
- 品质断点审计（`quality_breakpoints`）修正：动态 `engine_lua` 规则加载后不再回退到内置整数品质表；异质品质断点按 `useAltGemQualityStats` 门控并标 `[Gemling: Advanced Thaumaturgy]`；存在外部品质加成（如 `Paragon +5%`、`Skill Gem Quality +2%`）时按 `effectiveQuality` 计算跳变与增量，不再漏报或误报。
- 引擎侧（`agent_probes.lua` + Lua bridge）透出 `useAltGemQualityStats` 与受激活技能组约束的 `effectiveQuality`；天赋树扫描识别 `isMultipleChoiceOption`，覆盖升华小点 `Skill Gem Quality` 与常规大点 `Paragon`，并区分 `[Gemling Alt Quality Unlock]` 与 `[Quality Bonus]`。
- CLI / MCP / Skill 文档同步：`pob2 data gem` 分开固有品质与古灵异质品质，MCP 投影在 24 KB 与 2.5 KB 预算内保留 `active` / `source` 标记，`audit-and-whatif` 修正 `1% MORE` 措辞（实际指武器/护甲品质）并补古灵异质品质的边界说明。
- 菜谱新增 `hollow-form-shield-wall-mainhand-aps` 条目（空形 + 盾墙主手攻速实测），整包重建为 13 条。

### English

- Fixes the root cause behind PoE2 skill-quality misreporting: Gemling Legionnaire ascendancy-only `altQualityStats` (`Advanced Thaumaturgy`) are no longer merged into inherent skill quality; `pob2 skills` lists `inherent Q` and `gemling alt Q` separately, and the latter stays at 0 and is marked inactive unless the ascendancy node is taken.
- Crossbow ammo and multi-effect gems are covered: `additionalGrantedEffectId1..N` are parsed and hidden sub-effects aggregated through a reverse lookup, so gems such as `Ice Shards` and `Galvanic Shards` that previously lost their inherent quality now report both inherent and alternate quality.
- Quality-breakpoint audits (`quality_breakpoints`) are corrected: the builtin integer quality table is no longer used as a fallback once dynamic `engine_lua` rules are loaded; alternate-quality breakpoints are gated on `useAltGemQualityStats` and tagged `[Gemling: Advanced Thaumaturgy]`; jumps and deltas are computed against `effectiveQuality` when external quality bonuses (for example `Paragon +5%`, `Skill Gem Quality +2%`) are present, so they are neither missed nor invented.
- The engine side (`agent_probes.lua` plus the Lua bridge) now exposes `useAltGemQualityStats` and an active-group-guarded `effectiveQuality`; tree scanning recognises `isMultipleChoiceOption` and collects both ascendancy small `Skill Gem Quality` nodes and regular `Paragon` notables as external quality sources, distinguishing `[Gemling Alt Quality Unlock]` from `[Quality Bonus]`.
- CLI, MCP and skill docs are kept in step: `pob2 data gem` separates inherent from Gemling alternate quality, MCP projections keep the `active` / `source` markers inside the 24 KB and 2.5 KB budgets, and `audit-and-whatif` corrects the `1% MORE` wording (it is weapon/armour quality) and adds the Gemling alternate-quality boundary.
- A new cookbook entry, `hollow-form-shield-wall-mainhand-aps`, records the Hollow Form plus Shield Wall main-hand attack-speed measurements; the bundle is rebuilt at 13 entries.

## v0.1.12

### 中文

- 菜谱（Cookbook）落地：PoE2 机制条目以单一真源随包内置（`assets/data/mechanics_cookbook.json.gz`，首批 9 条实测范例、整包 12 条），`pob2 knowledge` 直接报出条目总数与 active / needs_reverify / stale / upstream_fixed / retired 分布及证据等级，`diagnose`、`ground` 与 MCP 工具一并接入，机制结论不再只靠模型记忆。
- 菜谱投稿收紧到 v2 契约：未知字段与原型污染键、占位实体名、`severity=gate` 缺 gate 问题、`advisory` 反而带 gate 问题、机制类条目缺 `https` 证据链接、导流域名等一律拒绝，并对全字段做注入扫描；`pob2 cookbook draft` 在本地校验草稿并生成预填确认链接，MCP `poe2_submit_cookbook` 只在玩家确认后提交，`submitted_via` 由签名令牌决定，公开侧无法伪造成 `mcp_agent`。
- 新增独立菜谱站点 `@pob4agents/pob2-cookbook`：无登录浏览与投稿，白皮书式排版，中英切换与关键词搜索、分类 / 严重度 / 版本 / 状态筛选在禁用 JS 时仍可用；表单带签名令牌、蜜罐、最小填写时间与限流，`/internal/agent-submissions` 只接受回环地址并拒绝任何代理转发头。
- craft v2 求解器加固：`ssp_v2` 升级为 29-bit 超图，纳入 Catalysing / Greater Exalt、Abyss Mark 与魔法种子套利，输出决策树并可用 `verify-playbook` / `emulate` 复算；新增 `--open-prefix`、`--open-suffix`、`--magic-seed-buyout`、`--catalyst-refill-cost` 与 `plan-v2 --auto-target`。
- Boss 系 omen 现在按基底门控（仅武器与首饰，法杖、箭袋排除），`Omen of Catalysing Exaltation` 的品质权重改为 20% 上限之后按每点品质 0.12 分段，与实机模拟器的命中率一致；任何依赖品质的概率都封顶为 `empirical_estimate`，不再当作确定值报。
- 新增 Solved Exile 的 PoE2 构筑分享链接导入，带重定向与页面脚本扫描加固。
- 显式 `--engine-ref` 现在跨源真正生效：本地状态记录引擎来源，ref 与来源都匹配才复用缓存；旧版 Runic Ward 计算改为三态探针（快路径 → `CalcDefence.lua` 指纹 → fail-closed 未知），给出明确诊断而不是静默算错。

### English

- Cookbook lands: PoE2 mechanics entries ship inside the package as a single source of truth (`assets/data/mechanics_cookbook.json.gz`, 9 measured exemplars out of 12 entries), `pob2 knowledge` reports the entry count plus active / needs_reverify / stale / upstream_fixed / retired breakdown and evidence tiers, and `diagnose`, `ground` and the MCP tools consume the same entries instead of relying on model memory alone.
- Submissions are held to the v2 contract: unknown and prototype-pollution keys, placeholder entity names, a `severity=gate` entry without a gate question, an `advisory` entry carrying one, mechanics entries without an `https` evidence link, and guide-farm domains are all rejected, with anti-injection scanning across every field; `pob2 cookbook draft` validates a draft locally and emits a pre-filled confirmation link, and MCP `poe2_submit_cookbook` submits only after the player confirms, with `submitted_via` taken from the signed token so public clients cannot spoof `mcp_agent`.
- A standalone cookbook site, `@pob4agents/pob2-cookbook`: no-login browsing and submission, editorial white-paper layout, Chinese/English switching, keyword search and category / severity / patch / status filters that still work without JavaScript; the form carries signed one-time tokens, a honeypot, a minimum fill time and rate limits, and `/internal/agent-submissions` accepts loopback peers only and rejects every reverse-proxy forwarding header.
- The craft v2 solver is hardened: `ssp_v2` becomes a 29-bit hypergraph covering Catalysing / Greater Exalt, Abyss Mark and magic-seed arbitrage, emits a decision tree and can be re-checked with `verify-playbook` / `emulate`; new `--open-prefix`, `--open-suffix`, `--magic-seed-buyout`, `--catalyst-refill-cost` and `plan-v2 --auto-target`.
- Boss omens are now gated by base type (weapons and jewellery only; sceptres and quivers excluded), and `Omen of Catalysing Exaltation` weight is a piecewise curve of 0.12 per point of quality past the 20% cap, matching the live emulator hit rates; any quality-dependent odds are floored at `empirical_estimate` instead of being reported as certain.
- New Solved Exile PoE2 build-share import, with hardened redirect and page-script scanning.
- An explicit `--engine-ref` now really takes effect across sources: the local state records the engine source and the cache is reused only when both ref and source match; legacy Runic Ward calculations go through a three-state probe (fast path → `CalcDefence.lua` fingerprint → fail-closed unknown) and report a clear diagnostic instead of silently mis-computing.

## v0.1.11

### 中文

- 远程 MCP 服务端注入防幻觉规则，并新增 `poe2_get_guide` 专题指导（audit / craft / trade / mechanics）；`diagnose` 投影压到 24 KiB 以内，长响应不再被客户端整体截断。
- `inspect` 返回更完整的原文：天赋、技能与套装视图按投影预算分级裁剪，关键原文不再被整段砍掉。
- 红字疑似条目聚合为一条并联动 ConfigOptions 开关：`coreSuspects` 原文与其对应开关一并给出，仍需人工确认后才落盘，不自填 `red_text_ack`。
- 多套装试算：`poe2_what_if(action='switch_set')` 可按 `itemSets` / `skillSets` / `specs` / `configSets` 切换并对比切换前后差异，切换失败按快照回滚并校验恢复后的摘要。
- 导入器 WeGame granted-skill 等级前缀正则改为线性匹配（修掉 CodeQL 多项式回溯告警 97），实际捕获内容不变。
- 依赖升级：TypeScript 组 3 项、GitHub Actions 组 2 项。

### English

- The remote MCP server now injects anti-hallucination rules and a `poe2_get_guide` topic guide (audit / craft / trade / mechanics); `diagnose` projections stay under 24 KiB, so clients no longer truncate long responses wholesale.
- `inspect` returns fuller raw text: tree, skill and set views are trimmed against a projection budget instead of losing whole passages.
- Red-text suspects are aggregated into a single entry linked to its ConfigOptions switches, with the `coreSuspects` raw text listed beside them; nothing is written back until it is explicitly confirmed, and `red_text_ack` is never auto-filled.
- Multi-set trials: `poe2_what_if(action='switch_set')` switches `itemSets` / `skillSets` / `specs` / `configSets` and diffs before and after, rolling back to a snapshot and re-verifying the restored digest when a switch fails.
- The importer's WeGame granted-skill level prefix regex is now linear (resolves CodeQL alert 97, js/polynomial-redos) with unchanged capture behaviour.
- Dependency bumps: the TypeScript group (3) and the GitHub Actions group (2).

## v0.1.10

### 中文

- 远程 MCP 服务端返回 413 时，会先把被拒的请求体读完再结束响应：用 chunked 上传超大 body 的客户端不会再撞上连接被重置，而是稳定读到 413 与 JSON 错误体（此前 Node 在响应结束时拆连接，把对端仍在写的字节变成写侧 ECONNRESET）。
- 这个读空动作带着 8 MiB / 5 秒上限，超限立即断开，不会为恶意请求无限读盘；回归用例覆盖了限速写入的客户端与写侧零错误。

### English

- The remote MCP server now drains a rejected request body before it ends the response: clients that stream an oversized chunked body no longer hit a connection reset and reliably read the 413 with its JSON error body (Node used to tear the socket down on response finish, turning bytes the peer still had queued into a write-side ECONNRESET).
- That drain is bounded at 8 MiB / 5 s and disconnects the moment it is exceeded, so a hostile request cannot keep it reading forever; regression tests cover a paced writer and assert zero write errors.

## v0.1.9

### 中文

- 未翻译中文词缀不再被当成小问题：`pob2 diagnose` 把这类词缀升格为 CORE 级告警，并标注它疑似影响的属性方向（生命 / 抗性 / 回复 / 速度等），同时收紧误报、修掉同名双戒被去重吞行的问题。
- `pob2 item inspect` 对暗金与专属词缀未命中基底工艺池的情况改写提示文案：说明该词缀只是不在基底工艺池里，而不是没参与 PoB2 计算，避免误导。
- WeGame 与精魂链路继续加固：来源切套时给出精魂提示，终局角色主线补上 100 精魂的透明引导（含 `what-if apply --target` 槽位与 `list_config` 读取失败防护），`pob2 spirit` 的辅助宝石精魂保留拆分与 Lua 探针覆盖一并补齐。
- 导入写回 XML 时补全实体转义与非 ASCII / 控制字符防护，PoB2 worker 不再因异常字符解析失败；带语言前缀的 poe2db.tw PoB 链接（如 `/cn/`、`/tw/`）现在也能直接导入。

### English

- Untranslated Chinese modifiers are no longer treated as a minor note: `pob2 diagnose` promotes them to a CORE-level warning, names the stat direction they likely affect (life, resistances, recovery, speed and so on), tightens false positives, and stops a duplicate-name ring pair from swallowing a line.
- `pob2 item inspect` now words unique and exclusive affixes that miss the base craft pool correctly: the modifier simply is not in that pool, it is not excluded from PoB2's calculation.
- The WeGame and Spirit paths are hardened further: source switching explains the Spirit cost, endgame characters get transparent guidance for the 100 Spirit main line (including the `what-if apply --target` slot and a guard for `list_config` read failures), and `pob2 spirit` keeps support-gem Spirit reservation split out with fuller Lua probe coverage.
- XML written back by the importer now escapes entities and guards non-ASCII and control characters, so the PoB2 worker no longer fails to parse them; poe2db.tw PoB links with a language prefix (`/cn/`, `/tw/`) import directly.

## v0.1.8

### 中文

- 国服 Trade2 词典对齐：补齐国服符文/灵核/雕像译名（280/287）、装备基底（1,762/1,768）与符文灌注目录（875/875，含 `闪电风暴`），Issue #220 实测的国服符文与灵核现已全部可识别。
- 新增国服词缀增量补丁 SSOT（`wegame_cn_stat_patch.json.gz`，68.8 KiB）：覆盖 2,562 条 0/1 占位符词缀与 830 条离线国服暗金名，`Against the Darkness` 549 条离线/在线全通；统一 `also grant`、`grant:`、`have`、`bonded:` 的加号归一化，简繁精确键消歧并过滤繁中脏碎片，曝晒元素词保真，`Runic Ward` 保持引擎原样拼写。
- 多行词缀解析加固：支持 3/2 行前向滑窗（`The Adorned`、`无根之源` 拆行零告警、87/88 繁中多行词缀、萨满/非萨满双行 `Bonded:` 与隐式续行合并，防止 PoB2 错吸显式词缀），星团复合前缀递归与魔法基底最长子串后缀回退。
- 装备内嵌珠宝导出：按 PoB2 12 个装备部位 × 6 槽导出独立 `<Item>` 并绑定对应 `Jewel Socket`（覆盖手套、腰带等内嵌珠宝），端到端真 PoB2 联调确认属性准确计入。
- CI 覆盖率门禁：新增离线 SSOT 覆盖率门禁与 `live-engine` 真引擎全量覆盖率作业（`pass=1, fail=0, skipped=0` 强断言）。

### English

- Trade2 CN dictionaries aligned with the official realm: WeGame rune/soul-core/idol names (280/287), equipment bases (1,762/1,768) and the rune instill catalog (875/875, including `Lightning Storm`) are filled in, so every rune and soul core reported in Issue #220 now resolves.
- New lightweight CN stat patch SSOT (`wegame_cn_stat_patch.json.gz`, 68.8 KiB): 2,562 zero/one-placeholder stats and 830 offline CN unique names are covered, `Against the Darkness` passes all 549 offline and online cases, plus-sign normalization for `also grant`, `grant:`, `have` and `bonded:` is unified, simplified and traditional keys disambiguate exactly, traditional-Chinese fragments are filtered out, exposure element words survive, and `Runic Ward` keeps the engine spelling.
- Multiline stat parsing hardened: 3/2-line forward windows cover `The Adorned` and `无根之源` with no warnings, 87 of 88 traditional-Chinese multiline stats, and shaman/non-shaman two-line `Bonded:` plus implicit continuation merging without letting PoB2 absorb explicit stats; cluster compound prefixes recurse and magic bases fall back to longest-substring suffixes.
- Equipment jewel sockets export natively: each of PoB2's 12 equipment slots and 6 sockets becomes its own `<Item>` bound to the matching `Jewel Socket` (gloves, belts and the like), verified end-to-end against a live PoB2 for accurate stat accounting.
- CI coverage gates doubled: an offline SSOT coverage gate plus a `live-engine` full-coverage job with a hard `pass=1, fail=0, skipped=0` assertion.

## v0.1.7

### 中文

- 远程 MCP v2 服务：新增可独立部署的 PoE2 MCP 服务器，兼容 MCP `2026-07-28` 与 `2025-11-25` 两代客户端，内置 OAuth 2.1 多租户、引擎池与只读结果缓存；工具集扩到 8 个，新增 `what-if` 写回与 `poe2_export_build`，握手与工具调用分别限流，Gemini 等无状态客户端可直接接入。
- WeGame 导入继续加固：修好自带技能绑定与任务奖励对齐、复合余项占位符、护符/状态/珠宝元数据与翻译缓存，补齐 TW Ranger / Shadow 起点矛盾、`stats.json` 精确冲突与珠宝半径计分守卫。
- PoE2 1.0 预备：core、analyzer、solvers、importers 全量适配 1.0 数据结构与武器基底名词，新增 1.0 武器类型并解除第二武器栏位的交易槽绑定；缺半径的 From Nothing 珠宝不再让载入崩溃，引擎 Lua 报错会点名文件、行号与函数。
- 汉化与引擎维护：跟进上游 PobTools-zh `v1.8.16` 汉化包，GitHub 更新模式可直接刷新汉化；新增 `--engine-ref` 指定引擎版本；引擎文件被截断时自愈，GitCode 桶地址自动加缓存穿透参数。
- 安装与性能：`install-poe2.ps1` 在 PowerShell 5.1 下不再刷下载进度条；MCP 与 Lua 桥接层加入 LuaJIT GC/RSS 回收、按引擎与天赋树版本隔离缓存，长时间高频调用更稳。

### English

- Remote MCP v2 server: a separately deployable PoE2 MCP server that speaks both the `2026-07-28` and `2025-11-25` protocols, with OAuth 2.1 multi-tenancy, a built-in engine pool and a read-only result cache; the tool set grows to eight, adding `what-if` write-back and `poe2_export_build`, handshakes and tool calls are rate limited separately, and stateless clients such as Gemini work out of the box.
- WeGame imports keep getting harder to break: granted skills bind correctly and stay aligned with quest rewards, composite remainder placeholders, charm/state/jewel metadata and the translator cache all hold, and TW Ranger/Shadow starting-point contradictions, exact `stats.json` conflicts and jewel radius scoring are now guarded.
- PoE2 1.0 preparation: core, analyzer, solvers and importers are adapted to 1.0 data and weapon base nouns, new 1.0 weapon types are supported and weapon 2 is unbound from its trade slot; From Nothing jewels without a radius no longer crash the load, and engine Lua errors name the file, line and function.
- Localization and engine upkeep: the upstream PobTools-zh `v1.8.16` pack is followed and can be refreshed from GitHub update mode, `--engine-ref` pins an engine version, truncated engine files heal themselves, and GitCode bucket URLs are cache-busted.
- Install and performance: `install-poe2.ps1` no longer spams the PowerShell 5.1 download progress bar, and the MCP and Lua bridge layers recycle LuaJIT GC/RSS and scope caches by engine and tree version for steadier long high-frequency use.

## v0.1.6

### 中文

- 做装求解器升级到 CraftSolver v2：新增独立超图 SSP v2 引擎与 jackpot 单一真值源，`pob2 craft plan-v2` / `next-v2` 按阶段编排多步制作路径并接 Trade2 实时查价（含 `securable` 定价），旧版 `craft` 查询行为零回归。
- WeGame 导入修复：自带技能（granted skills）正确绑定 `source` 并与 `questRewards` 对齐，补齐 `customMods` 空集回退、复合余项占位符与多行任务点累计/分层取消，护符禁用与 `what-if` 非派生字段不再丢失，charm/state/jewel 元数据保留。
- 安全与只读加固：清零 65 条历史 TypeScript CodeQL 告警（多项式 ReDoS 改为 O(n) 线性扫描器、读写原型污染守卫），Lua 探针与 CoW 刷新增加守卫，`update --check` 与引擎检查严格零写盘。
- 引擎与 CI：新增 Linux 真实 PoB2 引擎 CI 作业，强化 Spirit RPC 与精简清单路径校验，CI 引擎缓存未命中时强制 bootstrap，窗口/护符状态陷阱修正。
- 发布通道：正式版 `poe2-v*` Release 发布后自动接管仓库 `/releases/latest`（预发布与草稿仍保持 `--latest=false`），PoE1 安装脚本与自更新链路改为读取 `bucket/pob.json`，两轨发布互不干扰。

### English

- CraftSolver v2: a standalone hypergraph SSP v2 engine with a jackpot SSOT now backs `pob2 craft plan-v2` / `next-v2`, which orchestrate multi-step crafting paths by stage and price them live through Trade2 (`securable` included); legacy `craft` queries behave exactly as before.
- WeGame import fixes: granted skills bind their `source` correctly and line up with `questRewards`; empty `customMods` fallbacks, composite remainder placeholders, and multi-line quest point accumulation/cancellation are fixed, charm disabling and non-derived `what-if` fields are preserved, and charm/state/jewel metadata survives the round trip.
- Security and read-only hardening: all 65 historical TypeScript CodeQL alerts are cleared (polynomial ReDoS replaced with O(n) linear scanners, prototype-pollution guards on read and write); Lua probes and CoW flushing gained guards; `update --check` and engine checks are strictly zero-write.
- Engine and CI: a new Linux live PoB2 engine CI job, stricter Spirit RPC and slim-manifest path validation, forced bootstrap when the CI engine cache misses, and window/charm state trap fixes.
- Release channel: stable `poe2-v*` releases now take over the repository's `/releases/latest` after publishing (prereleases and drafts stay `--latest=false`), while the PoE1 installers and self-updater read `bucket/pob.json`, so the two tracks no longer compete.

## v0.1.5

### 中文

- 修复精简引擎缺天赋树数据导致 `pob2 load` 崩溃：`Classes/PassiveTree.lua` 在缺少 `TreeData/<ver>/tree.lua` 且 `main.allowTreeDownload == nil` 时 `page` 为 nil，载入任何含旧 `<Spec>`（缺省 `treeVersion` 取 `0_1`）的构筑即报 `attempt to index local 'page' (a nil value)`。精简引擎清单与上游打包脚本现保留全部 `TreeData/<ver>/(tree|sprites|assets).lua`（继续剔除贴图与 `tree.json`），清单键改用 null-prototype 记录并拦截前导斜杠与 UNC 路径。
- 已有安装自动自愈：`pob2 update` 发现本地精简文件缺失或 `manifest.xml` 缺失/损坏时绕过 `pobManifestEtag` 的 304 缓存重新下载落盘（兼容 flat 与 nested 引擎布局），并补齐 `</PoBVersion>` 闭合标签校验与 TreeData 文件 SHA-1 校验。
- 运行时兜底与可见告警：`poe2_shields.lua` 在 `main:LoadTree` 拦截缺失树版本并回退到最新可用树（文件补齐后清理过时回退缓存），诊断随 `load_build_file` / `tree_data` / `set_active_spec` 返回，默认 `pob2 load` Markdown 会透出 `[engine]` 提示并引导执行 `pob2 update`。
- 稳定化：`updater` 中触发 CodeQL ReDoS 告警的两处多项式正则改为 O(n) 解析；新增精简清单与 ETag 自愈、`parseSlimManifest` 与 `parsePobManifest` 一致性、残缺 slim 真引擎回退等回归测试。

### English

- Fixed the `pob2 load` crash on slim engines whose passive tree data was stripped: `Classes/PassiveTree.lua` left `page` nil when `TreeData/<ver>/tree.lua` was missing and `main.allowTreeDownload == nil`, so loading any build that carries an older `<Spec>` (missing `treeVersion` defaults to `0_1`) failed with `attempt to index local 'page' (a nil value)`. Both the slim engine manifest and the upstream packing script now keep every `TreeData/<ver>/(tree|sprites|assets).lua` (textures and `tree.json` are still stripped), use null-prototype records for manifest lookups, and reject leading-slash and UNC paths.
- Existing installs self-heal on `pob2 update`: when local slim files are missing or `manifest.xml` is missing or corrupt, the cached `pobManifestEtag` 304 is bypassed and the files are downloaded and written again (works for both nested and flat engine layouts), with `</PoBVersion>` closure and TreeData SHA-1 checks.
- Runtime fallback with a visible warning: `poe2_shields.lua` intercepts missing tree versions in `main:LoadTree`, falls back to the newest available tree (clearing the stale fallback cache once files appear), attaches diagnostics to `load_build_file` / `tree_data` / `set_active_spec`, and default `pob2 load` Markdown now prints an `[engine]` hint pointing at `pob2 update`.
- Hardening: the two polynomial regular expressions that tripped the CodeQL ReDoS alert in `updater` were replaced with an O(n) parser; added regression tests for the slim manifest and ETag self-heal, `parseSlimManifest`/`parsePobManifest` parity, and the partial-slim real-engine fallback.

## v0.1.4

### 中文

- 修复 GitCode 冷缓存自投毒：`raw.gitcode.com` 一律不再发 `HEAD`（改 `GET` / 1 字节 `Range` 预检），「HTTP 200 但 0 字节」按瞬态网络错误做三次有界退避重试，冷节点首跑 `pob2 bootstrap --source gitcode` 不再报 `not valid JSON`；空目录 `pob2 update --check --source gitcode` 直接返回 `bootstrap_missing` 不再触发整包下载，`--cli --source gitcode` 的 `releasesUrl` 改指国内 GitCode Releases。
- 引擎真值纠偏与降误报：精魂明细去重、双武器组共用/重复精魂不再虚报超支；`Reverie` 常驻生命药水时豁免 `Herbalism` 并给联动提示；非萨满构筑无 `Fox Idol` 时 `Bonded:` 彻底静默，常规防御护符红字默认静默；`skill/SKILL.md` 增加「不按 PoE1 机制脑补」红线。
- 只读与更新链加固：`deep_audit_probe.lua` 防御空 `mod_db`，`tree_topology_kernel.lua` 跨版本只读并如实暴露半径还原失败，`cow_derived_cache` 拆分与 `direct_calc` 护盾；`pob2 items` 默认保留副手 `valid`，修好 Giant's Blood 双持双手武器副手提示；`pob2 regex waystone --target` 校验相邻参数；`updater` 收敛 GitCode 双归档状态与流式下载上限（防 OOM），并发限流中继与源提示加固，镜像脚本改为先下后删。
- 中文用户默认全中文输出：`zh-CN` / `zh-TW` 下 Markdown 优先渲染已有的 `*Zh` 中文名（`inspect_slim`、`tree_topology`、`items`、`skills`、红字来源等），缺省安全回退英文；`skill/SKILL.md` 要求纯中文汇报。
- CI 提速：收紧 `release-poe2.yml` 的 PR 触发路径，常规 PR 走拆分后的 `ci-ts` 快速门禁，不再跑 SEA/macOS 矩阵。

### English

- Fixed the GitCode cold-cache self-poisoning: `raw.gitcode.com` never gets a `HEAD` request any more (plain `GET` or 1-byte `Range` probe instead), and "HTTP 200 with 0 bytes" is retried as a transient network error with three bounded backoff attempts, so a cold-node first run of `pob2 bootstrap --source gitcode` no longer fails with `not valid JSON`; `pob2 update --check --source gitcode` in an empty directory now returns `bootstrap_missing` instead of downloading the whole engine, and `--cli --source gitcode` points `releasesUrl` at the domestic GitCode Releases page.
- Engine truth fixes and fewer false positives: Spirit breakdowns are de-duplicated and shared or duplicated Spirit across dual weapon sets no longer reports a bogus over-spend; a constant `Reverie` Life Flask exempts `Herbalism` with a linked hint; non-Shaman builds without `Fox Idol` keep `Bonded:` completely silent and ordinary defensive Charms go quiet by default; `skill/SKILL.md` gains a "do not guess PoE1 mechanics" red line.
- Read-only and update-chain hardening: `deep_audit_probe.lua` guards an empty `mod_db`, `tree_topology_kernel.lua` stays read-only across versions and surfaces radius-restore failures, `cow_derived_cache` is split out with a `direct_calc` shield; `pob2 items` keeps the offhand `valid` flag by default, fixing the Giant's Blood two-handed offhand hint; `pob2 regex waystone --target` validates adjacent flags; `updater` tightens GitCode dual-archive state, streaming download limits (OOM guard), limiter relay and source hints, and the release mirror script downloads before it deletes.
- Fully Chinese output for Chinese users: under `zh-CN` / `zh-TW` Markdown renders existing `*Zh` names first (`inspect_slim`, `tree_topology`, `items`, `skills`, red-text sources and more) with a safe English fallback; `skill/SKILL.md` now requires reporting in Chinese.

## v0.1.3

### 中文

- 弱网安装加固：`--mirror` 下先探测 `raw.githubusercontent.com` 直连再决定是否走镜像；`.staging` 按 SHA-1 断点续传并原子落盘；HTTP 429/503 尊重 `Retry-After` 并动态降并发（12→4→2，可用 `POB2_DOWNLOAD_CONCURRENCY` 覆盖）；大包改 25 秒空闲读超时、元数据放宽至 18 秒，超时统一归为网络错误码。
- GitCode 全链路双归档：`pob2-engine.zip` 与 `pob2-zh-pack.zip` 随 `poe2-v*` 发布，纳入 `SHA256SUMS.txt` 与 Ed25519 验签；`pob2 bootstrap` / `pob2 update --source gitcode`（或 `POB2_SOURCE=gitcode`）零 GitHub 请求完成安装与更新，缺件或验签失败即中止。
- `pob2 ground --verify` 在未载入构筑且无冲突（`needs_review=0`、`unprobed>0`）时返回 0 并如实提示未探查数量，新增 `--strict` 恢复严格失败。
- 导入器对瞬时网络错误仅在 GET 上重试一次，不再作用于写操作。
- `pob2 items` Markdown 增加空槽位摘要；`pob2 tree` 的 rank-wheels 与 inspect Markdown 补齐表格行与点数拆解。
- `pob2 regex waystone` 静默忽略 `--target`；`skill/SKILL.md` 补充 5–8 条命令的收敛预算与红字门禁。

### English

- Hardened weak-network installs: `--mirror` probes `raw.githubusercontent.com` directly first; `.staging` resumes by SHA-1 with atomic finalize; HTTP 429/503 honours `Retry-After` and steps concurrency down (12→4→2, override with `POB2_DOWNLOAD_CONCURRENCY`); large payloads use a 25s idle-read timeout, metadata 18s, and timeouts map to network error codes.
- Zero-GitHub GitCode path: `pob2-engine.zip` and `pob2-zh-pack.zip` ship with every `poe2-v*` release, covered by `SHA256SUMS.txt` and Ed25519 signatures; `pob2 bootstrap` / `pob2 update --source gitcode` (or `POB2_SOURCE=gitcode`) install and update without touching GitHub, failing closed on missing files or bad signatures.
- `pob2 ground --verify` exits 0 when no build is loaded and there are no conflicts (`needs_review=0`, `unprobed>0`) while reporting the unprobed count; the new `--strict` restores strict failure.
- The importer retries once on transient socket errors for GET only, never for writes.
- `pob2 items` Markdown gains an empty-slot summary; `pob2 tree` rank-wheels and inspect Markdown render table rows and point breakdowns.
- `pob2 regex waystone` silently ignores `--target`; `skill/SKILL.md` gained a 5–8 command triage budget and red-text gate discipline.

## v0.1.2

<!-- announce -->

### 中文

好的朋友们，这里是@流放降临-某雷，终于是把P4A2掏出来给大家了，这几天真是头疼得不行，最后总算是赶着点把它交到你们的手上
但目前这个版本可能会存在大量的问题，目前已知的：token消耗仍然比较高、pob的核心还没有完全优化好
如果你在使用中发现了任何问题，可以随时向我的b站私信或者是QQ/DC群里@mambot，严重bug出现的话bot会立刻处理，大部分情况下我在都会秒回
功能特性就不展开讲了，太多了实在，请看主页视频介绍，祝大家1.0开荒愉快，好好享受游戏！

- 新增 `pob2 update --check --cli`：不重装也能查到远端最新版本（读 bucket/pob2.json 渠道，不碰 /releases/latest）。
- 补齐 PoE2 三处 Lua 桥接接口（派生缓存清理、direct_calc、天赋树拓扑），并加固红字探针与 HTTP 桥。
- 修复 13 项实测缺陷：instill rank 净收益与 EHP 代价、summary/diagnose 的偏斜/闪避与防御摘要、锁死符文插槽跳过、tree prune 孤岛根、升华红字误报等。
- 默认 `--json` 大幅瘦身（config −99%、items −58%、summary −57%），新增 `--full` 回看完整输出；冷启动 `pob2 load` 并行预热更快。

### English

Hi everyone, this is @流放降临-某雷 — P4A2 is finally out and in your hands. These past few days were rough, but we got it delivered in the nick of time.
This build may still have plenty of rough edges. The ones we already know about: token usage is still on the high side, and the PoB core is not fully optimized yet.
If you run into any problem, DM me on Bilibili any time, or ping @mambot in the QQ/DC group — the bot deals with serious bugs right away, and I usually answer within seconds when I am around.
I will not walk through the feature list here, there is simply too much of it — see the video on the homepage. Happy 1.0 league start, and enjoy the game!

- New `pob2 update --check --cli`: check the latest published version without reinstalling (reads the bucket/pob2.json channel, never /releases/latest).
- Filled in three PoE2 Lua bridge interfaces (derived-cache clearing, direct_calc, tree topology) and hardened the red-text probe and HTTP bridge.
- Fixed 13 field-reported defects: instill rank net gain vs. EHP cost, deflection/evade and defense summary lines in summary/diagnose, socket-bound rune slots, tree prune island roots, ascendancy red-text false positives, and more.
- Much smaller default `--json` payloads (config −99%, items −58%, summary −57%) with a new `--full` for complete output; faster cold start via parallel `pob2 load` prewarm.

## v0.1.0

<!-- announce -->

### 中文

好的朋友们，这里是@流放降临-某雷，终于是把P4A2掏出来给大家了，这几天真是头疼得不行，最后总算是赶着点把它交到你们的手上
但目前这个版本可能会存在大量的问题，目前已知的：token消耗仍然比较高、pob的核心还没有完全优化好
如果你在使用中发现了任何问题，可以随时向我的b站私信或者是QQ/DC群里@mambot，严重bug出现的话bot会立刻处理，大部分情况下我在都会秒回
功能特性就不展开讲了，太多了实在，请看主页视频介绍，祝大家1.0开荒愉快，好好享受游戏！

### English

Hi everyone, this is @流放降临-某雷 — P4A2 is finally out and in your hands. These past few days were rough, but we got it delivered in the nick of time.
This build may still have plenty of rough edges. The ones we already know about: token usage is still on the high side, and the PoB core is not fully optimized yet.
If you run into any problem, DM me on Bilibili any time, or ping @mambot in the QQ/DC group — the bot deals with serious bugs right away, and I usually answer within seconds when I am around.
I will not walk through the feature list here, there is simply too much of it — see the video on the homepage. Happy 1.0 league start, and enjoy the game!
