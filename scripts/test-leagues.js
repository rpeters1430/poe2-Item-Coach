// Run with: node scripts/test-leagues.js
// Covers PoE2 1.0 league names, poe.ninja price parsing, and 1.0 item classes.
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { DEFAULT_LEAGUE, VALID_LEAGUES, normalizeLeague, tradeLeague } = require("../src/leagues.js");
const { parseItem } = require("../src/parser.js");
const { resolveArchetype, getStageBaseline } = require("../src/recommendation-engine.js");

assert.equal(normalizeLeague(""), DEFAULT_LEAGUE);
for (const league of VALID_LEAGUES) assert.equal(normalizeLeague(league), league);
assert.equal(normalizeLeague("conquerors of wraeclast"), DEFAULT_LEAGUE);
assert.equal(normalizeLeague("poe2/Forbidden Rites"), DEFAULT_LEAGUE);
assert.equal(normalizeLeague("poe2/Forbidden Rites Hardcore Solo Self-Found"), "poe2/HC SSF Conquerors of Wraeclast");
assert.equal(normalizeLeague("poe2/Hardcore Solo Self-Found"), "poe2/Hardcore");
assert.equal(tradeLeague("poe2/HC SSF Conquerors of Wraeclast"), "poe2/HC Conquerors of Wraeclast");
assert.equal(tradeLeague("poe2/SSF Conquerors of Wraeclast"), DEFAULT_LEAGUE);
console.log("  PASS: league names, retired leagues, and SSF trade mapping");

const html = fs.readFileSync(path.join(__dirname, "../src/settings.html"), "utf8");
const options = [...html.matchAll(/<option value="(poe2\/[^"]+)"/g)].map(m => m[1]);
assert.deepEqual([...new Set(options)].sort(), [...VALID_LEAGUES].sort());
console.log("  PASS: settings dropdowns match leagues.js");

const mainCode = fs.readFileSync(path.join(__dirname, "../src/main.js"), "utf8");
const sandbox = {};
vm.createContext(sandbox);
vm.runInContext(mainCode.match(/function parseNinjaPrices\([\s\S]*?\n}/)[0], sandbox);
const prices = sandbox.parseNinjaPrices({
  core: { primary: "divine", rates: { exalted: 50, chaos: 20 } },
  lines: [{ name: "Agnar", primaryValue: 2 }, { name: "Agnar", primaryValue: 0.5 }, { name: "Broken" }],
});
assert.equal(Object.keys(prices).length, 1);
assert.deepEqual({ ...prices.agnar }, { name: "Agnar", exalted: 25, chaos: 10, divine: 0.5, variant: null });
assert.equal(Object.keys(sandbox.parseNinjaPrices({})).length, 0);
console.log("  PASS: poe.ninja PoE2 price parsing");

vm.runInContext(["normalizeStatText", "buildTradeFilters"].map(name =>
  mainCode.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}`))[0]).join("\n"), sandbox);
const filters = sandbox.buildTradeFilters(["+30 to maximum Life"], new Map([["# to maximum life", "explicit.life"]]));
assert.equal(filters[0]?.id, "explicit.life");
assert.equal(filters[0].value.min, 27);
console.log("  PASS: signed mods match trade stats");

const classes = {
  "Tower Shields": "offhand", "Crest Shields": "offhand", Targes: "offhand", Bucklers: "offhand", Foci: "offhand",
  "One Hand Swords": "weapon", "Two Hand Swords": "weapon", Daggers: "weapon", Claws: "weapon",
  Traps: "weapon", Spears: "weapon", Flails: "weapon", Talismans: "weapon",
};
for (const [itemClass, slot] of Object.entries(classes)) {
  const item = parseItem(`Item Class: ${itemClass}\nRarity: Rare\nDoom Song\nSome Base\n--------\nItem Level: 60\n`);
  assert.equal(item.slot, slot, itemClass);
}
console.log("  PASS: 1.0 item classes map to slots");

assert.equal(getStageBaseline(54).actName, "Act 5");
assert.equal(getStageBaseline(61).actName, "Act 6");
assert.equal(resolveArchetype({ profile: { name: "Fire Trap Shadow" } }).hasOffhand, false);
console.log("  PASS: Acts 5-6 and two-handed traps");
