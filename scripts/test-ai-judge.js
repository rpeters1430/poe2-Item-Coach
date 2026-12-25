// Run with: node scripts/test-ai-judge.js
// The AI decides; these tests cover what it is told and how its answer is checked.
"use strict";

const assert = require("node:assert/strict");
const Judge = require("../src/ai-judge.js");
const { PROVIDERS, currentModel, askProvider } = require("../src/ai-providers.js");

const item = (itemClass, name, base, lines, extra = "") => `Item Class: ${itemClass}\nRarity: Rare\n${name}\n${base}\n--------\n${extra}Item Level: 60\n--------\n${lines.join("\n")}`;
const ringA = item("Rings", "Doom Circle", "Ruby Ring", ["+20% to Fire Resistance", "+15 to Strength"]);
const ringB = item("Rings", "Havoc Loop", "Iron Ring", ["+30 to maximum Life"]);
const boots = item("Boots", "Storm Pace", "Iron Greaves", ["20% increased Movement Speed"], "Requires: Level 20, 45 Str\n--------\n");
const candidate = item("Rings", "Gale Band", "Sapphire Ring", ["+25% to Cold and Lightning Resistances", "+12 to maximum Life"]);
const session = {
  playerLevel: "40", playerStr: "50", playerDex: "60", playerInt: "20",
  fullGearText: [ringA, ringB, boots].join("\n\n"),
  pobbBuild: {
    stats: { level: 40, resistances: { fire: 30, cold: 10, lightning: 5, chaos: 0 } },
    skillGroups: [{ name: "Ice Strike", level: 9, supports: ["Rage II"] }],
    equippedGearText: [ringA, boots].join("\n\n"), // Havoc Loop was equipped later
  },
};
const evidence = Judge.itemEvidence(session, candidate);

assert.deepEqual(evidence.swaps.map(swap => swap.replaces), ["ring-1", "ring-2"]);
assert.deepEqual(evidence.swaps[0].facts, [
  "Fire resistance: 30% → 10%", "Cold resistance: 10% → 35%", "Lightning resistance: 5% → 30%",
  "Flat life from this slot: 0 → 12", "Strength: 50 → 35", "Storm Pace needs 45 Strength and could no longer be worn",
]);
assert.ok(!evidence.swaps[1].facts.some(fact => fact.startsWith("Fire")));
console.log("  PASS: each possible swap is computed, including gear it would break");

const afterSwap = Judge.itemEvidence({ ...session, fullGearText: [ringA, candidate, boots].join("\n\n") }, ringB);
assert.ok(afterSwap.swaps[1].facts.includes("Cold resistance: 35% → 10%"), "gear equipped after the import counts");

const question = Judge.itemQuestion(evidence);
assert.match(question.user, /Ice Strike.*Rage II/);
assert.match(question.user, /Havoc Loop/);
assert.deepEqual(JSON.parse(question.user.replace("DATA:\n", "")), JSON.parse(JSON.stringify(evidence)), "the data is never cut off");
assert.doesNotMatch(question.user, /"(score|points|weight|fitScore)"/i);
assert.match(evidence.dataWarnings.join(" "), /Equipped since then: Havoc Loop/);
assert.doesNotMatch(JSON.stringify(Judge.itemEvidence({ ...session, apiKey: "secret-key" }, candidate)), /secret-key/);
console.log("  PASS: the question holds the player's data, complete and without scores or keys");

const bow = (name, damage) => item("Bows", name, "Test Bow", ["10% increased Attack Speed"], `Physical Damage: ${damage}\nAttacks per Second: 1.00\n--------\n`);
const compared = Judge.itemEvidence(session, bow("New", "40-60"), { currentText: bow("Old", "10-30") });
assert.equal(compared.swaps[0].facts[0], "Weapon damage per second: 20 → 50");
assert.equal(Judge.itemEvidence(null, candidate).swaps[0].replaces, "none", "works with nothing imported");
assert.throws(() => Judge.itemEvidence(session, "Hello"));
console.log("  PASS: weapons, hand-pasted comparisons and empty profiles");

const answer = {
  reason: "Cold and lightning are your weakest resistances.", verdict: "Equip", replaces: "ring-2", headline: "Swap out Havoc Loop", confidence: "high",
  gains: [{ stat: "Cold resistance: 10% → 35%", why: "Closer to the cap." }, { stat: "+99 to Spirit", why: "Invented." }],
  losses: [{ stat: "+30 to maximum Life", why: "Less life." }], lookFor: "Life and two resistances.", unknowns: [],
};
const checked = Judge.checkItemAnswer(answer, evidence);
assert.deepEqual([checked.verdict, checked.replaces, checked.gains.length, checked.losses.length], ["equip", "ring-2", 1, 1]);
assert.deepEqual([checked.removedClaims, checked.confidence], [1, "medium"], "an invented stat is removed and lowers confidence");
assert.equal(Judge.checkItemAnswer({ ...answer, replaces: "ring-9" }, evidence).replaces, null);
assert.equal(Judge.checkItemAnswer(answer, { ...evidence, unmetRequirements: ["level 60"] }).verdict, "later", "unusable items are never recommended to wear");
assert.throws(() => Judge.checkItemAnswer({ ...answer, verdict: "maybe" }, evidence));
assert.throws(() => Judge.checkItemAnswer(null, evidence));
console.log("  PASS: answers are checked against the data");

