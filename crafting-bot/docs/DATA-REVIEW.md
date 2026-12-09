# Data to review (Vebjorn / officers)

**Every entry in `data/recipes.json` and `data/bis-enchants.json` is currently marked unverified.**
The bot works fine with unverified data, but crafters and the enchanter board are only as good as these lists.

## Why

The guide sites the brief points to (timesaver.gg, warcraft.wiki.gg, rankedboost, Wowhead's Forever database,
CurseForge "Easy BIS") could not be opened from the build environment; only web-search summaries were available.
So the lists are built from:

1. **Classic Era knowledge.** Recipe names, mats and sources as they were in Classic Era, e.g. Crusader =
   4× Large Brilliant Shard + 2× Righteous Orb, from Scarlet mobs in Western Plaguelands. Forever changed
   about a hundred existing recipes, so mats and sources may differ.
2. **WoW: Forever additions seen in search results** (names only; mats and sources mostly missing):
   - Necklace enchants: Strength, Agility, Spell Power, Healing Power, Deflection. Several guides say they are sold for
     120 Merchant's Favor by Alynsia (Redridge, Alliance), skill 210.
   - Off-hand enchants: Wisdom (240 Merchant's Favor, same vendor), Superior Intellect, Excellent Spirit.
   - Bracer: Superior Agility, Superior Intellect, Greater Spellpower, Superior Deflection, Greater Agility.
   - Gloves: Superior Strength, Arcane Power, Holy Power, Natural Power.
   - Chest: Major Intellect, Major Stamina. Cloak: "Agility" (exact name unknown).
3. **BiS picks per spec**: a first draft based on guide summaries (e.g. "Superior Defense cloak is the most picked, Greater Stats
   chest second, Crusader for melee") plus Classic logic. Every spec has `"_unverified": true`.

## What to check, in priority order

1. **BiS table** (`data/bis-enchants.json`): open the timesaver.gg *WoW Forever best enchants* table and compare spec by spec.
   This drives the enchanter board, so it matters most.
2. **Enchanting formulas**: names, mats and *where the formula comes from* for everything in the BiS table.
3. **Shaman**: remove the class if Shamans are Horde-only on Forever.
4. **Leatherworking**: the pattern list is Classic Era raid/rep/drop patterns with no mats yet.
5. The other professions: Classic Era picks, mostly without mats. Delete what nobody asks for, add Forever-new recipes.

When an entry is checked, delete its `"unverified": true` (or `"_unverified": true` on a spec).
To see what is still flagged:

```bash
npm run validate-data -- --unverified
```

## Things the bot can't know

- **Slot names.** If Forever lets you enchant a new slot, add it to `SLOT_ORDER` in `src/data.ts` and to the `SLOTS` list
  in `scripts/validate-data.mjs`.
- **Head, legs and shoulder enchants** (arcanums, signets, inscriptions) aren't in the BiS table yet. You can add them with
  `"recipeId": null` and a `"note"`, e.g. `"Head": {"name": "Lesser Arcanum of Voracity", "recipeId": null, "note": "quest reward"}`.
  Players can then tick them, and the enchanter board leaves them out.
