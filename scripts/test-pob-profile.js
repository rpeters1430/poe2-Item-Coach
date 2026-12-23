// Run with: node scripts/test-pob-profile.js
// Regression: a PoB code without a guide was scored as the default Quarterstaff Monk.
"use strict";

const assert = require("node:assert/strict");
global.window = { currentPobbBuild: null };
global.GuideProgress = require("../src/guide-progress.js");
const { createPobProfile } = require("../src/app.js");
const Engine = require("../src/recommendation-engine.js");
const CoachData = require("../src/coach-data.js");

const item = (itemClass, base, mods = "") => `Item Class: ${itemClass}\nRarity: RARE\nTest Name\n${base}\n--------\n${mods}`;
const character = (className, mainSkill, weapon, extra = {}) => ({
  name: `Level 70 ${className} [PoB]`,
  stats: { level: 70, className, mainSkill, ...extra.stats },
  skillGroups: [{ name: mainSkill, supports: [] }, ...(extra.skills || []).map(name => ({ name, supports: [] }))],
  gear: extra.gear || [{ slot: weapon ? "weapon" : "belt", name: "Test Name" }],
  equippedGearText: [weapon, item("Belts", "Heavy Belt")].filter(Boolean).join("\n\n"),
});
const resolve = (build) => {
  const profile = createPobProfile(build);
  return { profile, archetype: Engine.resolveArchetype({ profile }), withCharacter: Engine.resolveArchetype({ profile, pobBuild: build }) };
};
const firstRule = (profile, line, category) => profile.statRules.find(rule => rule.category === category && rule.match.test(line));

const cases = [
  ["bow", character("Ranger", "Lightning Arrow", item("Bows", "Warmonger Bow")), "isBow", ["lightning"], "quiver"],
  ["crossbow", character("Mercenary", "Permafrost Bolts", item("Crossbows", "Tense Crossbow")), "isCrossbow", ["cold"], "weapon"],
  ["quarterstaff", character("Monk", "Ice Strike", item("Quarterstaves", "Long Quarterstaff")), "isQuarterstaff", ["cold"], "weapon"],
  ["caster", character("Sorceress", "Fireball", item("Wands", "Bone Wand")), "isSpell", ["fire"], "offhand"],
  ["minion", character("Witch", "Raise Zombie", item("Sceptres", "Rattling Sceptre")), "isMinion", [], "offhand"],
  ["mace the import calls just Weapons", character("Warrior", "Boneshatter", item("Weapons", "Smithing Hammer")), "isMelee", [], "offhand"],
];
for (const [name, build, flag, elements, slot] of cases) {
  const { profile, archetype, withCharacter } = resolve(build);
  assert.ok(archetype[flag], `${name}: overlay archetype`);
  assert.ok(withCharacter[flag], `${name}: health report archetype`);
  assert.ok(archetype.allowedSlots.includes(slot), `${name}: ${slot} is allowed`);
  assert.ok(profile.slots.includes(slot), `${name}: ${slot} can be selected`);
  assert.deepEqual(["fire", "cold", "lightning", "chaos"].filter(key => profile.focus[key]), elements, `${name}: elements`);
  console.log(`  PASS: ${name} build is recognised without a guide`);
}

const utility = resolve(character("Sorceress", "Spark", item("Wands", "Bone Wand"), { skills: ["Skeletal Sniper", "Frost Bomb", "Ice Strike"] }));
assert.ok(utility.withCharacter.isSpell && !utility.withCharacter.isMinion && !utility.withCharacter.isQuarterstaff);
assert.equal(utility.profile.focus.cold, false);
console.log("  PASS: utility skills do not change the build");

const caster = utility.profile;
assert.ok(firstRule(caster, "80% increased Spell Damage", "synergy").points > 0);
assert.ok(firstRule(caster, "+3 to Level of all Spell Skills", "synergy").points > 0);
assert.ok(firstRule(caster, "Adds 5 to 90 Lightning damage to Attacks", "synergy").points < 0);
const bow = resolve(cases[0][1]).profile;
assert.ok(firstRule(bow, "80% increased Spell Damage", "synergy").points < 0);
assert.ok(firstRule(bow, "Adds 5 to 90 Lightning damage to Attacks", "synergy").points > 0);
console.log("  PASS: spell stats count for casters and not for bows");

const unarmed = resolve(character("Monk", "Ice Strike", "", { gear: ["helmet", "gloves", "boots"].map(slot => ({ slot, name: "X" })) }));
assert.ok(unarmed.archetype.isUnarmed && !unarmed.archetype.isQuarterstaff);
const poison = resolve(character("Ranger", "Bow Shot", item("Bows", "Shortbow"), { stats: { hitDps: 80, poisonDps: 140 } })).profile;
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
