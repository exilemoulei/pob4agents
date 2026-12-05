# PoE2 Campaign Route

> **Iron Law: Simulation Only Through `pob2`**
> 1. Every simulated figure (DPS, EHP, resistances, attributes, Spirit, level and point budgets, stage-to-stage deltas) MUST come from `pob2` output. NEVER estimate, copy numbers from guides or videos, or compute them by hand.
> 2. Every campaign stage MUST be run in `pob2` before it is delivered: `pob2 load` → `pob2 what-if config --level N` and `pob2 what-if tree --tree-node <id>` for that stage → `pob2 diagnose`. A stage without a `pob2` run is not deliverable.
> 3. Web guides, videos, and creator PoBs are candidate inputs only. When a guide and `pob2` disagree, report the `pob2` result and name the discrepancy.
> 4. If the engine is unavailable (`rc=5`, or `pob2 status`/`bootstrap` fails), or a stage still cannot be modeled after 2 attempts, STOP: tell the user simulation did not run and deliver at most a route draft labeled `[PoB2未模拟]`, containing no figures.
> 5. Tag mechanics `pob2` does not model (some triggers, overlapping hits) `[PoB2未模拟]`; NEVER fill them with estimates.

If the client language is unknown, ask one question before planning: English, Simplified Chinese, or Traditional Chinese? Skip the question when the user has already specified it. Use the answer for in-game names and show that language first in the regex file.

Identify the game version or league, starting class, campaign endpoint, main skills, and restrictions. Prefer the creator's campaign run, leveling notes, PoB, or character snapshots. Distinguish the starter setup, transition, and finished build. Preserve the core gem links when requested, and flag optional gems or upgrades that need more attributes, Spirit, or skill slots.

When asked to recommend a campaign leveling route (开荒路线推荐), search the web for sources that match the requested patch, class, and campaign stage. Prefer creator-authored leveling guides, recorded runs, and linked PoB codes. If adapting a different class or an older patch, say which parts are borrowed and verify the relevant mechanics for the target version. Cite the sources used.

Load the source build or a reconstructed campaign snapshot with `pob2 load` and simulate the adapted route at every transition point. When comparing routes, load the alternative with `pob2 load <src> --target ref` and run `pob2 compare` at matched levels, point budgets, and comparable gear. Report observations from guides separately from what `pob2` measured.

## 1. Build and export a staged PoB2 code

Build and simulate the tree for each campaign stage in `pob2`. Follow the parent skill's diagnostics, data-access, and red-text rules. Deliver a PoB2 import code with clearly named campaign stages. Create separate diagrams or passive-tree links only when explicitly requested. Prefer a connected progression with minimal refunds. Record the character level, gem tiers, and equipment needed at each transition.

Check the active tree, character level, skill set, item set, and weapon sets together. Read candidate passive modifiers before allocating them. Dual wielding, melee weapons, melee hits, strike skills, and projectile skills have distinct conditions. Compare trees at equal point budgets with comparable campaign gear. Check clear and boss skills separately, and report mechanics the engine does not model, such as some triggers or overlapping hits. Verify weapon compatibility, attributes, Spirit, skill slots, and gem availability after loading the build.

## 2. Choose ascendancy passives

Verify the ascendancy belongs to the requested class and matches the game version. Recommend the first and second trial allocations in order and explain why. When adapting a build to another class, identify which interactions depend on the original ascendancy. Simulate each trial allocation in `pob2` and report the measured change; tag any choice `pob2` cannot model `[PoB2未模拟]`.

## 3. Write vendor search regexes

Deliver one UTF-8 vendor regex text file with three labeled sections: English (`intl`), Simplified Chinese (`cn`), and Traditional Chinese (`tw`). Include paste-ready searches for the same gear targets in each section so the player can choose their client language. Verify each locale against its own item base and modifier text. Use `pob2 regex starter --realm <realm>` for generic vendor checks and add build-specific terms where needed. Provide a combined line per locale when it fits the in-game limit and preserves the intended matches. Keep quotation marks, explain whether the player still needs to check the base type, and test representative matches when item text is available. Disclose whether the searches were tried in-game.

Use this layout, one `<target>: <regex>` line per gear target and the same targets in every section; list the chosen locale's section first:

```text
## English (intl)
<target>: "<regex>"
## 简体中文 (cn)
<target>: "<regex>"
## 繁體中文 (tw)
<target>: "<regex>"
```

## 4. Export in-game build files

Deliver UTF-8 JSON `.build` files. Prefer a native exporter. When generating JSON directly, use the [GGG Build Planner format](https://www.pathofexile.com/developer/docs/game#buildplanner) and compare it with a native export known to load in the same game version if available. Map PoB hashes to `PassiveSkills` IDs with the [official passive tree data](https://github.com/grindinggear/poe2-skilltree-export). Use game data IDs for skills and supports.

- Use one file with level intervals if the format and transitions are confirmed in-game. If the game fails to recognize a combined export, match the known-good native structure and provide one file per chapter. Give each file a unique display name. Check the equipped weapon type, gem unlock level, and ascendancy points for each chapter.
- Use `inventory_slots` for equipment hints. Match native inventory IDs and slot coordinates, such as `Weapon1`, `Boots1`, and `Amulet1`. Check for overlapping entries for the same slot. In per-chapter files, give each slot one hint for that stage.
- Localize visible gear hints, including base names and modifier wording in `additional_text`, using the chosen client locale's game strings. Keep inventory, passive, skill, and support IDs unchanged. Mention optional swaps and weapon-set assignments in notes when the format cannot represent them.

Validate JSON, IDs, passive connectivity, and stage alignment. A JSON or schema check does not prove that the client recognizes a file. Report an in-game load only after observing it or receiving the player's confirmation. Deliver the `.build` alongside the staged PoB2 code.
