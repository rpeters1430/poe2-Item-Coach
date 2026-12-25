// Run with: node scripts/test-monk-quarterstaff.js
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

// Mock window for app.js
global.window = {
  currentPobbBuild: null,
};

const {
  inferBuildFocus,
  getAllowedSlotsForFocus,
} = require("../src/app.js");

// Extract helper functions from source files safely without booting Electron / DOM
const mainCode = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
const overlayCode = fs.readFileSync(path.join(__dirname, "../src/overlay-renderer.js"), "utf8");

function extractFunction(code, name) {
  const regex = new RegExp(`function\\s+${name}\\s*\\([\\s\\S]*?\\n}`);
  const match = code.match(regex);
  if (!match) throw new Error(`Could not find function ${name}`);
  return match[0];
}

const mainSandbox = {};
vm.createContext(mainSandbox);
vm.runInContext(`
${extractFunction(mainCode, "inferSlotFromItemName")}
${extractFunction(mainCode, "pobSlotToCoachSlot")}
${extractFunction(mainCode, "inferSlotFromPobText")}
${extractFunction(mainCode, "itemClassForSlot")}
`, mainSandbox);

const {
  inferSlotFromItemName,
  pobSlotToCoachSlot,
  inferSlotFromPobText,
  itemClassForSlot,
} = mainSandbox;

const { parseItem, inferSlot } = require("../src/parser.js");
const overlaySandbox = { parseItem, inferSlot };
vm.createContext(overlaySandbox);
vm.runInContext(`
${extractFunction(overlayCode, "splitItems")}
${extractFunction(overlayCode, "itemIdentity")}
${extractFunction(overlayCode, "sameItemIdentity")}
${extractFunction(overlayCode, "findSavedGearEntry")}
${overlayCode.match(/function uncutGemLevel[\s\S]*?\/\/ ─── Coach panel/)[0].replace(/\/\/ ─── Coach panel[\s\S]*$/, "")}
`, overlaySandbox);

const {
  itemIdentity,
  sameItemIdentity,
  findSavedGearEntry,
  gemCoachPlan,
  splitItems,
} = overlaySandbox;

console.log("Running Monk Quarterstaff Test Suite...\n");

// ─── Test 1: inferBuildFocus Detection & Slot Isolation ─────────────────────
console.log("1. Testing inferBuildFocus...");
{
  const monkFocus = inferBuildFocus("Quarterstaff Monk Leveling Guide");
  assert.equal(monkFocus.quarterstaff, true, "Quarterstaff should be detected");
  assert.equal(monkFocus.monk, true, "Monk should be detected");
  assert.equal(monkFocus.melee, true, "Melee should be detected");
  assert.equal(monkFocus.attack, true, "Attack should be detected");
  assert.equal(monkFocus.bow, false, "Bow must be false for Quarterstaff build");
  assert.equal(monkFocus.quiver, false, "Quiver must be false for Quarterstaff build");
  assert.equal(monkFocus.crossbow, false, "Crossbow must be false for Quarterstaff build");

  // Even if guide text contains projectile phrases like "Deflect Projectiles" or "one-shot"
  const trickyMonkText = "Quarterstaff Strike Monk. Deflect Projectiles with evasive step. Avoid one-shot mechanics.";
  const trickyMonkFocus = inferBuildFocus(trickyMonkText);
  assert.equal(trickyMonkFocus.quarterstaff, true);
  assert.equal(trickyMonkFocus.bow, false, "Loose projectile words must not trigger bow on Quarterstaff build");
  assert.equal(trickyMonkFocus.quiver, false, "Quiver must not trigger on Quarterstaff build");

  // Unarmed monk
  const unarmedFocus = inferBuildFocus("Way of the Stonefist Monk");
  assert.equal(unarmedFocus.unarmed, true);
  assert.equal(unarmedFocus.bow, false);
  assert.equal(unarmedFocus.quiver, false);

  // Bow build
  const bowFocus = inferBuildFocus("0.5 Ice Shot Deadeye Leveling Guide");
  assert.equal(bowFocus.bow, true);
  assert.equal(bowFocus.quiver, true);
  assert.equal(bowFocus.quarterstaff, false);

  console.log("  PASS: inferBuildFocus correctly isolates Monk / Quarterstaff from Bow / Quiver");
}

