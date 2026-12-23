/*
 * Compares the character with what the imported guide stage actually asks for:
 * gear stats per slot, skills and supports, passives, and what the next stage
 * adds. Pure and DOM-independent.
 */
(function initGuideProgress(root, factory) {
  const data = typeof module === "object" && module.exports ? require("./poe2-guide-data.js") : root?.Poe2GuideData;
  const api = factory(data || { gems: {}, gemTiers: {}, passives: {}, weapons: {} });
  if (typeof module === "object" && module.exports) module.exports = api;
  if (root) root.GuideProgress = api;
}(typeof globalThis !== "undefined" ? globalThis : this, function guideProgressFactory(data) {
  "use strict";

  const SLOT_WEIGHT = { weapon: 5, body: 3, boots: 3, helmet: 2, gloves: 2, offhand: 2, quiver: 3, amulet: 2, ring: 2, belt: 2 };
  const TIERS = { Two: 2, Three: 3, Four: 4, Five: 5 };

  // Character level needed for each skill gem level (PoB skill data, gem levels 1-20).
  const GEM_LEVEL_REQUIREMENT = [1, 3, 6, 10, 14, 18, 22, 26, 31, 36, 41, 46, 52, 58, 64, 66, 72, 78, 84, 90];

  // ── Guide markup ────────────────────────────────────────────────────────────

  // Guide text from Maxroll-style .build files wraps lines in tags such as
  // <s>{...}, <b>{<m>{...}} and <rgb(230, 90, 70)>{TOP}.
  const MARKUP_TAG = /<[a-z]+(?:\([^)]*\))?>\{/i;

  function stripMarkup(text) {
    const value = String(text || "");
    if (!MARKUP_TAG.test(value)) return value;
    return value.replace(/<[a-z]+(?:\([^)]*\))?>/gi, "").replace(/[{}]/g, "");
  }

  function cleanLine(line) {
    const value = String(line || "");
    const text = MARKUP_TAG.test(value) ? stripMarkup(value) : value.replace(/\{[^}]*\}/g, "");
    return text
      .replace(/^\s*(?:\d+\.|-)\s+/, "")
      .replace(/^TOP\s+/, "")
      .replace(/\((implicit|crafted|enchant|rune|fractured|local)\)/gi, "")
      .trim();
  }

  /**
   * The item a guide line names, or "" when the text is only advice. Guides put
   * the base in a heading ("BOOTS: Runeforged Feathered Sandals (Int Base)") or
   * a "Base: Iron Ring" line, and often open with a note that is not an item.
   */
  function guideItemName(text) {
    const lines = String(text || "").split(/\r?\n/).map(stripMarkup).map(line => line.trim()).filter(Boolean);
    for (const line of lines) {
      const heading = line.match(/^(?:WEAPON SET \d+ - )?[A-Z][A-Z -]*(?:\([a-z]+\))?:\s*(.+)$/);
      if (heading) return heading[1].replace(/\s*\((?:UNIQUE|[^)]*Base)\)\s*$/i, "").trim();
    }
    const base = lines.map(line => line.match(/^Base:\s*(.+)$/i)?.[1]).find(Boolean);
    if (base) return base.trim();
    // Markup-free text (Mobalytics exports) opens with the item; a sentence is a note.
    const first = lines[0] || "";
    return MARKUP_TAG.test(String(text || "")) || /[.;!?]$/.test(first) || first.split(/\s+/).length > 6 ? "" : first;
  }

  /** Reduces a modifier line to a comparable { key, value }. "#" means any amount. */
  function parseStat(line) {
    const text = cleanLine(line).toLowerCase()
      .replace(/\((\d+(?:\.\d+)?)-\d+(?:\.\d+)?\)/g, "$1")
      .replace(/^\+/, "");
    const template = /#/.test(text);
    const number = template ? 0 : Number(text.match(/\d+(?:\.\d+)?/)?.[0]);
    if (!Number.isFinite(number) || (template && !/[a-z]{4}/.test(text))) return null;
    const amount = value => (template ? 0 : Number(value));

    const added = text.match(/^adds ([\d.]+|#) to ([\d.]+|#) (physical|fire|cold|lightning|chaos) damage/);
    if (added) return { key: `added ${added[3]}`, value: (amount(added[1]) + amount(added[2])) / 2 };

    if (/^[+-]?(?:\d+(?:\.\d+)?|#)% to .*resistances?$/.test(text) && !/maximum/.test(text)) {
      if (/all elemental/.test(text)) return { key: "elemental resistance", value: number * 3 };
      const elements = text.match(/fire|cold|lightning/g);
      if (elements) return { key: "elemental resistance", value: number * elements.length };
    }
    if (/^\+?(?:\d+|#) to (strength|dexterity|intelligence|all attributes)/.test(text)) return { key: "attributes", value: number };

    const key = text
      .replace(/[+-]?\d+(?:\.\d+)?/g, "#")
      .replace(/^\+/, "")
      .replace(/increased (?:armour and (?:evasion|energy shield)|armour, evasion and energy shield).*/, "increased armour")
      .replace(/ rating\b/g, "");
    return { key, value: number };
  }

  function statTotals(lines) {
    const totals = {};
    for (const line of lines || []) {
      const stat = parseStat(line);
      if (stat) totals[stat.key] = (totals[stat.key] || 0) + stat.value;
    }
    return totals;
  }

  // Poison is inflicted from physical and chaos hit damage only.
  const POISON_TYPES = ["added physical", "added chaos"];
  const isElementalAdded = key => /^added (fire|cold|lightning)$/.test(key);

  /**
   * On jewellery and gloves any added damage type does the job (for poison, any
   * type that can poison); on weapons it must match.
   */
  function statValue(totals, key, slot, focus = null) {
    if (slot !== "weapon" && key.startsWith("added ")) {
      const counts = k => k.startsWith("added ") && (!focus?.poison || !POISON_TYPES.includes(key) || POISON_TYPES.includes(k));
      return Object.entries(totals).reduce((sum, [k, v]) => (counts(k) ? sum + v : sum), 0);
    }
    return totals[key] || 0;
  }

  // ── Weapon damage ───────────────────────────────────────────────────────────

  function findWeaponBase(text) {
    const lower = text.toLowerCase();
    let best = null;
    for (const name of Object.keys(data.weapons)) {
      if ((!best || name.length > best.length) && lower.includes(name.toLowerCase())) best = name;
    }
    return best ? data.weapons[best] : null;
  }

  /** Weapon type of an attack weapon's base ("Bow", "Two Hand Mace"; quarterstaves are "Staff"), or "". */
  function weaponType(text) {
    return findWeaponBase(String(text || "").split(/\r?\n/).slice(0, 6).join("\n"))?.[4] || "";
  }

  /** Damage per second of a weapon, from its copied properties or its base type and modifiers. */
  function weaponDps(text) {
    const lines = String(text || "").split(/\r?\n/).map(cleanLine);
    const shownAps = Number(lines.join("\n").match(/^Attacks per Second:\s*([\d.]+)/im)?.[1]);
    const shown = lines.filter(line => /^(Physical|Elemental|Fire|Cold|Lightning|Chaos) Damage:/i.test(line));
    if (shownAps && shown.length) {
      const average = shown.flatMap(line => [...line.matchAll(/(\d+)\s*[-–]\s*(\d+)/g)]).reduce((sum, m) => sum + (Number(m[1]) + Number(m[2])) / 2, 0);
      return average * shownAps;
    }
    const base = findWeaponBase(lines.slice(0, 6).join("\n"));
    if (!base) return null;
    const totals = statTotals(lines);
    const quality = Number(lines.join("\n").match(/^Quality:\s*\+?(\d+)/im)?.[1] || 0);
    const physical = ((base[0] + base[1]) / 2 + (totals["added physical"] || 0)) * (1 + (totals["#% increased physical damage"] || 0) / 100) * (1 + quality / 100);
    const other = ["fire", "cold", "lightning", "chaos"].reduce((sum, type) => sum + (totals[`added ${type}`] || 0), 0);
    return (physical + other) * base[2] * (1 + (totals["#% increased attack speed"] || 0) / 100);
  }

  const isWeaponDamageLine = line => /^(?:added (?:physical|fire|cold|lightning|chaos)|#% increased (?:physical damage|attack speed))$/.test(parseStat(line)?.key || "");

  /**
   * Scores an attack weapon on real damage, where 100 equals the guide's weapon
   * (or a decent one for the level). Null when the damage is unknown.
   */
  function weaponScore(text, stageData, playerLevel, focus) {
    if (focus?.minion || focus?.unarmed || (focus?.spell && !focus?.attack)) return null;
    const dps = weaponDps(text);
    if (!dps) return null;
    const target = stageTargets(stageData).find(t => t.slot === "weapon" && !t.secondSet && !t.unique);
    let reference = target && target.level <= playerLevel ? weaponDps([target.name, ...target.stats].join("\n")) : 0;
    if (!reference) {
      const type = findWeaponBase(text)?.[4];
      const usable = Object.values(data.weapons).filter(w => w[3] <= Math.max(playerLevel, 1) && (!type || w[4] === type));
      reference = 1.5 * Math.max(...usable.map(w => ((w[0] + w[1]) / 2) * w[2]), 1);
    }
    return { points: Math.min(250, Math.round((100 * dps) / reference)), note: `About ${Math.round(dps)} damage per second (a good weapon for this stage has about ${Math.round(reference)}).` };
  }

  // ── Guide targets ───────────────────────────────────────────────────────────

  /** Stat lines a guide item asks for. With markup, only the "Look for" / mod lists after the divider count. */
  function guideStatLines(text) {
    const raw = String(text || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (!MARKUP_TAG.test(String(text || ""))) return raw.slice(1).map(cleanLine).filter(line => parseStat(line));
    const divider = raw.findIndex(line => /^-{3,}$/.test(line));
    const listed = divider < 0 ? [] : raw.slice(divider + 1).filter(line => parseStat(line));
    // "TOP" marks the guide's must-haves; the rest of a "Look for" list is a wish list.
    const top = listed.filter(line => /\{TOP\}/.test(line));
    return (top.length ? top : listed).map(cleanLine);
  }

  function stageTargets(stageData) {
    return (stageData?.inventory || [])
      .filter(item => !item.priorityOnly && !["flask", "charm", "other"].includes(item.slot))
      .map(item => {
        const text = String(item.text || "");
        const markedUnique = /\(UNIQUE\)/.test(stripMarkup(text));
        return {
          slot: item.slot,
          secondSet: /weapon2|offhand2/i.test(item.id || ""),
          name: item.uniqueName || guideItemName(text) || "",
          unique: Boolean(item.uniqueName) || markedUnique,
          optional: markedUnique && /optional/i.test(stripMarkup(text)),
          level: Number(item.levelInterval?.[0] || 1),
          stats: markedUnique && !item.uniqueName ? [] : guideStatLines(text),
        };
      })
      .filter(target => target.name || target.stats.length);
  }

  function compareItem(target, item, focus = null) {
    const hitOnly = text => Boolean(focus?.poison) && isElementalAdded(parseStat(text)?.key || "");
    if (!item) return { status: "empty", checks: target.stats.map(text => ({ text, state: "missing", hitOnly: hitOnly(text) })), hasBase: false };
    const itemText = `${item.name || ""}\n${(item.lines || []).join("\n")}`.toLowerCase();
    const hasBase = Boolean(target.name) && itemText.includes(target.name.toLowerCase());
    const totals = statTotals(item.lines || item.mods);
    const checks = target.stats.map(text => {
      const want = parseStat(text);
      const have = statValue(totals, want.key, target.slot, focus);
      const state = want.value === 0 ? (have > 0 ? "met" : "missing") : have >= want.value ? "met" : have > 0 ? "low" : "missing";
      return { text, have: Math.round(have * 10) / 10, state, hitOnly: hitOnly(text) };
    });
    // Elemental damage on a poison build is a nice-to-have, never the reason a slot is "open".
    const open = checks.filter(check => check.state !== "met" && !check.hitOnly).length;
    const status = target.unique ? (hasBase || target.optional ? "done" : "open") : open ? "open" : "done";
    return { status, checks, hasBase };
  }

  function compareGear(stageData, equipped, playerLevel, focus = null) {
    const pool = new Map();
    for (const entry of equipped || []) {
      if (!pool.has(entry.slot)) pool.set(entry.slot, []);
      pool.get(entry.slot).push(entry.item);
    }
    return stageTargets(stageData).filter(target => !target.secondSet).map(target => {
      const items = pool.get(target.slot) || [];
      // With two rings, pair each target with the ring that fits it best.
      let best = null;
      for (const item of items) {
        const result = compareItem(target, item, focus);
        const score = result.checks.reduce((sum, c) => sum + (c.state === "met" ? 2 : c.state === "low" ? 1 : 0), 0) + (result.hasBase ? 1 : 0);
        if (!best || score > best.score) best = { item, result, score };
      }
      if (best) items.splice(items.indexOf(best.item), 1);
      const { status, checks, hasBase } = best ? best.result : compareItem(target, null, focus);
      const itemLevel = Number(best?.item.requiredLevel || 0);
      return {
        ...target,
        itemName: best?.item.name || "",
        itemLevel,
        hasBase,
        checks,
        // Base types matter for weapon damage and armour, not for jewellery.
        olderBase: Boolean(best) && Boolean(target.name) && !target.unique && !hasBase && !["ring", "amulet", "belt"].includes(target.slot) && Math.max(itemLevel, 1) < target.level,
        status: target.level > playerLevel ? "later" : status,
        dps: target.slot === "weapon" && best ? weaponDps(best.item.raw || (best.item.lines || []).join("\n")) : null,
        targetDps: target.slot === "weapon" ? weaponDps([target.name, ...target.stats].join("\n")) : null,
      };
    });
  }

  // ── Skills ──────────────────────────────────────────────────────────────────

  function gemInfo(idOrName) {
    const id = String(idOrName || "").split("/").pop();
    const tier = id.match(/(Two|Three|Four|Five)$/)?.[1];
    const name = data.gems[id] || String(idOrName || "");
    const roman = name.match(/ (I|II|III|IV|V)$/)?.[1];
    return {
      name,
      family: name.replace(/ (I|II|III|IV|V)$/, "").toLowerCase(),
      tier: roman ? ["I", "II", "III", "IV", "V"].indexOf(roman) + 1 : TIERS[tier] || 1,
    };
  }

  /** Character level at which a skill gem can first be cut, or 1 when unknown. */
  function skillUnlockLevel(id) {
    const tier = Number(data.gemTiers?.[String(id || "").split("/").pop()] || 0);
    return tier > 1 ? GEM_LEVEL_REQUIREMENT[Math.min(tier, GEM_LEVEL_REQUIREMENT.length) - 1] : 1;
  }

  /** Skills granted by an ascendancy class, which no gem can unlock. */
  const isAscendancySkill = id => /^SkillGemAscendancy/.test(String(id || "").split("/").pop());

  function compareSkills(stageData, skillGroups, playerLevel, { ascended = true } = {}) {
    const groups = (skillGroups || []).map(group => ({ ...gemInfo(group.name), supports: (group.supports || []).map(gemInfo) }));
    const guideSkills = (stageData?.raw?.skills || stageData?.skills || []).filter(skill => skill?.id);
    const used = new Set();
    const skills = guideSkills.map(skill => {
      const want = gemInfo(skill.id);
      const level = Number((skill.level_interval || skill.levelInterval)?.[0] || 1);
      const group = groups.find(g => g.family === want.family);
      if (group) used.add(group);
      const supports = (skill.support_skills || []).map(s => gemInfo(s.id)).map(support => {
        const have = group?.supports.find(s => s.family === support.family);
        return { name: support.name, state: !have ? "missing" : have.tier < support.tier ? "low" : "met", have: have?.name || "" };
      });
      const wanted = new Set((skill.support_skills || []).map(s => gemInfo(s.id).family));
      const unlockLevel = Math.max(level, skillUnlockLevel(skill.id));
      const ascendancy = isAscendancySkill(skill.id);
      // A skill the character already uses is plainly unlocked.
      const locked = !group && (unlockLevel > playerLevel || (ascendancy && !ascended));
      return {
        name: want.name,
        level: unlockLevel,
        ascendancy,
        lockedReason: !locked ? "" : ascendancy && !ascended ? "ascendancy" : "level",
        state: locked ? "later" : !group ? "missing" : supports.some(s => s.state !== "met") ? "open" : "done",
        hasSkill: Boolean(group),
        supports,
        otherSupports: (group?.supports || []).filter(s => !wanted.has(s.family)).map(s => s.name),
      };
    });
    return { skills, extra: groups.filter(g => !used.has(g) && g.name && !/player$/i.test(g.name)).map(g => g.name) };
  }

  // ── Passives ────────────────────────────────────────────────────────────────

  function stagePassives(stageData) {
    return (stageData?.passiveNodes || []).map(id => ({ id, entry: data.passives[id] }))
      .filter(({ id, entry }) => entry && !/^Ascendancy.*Start$/.test(id))
      .map(({ id, entry }) => ({ node: entry[0], name: entry[1], major: Boolean(entry[2]), ascendancy: /^Ascendancy/.test(id) }));
  }

  function comparePassives(stages, stageIndex, ownedNodes, { ascended = true } = {}) {
    // Ascendancy points only exist after a trial; until then they are not "missing".
    const target = stagePassives(stages[stageIndex]).filter(p => ascended || !p.ascendancy);
    const owned = new Set((ownedNodes || []).map(Number).filter(Boolean));
    if (!target.length || !owned.size) return null;
    const planned = new Set(stages.slice(stageIndex).flatMap(stage => stagePassives(stage).map(p => p.node)));
    const byNode = new Map(Object.values(data.passives).map(p => [p[0], p]));
    const extra = [...owned].filter(node => !planned.has(node) && byNode.has(node) && !/^[A-Z ]+$/.test(byNode.get(node)[1]));
    return {
      have: target.filter(p => owned.has(p.node)).length,
      total: target.length,
      missingMajor: target.filter(p => p.major && !owned.has(p.node)).map(p => p.name),
      lockedAscendancy: ascended ? [] : stagePassives(stages[stageIndex]).filter(p => p.ascendancy && p.major).map(p => p.name),
      extraCount: extra.length,
      extraMajor: extra.map(node => byNode.get(node)).filter(p => p[2]).map(p => p[1]),
    };
  }

  // ── Combined report ─────────────────────────────────────────────────────────

  const openStats = target => target.checks.filter(check => check.state !== "met" && !check.hitOnly)
    .map(check => (check.state === "low" ? `${check.text} (yours: ${check.have})` : check.text));

  function buildSteps(gear, skills, passives, slotLabel) {
    const steps = [];
    for (const target of gear) {
      if (target.status === "later" || (target.status === "done" && !target.olderBase)) continue;
      const open = openStats(target);
      const size = target.checks.reduce((sum, c) => sum + (c.hitOnly ? 0 : c.state === "missing" ? 1 : c.state === "low" ? 0.5 : 0), 0)
        + (target.olderBase || target.status === "empty" ? 1 : 0) + (target.unique ? 1 : 0);
      if (!size) continue;
      const wants = open.length ? ` Look for ${open.join(", ")}.` : "";
      const damage = target.dps && target.targetDps ? ` Yours does about ${Math.round(target.dps)} damage per second, the guide's about ${Math.round(target.targetDps)}.` : "";
      const text = target.optional ? `nothing equipped. The guide suggests ${target.name} (optional unique) or a good rare.`
        : target.unique ? `get ${target.name}.`
        : target.status === "empty" ? `nothing equipped.${target.name ? ` The guide uses ${target.name}.` : ""}${wants}`
          : target.olderBase ? `upgrade ${target.itemName} to ${/^[aeiou]/i.test(target.name) ? "an" : "a"} ${target.name} (level ${target.level}) or similar base.${wants}${damage}`
            : `${target.itemName} is short of the guide.${wants}${damage}`;
      steps.push({ weight: size * (SLOT_WEIGHT[target.slot] || 1), text: `${slotLabel(target.slot)}: ${text}` });
    }
    for (const skill of skills) {
      if (skill.state === "missing") steps.push({ weight: 7, text: `Skill: add ${skill.name}.` });
      const missing = skill.state === "open" ? skill.supports.filter(s => s.state !== "met") : [];
      if (missing.length) {
        const swap = skill.otherSupports.length ? ` in place of ${skill.otherSupports.join(", ")}` : "";
        steps.push({ weight: 3 + missing.length, text: `${skill.name}: the guide supports it with ${missing.map(s => s.name).join(" and ")}${swap}.` });
      }
    }
    if (passives?.missingMajor.length) {
      steps.push({ weight: 6, text: `Passives: head for ${passives.missingMajor.slice(0, 3).join(", ")}.` });
    }
    if (passives?.lockedAscendancy?.length) {
      steps.push({ weight: 4, text: `Ascendancy: complete your first trial to unlock ${passives.lockedAscendancy.slice(0, 3).join(", ")}.` });
    }
    return steps.sort((a, b) => b.weight - a.weight).map(step => step.text);
  }

  /** False only when PoB shows a class with no ascendancy chosen yet. */
  function hasAscended(pobBuild) {
    const stats = pobBuild?.stats;
    if (!stats || stats.ascendancy === undefined || stats.ascendancy === null) return true;
    return Boolean(String(stats.ascendancy).trim()) && !/^none$/i.test(String(stats.ascendancy).trim());
  }

  function build({ profile, stageKey, playerLevel = 1, equipped = [], pobBuild = null, slotLabel = slot => slot, focus = null } = {}) {
    const entries = Object.entries(profile?.stages || {}).filter(([, stage]) => stage?.data && !stage.data.manualOnly);
    const index = entries.findIndex(([key]) => key === stageKey);
    const stages = entries.map(([, stage]) => stage.data);
    const active = stages[index];
    if (!active || (!stageTargets(active).length && !active.passiveNodes?.length)) return null;

    const level = Number(playerLevel) || 1;
    const ascended = hasAscended(pobBuild);
    const gear = compareGear(active, equipped, level, focus || profile?.focus || null);
    const { skills, extra } = pobBuild?.skillGroups?.length ? compareSkills(active, pobBuild.skillGroups, level, { ascended }) : { skills: [], extra: [] };
    const passives = comparePassives(stages, index, pobBuild?.passiveNodes, { ascended });

    const nextIndex = stages.findIndex((stage, i) => i > index && stage.minLevel > active.minLevel);
    const next = stages[nextIndex];
    const activeSkills = new Set((active.skills || []).map(s => gemInfo(s.id).family));
    const activeNodes = new Set(stagePassives(active).map(p => p.node));
    return {
      stageLabel: active.label || active.name,
      gear,
      skills,
      extraSkills: extra,
      passives,
      steps: buildSteps(gear, skills, passives, slotLabel),
      next: next ? {
        label: next.label || next.name,
        level: next.minLevel,
        gear: stageTargets(next),
        newSkills: (next.skills || []).filter(s => !activeSkills.has(gemInfo(s.id).family)).map(s => gemInfo(s.id).name),
        newPassives: stagePassives(next).filter(p => p.major && !activeNodes.has(p.node)).map(p => p.name),
      } : null,
    };
  }

  /** Score bonus for a modifier the guide stage lists for this slot. */
  function guideBonus(line, slot, stageData) {
    const have = parseStat(line);
    if (!have) return null;
    for (const target of stageTargets(stageData)) {
      if (target.slot !== slot || target.secondSet) continue;
      for (const text of target.stats) {
        const want = parseStat(text);
        const sameAdded = slot !== "weapon" && want.key.startsWith("added ") && have.key.startsWith("added ");
        if (want.key !== have.key && !sameAdded) continue;
        const ratio = want.value ? Math.min(1.25, have.value / want.value) : 1;
        return { points: Math.max(2, Math.round(14 * ratio)), note: `The guide lists this for this slot (${text}).` };
      }
    }
    return null;
  }

  return { build, parseStat, stripMarkup, cleanLine, guideItemName, skillUnlockLevel, hasAscended, stageTargets, stagePassives, compareItem, compareGear, compareSkills, comparePassives, gemInfo, guideBonus, weaponType, weaponDps, weaponScore, isWeaponDamageLine };
}));
