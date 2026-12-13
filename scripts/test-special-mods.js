// Run with: node scripts/test-special-mods.js
// Forged (fractured/bloodforged) and desecrated modifiers, and re-copying a saved item.
"use strict";
const assert = require("node:assert/strict");
const { parseItem, reconcileItemCopy, combineModLines, describeMods } = require("../src/parser.js");

// Game copy with modifier headers (Ctrl+Alt+C)
const detailed = `Item Class: Body Armours
Rarity: Rare
Rift Pelt
Cloaked Mail
--------
Armour: 168 (augmented)
--------
Item Level: 25
--------
+6 to Strength (rune)
--------
{ Fractured Prefix Modifier "Veteran's" (Tier: 4) — Armour, Evasion }
+18(17-23) to Armour
21(21-26)% increased Armour and Evasion
{ Prefix Modifier "Stalwart" (Tier: 10) — Life }
+59(40-59) to maximum Life
{ Desecrated Suffix Modifier "of the Seal" (Tier: 8) — Elemental, Cold, Resistance }
+10(6-10)% to Cold Resistance
--------
Fractured Item`;
const body = parseItem(detailed);
assert.deepEqual(body.implicits, ["+6 to Strength"]);
assert.deepEqual(body.implicitTags, ["rune"]);
assert.deepEqual(body.explicits, ["+18 to Armour", "21% increased Armour and Evasion", "+59 to maximum Life", "+10% to Cold Resistance"]);
assert.deepEqual(body.explicitTags, ["fractured", "fractured", null, "desecrated"]);
assert.equal(body.hasUnlistedFracture, false);
assert.ok(describeMods(body).includes("+10% to Cold Resistance (desecrated)"));

// Wording the keyword list does not know is still kept under a header
const odd = parseItem(`Item Class: Daggers\nRarity: Rare\nDoom Bite\nKnife\n--------\n{ Bloodforged Suffix Modifier "of Komaki" }\nTrigger Engulf in Darkness on use\n(Reminder text that\nwraps over 2 lines)`);
assert.deepEqual(odd.explicits, ["Trigger Engulf in Darkness on use"]);
assert.deepEqual(odd.explicitTags, ["bloodforged"]);

// Saved from PoB, then copied in game
const header = "Item Class: Helmets\nRarity: RARE\nOnslaught Corona\nIron Crown\n--------\nItem Level: 23\n--------\n";
const saved = parseItem(`${header}+18 to maximum Life\n{fractured}+34 to maximum Mana\n{desecrated}+11% to Fire Resistance`);

const unmarked = reconcileItemCopy(`${header}+18 to maximum Life\n+34 to maximum Mana\n+11% to Fire Resistance`, saved);
assert.equal(unmarked.status, "unchanged");
assert.deepEqual(unmarked.restored, []);
assert.deepEqual(parseItem(unmarked.text).explicitTags, [null, "fractured", "desecrated"], "Marks carry over to a plain copy");

const omitted = reconcileItemCopy(`${header}+18 to maximum Life`, saved);
assert.equal(omitted.status, "unchanged");
assert.deepEqual(omitted.restored, ["+34 to maximum Mana", "+11% to Fire Resistance"]);
assert.deepEqual(parseItem(omitted.text).explicits, saved.explicits);
assert.deepEqual(reconcileItemCopy(omitted.text, saved).restored, [], "Merging twice adds nothing");

// One tier up: changed, while the locked modifier missing from the copy stays
const upgraded = reconcileItemCopy(`${header}+30 to maximum Life\n+11% to Fire Resistance`, saved);
assert.equal(upgraded.status, "changed");
assert.deepEqual(upgraded.added, ["+30 to maximum Life"]);
assert.deepEqual(upgraded.removed, ["+18 to maximum Life"]);
assert.deepEqual(upgraded.restored, ["+34 to maximum Mana"]);

// A newly desecrated modifier
const plainSaved = parseItem(`${header}+18 to maximum Life`);
const desecrated = reconcileItemCopy(`${header}+18 to maximum Life\n+11% to Fire Resistance (desecrated)`, plainSaved);
assert.deepEqual(desecrated.added, ["+11% to Fire Resistance"]);

// An ordinary modifier that is gone is reported, never restored
const lost = reconcileItemCopy(`${header}+18 to maximum Life`, parseItem(`${header}+18 to maximum Life\n+9 to Strength`));
assert.deepEqual([lost.status, lost.restored, lost.removed], ["changed", [], ["+9 to Strength"]]);

// Same name is not proof: other item level, or a magic item with other rolls
assert.equal(reconcileItemCopy(`${header.replace("23", "40")}+18 to maximum Life`, saved), null);
const magic = header.replace("RARE", "MAGIC");
assert.equal(reconcileItemCopy(`${magic}+18 to maximum Life`, parseItem(`${magic}+18 to maximum Life\n{fractured}+9 to Strength`)), null);

assert.equal(parseItem(`${header}+18 to maximum Life\n--------\nFractured Item`).hasUnlistedFracture, true);

// Real in-game copy of a helmet that was forged after its PoB import. The game
// splits mana into two modifiers, PoB lists the total.
const helmet = `Item Class: Helmets
Rarity: Rare
Onslaught Corona
Iron Crown
--------
Armour: 28 (augmented)
Energy Shield: 14 (augmented)
--------
Requires: Level 13
--------
Item Level: 23
--------
{ Fractured Prefix Modifier "Healthy" (Tier: 9) — Life }
+26(20-29) to maximum Life
{ Prefix Modifier "Coelacanth's" (Tier: 6) — Mana, Armour, Energy Shield }
9(6-13)% increased Armour and Energy Shield
+7(6-8) to maximum Mana
{ Prefix Modifier "Azure" (Tier: 8) — Mana }
+27(25-34) to maximum Mana
{ Suffix Modifier "of the Starfish" (Tier: 5) — Life }
4.9(4.1-6) Life Regeneration per second
{ Suffix Modifier "of the Penguin" (Tier: 7) — Elemental, Cold, Resistance }
+13(11-15)% to Cold Resistance
{ Desecrated Suffix Modifier "of the Salamander" (Tier: 7) — Elemental, Fire, Resistance }
+11(11-15)% to Fire Resistance
--------
Fractured Item`;
const imported = parseItem(`${header}9% increased Armour and Energy Shield\n+18 to maximum Life\n+34 to maximum Mana\n+13% to Cold Resistance\n4.9 Life Regeneration per second\n{desecrated}+11% to Fire Resistance`);
const tags = parseItem(helmet).explicitTags;
assert.deepEqual([tags[0], tags[tags.length - 1]], ["fractured", "desecrated"]);
const forged = reconcileItemCopy(helmet, imported);
assert.deepEqual([forged.status, forged.added, forged.removed, forged.restored],
  ["changed", ["+26 to maximum Life"], ["+18 to maximum Life"], []]);
assert.equal(reconcileItemCopy(helmet, parseItem(forged.text)).status, "unchanged", "Copying it again after saving");
assert.deepEqual(combineModLines(["Adds 1 to 3 Fire Damage", "Adds 2 to 4 Fire Damage", "+1.5% to X", "-3% to X"]),
  ["Adds 3 to 7 Fire Damage", "-1.5% to X"]);

console.log("Special modifier tests passed.");
