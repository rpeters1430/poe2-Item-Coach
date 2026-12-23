/**
 * coach-data.js — Turns the saved session into compact reports for AI CLIs.
 *
 * Pure and read-only: callers pass the parsed session.json in. It never sees
 * ai-settings.json, so API keys cannot reach an AI client through here.
 */
"use strict";

const { parseItem } = require("./parser.js");
const GuideProgress = require("./guide-progress.js");
const RecommendationEngine = require("./recommendation-engine.js");

const SLOT_LABELS = { body: "Body Armour" };
const slotLabel = slot => SLOT_LABELS[slot] || slot.charAt(0).toUpperCase() + slot.slice(1);

function splitItems(text) {
  return String(text || "").replace(/\r/g, "").split(/\n(?=Item Class:)/i).map(chunk => chunk.trim()).filter(Boolean);
}

/** Parses item text into the shape guide-progress.js compares. */
function readItem(text) {
  const parsed = parseItem(text);
  return {
    slot: parsed.slot,
    parsed,
    item: {
      name: parsed.names[0] || "Unknown item",
      requiredLevel: parsed.reqLevel,
      lines: String(text).split(/\r?\n/).map(line => line.trim()).filter(Boolean),
      raw: String(text),
    },
  };
}

// A profile made from the character itself is not a guide to compare it with.
function hasGuide(profile) {
  return Boolean(profile) && profile.source !== "pob";
}

function readSession(session) {
  const profile = session?.importedProfile || null;
  const stages = Object.entries(profile?.stages || {}).filter(([, stage]) => stage?.data && !stage.data.manualOnly);
  const level = Number(session?.playerLevel || session?.pobbBuild?.stats?.level || 1);
  const stageKey = stages.some(([key]) => key === session?.stage)
    ? session.stage
    : (stages.find(([, s]) => level >= s.data.minLevel && level <= s.data.maxLevel) || stages[0])?.[0] || "";
  return {
    profile,
    stages,
    stageKey,
    stage: profile?.stages?.[stageKey]?.data || null,
    level,
    attributes: { str: Number(session?.playerStr || 0), dex: Number(session?.playerDex || 0), int: Number(session?.playerInt || 0) },
    equipped: splitItems(session?.fullGearText).map(readItem),
    pobBuild: session?.pobbBuild || null,
  };
}

function guideProgress(session) {
  const s = readSession(session);
  if (!hasGuide(s.profile)) return null;
  return GuideProgress.build({
    profile: s.profile,
    stageKey: s.stageKey,
    playerLevel: s.level,
    equipped: s.equipped,
    pobBuild: s.pobBuild,
    slotLabel,
  });
}

function character(session, savedAt = null) {
  const s = readSession(session);
  const stats = s.pobBuild?.stats || {};
  const { context, q2_topProblems: problems, q4_ignoreRightNow: ignore } = RecommendationEngine.generateNextDecisions({
    pobBuild: s.pobBuild, profile: s.profile, activeStage: s.stage, playerLevel: s.level, playerAttrs: s.attributes,
  });
  const warnings = [];
  if (!hasGuide(s.profile)) warnings.push("No build guide is imported, so there is nothing to compare the character with. Ask the player to import one in the app's settings.");
  if (!s.pobBuild) warnings.push("No Path of Building or poe.ninja character is imported, so stats, skills and passives are unknown.");
  if (stats.level && stats.level !== s.level) warnings.push(`The character was imported at level ${stats.level}, but the app is set to level ${s.level}.`);
  if (s.stage && (s.level < s.stage.minLevel || s.level > s.stage.maxLevel)) {
    warnings.push(`The selected guide stage (${s.stage.label}) does not cover level ${s.level}.`);
  }
  return {
    dataSavedAt: savedAt,
    note: "Gear, skills and passives are from the player's last import, not live from the game.",
    warnings,
    character: {
      class: stats.className || "", ascendancy: stats.ascendancy || s.stage?.ascendancy || "", level: s.level, league: session?.league || "",
      attributes: s.attributes,
      life: stats.life ?? null, energyShield: stats.es ?? null, mana: stats.mana ?? null, spirit: stats.spirit ?? null,
      effectiveHp: stats.eHP ?? null, dps: stats.dps ?? null,
      hitDps: stats.hitDps ?? null, poisonDps: stats.poisonDps ?? null, bleedDps: stats.bleedDps ?? null, igniteDps: stats.igniteDps ?? null, mainSkill: stats.mainSkill || null, resistances: stats.resistances || null,
      importNotes: stats.pobNotes || [],
    },
    guide: hasGuide(s.profile) ? {
      name: s.profile.name,
      url: s.profile.mobalytics?.url || "",
      currentStage: s.stage?.label || "",
      allStages: s.stages.map(([, stage]) => stage.data.label),
    } : null,
    nextStepsNote: "Made by comparing stats line by line. Check the equipped item's text before advising to replace it, above all for uniques.",
    nextStepsFromGuide: guideProgress(session)?.steps || [],
    appRulesOfThumb: {
      note: "General heuristics from the app, not from the guide. The guide wins if they disagree.",
      act: context.baseline.actName,
      elementalResistanceTarget: context.baseline.resistTarget,
      expectedLife: context.baseline.expectedLife,
      problems: problems.map(p => `${p.title}. ${p.detail}`),
      ignoreForNow: ignore,
    },
    playerPreferences: session?.userPreferences || [],
  };
}

