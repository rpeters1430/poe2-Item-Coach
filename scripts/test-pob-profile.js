// Run with: node scripts/test-pob-profile.js
// A PoB code without a guide must give a profile for that character.
"use strict";

const assert = require("node:assert/strict");
global.window = { currentPobbBuild: null };
global.GuideProgress = require("../src/guide-progress.js");
const { createPobProfile } = require("../src/app.js");
const CoachData = require("../src/coach-data.js");

const item = (itemClass, base, mods = "") => `Item Class: ${itemClass}\nRarity: RARE\nTest Name\n${base}\n--------\n${mods}`;
const character = (className, mainSkill, weapon, extra = {}) => ({
  name: `Level 70 ${className} [PoB]`,
  stats: { level: 70, className, mainSkill, ...extra.stats },
  skillGroups: [{ name: mainSkill, supports: [] }, ...(extra.skills || []).map(name => ({ name, supports: [] }))],
  gear: extra.gear || [{ slot: weapon ? "weapon" : "belt", name: "Test Name" }],
  equippedGearText: [weapon, item("Belts", "Heavy Belt")].filter(Boolean).join("\n\n"),
});
const cases = [
  ["bow", character("Ranger", "Lightning Arrow", item("Bows", "Warmonger Bow")), "bow", ["lightning"], "quiver"],
  ["crossbow", character("Mercenary", "Permafrost Bolts", item("Crossbows", "Tense Crossbow")), "crossbow", ["cold"], "weapon"],
  ["quarterstaff", character("Monk", "Ice Strike", item("Quarterstaves", "Long Quarterstaff")), "quarterstaff", ["cold"], "weapon"],
  ["caster", character("Sorceress", "Fireball", item("Wands", "Bone Wand")), "spell", ["fire"], "offhand"],
  ["minion", character("Witch", "Raise Zombie", item("Sceptres", "Rattling Sceptre")), "minion", [], "offhand"],
  ["mace the import calls just Weapons", character("Warrior", "Boneshatter", item("Weapons", "Smithing Hammer")), "melee", [], "offhand"],
];
for (const [name, build, flag, elements, slot] of cases) {
  const profile = createPobProfile(build);
  assert.ok(profile.focus[flag], `${name}: focus`);
  assert.ok(profile.slots.includes(slot), `${name}: ${slot} can be selected`);
  assert.deepEqual(["fire", "cold", "lightning", "chaos"].filter(key => profile.focus[key]), elements, `${name}: elements`);
  console.log(`  PASS: ${name} build is recognised without a guide`);
}

const utility = createPobProfile(character("Sorceress", "Spark", item("Wands", "Bone Wand"), { skills: ["Skeletal Sniper", "Frost Bomb", "Ice Strike"] }));
assert.ok(utility.focus.spell && !utility.focus.minion && !utility.focus.quarterstaff);
assert.equal(utility.focus.cold, false);
console.log("  PASS: utility skills do not change the build");

const bow = createPobProfile(cases[0][1]);

const unarmed = createPobProfile(character("Monk", "Ice Strike", "", { gear: ["helmet", "gloves", "boots"].map(slot => ({ slot, name: "X" })) }));
assert.ok(unarmed.focus.unarmed && !unarmed.focus.quarterstaff);
const poison = createPobProfile(character("Ranger", "Bow Shot", item("Bows", "Shortbow"), { stats: { hitDps: 80, poisonDps: 140 } }));
assert.ok(poison.focus.poison && poison.focus.chaos);
assert.ok(createPobProfile({}).slots.length, "an empty import still gives a usable profile");
console.log("  PASS: unarmed, poison and incomplete characters");

for (const [level, key] of [[20, "leveling"], [50, "earlyMaps"], [70, "endgame"]]) {
  const match = Object.entries(bow.stages).find(([, stage]) => level >= stage.minLevel && level <= stage.maxLevel);
  assert.equal(match[0], key);
}
console.log("  PASS: the stage follows the character's level");

const saved = JSON.parse(JSON.stringify({ importedProfile: bow, pobbBuild: cases[0][1], playerLevel: "70", stage: "endgame" }));
const coach = CoachData.character(saved);
assert.equal(coach.guide, null);
assert.match(coach.warnings.join(" "), /No build guide/);
console.log("  PASS: the character is not reported as a guide");