const plan = Judge.planEvidence(session);
const step = { title: "Raise lightning resistance", area: "Defence", slot: "ring", why: "It is 5%.", how: "Find a ring.", evidence: "\"lightning\":5" };
const checkedPlan = Judge.checkPlanAnswer({ summary: "S", steps: [step, { ...step, evidence: "Spirit is 0" }],
  health: [{ area: "Defence", state: "Weak", finding: "Low resistances." }, { area: "mood", state: "good", finding: "x" }],
  gear: [{ id: "ring-2", verdict: "Replace", reason: "Only life.", lookFor: "Resistances." }, { id: "helmet-1", verdict: "keep", reason: "Invented." }], notYet: [], unknowns: null }, plan);
assert.deepEqual(checkedPlan.steps.map(s => Boolean(s.evidence)), [true, false]);
assert.equal(checkedPlan.steps[0].area, "defence");
assert.deepEqual(checkedPlan.health, [{ area: "defence", state: "weak", finding: "Low resistances." }]);
assert.deepEqual(checkedPlan.gear.map(g => [g.id, g.name, g.verdict]), [["ring-1", "Doom Circle", null], ["ring-2", "Havoc Loop", "replace"], ["boots-1", "Storm Pace", null]], "every worn item is listed, invented ones are not");
assert.throws(() => Judge.checkPlanAnswer({ steps: [] }, plan));
assert.throws(() => Judge.planEvidence(null), /Import your character/, "an empty profile is not sent to the AI");
console.log("  PASS: plans are checked against the data");

// Strict schemas need every property required and no extras, at every level.
const strict = schema => {
  if (schema.type === "object") {
    assert.equal(schema.additionalProperties, false);
    assert.deepEqual(schema.required, Object.keys(schema.properties));
    Object.values(schema.properties).forEach(strict);
  } else if (schema.type === "array") strict(schema.items);
};
[Judge.ITEM_SCHEMA, Judge.PLAN_SCHEMA].forEach(strict);
assert.notEqual(Judge.questionKey(question, "a"), Judge.questionKey(question, "b"));

const json = JSON.stringify(answer);
const replies = {
  gemini: [{ candidates: [{ finishReason: "STOP", content: { parts: [{ text: "hm", thought: true }, { text: json }] } }] }, { candidates: [{ finishReason: "MAX_TOKENS", content: { parts: [{ text: json }] } }] }],
  openai: [{ status: "completed", output: [{ type: "reasoning" }, { type: "message", content: [{ type: "output_text", text: json }] }] }, { status: "incomplete", incomplete_details: { reason: "max_output_tokens" }, output: [] }],
  claude: [{ stop_reason: "end_turn", content: [{ type: "thinking", thinking: "" }, { type: "text", text: json }], usage: { input_tokens: 1, output_tokens: 2 } }, { stop_reason: "max_tokens", content: [{ type: "text", text: json.slice(0, 40) }] }],
};
(async () => {
  for (const [provider, [good, cutOff]] of Object.entries(replies)) {
    let sent;
    const settings = { provider, apiKey: "test-key" };
    const res = await askProvider(settings, question, { post: async (url, options) => { sent = { url, ...options }; return good; } });
    assert.deepEqual(res.answer, answer, provider);
    assert.ok(!sent.url.includes("test-key") && !JSON.stringify(sent.body).includes("test-key"), `${provider}: the key is only sent as a header`);
    assert.ok(JSON.stringify(sent.body).includes(JSON.stringify(Judge.ITEM_SCHEMA)), `${provider}: the schema is enforced`);
    await assert.rejects(askProvider(settings, question, { post: async () => cutOff }), /stopped before finishing/, provider);
  }
  assert.deepEqual(Object.keys(PROVIDERS), ["gemini", "openai", "claude"]);
  assert.equal(currentModel("gemini", "gemini-2.5-flash"), "gemini-3.8-flash", "retired models are replaced");
  assert.equal(currentModel("claude", "my-model"), "my-model");
  console.log("  PASS: all three providers, cut-off answers and retired models");
})().catch(err => { console.error(err); process.exit(1); });
