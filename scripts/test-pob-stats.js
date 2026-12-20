// Run with: node scripts/test-pob-stats.js
// Regression: raw PoB / poe.ninja codes imported without life, DPS, resists or Spirit.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const mainCode = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(["decodeXmlEntities", "parseTagAttributes", "parseNumberText", "extractAttributesFromDecodedPob",
  "campaignResistPenalty", "splitDps", "extractMainSkillFromXml", "extractPlayerStatsFromXml", "extractPobStatsFromXml", "mergePobbResults"]
  .map(name => mainCode.match(new RegExp(`function ${name}\\s*\\([\\s\\S]*?\\n}`))[0]).join("\n"), sandbox);

const values = {
  Life: 495, EnergyShield: 30, Mana: 248, TotalEHP: 425.04, FullDPS: 0, CombinedDPS: 81.57, HitChance: 69,
  FireResist: -31, FireResistOverCap: 0, ColdResist: -28, LightningResist: -34, ChaosResist: 0,
  Spirit: 1, SpiritUnreserved: -29, Str: 38, Dex: 49, Int: 25,
};
const xml = (level, config = "", overrides = {}) => `<PathOfBuilding2>
<Build ascendClassName="None" className="Warrior" level="${level}">
${Object.entries({ ...values, ...overrides }).map(([k, v]) => `<PlayerStat stat="${k}" value="${v}"/>`).join("\n")}
</Build><Config>${config}<Placeholder name="enemyLevel" number="82"/></Config></PathOfBuilding2>`;
const stats = (...args) => JSON.parse(JSON.stringify(sandbox.extractPobStatsFromXml(xml(...args))));

const leveling = stats(25);
assert.equal(leveling.name, "Level 25 Warrior [PoB]");
assert.deepEqual([leveling.life, leveling.es, leveling.eHP, leveling.dps, leveling.str], [495, 30, 425, 82, 38]);
assert.deepEqual(leveling.resistances, { fire: 19, cold: 22, lightning: 16, chaos: 0 });
assert.equal(leveling.hitChance, undefined, "level 82 hit chance must not drive level 25 advice");
assert.equal(leveling.pobHitChance, 69);
assert.equal(leveling.spirit, 30);
assert.equal(leveling.pobNotes.length, 3);
console.log("  PASS: campaign character gets corrected stats");

const endgame = stats(90, "", { FireResist: 75, FireResistOverCap: 12, Spirit: 100, SpiritUnreserved: 5 });
assert.equal(endgame.resistances.fire, 75);
assert.equal(endgame.hitChance, 69);
assert.equal(endgame.spirit, 100);
assert.equal(endgame.pobNotes, undefined);
assert.equal(stats(25, '<Input name="resistancePenalty" number="-10"/>').resistances.fire, -31);
assert.equal(stats(25, '<Input name="enemyLevel" number="25"/>').hitChance, 69);
assert.equal(stats(25, "", { FireResist: 70 }).resistances.fire, 75, "correction stops at the cap");
console.log("  PASS: endgame and explicitly configured values are left alone");

const merged = sandbox.mergePobbResults({ stats: leveling }, { stats: { life: null, hitChance: 69, speed: 1.7 } });
assert.equal(merged.stats.life, 495);
assert.equal(merged.stats.speed, 1.7);
assert.equal("hitChance" in merged.stats, false);
console.log("  PASS: blank pobb.in page values do not erase decoded stats");

const poison = stats(25, "", { TotalDPS: 87.6, WithPoisonDPS: 230.4, CombinedDPS: 230.4, TotalDot: 0 });
assert.deepEqual([poison.dps, poison.hitDps, poison.poisonDps, poison.bleedDps], [230, 88, 143, null]);
assert.equal(stats(25, "", { TotalDPS: 50, PoisonDPS: 12 }).poisonDps, 12);
console.log("  PASS: hit DPS and poison DPS are kept apart");

const skillsXml = `<PathOfBuilding2><Build level="19" mainSocketGroup="2"></Build><Skills activeSkillSet="1"><SkillSet id="1">
<Skill enabled="true"><Gem nameSpec="Bow Shot" skillId="BowShotPlayer"/></Skill>
<Skill enabled="true"><Gem nameSpec="Bursting Plague" skillId="SupportBurstingPlaguePlayer"/><Gem nameSpec="Poisonburst Arrow" skillId="PoisonBurstArrowPlayer"/></Skill>
</SkillSet></Skills></PathOfBuilding2>`;
assert.equal(sandbox.extractMainSkillFromXml(skillsXml), "Poisonburst Arrow");
console.log("  PASS: the skill PoB calculated DPS for is named");
