// Run with: node scripts/test-guide-progress.js
// The health report must compare the character with what the guide stage lists.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Guide = require("../src/guide-progress.js");
const Engine = require("../src/recommendation-engine.js");

const load = (file, names) => {
  const code = fs.readFileSync(path.join(__dirname, "../src", file), "utf8").replace(/\r/g, "");
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(names.map(name => code.match(new RegExp(`function ${name}\\s*\\([\\s\\S]*?\\n}`))[0]).join("\n"), sandbox);
  return sandbox;
};

const stage = (label, minLevel, inventory, skills, passiveNodes) => ({ data: { label, minLevel, inventory, skills, raw: { skills }, passiveNodes } });
const target = (slot, level, text, id = slot) => ({ id, slot, text, levelInterval: [level, 100] });
const gem = (id, level, ...supports) => ({ id: `Metadata/Items/Gems/SkillGem${id}`, level_interval: [level, 100], support_skills: supports.map(s => ({ id: `Metadata/Items/Gem/SupportGem${s}` })) });
const profile = { stages: {
  stage_0: stage("Act 2", 16, [
    target("weapon", 22, "Frenzied Talisman\n1. 50% increased Physical Damage\n2. +2 to Level of all Melee Skills"),
    target("boots", 16, "Bronze Greaves\n1. +11% to Lightning Resistance\n2. 15% increased Movement Speed"),
    target("ring", 8, "Ruby Ring\n1. Adds 1 to 13 Lightning Damage"),
    target("ring", 12, "Sapphire Ring\n1. +20% to Cold Resistance"),
    target("belt", 30, "Plate Belt\n1. +30 to maximum Life"),
    { slot: "helmet", text: "Life is good.", priorityOnly: true },
  ], [gem("BearMaul", 1, "MartialTempo", "ConcentratedEffect"), gem("WolfPounce", 6, "Crater", "BrutalityTwo"), gem("HeraldOfAsh", 10)], ["AscendancyWarrior1Start", "melee17", "marauder_brute_notable1"]),
  stage_1: stage("Act 3", 29, [target("weapon", 34, "Rabid Talisman\n1. 65% increased Physical Damage"), target("weapon", 1, "Amor Mandragora", "Weapon2")],
    [gem("BearMaul", 1), gem("ScavengedPlating", 10)], ["melee17", "marauder_brute_notable1", "rage14_"]),
} };
const item = (name, requiredLevel, ...lines) => ({ name, requiredLevel, lines: [name, ...lines] });
const report = Guide.build({
  profile, stageKey: "stage_0", playerLevel: 25,
  equipped: [
    { slot: "weapon", item: item("Dread Leash", 6, "Nettle Talisman", "{fractured}84% increased Physical Damage") },
    { slot: "boots", item: item("Spirit Trail", 8, "+12% to Fire Resistance") },
    { slot: "ring", item: item("Topaz Ring", 16, "+26% to Lightning Resistance") },
    { slot: "ring", item: item("Corruption Grip", 4, "Adds 1 to 3 Physical Damage to Attacks") },
  ],
  pobBuild: {
    skillGroups: [{ name: "Maul", supports: ["Rapid Attacks I", "Concentrated Area"] }, { name: "Pounce", supports: ["Fist of War I", "Brutality I"] }, { name: "Volcano", supports: [] }],
    passiveNodes: ["3936", "8881", "47175"],
  },
});

const [weapon, boots, ring1, ring2, belt] = report.gear;
assert.deepEqual(weapon.checks.map(c => c.state), ["met", "missing"]);
assert.equal(weapon.olderBase, true);
assert.deepEqual(boots.checks.map(c => c.state), ["met", "missing"], "any element satisfies a resistance target");
assert.deepEqual([ring1.itemName, ring1.checks[0].state], ["Corruption Grip", "low"]);
assert.deepEqual([ring2.itemName, ring2.status], ["Topaz Ring", "done"]);
assert.equal(belt.status, "later");
assert.equal(report.gear.length, 5, "generic priority notes are not guide items");
assert.match(report.steps[0], /^weapon: upgrade Dread Leash to a Frenzied Talisman.*Melee Skills/);
console.log("  PASS: gear is compared with the guide's stats");

assert.deepEqual(report.skills.map(s => s.state), ["done", "open", "missing"]);
assert.deepEqual(report.skills[1].supports.map(s => s.state), ["missing", "low"]);
assert.deepEqual(report.extraSkills, ["Volcano"]);
assert.deepEqual([report.passives.have, report.passives.total, report.passives.missingMajor], [1, 2, ["Brutal"]]);
assert.equal(report.passives.extraCount, 0, "a node from a later stage or the class start is not off plan");
assert.deepEqual([report.next.newSkills, report.next.newPassives], [["Scavenged Plating"], ["Unforgiving"]]);
assert.equal(report.next.gear[1].secondSet, true);
console.log("  PASS: skills, supports, passives and the next stage are compared");

assert.ok(Guide.guideBonus("+2 to Level of all Melee Skills", "weapon", profile.stages.stage_0.data).points > 0);
assert.equal(Guide.guideBonus("Adds 3 to 6 Cold Damage", "weapon", profile.stages.stage_0.data), null);
assert.equal(Guide.build({ profile: { stages: { a: { data: { inventory: [{ slot: "weapon", priorityOnly: true }] } } } }, stageKey: "a" }), null);

const mine = "Dread Leash\nNettle Talisman\n--------\nQuality: 20\n--------\n{fractured}84% increased Physical Damage\nAdds 8 to 9 Fire Damage\nAdds 3 to 6 Cold Damage\n5% increased Attack Speed";
const upgrade = "Doom Claw\nFrenzied Talisman\n--------\n70% increased Physical Damage";
assert.equal(Math.round(Guide.weaponDps(mine)), 63);
assert.equal(Math.round(Guide.weaponDps(upgrade)), 77);
assert.equal(Guide.weaponDps("Physical Damage: 40-60 (augmented)\nFire Damage: 10-20\nAttacks per Second: 1.50"), 97.5);
const score = text => Guide.weaponScore(text, profile.stages.stage_0.data, 25, { attack: true }).points;
assert.ok(score(upgrade) > score(mine), "a better base must beat a pile of small damage lines");
assert.equal(Guide.weaponScore(mine, null, 25, { minion: true }), null);
console.log("  PASS: weapons are scored on actual damage");

const main = load("main.js", ["itemClassForSlot"]);
assert.equal(main.itemClassForSlot("helmet", "Iron Crown\nEnergy Shield: 14"), "Helmets");
assert.equal(main.itemClassForSlot("weapon", "Nettle Talisman"), "Talismans");
const app = load("app.js", ["mapInventoryIdToSlot", "inferBuildFocus", "getAllowedSlotsForFocus"]);
assert.equal(app.mapInventoryIdToSlot("Weapon1", "Frenzied Talisman"), "weapon");
assert.equal(app.mapInventoryIdToSlot("Belt1", "Ornate Belt\nCharms gain 0.1 charges per Second"), "belt");
const focus = app.inferBuildFocus("Furious Slam Frenzied Talisman +11% to Cold Resistance, +5% to Fire and Lightning Resistances");
assert.deepEqual([focus.cold, focus.fire, focus.lightning, focus.talisman], [false, false, false, true]);
assert.equal(app.getAllowedSlotsForFocus(focus).includes("offhand"), false);
const archetype = Engine.resolveArchetype({ profile: { focus } });
assert.deepEqual([archetype.weaponLabel, archetype.hasOffhand], ["Talisman", false]);
console.log("  PASS: talismans, armour with Energy Shield and resistances are classified correctly");
