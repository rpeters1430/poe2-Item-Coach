// Run with: node scripts/test-mcp-server.js
// AI CLIs must get correct, read-only data and never an API key.
"use strict";

const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { handleLine, dataDir } = require("../src/mcp-server.js");
const { connectCommands } = require("../src/mcp-connect.js");

const stage = (label, minLevel, maxLevel, weapon, stat) => ({ data: {
  label, minLevel, maxLevel, passiveNodes: ["melee17"],
  inventory: [
    { id: "Weapon1", slot: "weapon", text: `${weapon}\n1. ${stat}`, levelInterval: [minLevel, 100] },
    { id: "Ring1", slot: "ring", text: "Ruby Ring\n1. +20% to Fire Resistance", levelInterval: [1, 100] },
    { id: "Ring2", slot: "ring", text: "Iron Ring\n1. +30 to maximum Life", levelInterval: [1, 100] },
  ],
  skills: [{ id: "SkillGemBearMaul", level_interval: [1, 100], support_skills: [] }],
} });
const weapon = (name, base, level, ...mods) => `Item Class: Talismans\nRarity: Rare\n${name}\n${base}\n--------\nRequires: Level ${level}, 60 Str\n--------\nItem Level: ${level}\n--------\n${mods.join("\n")}`;
const session = {
  playerLevel: "25", playerStr: "43", stage: "stage_0", league: "Test",
  fullGearText: `${weapon("Dread Leash", "Nettle Talisman", 6, "84% increased Physical Damage")}\n\nItem Class: Rings\nRarity: Rare\nGrip\nIron Ring\n--------\nItem Level: 4\n--------\n+12 to maximum Life`,
  importedProfile: { name: "Bear", focus: {}, stages: {
    stage_0: stage("Act 2 (16-28)", 16, 28, "Frenzied Talisman", "50% increased Physical Damage"),
    stage_1: stage("Act 3 (29-42)", 29, 42, "Rabid Talisman", "65% increased Physical Damage"),
  }, mobalytics: { creatorInstructions: ["Use Maul first."] } },
  pobbBuild: { stats: { level: 22, life: 500, resistances: { fire: 10, cold: 5, lightning: 0, chaos: 0 } }, skillGroups: [{ name: "Maul", supports: [] }], passiveNodes: ["3936"] },
};

const dir = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-mcp-"));
try {
  let id = 0;
  const rpc = (method, params) => handleLine(JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }), dir);
  const raw = (name, args) => rpc("tools/call", { name, arguments: args }).result;
  const call = (name, args) => {
    const result = raw(name, args);
    assert.ok(!result.isError, result.content[0].text);
    return JSON.parse(result.content[0].text);
  };

  assert.match(raw("get_character").content[0].text, /no saved build/);
  assert.equal(raw("get_character").isError, true);
  console.log("  PASS: a missing session is explained");

  fs.writeFileSync(path.join(dir, "session.json"), JSON.stringify(session));
  fs.writeFileSync(path.join(dir, "ai-settings.json"), JSON.stringify({ apiKey: "SECRET-KEY" }));

  assert.equal(rpc("initialize", { protocolVersion: "2025-06-18" }).result.protocolVersion, "2025-06-18");
  assert.equal(rpc("initialize", { protocolVersion: "2099-01-01" }).result.protocolVersion, "2025-11-25");
  assert.equal(rpc("server/discover").error.code, -32601, "newer clients fall back to initialize on this error");
  assert.equal(handleLine('{"jsonrpc":"2.0","method":"notifications/initialized"}', dir), null);
  assert.equal(handleLine("not json", dir).error.code, -32700);
  assert.equal(rpc("tools/call", { name: "nope" }).error.code, -32602);
  for (const { name } of rpc("prompts/list").result.prompts) assert.ok(rpc("prompts/get", { name }).result.messages.length);
  console.log("  PASS: protocol handshake, notifications and errors");

  const character = call("get_character");
  assert.equal(character.guide.currentStage, "Act 2 (16-28)");
  assert.equal(character.character.life, 500);
  assert.match(character.warnings.join(), /imported at level 22/);
  assert.ok(character.nextStepsFromGuide.some(step => /Frenzied Talisman/.test(step)));
  assert.equal(call("get_guide_progress").next.label, "Act 3 (29-42)");
  assert.deepEqual(call("get_equipped_items", { slot: "ring" }).map(i => i.name), ["Grip"]);
  assert.equal(call("get_guide_stage").skills[0].name, "Maul");
  assert.equal(call("get_guide_stage", { stage: "next" }).gear[0].name, "Rabid Talisman");
  assert.equal(call("get_guide_stage", { stage: "act 3" }).creatorNotes[0], "Use Maul first.");
  assert.match(raw("get_guide_stage", { stage: "act 9" }).content[0].text, /Stages: Act 2/);
  console.log("  PASS: character, gear and guide stages");

  assert.match(raw("check_item").content[0].text, /No copied item/);
  fs.writeFileSync(path.join(dir, "last-item.json"), JSON.stringify({ text: weapon("New", "Frenzied Talisman", 22, "60% increased Physical Damage"), copiedAt: "now" }));
  const check = call("check_item");
  assert.equal(check.item.guideTargets[0].stats[0].state, "met");
  assert.equal(check.equipped[0].name, "Dread Leash");
  assert.ok(check.item.damagePerSecond > check.equipped[0].damagePerSecond);
  assert.deepEqual(check.unmetRequirements, ["60 Strength (player has 43)"]);
  assert.equal(call("check_item", { item_text: "Item Class: Rings\nRarity: Rare\nA\nRuby Ring\n--------\nItem Level: 9\n--------\n+25% to Fire Resistance" }).item.guideTargets.length, 2);
  assert.equal(raw("check_item", { item_text: "hello" }).isError, true);
  console.log("  PASS: items are checked against the guide and equipped gear");

  const input = rpc("tools/list").result.tools.map((tool, i) => JSON.stringify({ jsonrpc: "2.0", id: i, method: "tools/call", params: { name: tool.name, arguments: {} } })).join("\n");
  const run = spawnSync(process.execPath, [path.join(__dirname, "../src/mcp-server.js")], { input: `${input}\n`, env: { ...process.env, POE2_COACH_DATA: dir }, encoding: "utf8" });
  const lines = run.stdout.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(run.status, 0, run.stderr);
  assert.equal(lines.length, 5);
  assert.ok(lines.every(line => line.result && !line.result.isError));
  assert.ok(!run.stdout.includes("SECRET-KEY"));
  assert.deepEqual(fs.readdirSync(dir).sort(), ["ai-settings.json", "last-item.json", "session.json"]);
  console.log("  PASS: runs over stdio, without API keys");
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}

assert.equal(dataDir({}, "linux", "/h"), path.join("/h", ".config", "poe2-gear-coach-overlay"));
const commands = options => Object.fromEntries(connectCommands(options).map(c => [c.id, c.text]));
const win = commands({ platform: "win32", execPath: "C:\\Program Files\\Coach.exe", srcDir: "C:\\app" });
assert.match(win.claude, /-- "C:\\Program Files\\Coach\.exe" /);
const image = commands({ platform: "linux", execPath: "/tmp/.mount_x/app", appImage: "/opt/PoE2 Gear Coach.AppImage", srcDir: "/tmp/.mount_x/src" });
assert.match(image.agy, /^agy mcp add --env ELECTRON_RUN_AS_NODE=1 poe2-coach -- '\/opt\/PoE2 Gear Coach\.AppImage' -e /);
assert.ok(!Object.values(image).join().includes(".mount_x"), "the AppImage mount path changes on every run");
console.log("  PASS: connection commands");