// ─── Test 2: getAllowedSlotsForFocus ─────────────────────────────────────────
console.log("2. Testing getAllowedSlotsForFocus...");
{
  const monkFocus = { quarterstaff: true, monk: true, melee: true, attack: true, bow: false, quiver: false };
  const monkSlots = getAllowedSlotsForFocus(monkFocus);
  assert.ok(monkSlots.includes("weapon"), "Quarterstaff uses weapon");
  assert.ok(!monkSlots.includes("quiver"), "Quarterstaff must NOT include quiver");
  assert.ok(!monkSlots.includes("offhand"), "Quarterstaff must NOT include offhand");

  const unarmedFocus = { unarmed: true, monk: true, melee: true, attack: true, bow: false, quiver: false };
  const unarmedSlots = getAllowedSlotsForFocus(unarmedFocus);
  assert.ok(!unarmedSlots.includes("weapon"), "Unarmed must NOT include weapon");
  assert.ok(!unarmedSlots.includes("quiver"), "Unarmed must NOT include quiver");
  assert.ok(!unarmedSlots.includes("offhand"), "Unarmed must NOT include offhand");

  const bowFocus = { bow: true, quiver: true, attack: true };
  const bowSlots = getAllowedSlotsForFocus(bowFocus);
  assert.ok(bowSlots.includes("weapon"));
  assert.ok(bowSlots.includes("quiver"));

  console.log("  PASS: getAllowedSlotsForFocus prevents illegal offhand/quiver slots");
}