function equippedItems(session, slot = "") {
  return readSession(session).equipped
    .filter(entry => !slot || entry.slot === slot)
    .map(entry => ({ slot: entry.slot, name: entry.item.name, text: entry.item.raw }));
}

function findStage(s, wanted) {
  const index = s.stages.findIndex(([key]) => key === s.stageKey);
  const text = String(wanted || "current").trim().toLowerCase();
  if (text === "current") return s.stages[index]?.[1].data;
  if (text === "next") return s.stages[index + 1]?.[1].data;
  const labels = s.stages.map(([, stage]) => stage.data);
  return labels.find(data => data.label.toLowerCase() === text) || labels.find(data => data.label.toLowerCase().includes(text));
}

function guideStage(session, wanted) {
  const s = readSession(session);
  const data = findStage(s, wanted);
  if (!data) {
    const known = s.stages.map(([, stage]) => stage.data.label).join(", ");
    throw new Error(known ? `No guide stage matches "${wanted || "current"}". Stages: ${known}.` : "No build guide is imported in the app.");
  }
  const passives = GuideProgress.stagePassives(data);
  return {
    stage: data.label,
    gear: GuideProgress.stageTargets(data).map(({ slot, secondSet, name, unique, level, stats }) => ({ slot, weaponSet: secondSet ? 2 : 1, name, unique, fromLevel: level, stats })),
    skills: (data.raw?.skills || data.skills || []).filter(skill => skill?.id).map(skill => ({
      name: GuideProgress.gemInfo(skill.id).name,
      fromLevel: Number((skill.level_interval || skill.levelInterval)?.[0] || 1),
      supports: (skill.support_skills || []).map(support => GuideProgress.gemInfo(support.id).name),
    })),
    passives: { total: passives.length, notables: passives.filter(p => p.major).map(p => p.name) },
    creatorNotes: [...new Set([...(s.profile?.mobalytics?.creatorInstructions || []), ...(data.creatorInstructions || [])])].slice(0, 60),
  };
}

/** Compares an item with the equipped one, both against the guide stage. */
function checkItem(session, text) {
  const s = readSession(session);
  const { slot, item, parsed } = readItem(text);
  if (slot === "unknown" || !slot) throw new Error("That is not PoE2 item text. Copy an item in game with Ctrl+C and pass the whole text.");

  const describe = entry => {
    const result = {
      name: entry.item.name,
      requiredLevel: entry.item.requiredLevel,
      damagePerSecond: slot === "weapon" ? Math.round(GuideProgress.weaponDps(entry.item.raw) || 0) || null : undefined,
      text: entry.item.raw,
    };
    if (s.stage) {
      // Every guide target for the slot, so a ring is checked against both rings.
      result.guideTargets = GuideProgress.stageTargets(s.stage).filter(t => t.slot === slot && !t.secondSet).map(target => {
        const { checks, hasBase } = GuideProgress.compareItem(target, entry.item);
        return { target: target.name, unique: target.unique, fromLevel: target.level, hasBase, stats: checks };
      });
    }
    return result;
  };

  const { str, dex, int } = s.attributes;
  const unmet = [];
  if (parsed.reqLevel > s.level) unmet.push(`level ${parsed.reqLevel} (player is ${s.level})`);
  for (const [name, need, have] of [["Strength", parsed.reqStr, str], ["Dexterity", parsed.reqDex, dex], ["Intelligence", parsed.reqInt, int]]) {
    if (have && need > have) unmet.push(`${need} ${name} (player has ${have})`);
  }
  return {
    slot,
    guideStage: s.stage?.label || null,
    unmetRequirements: unmet,
    item: describe({ item }),
    equipped: s.equipped.filter(entry => entry.slot === slot).map(describe),
  };
}

module.exports = { character, guideProgress, equippedItems, guideStage, checkItem, splitItems };