// ─── Test 3: PoB Slot & Text Helpers ─────────────────────────────────────────
console.log("3. Testing PoB slot and text helpers in main.js...");
{
  assert.equal(pobSlotToCoachSlot("Weapon 1"), "weapon");
  assert.equal(pobSlotToCoachSlot("Weapon 2"), "offhand", "Weapon 2 should map to offhand, not quiver");
  assert.equal(pobSlotToCoachSlot("Quiver"), "quiver");
  assert.equal(pobSlotToCoachSlot("Shield"), "offhand");

  assert.equal(inferSlotFromItemName("Gnarled Quarterstaff"), "weapon");
  assert.equal(inferSlotFromItemName("Iron Mask"), "helmet");
  assert.equal(inferSlotFromItemName("Silk Robe"), "body");
  assert.equal(inferSlotFromItemName("Embossed Boots"), "boots");
  assert.equal(inferSlotFromItemName("Studded Belt"), "belt");
  assert.equal(inferSlotFromItemName("Broadhead Quiver"), "quiver");
  assert.equal(inferSlotFromItemName("Round Shield"), "offhand");

  // Base types confirmed against poe2db.tw's own item-class pages (2026-09-07) —
  // these previously returned null because the keywords below were missing.
  assert.equal(inferSlotFromItemName("Wooden Club"), "weapon");
  assert.equal(inferSlotFromItemName("Oak Greathammer"), "weapon");
  assert.equal(inferSlotFromItemName("Kalguuran Forgehammer"), "weapon");
  assert.equal(inferSlotFromItemName("Warpick"), "weapon");
  assert.equal(inferSlotFromItemName("Aberrant Sledge"), "weapon");
  assert.equal(inferSlotFromItemName("Hardwood Spear"), "weapon");
  assert.equal(inferSlotFromItemName("Heartwood Shortbow"), "weapon");
  assert.equal(inferSlotFromItemName("Trarthan Cannon"), "weapon");
  assert.equal(inferSlotFromItemName("Runic Fork"), "weapon");
  assert.equal(inferSlotFromItemName("Morning Star"), "weapon");
  assert.equal(inferSlotFromItemName("Felled Greatclub"), "weapon");
  assert.equal(inferSlotFromItemName("Crescent Targe"), "offhand");
  assert.equal(inferSlotFromItemName("Glacial Fortress"), "offhand");
  assert.equal(inferSlotFromItemName("Venerable Defender"), "offhand");
  assert.equal(inferSlotFromItemName("Wicker Tiara"), "helmet");
  assert.equal(inferSlotFromItemName("Ancient Visor"), "helmet");
  assert.equal(inferSlotFromItemName("Grand Visage"), "helmet");
  assert.equal(inferSlotFromItemName("Bone Raiment"), "body");
  assert.equal(inferSlotFromItemName("Corvus Mantle"), "body");
  assert.equal(inferSlotFromItemName("Grand Regalia"), "body");
  assert.equal(inferSlotFromItemName("Waxed Jacket"), "body");
  assert.equal(inferSlotFromItemName("Primal Markings"), "body");
  assert.equal(inferSlotFromItemName("Rope Cuffs"), "gloves");
  assert.equal(inferSlotFromItemName("Gauze Wraps"), "gloves");
  assert.equal(inferSlotFromItemName("Grand Manchettes"), "gloves");
  assert.equal(inferSlotFromItemName("Straw Sandals"), "boots");
  assert.equal(inferSlotFromItemName("Braced Sabatons"), "boots");
  assert.equal(inferSlotFromItemName("Ancient Leggings"), "boots");
  assert.equal(inferSlotFromItemName("Grand Cuisses"), "boots");
  // Jewel/Tablet/Relic base types legitimately have no coach slot — must stay null.
  assert.equal(inferSlotFromItemName("Diamond"), null);
  assert.equal(inferSlotFromItemName("Timeless Jewel"), null);
  assert.equal(inferSlotFromItemName("Ritual Tablet"), null);
  assert.equal(inferSlotFromItemName("Seal Relic"), null);

  // Found during final whole-branch review: generic material words ("plate",
  // "mail", "shield") were stealing matches from more specific slot nouns
  // checked later in the chain. Confirmed against real page data.
  assert.equal(inferSlotFromItemName("Plate Belt"), "belt");
  assert.equal(inferSlotFromItemName("Mail Belt"), "belt");
  assert.equal(inferSlotFromItemName("Plate Gauntlets"), "gloves");
  assert.equal(inferSlotFromItemName("Ringmail Gauntlets"), "gloves");
  assert.equal(inferSlotFromItemName("Mail Sabatons"), "boots");
  assert.equal(inferSlotFromItemName("Shielded Helm"), "helmet");
  assert.equal(inferSlotFromItemName("Veridical Chain"), "amulet");
  assert.equal(inferSlotFromItemName("Tethering Bands"), null, "no confirmed correct slot for this base type — null is the safe answer, not a guess");

  assert.equal(inferSlotFromPobText("Item Class: Quarterstaves\nPlain Quarterstaff"), "weapon");
  assert.equal(inferSlotFromPobText("Item Class: Shields\nRound Shield"), "offhand");

  assert.equal(itemClassForSlot("weapon", "Gnarled Quarterstaff"), "Quarterstaves");
  assert.equal(itemClassForSlot("weapon", "Iron Staff"), "Staves");
  assert.equal(itemClassForSlot("weapon", "Composite Bow"), "Bows");
  assert.equal(itemClassForSlot("offhand", "Round Shield"), "Shields");

  const originalRing = { raw: "Unique ID: abc-123", names: ["Doom Circle", "Ruby Ring"] };
  const upgradedRing = { raw: "Unique ID: ABC-123", names: ["Doom Circle", "Ruby Ring"] };
  const otherRing = { raw: "Unique ID: xyz-789", names: ["Doom Circle", "Ruby Ring"] };
  assert.equal(itemIdentity(originalRing), "id:abc-123");
  assert.equal(sameItemIdentity(originalRing, upgradedRing), true, "Crafted item should retain its equipped identity");
  assert.equal(sameItemIdentity(originalRing, otherRing), false, "Same-named gear with a different Unique ID must stay separate");
  assert.equal(sameItemIdentity(originalRing, { raw: "", names: ["Doom Circle", "Ruby Ring"] }), true, "In-game copies have no Unique ID and match an import by name");

  const importedArmour = "Item Class: Body Armours\nRarity: MAGIC\nThorny Rusted Cuirass of the Whelpling\nArmour: 45\n--------\n+7% to Fire Resistance";
  const importedRing = "Item Class: Rings\nRarity: RARE\nDoom Circle\nRuby Ring\n--------\n+10 to maximum Life";
  const savedChunks = splitItems(`${importedArmour}\n\n${importedRing}`);
  assert.equal(savedChunks.length, 2);
  assert.match(savedChunks[0], /^Item Class: Body Armours/);
  assert.equal(inferSlot(parseItem(savedChunks[0])), "body", "Imported Body Armour must retain its class header in the overlay");

  const equipmentFixtures = [
    ["Weapons", "Doom Spire", "Rusted Sword", "weapon-1"],
    ["Weapons", "Rage Bite", "Broad Axe", "weapon-2"],
    ["Shields", "Victory Guard", "Painted Tower Shield", "offhand-shield"],
    ["Quivers", "Havoc Flight", "Fire Quiver", "offhand-quiver"],
    ["Helmets", "Gale Brow", "Iron Mask", "helmet"],
    ["Body Armours", "Hale Mantle", "Rusted Cuirass", "body"],
    ["Gloves", "Viper Fist", "Rawhide Gloves", "gloves"],
    ["Boots", "Storm Pace", "Laced Boots", "boots"],
    ["Amulets", "Victory Heart", "Amber Amulet", "amulet"],
    ["Rings", "Doom Circle", "Ruby Ring", "ring-1"],
    ["Rings", "Havoc Loop", "Sapphire Ring", "ring-2"],
    ["Belts", "Fate Strap", "Utility Belt", "belt"],
    ["Charms", "Thawing Charm", "Thawing Charm", "charm-1"],
    ["Charms", "Dousing Charm", "Dousing Charm", "charm-2"],
    ["Charms", "Grounding Charm", "Grounding Charm", "charm-3"],
    ["Flasks", "Grand Life Flask", "Grand Life Flask", "life-flask"],
    ["Flasks", "Grand Mana Flask", "Grand Mana Flask", "mana-flask"],
  ].map(([itemClass, name, base, id]) => `Item Class: ${itemClass}\nRarity: Rare\n${name}\n${base}\nUnique ID: ${id}\n--------\n+10 to maximum Life`);
  const fullImportedSet = equipmentFixtures.join("\n\n");
  for (const fixture of equipmentFixtures) {
    const copied = parseItem(fixture);
    const slot = inferSlot(copied);
    const found = findSavedGearEntry(fullImportedSet, slot, copied);
    assert.ok(found, `Overlay should find imported ${copied.names[0]}`);
    assert.equal(itemIdentity(found.item), itemIdentity(copied), `Overlay should match the exact ${copied.names[0]} record`);
  }

  const gemPlan = gemCoachPlan(
    { slot: "uncut_support", names: ["Uncut Support Gem (Level 3)"], raw: "" },
    { source: "mobalytics", stages: { campaign: { label: "Campaign", data: { skills: [{ name: "Storm Wave", supports: ["Rage II", "Lightning Attunement"] }] } } } },
    "campaign",
    { skillGroups: [{ name: "Storm Wave", level: 8, supports: ["Lightning Attunement"] }] }
  );
  assert.deepEqual(JSON.parse(JSON.stringify(gemPlan.recommendations)), [{
    gem: "Rage II",
    forSkill: "Storm Wave",
    reason: "Recommended by the current Mobalytics stage and not found in the current PoB setup.",
  }]);

  console.log("  PASS: PoB slot helpers properly distinguish quarterstaves, staves, and shields");
}

console.log("\nAll Monk Quarterstaff tests passed successfully! 🎉");
