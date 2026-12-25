/**
 * overlay-renderer.js  — PoE2 Gear Coach v2
 *
 * Renders a PoE2-styled item tooltip on the left and a coach panel on the right.
 * Receives { itemText, session } via window.poe2Coach.onItemDetected.
 */
"use strict";

// Used until a build is imported: only the slot and stage lists.
const PLACEHOLDER_PROFILE = {
  name: "No build imported",
  slots: ["weapon", "offhand", "helmet", "body", "gloves", "boots", "ring", "amulet", "belt"],
  stages: {
    leveling:  { label: "Leveling / Campaign" },
    earlyMaps: { label: "Early Maps" },
    endgame:   { label: "Endgame" },
  },
};

// ─── Item parsing (Loaded from parser.js) ─────────────────────────────────────

// ─── PoE mod colouring ────────────────────────────────────────────────────────

function modClass(line) {
  const l = line.toLowerCase();
  if (/fire resist|fire damage|adds.*fire/i.test(l))        return "fire";
  if (/cold resist|cold damage|adds.*cold|ice|frost/i.test(l)) return "cold";
  if (/lightning resist|lightning damage|adds.*lightning/i.test(l)) return "lightning";
  if (/chaos resist|chaos damage/i.test(l))                 return "chaos";
  if (/maximum life|\+.*to.*life/i.test(l))                 return "life";
  if (/movement speed/i.test(l))                            return "move";
  if (/physical damage|adds.*physical/i.test(l))            return "phys";
  return "";
}

// ─── HTML helpers ─────────────────────────────────────────────────────────────


const SPECIAL_MOD_LABELS = {
  bloodforged: "Bloodforged modifier (locked)",
  fractured:   "Fractured modifier (locked)",
  desecrated:  "Desecrated modifier (Abyss)",
};

// Forged modifiers show red and desecrated ones green, as they do in game.
function affixHtml(line, tag, item) {
  const label = SPECIAL_MOD_LABELS[tag];
  const restored = label && item.restoredMods?.includes(line);
  const title = label ? ` title="${label}${restored ? ", not in this copy, taken from your saved item" : ""}"` : "";
  return `<div class="affix-line ${label ? tag : modClass(line)}"${title}>${esc(line)}${restored ? " *" : ""}</div>`;
}

function renderSameItemNote(item, sameItem) {
  const note = document.getElementById("same-item-note");
  if (!note) return;
  const lines = [];
  if (sameItem?.status === "unchanged") lines.push("This is your equipped item, with the same stats.");
  if (sameItem?.status === "changed") {
    lines.push("This is your equipped item with changed stats.");
    if (sameItem.added.length) lines.push(`Now has: ${sameItem.added.join("; ")}`);
    if (sameItem.removed.length) lines.push(`No longer has: ${sameItem.removed.join("; ")}`);
  }
  if (sameItem?.restored.length) lines.push(`* Not in this copy, taken from your saved item: ${sameItem.restored.join("; ")}`);
  if (item.hasUnlistedFracture) lines.push("This item has a fractured modifier, but the copy doesn't say which. Copy with Ctrl+Alt+C to include it.");
  note.innerHTML = lines.map(l => `<div>${esc(l)}</div>`).join("");
  note.style.display = lines.length ? "" : "none";
}

function slotLabel(k) {
  const m = {
    body: "Body Armor",
    quiver: "Quiver",
    offhand: "Offhand",
    flask: "Flask",
    charm: "Charm",
    soul_core: "Soul Core",
    rune: "Rune",
    tablet: "Precursor / Ritual Tablet",
    waystone: "Waystone",
    ultimatum: "Inscribed Ultimatum",
    jewel: "Jewel",
    relic: "Relic",
  };
  return m[k] || String(k).charAt(0).toUpperCase() + String(k).slice(1);
}

// ─── Item tooltip renderer ────────────────────────────────────────────────────

function renderTooltip(item, isEquipped = false) {
  const rarity = String(item.rarity||"Normal").toLowerCase().replace(/\s+/g,"-");
  const prefix = isEquipped ? "eq-tooltip" : "item";

  // Rarity gradient panel
  const panelId = isEquipped ? "equipped-tooltip" : "item-tooltip";
  const panel = document.getElementById(panelId);
  if (panel) panel.className = rarity;

  // Header accent
  const header = panel ? panel.querySelector(".item-header") : null;
  if (header) header.className = `item-header ${rarity}`;

  // Name / base
  const nameEl = document.getElementById(`${prefix}-name`);
  if (nameEl) {
    nameEl.textContent = item.names[0] || "Unknown Item";
    nameEl.className = `item-name ${rarity}`;
  }
  const baseEl = document.getElementById(`${prefix}-base`);
  if (baseEl) baseEl.textContent = item.names.length > 1 ? item.names[1] : "";

  // Meta (ilvl, quality)
  const meta = [];
  if (item.ilvl) meta.push(`<div class="ilvl-line">Item Level: <span style="color:#fff">${esc(item.ilvl)}</span></div>`);
  if (item.quality) meta.push(`<div class="prop-row"><span class="prop-label">Quality:</span><span class="prop-val aug">${esc(item.quality.trim())}%</span></div>`);
  const metaEl = document.getElementById(`${prefix}-meta`);
  if (metaEl) metaEl.innerHTML = meta.join("");

  // Requirements
  let reqHtml = "";
  if (item.reqLevel || item.reqStr || item.reqDex || item.reqInt) {
    const parts = [];
    if (item.reqLevel) parts.push(`Level <span class="req-val ${item.reqLevel > (currentSession.playerLevel||1) ? "unmet":""}">${item.reqLevel}</span>`);
    if (item.reqStr)   parts.push(`<span class="req-val">${item.reqStr}</span> Str`);
    if (item.reqDex)   parts.push(`<span class="req-val">${item.reqDex}</span> Dex`);
    if (item.reqInt)   parts.push(`<span class="req-val">${item.reqInt}</span> Int`);
    reqHtml = `<div class="req-line">Requires: ${parts.join(", ")}</div>`;
  }
  const reqsEl = document.getElementById(`${prefix}-reqs`);
  if (reqsEl) reqsEl.innerHTML = reqHtml;
  const sepReqs = document.getElementById(isEquipped ? "eq-sep-reqs" : "sep-reqs");
  if (sepReqs) sepReqs.style.display = reqHtml ? "" : "none";

  // Properties (armour / evasion / damage etc)
  const propsHtml = item.propLines.map(l => {
    const m = l.match(/^([^:]+):\s*(.+)$/);
    if (!m) return "";
    return `<div class="prop-row"><span class="prop-label">${esc(m[1])}:</span><span class="prop-val aug">${esc(m[2])}</span></div>`;
  }).join("");
  const propsEl = document.getElementById(`${prefix}-props`);
  if (propsEl) propsEl.innerHTML = propsHtml;
  const sepProps = document.getElementById(isEquipped ? "eq-sep-props" : "sep-props");
  if (sepProps) sepProps.style.display = propsHtml ? "" : "none";

  // Implicits
  const implHtml = item.implicits.map((l, i) => affixHtml(l, item.implicitTags?.[i], item)).join("");
  const implicitsEl = document.getElementById(`${prefix}-implicits`);
  if (implicitsEl) implicitsEl.innerHTML = implHtml;
  const sepImplicits = document.getElementById(isEquipped ? "eq-sep-implicits" : "sep-implicits");
  if (sepImplicits) sepImplicits.style.display = (implHtml && item.explicits.length) ? "" : "none";

  // Explicits
  const explHtml = item.explicits.map((l, i) => affixHtml(l, item.explicitTags?.[i], item)).join("");
  const affixesEl = document.getElementById(`${prefix}-affixes`);
  if (affixesEl) affixesEl.innerHTML = explHtml || (item.mods.length === 0 ? '<div class="affix-line plain" style="color:var(--poe-muted);font-style:italic">Unidentified</div>' : "");
}

// ─── PoB-style per-stat delta comparison ─────────────────────────────────────

function getStatSignature(line) {
  // Strip leading +/- only if attached to a digit
  let sig = line.replace(/[-+]\s*(\d)/g, "$1");
  // Replace all numbers (with optional decimals) with '#'
  sig = sig.replace(/\d+(?:\.\d+)?/g, "#");
  // Normalize spaces and lowercase
  return sig.toLowerCase().replace(/\s+/g, " ").trim();
}

function getStatValues(line) {
  const matches = line.match(/[-+]?\d+(?:\.\d+)?/g) || [];
  const numbers = matches.map(Number).filter(n => !isNaN(n));
  if (numbers.length === 0) return null;
  if (numbers.length === 2) {
    return (numbers[0] + numbers[1]) / 2;
  }
  return numbers[0];
}

function formatModDelta(line, delta, type) {
  if (delta === null || delta === undefined) {
    if (type === "new") return `+ ${line}`;
    if (type === "lost") return `− ${line}`;
    return line;
  }

  const roundedVal = delta % 1 !== 0 ? Math.round(delta * 10) / 10 : Math.round(delta);
  const absVal = Math.abs(roundedVal);
  
  if (roundedVal < 0) {
    // Range matching (e.g. "Adds 24 to 42 Physical Damage")
    const rangeMatch = line.match(/(?:Adds\s+)?[-+]?\d+\s+to\s+[-+]?\d+\s+(.+)/i);
    if (rangeMatch) {
      return `Loses ${absVal} ${rangeMatch[1]}`;
    }
    
    // Non-range matching (e.g. "+80% to Fire Resistance")
    const match = line.match(/[-+]?[0-9]+\.?[0-9]*%?/);
    if (!match) {
      return `Loses ${line}`;
    }
    const numStr = match[0];
    const index = line.indexOf(numStr);
    const prefix = line.substring(0, index);
    const suffix = line.substring(index + numStr.length);
    
    const isPercent = numStr.includes("%");
    const unit = isPercent ? "%" : "";
    
    const cleanPrefix = prefix.replace(/[-+\s]+/g, "").trim();
    const cleanSuffix = suffix.replace(/[-+\s]+/g, " ").trim();
    const joined = [cleanPrefix, cleanSuffix].filter(Boolean).join(" ");
    return `Loses ${absVal}${unit} ${joined}`.trim();
  }

  // Positive changes
  const sign = roundedVal > 0 ? "+" : "";
  const rangeMatch = line.match(/(?:Adds\s+)?[-+]?\d+\s+to\s+[-+]?\d+\s+(.+)/i);
  if (rangeMatch) {
    const statName = rangeMatch[1];
    if (line.toLowerCase().startsWith("adds")) {
      return `Adds ${sign}${absVal} ${statName}`;
    }
    return `${sign}${absVal} ${statName}`;
  }

  const match = line.match(/[-+]?[0-9]+\.?[0-9]*%?/);
  if (!match) {
    return `+ ${line}`;
  }
  const numStr = match[0];
  const index = line.indexOf(numStr);
  const prefix = line.substring(0, index);
  const suffix = line.substring(index + numStr.length);
  
  const isPercent = numStr.includes("%");
  const unit = isPercent ? "%" : "";

  if (prefix.trim() === "" || /^[-+]$/.test(prefix.trim())) {
    return `${sign}${absVal}${unit}${suffix}`;
  }
  
  return `${prefix}${sign}${absVal}${unit}${suffix}`;
}

function buildStatDelta(newItem, equippedItem) {
  const newMap = new Map();   // sig → { value, line }
  const eqMap  = new Map();

  const newMods = combineModLines([...(newItem.implicits || []), ...(newItem.explicits || [])]);
  const eqMods  = combineModLines([...(equippedItem.implicits || []), ...(equippedItem.explicits || [])]);

  for (const mod of newMods) {
    const sig = getStatSignature(mod);
    const val = getStatValues(mod);
    if (sig && !newMap.has(sig)) {
      newMap.set(sig, { line: mod, value: val });
    }
  }

  for (const mod of eqMods) {
    const sig = getStatSignature(mod);
    const val = getStatValues(mod);
    if (sig && !eqMap.has(sig)) {
      eqMap.set(sig, { line: mod, value: val });
    }
  }

  const rows = [];
  const seen = new Set();

  for (const [sig, ns] of newMap) {
    seen.add(sig);
    const es = eqMap.get(sig);
    if (es) {
      // Shared stat
      let delta = null;
      if (ns.value !== null && es.value !== null) {
        delta = ns.value - es.value;
      }
      if (delta === 0) {
        // Shared stat has identical values -> skip
        continue;
      }
      if (ns.value === null && es.value === null) {
        // Shared stat has no numeric values and is identical -> skip
        continue;
      }
      const cls = delta >= 0 ? "positive" : "negative";
      const text = formatModDelta(ns.line, ns.value !== null && es.value !== null ? delta : null, "shared");
      rows.push({ line: ns.line, delta: delta !== null ? delta : 0, cls, text });
    } else {
      // New stat
      const cls = "positive";
      const text = formatModDelta(ns.line, ns.value, "new");
      rows.push({ line: ns.line, delta: ns.value !== null ? ns.value : 0, cls, text });
    }
  }

  for (const [sig, es] of eqMap) {
    if (seen.has(sig)) continue;
    // Lost stat
    const cls = "negative";
    const text = formatModDelta(es.line, es.value !== null ? -es.value : null, "lost");
    rows.push({ line: es.line, delta: es.value !== null ? -es.value : 0, cls, text });
  }

  // Gains first, then losses, each in the item's own order.
  rows.sort((a, b) => (b.cls === "positive") - (a.cls === "positive"));

  return rows;
}

function uncutGemLevel(item) {
  const text = `${item?.names?.join(" ") || ""}\n${item?.raw || ""}`;
  return Number(text.match(/(?:Level|Tier)\s*[:(]?\s*(\d+)/i)?.[1] || 0) || null;
}

function gemCoachPlan(item, profile, stageKey, pobBuild) {
  const stage = profile?.stages?.[stageKey];
  const guide = stage?.data || stage || {};
  const guideSkills = Array.isArray(guide.skills) ? guide.skills : [];
  const currentGroups = Array.isArray(pobBuild?.skillGroups) ? pobBuild.skillGroups : [];
  const currentActive = new Set(currentGroups.map(group => String(group.name || "").toLowerCase()));
  const currentSupports = new Set(currentGroups.flatMap(group => group.supports || []).map(name => String(name).toLowerCase()));
  const type = item?.slot === "uncut_support" ? "support" : "skill";
  const recommendations = [];

  if (type === "support") {
    for (const skill of guideSkills) {
      for (const support of skill.supports || []) {
        if (!currentSupports.has(String(support).toLowerCase())) {
          recommendations.push({ gem: support, forSkill: skill.name, reason: "Recommended by the current Mobalytics stage and not found in the current PoB setup." });
        }
      }
    }
  } else {
    for (const skill of guideSkills) {
      const current = currentGroups.find(group => String(group.name || "").toLowerCase() === String(skill.name || "").toLowerCase());
      if (!currentActive.has(String(skill.name || "").toLowerCase())) {
        recommendations.push({ gem: skill.name, forSkill: "New active skill", reason: "Used by the current Mobalytics stage but not found in the current PoB setup." });
      } else if (uncutGemLevel(item) && Number(current?.level || 0) < uncutGemLevel(item)) {
        recommendations.push({ gem: skill.name, forSkill: "Upgrade existing gem", reason: `Current PoB gem is level ${current?.level || "unknown"}; this uncut gem is level ${uncutGemLevel(item)}.` });
      }
    }
  }

  return {
    type,
    level: uncutGemLevel(item),
    stageLabel: stage?.label || guide.label || stageKey,
    currentGroups,
    recommendations: recommendations.filter((entry, index, all) => all.findIndex(other => other.gem === entry.gem && other.forSkill === entry.forSkill) === index).slice(0, 10),
    hasMobalytics: profile?.source === "mobalytics" || Boolean(profile?.mobalytics),
  };
}

function renderGemCoachHtml(plan) {
  const current = plan.currentGroups.length
    ? plan.currentGroups.slice(0, 8).map(group => `<div style="margin:3px 0"><strong>${esc(group.name)}</strong>${group.level ? ` (Lvl ${esc(group.level)})` : ""}${group.supports?.length ? `<br><span style="color:var(--poe-muted)">Supports: ${group.supports.map(esc).join(" · ")}</span>` : ""}</div>`).join("")
    : `<div style="color:var(--warn)">No current PoB skill setup is loaded.</div>`;
  const recommended = plan.recommendations.length
    ? plan.recommendations.map(entry => `<div style="margin:4px 0"><strong style="color:var(--poe-gold)">${esc(entry.gem)}</strong> <span style="color:var(--poe-muted)">→ ${esc(entry.forSkill)}</span><br><span style="font-size:10px">${esc(entry.reason)}</span></div>`).join("")
    : `<div style="color:var(--warn)">${plan.hasMobalytics ? "No missing gem from this stage was detected; save the uncut gem or upgrade a listed skill when the cutting menu allows it." : "Import and select a Mobalytics build to receive build-specific choices."}</div>`;
  return `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div><strong style="color:var(--poe-gold)">Current PoB setup</strong>${current}</div><div><strong style="color:var(--poe-gold)">Mobalytics: ${esc(plan.stageLabel)}</strong>${recommended}</div></div><div style="margin-top:7px;color:var(--poe-muted);font-size:10px">Confirm the gem is enabled in the in-game cutting menu; level/tier and attribute limits still apply.</div>`;
}

// ─── Coach panel ──────────────────────────────────────────────────────────────
// The AI makes the decision (ai-judge.js, through the main process). This part
// only shows it, next to the facts it was based on.

const VERDICT_STYLE = {
  equip:     { tone: "good", icon: "✦", label: "Equip" },
  use:       { tone: "good", icon: "✦", label: "Use" },
  sidegrade: { tone: "warn", icon: "◈", label: "Sidegrade" },
  later:     { tone: "warn", icon: "◈", label: "Save for later" },
  keep:      { tone: "bad",  icon: "✗", label: "Keep what you have" },
  skip:      { tone: "bad",  icon: "✗", label: "Skip" },
  avoid:     { tone: "bad",  icon: "✗", label: "Avoid" },
};

function setVerdict(tone, label, opinion, icon = tone === "good" ? "✦" : tone === "bad" ? "✗" : "◈") {
  document.getElementById("verdict-badge").className = `verdict-badge ${tone}`;
  document.getElementById("verdict-icon").textContent = icon;
  const labelEl = document.getElementById("verdict-label");
  labelEl.textContent = label;
  labelEl.className = `verdict-label ${tone}`;
  document.getElementById("verdict-opinion").textContent = opinion;
}

function showSection(id, html) {
  document.getElementById(`${id}-section`).style.display = html ? "" : "none";
  document.getElementById(id).innerHTML = html || "";
}

function clearAdvice() {
  for (const id of ["ai-gains", "ai-losses", "ai-notes", "swap-facts"]) showSection(id, "");
  document.getElementById("ai-meta").textContent = "";
}

const citedHtml = (claims, cls, icon) => claims.map(claim =>
  `<div class="pca-item ${cls}"><span class="pca-bullet">${icon}</span><div class="pca-text"><div class="pca-mod-line">${esc(claim.stat)}</div><div class="pca-note">${esc(claim.why)}</div></div></div>`).join("");

function renderAdvice(res) {
  const { advice } = res;
  const style = VERDICT_STYLE[advice.verdict];
  setVerdict(style.tone, `${style.label}: ${advice.headline}`, advice.reason, style.icon);
  showSection("ai-gains", citedHtml(advice.gains, "good", "✔"));
  showSection("ai-losses", citedHtml(advice.losses, "bad", "✖"));
  showSection("ai-notes", [
    advice.lookFor && `<div class="pca-item warn"><div class="pca-text"><strong>A real upgrade here:</strong> ${esc(advice.lookFor)}</div></div>`,
    ...advice.unknowns.map(note => `<div class="pca-item"><div class="pca-text"><strong>Not known:</strong> ${esc(note)}</div></div>`),
  ].filter(Boolean).join(""));
  const removed = advice.removedClaims
    ? ` · ${advice.removedClaims} claim${advice.removedClaims > 1 ? "s" : ""} hidden (not found in your data)` : "";
  document.getElementById("ai-meta").textContent = `Confidence: ${advice.confidence} · ${res.model}${res.cached ? " · saved answer" : ` · ${res.durationSec}s`}${removed}`;
}

/** What each possible swap changes. Computed by the app, shown with or without the AI. */
function renderFacts(facts, replaces = null) {
  const swaps = (facts?.swaps || []).filter(swap => swap.facts.length && (!replaces || swap.replaces === replaces));
  const notes = [
    ...(facts?.unmetRequirements || []).map(text => `<div class="eq-delta-stat negative">Can't be worn yet: needs ${esc(text)}</div>`),
    ...swaps.map(swap => `<div class="pca-note">Replacing ${esc(swap.name)}</div>${swap.facts.map(fact => `<div class="eq-delta-stat fact">${esc(fact)}</div>`).join("")}`),
    ...(facts?.dataWarnings || []).map(text => `<div class="pca-note">⚠ ${esc(text)}</div>`),
  ];
  showSection("swap-facts", notes.join(""));
}

/** With two rings or weapons, compare with and replace the one the AI chose. */
function compareWithChosen(facts, replaces) {
  const index = (facts?.swaps || []).findIndex(swap => swap.replaces === replaces);
  if (index < 0) return;
  const { name } = facts.swaps[index];
  const inSlot = splitItems(savedFullSession?.fullGearText || "")
    .map(raw => ({ raw, item: parseItem(raw) }))
    .filter(entry => inferSlot(entry.item) === lastSlot);
  const chosen = inSlot[index]?.item.names[0] === name ? inSlot[index] : inSlot.find(entry => entry.item.names[0] === name);
  if (!chosen || chosen.raw === currentSavedEntry?.raw) return;
  currentSavedEntry = chosen;
  showEquippedTooltip(chosen.item);
}

async function judge({ force = false } = {}) {
  const request = ++judgeRequest;
  clearAdvice();
  setVerdict("warn", "Thinking…", "Checking this item against your build, gear and guide.", "…");
  let settings = {};
  let res;
  try {
    settings = await window.poe2Coach.loadAISettings();
    if (request !== judgeRequest) return;
    res = await window.poe2Coach.judgeItem({
      itemText: lastMergedText || lastItemText,
      stage: stageSelect.value,
      ask: force || settings.autoJudge,
      fresh: force,
    });
  } catch (err) {
    res = { ok: false, code: "failed", error: err.message };
  }
  if (request !== judgeRequest || res.code === "cancelled") return;

  renderFacts(res.facts, res.advice?.replaces);
  if (res.ok) {
    compareWithChosen(res.facts, res.advice.replaces);
    renderAdvice(res);
  } else if (res.code === "not-asked" && settings.enabled) {
    setVerdict("warn", "Not judged yet", "Press \"Ask AI\" for a recommendation.");
  } else if (["off", "no-key", "not-asked"].includes(res.code)) {
    setVerdict("warn", "AI Coach is not set up", "Recommendations come from the AI. Open Settings → AI Coach to add a key. The facts below are computed without it.");
  } else {
    setVerdict("warn", "No recommendation", `${res.error || "The AI could not be reached."} Press "Ask AI" to try again.`);
  }
  renderComparison(lastItem, currentSavedEntry?.item, res.advice?.verdict);
}

const NOT_WORN = ["soul_core", "rune", "tablet", "waystone", "ultimatum", "uncut_skill", "uncut_support"];

function showEquippedTooltip(equipped) {
  document.getElementById("equipped-tooltip").style.display = equipped ? "" : "none";
  document.getElementById("shell").classList.toggle("three-col", Boolean(equipped));
  document.getElementById("body").classList.toggle("three-col", Boolean(equipped));
  window.poe2Coach?.resizeWindow?.(equipped ? 1050 : 700, 720);
  if (equipped) renderTooltip(equipped, true);
}

/** Line-by-line difference with the equipped item, and the buttons to swap it. */
function renderComparison(item, equipped, verdict = null) {
  const box = document.getElementById("equipped-compare");
  box.style.display = NOT_WORN.includes(item.slot) ? "none" : "";
  const same = equipped && sameItemIdentity(equipped, item);
  document.getElementById("eq-name").textContent = equipped ? equipped.names[0] || "Equipped item" : "(No equipped item saved)";
  document.getElementById("eq-deltas").innerHTML = equipped
    ? buildStatDelta(item, equipped).map(row => `<div class="eq-delta-stat ${row.cls}">${esc(row.text)}</div>`).join("") || `<div class="eq-delta-stat neutral">No stat changes</div>`
    : `<div class="eq-delta-stat neutral">Set an item as equipped to compare this slot.</div>`;

  const upgrade = verdict === "equip" && !same;
  const upgradeBtn = document.getElementById("upgrade-btn");
  const setBtn = document.getElementById("set-equipped-btn");
  upgradeBtn.style.display = upgrade ? "" : "none";
  upgradeBtn.textContent = equipped ? "Upgrade ↑" : "Equip ↑";
  setBtn.style.display = upgrade ? "none" : "";
  setBtn.textContent = !equipped ? "Set as equipped ↑" : same ? "Update equipped item ↑" : "Replace equipped item ↑";
  document.getElementById("eq-trade-btn").style.display = equipped ? "" : "none";
}

/** Facts for items that are not worn, and free modifier slots. */
function renderExtras(item) {
  let html = "";
  if (/^uncut_/.test(item.slot)) {
    html = renderGemCoachHtml(gemCoachPlan(item, activeProfile, stageSelect.value, savedFullSession?.pobbBuild));
  } else {
    html = Object.entries(item.socketBonuses || {}).filter(([, bonus]) => bonus)
      .map(([where, bonus]) => `<div><strong style="text-transform:capitalize">${esc(where)}:</strong> ${esc(bonus)}</div>`).join("");
  }
  showSection("special-item", html);

  const open = NOT_WORN.includes(item.slot) ? null : analyzeCraftingPotential(item);
  showSection("crafting-potential", open && (open.openPrefixes > 0 || open.openSuffixes > 0)
    ? `<div>Free modifier slots: <strong>${open.openPrefixes} prefix</strong>, <strong>${open.openSuffixes} suffix</strong></div>` : "");
}

// ─── Saved gear map ───────────────────────────────────────────────────────────

function splitItems(text) {
  const lines = String(text || "").replace(/\r/g, "").split("\n");
  const chunks = [];
  let current = [];
  let hasRarity = false;
  const flush = () => {
    const chunk = current.join("\n").trim();
    if (chunk) chunks.push(chunk);
    current = [];
    hasRarity = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const startsWithClass = /^Item Class:/i.test(line);
    const startsWithRarity = /^Rarity:\s*(?:Normal|Magic|Rare|Unique|Currency|Gem)/i.test(line);
    if (startsWithClass && current.some(existing => existing.trim())) {
      flush();
    } else if (startsWithRarity && hasRarity) {
      flush();
    }
    current.push(rawLine);
    if (startsWithRarity) hasRarity = true;
  }
  flush();

  return chunks.filter(chunk => {
    const parsed = parseItem(chunk);
    return parsed.rarity && parsed.names.length && !/^Unnamed item$/i.test(parsed.names[0]);
  });
}

function buildGearMap(gearText) {
  const map = {};
  for (const chunk of splitItems(gearText||"")) {
    const item = parseItem(chunk);
    const slot = inferSlot(item);
    if (slot !== "unknown" && !["flask","charm"].includes(slot) && !map[slot]) {
      map[slot] = { item, raw:chunk };
    }
  }
  return map;
}

function itemIdentity(item, useUniqueId = true) {
  if (!item) return "";
  const uniqueId = String(item.raw || "").match(/^Unique ID:\s*(.+)$/im)?.[1]?.trim();
  if (uniqueId && useUniqueId) return `id:${uniqueId.toLowerCase()}`;
  const name = String(item.names?.[0] || "").trim().toLowerCase();
  return name ? `name:${name}` : "";
}

function sameItemIdentity(a, b) {
  // Only imports carry a Unique ID; against an in-game copy, compare names instead.
  const useUniqueId = [a, b].every(item => itemIdentity(item).startsWith("id:"));
  const aIdentity = itemIdentity(a, useUniqueId);
  return Boolean(aIdentity && aIdentity === itemIdentity(b, useUniqueId));
}

function findSavedGearEntry(gearText, slot, copiedItem) {
  const matches = splitItems(gearText || "")
    .map(raw => ({ raw, item: parseItem(raw) }))
    .filter(entry => inferSlot(entry.item) === slot);
  return matches.find(entry => sameItemIdentity(entry.item, copiedItem)) || matches[0] || null;
}

/** Puts newText in the gear set: over the same item, else over previousText, else over the first item in the slot. */
function replaceInGearMap(gearText, slot, newText, previousText = "") {
  const parts = splitItems(gearText||"").filter(chunk => {
    const item = parseItem(chunk);
    return item.rarity && item.names.length && !/^Unnamed item$/i.test(item.names[0]);
  });
  const newItem = parseItem(newText);
  const sameIndex = parts.findIndex(part => {
    const item = parseItem(part);
    return inferSlot(item) === slot && sameItemIdentity(item, newItem);
  });
  const exactIndex = sameIndex >= 0 || !previousText ? sameIndex : parts.findIndex(part => part.trim() === previousText.trim());
  let replaced = false;
  const out = [];
  for (let index = 0; index < parts.length; index++) {
    const part = parts[index];
    const s = inferSlot(parseItem(part));
    const isTarget = exactIndex >= 0 ? index === exactIndex : s === slot && !replaced;
    if (isTarget) { out.push(newText.trim()); replaced = true; continue; }
    out.push(part.trim());
  }
  if (!replaced) out.push(newText.trim());
  return out.join("\n\n");
}

// ─── Profile deserialization ──────────────────────────────────────────────────

function deserializeProfile(raw) {
  return raw?.slots?.length ? raw : PLACEHOLDER_PROFILE;
}

// ─── State ────────────────────────────────────────────────────────────────────

let activeProfile   = PLACEHOLDER_PROFILE;
let currentSession  = { playerLevel:1, playerStr:0, playerDex:0, playerInt:0, actContext:"auto", league:"poe2/Conquerors of Wraeclast" };
let savedGearMap    = {};
let savedFullSession= null;
let lastItem        = null;
let lastSlot        = "unknown";
let lastItemText    = "";
let lastMergedText  = ""; // lastItemText plus anything carried over from the saved version
let currentSavedEntry = null;
let judgeRequest    = 0;   // only the newest request may update the panel

const shell      = document.getElementById("shell");
const slotSelect = document.getElementById("slot-select");
const stageSelect= document.getElementById("stage-select");
const playerLevelDisplay = document.getElementById("player-level-display");
const noBuildWarn= document.getElementById("no-build-warn");

function populateSlots(profile) {
  slotSelect.innerHTML = "";
  (profile.slots||[]).forEach(s => {
    const o = document.createElement("option");
    o.value = s; o.textContent = slotLabel(s); slotSelect.append(o);
  });
}

function populateStages(profile) {
  stageSelect.innerHTML = "";
  Object.entries(profile.stages||{}).forEach(([k,s]) => {
    const o = document.createElement("option");
    o.value = k; o.textContent = s.label||k; stageSelect.append(o);
  });
}

function updatePlayerLevelDisplay() {
  if (playerLevelDisplay) playerLevelDisplay.textContent = String(currentSession.playerLevel || 1);
}

// Same act/level → campaign-stage thresholds used to auto-infer a stage when
// an item is first pasted with no stage saved in the session. Reused by the
// "Level Up" button so bumping the tracked level can advance the stage too.
function inferStageForLevel(lvl, actCtx) {
  return actCtx === "act1"     ? "leveling"  :
         actCtx === "act2"     ? "leveling"  :
         actCtx === "act2plus" || actCtx === "act3plus" ? (lvl >= 35 ? "earlyMaps" : "leveling") :
         actCtx === "maps"     ? "endgame"   :
         lvl >= 65 ? "endgame" : lvl >= 35 ? "earlyMaps" : "leveling";
}

// ─── Main render ──────────────────────────────────────────────────────────────

function render(itemText) {
  lastItemText = itemText;
  let item = parseItem(itemText);

  // Auto-set slot
  const det = inferSlot(item);
  if (det !== "unknown") {
    let opt = slotSelect.querySelector(`option[value="${det}"]`);
    if (!opt) {
      opt = document.createElement("option");
      opt.value = det;
      opt.textContent = slotLabel(det);
      slotSelect.append(opt);
    }
    slotSelect.value = det;
  }
  lastSlot = slotSelect.value;

  const savedEntry = findSavedGearEntry(savedFullSession?.fullGearText || "", lastSlot, item) || savedGearMap[lastSlot];
  currentSavedEntry = savedEntry;

  // Copying the equipped item again: keep what the saved version knows and the copy leaves out
  const sameItem = savedEntry?.item && sameItemIdentity(savedEntry.item, item)
    ? reconcileItemCopy(itemText, savedEntry.item) : null;
  lastMergedText = sameItem?.text || itemText;
  if (sameItem) {
    item = parseItem(lastMergedText);
    item.restoredMods = sameItem.restored;
  }
  lastItem = item;

  const tradeSection = document.getElementById("trade-value-section");
  if (tradeSection) tradeSection.style.display = "none";

  showEquippedTooltip(savedEntry?.item);
  renderTooltip(item);
  renderComparison(item, savedEntry?.item);
  renderExtras(item);
  renderSameItemNote(item, sameItem);
  if (sameItem) {
    judgeRequest += 1; // an answer for the previous item must not land here
    const changed = sameItem.status === "changed";
    clearAdvice();
    setVerdict("good", changed ? "Equipped item changed" : "Already equipped", changed
      ? "This is the item you have equipped, with new stats. Use \"Update equipped item\" to save them."
      : "This is the item you have equipped. Nothing has changed.");
  } else {
    judge();
  }

  // Unique item price lookup (non-blocking — updates badge once fetched)
  if (String(item.rarity||"").toLowerCase() === "unique") {
    fetchUniquePrice(item);
  } else {
    const pb = document.getElementById("unique-price-badge");
    if (pb) pb.style.display = "none";
  }

  shell.classList.add("visible");
}

async function fetchUniquePrice(item) {
  const pb = document.getElementById("unique-price-badge");
  if (!pb || !window.poe2Coach?.getPrices) return;
  pb.style.display = "none";

  const itemName = (item.names[0] || "").toLowerCase();
  if (!itemName) return;

  const typeMap = {
    weapon: "UniqueWeapons", body: "UniqueArmours", helmet: "UniqueArmours",
    gloves: "UniqueArmours", boots: "UniqueArmours", offhand: "UniqueArmours",
    quiver: "UniqueArmours", amulet: "UniqueAccessories", ring: "UniqueAccessories",
    belt: "UniqueAccessories", flask: "UniqueFlasks", charm: "UniqueCharms",
    jewel: "UniqueJewels", tablet: "UniqueTablets",
  };
  const type = typeMap[item.slot] || "UniqueAccessories";
  const league = (currentSession.league || "Conquerors of Wraeclast").replace(/^poe2\//, "");

  try {
    const result = await window.poe2Coach.getPrices({ type, league });
    if (!result?.prices) return;
    const entry = result.prices[itemName];
    if (!entry) return;
    const label = entry.divine && entry.divine >= 1
      ? `${entry.divine} div`
      : `${entry.exalted} ex`;
    pb.textContent = `poe.ninja: ${label}`;
    pb.title = `${entry.name} · ${entry.exalted ?? "—"} exalted · ${entry.chaos ?? "—"} chaos · ${entry.divine ?? "—"} div · League: ${league}`;
    pb.style.display = "inline-flex";
  } catch { /* price fetch failed silently */ }
}

// ─── Trade Research popup ─────────────────────────────────────────────────────

function formatAge(indexed) {
  if (!indexed) return "";
  const m = Math.floor((Date.now() - new Date(indexed).getTime()) / 60000);
  if (m < 2)  return "just now";
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  return `${Math.floor(h / 24)}d ago`;
}

function renderPriceResult(result) {
  if (!result) return '<div class="tr-error" style="color:var(--bad);">No response received.</div>';

  if (result.rarity === "unique") {
    if (result.ok && result.price != null) {
      const divLine = result.divine != null
        ? ` <span class="tr-curr" style="color:var(--poe-muted);">/ ~${result.divine.toFixed(2)} divine</span>` : "";
      return `
        <div class="tr-item-name" style="color:var(--poe-unique); font-weight:bold;">${esc(result.name)}</div>
        <div class="tr-price-main" style="font-size:18px; font-weight:bold; color:var(--poe-gold-bright); margin:4px 0;">${Math.round(result.price)}<span class="tr-curr" style="color:var(--poe-muted); font-size:11px;"> exalted</span>${divLine}</div>
        <div class="tr-source" style="font-size:10px; color:var(--poe-muted);">poe.ninja · current listings</div>`;
    }
    return `<div class="tr-no-data" style="color:var(--poe-muted);">No poe.ninja listing for "${esc(result.name || "this item")}".</div>`;
  }

  if (result.ok && result.listings?.length) {
    const rows = result.listings.map(l =>
      `<div class="tr-listing-row" style="display:flex; justify-content:space-between; align-items:center; padding:3px 6px; border:1px solid var(--poe-border-dim); border-radius:3px; margin-top:3px; background:rgba(0,0,0,0.25);">
        <span class="tr-listing-price" style="color:var(--poe-gold-bright); font-weight:600; font-size:11.5px;">${esc(l.price)}</span>
        <span class="tr-listing-acct" style="color:var(--poe-muted); font-size:10px;">${esc(l.account)} · ${formatAge(l.indexed)}</span>
      </div>`
    ).join("");
    return `<div class="tr-found" style="color:var(--poe-muted); font-size:11px; margin-bottom:4px;">${result.total} online listing${result.total !== 1 ? "s" : ""} · cheapest:</div>
            <div class="tr-listing-list" style="display:flex; flex-direction:column; gap:2px; max-height:120px; overflow-y:auto;">${rows}</div>`;
  }

  if (result.ok && result.total === 0) {
    return `<div class="tr-no-data" style="color:var(--poe-muted);">No online listings found matching key mods.</div>`;
  }

  return `<div class="tr-no-data" style="color:var(--poe-muted);">${esc(result.error || "Trade search unavailable.")}</div>`;
}

async function fetchAndShowTradeValueForItem(item, slot, isEquipped = false) {
  if (!item) return;
  const section = document.getElementById("trade-value-section");
  const summary = document.getElementById("trade-value-summary");
  const listings = document.getElementById("trade-value-listings");
  const openBtn = document.getElementById("trade-value-open-btn");
  if (!section || !summary || !listings) return;

  section.style.display = "";
  section.scrollIntoView({ behavior: "smooth", block: "nearest" });

  const label = isEquipped ? "equipped item" : "copied item";
  summary.innerHTML = `<div class="tr-loading" style="color:var(--poe-muted);">Fetching trade data for ${label}…</div>`;
  listings.innerHTML = "";

  const leagueParam = encodeURIComponent(currentSession?.league || "poe2/Conquerors of Wraeclast");
  let tradeUrl = `https://www.pathofexile.com/trade2/search/${leagueParam}`;
  if (openBtn) openBtn.onclick = () => window.poe2Coach.openTrade(tradeUrl);

  try {
    const result = await window.poe2Coach.priceCheck({
      rarity: item.rarity,
      name:   item.names?.[0] || "",
      slot:   slot,
      mods:   item.explicits || [],
      league: currentSession.league || "poe2/Conquerors of Wraeclast",
    });

    if (result?.tradeUrl) {
      tradeUrl = result.tradeUrl;
      if (openBtn) openBtn.onclick = () => window.poe2Coach.openTrade(tradeUrl);
    }

    summary.innerHTML = renderPriceResult(result);

    const rarityL = (item.rarity || "").toLowerCase();
    const mods = item.explicits || [];
    if (rarityL !== "unique" && !result?.listings?.length && mods.length) {
      const modRows = mods.slice(0, 5).map((l, i) => {
        return `<div class="tr-mod-row" style="display:flex; align-items:center; gap:4px; font-size:11px; margin-top:2px;"><span style="color:var(--poe-mod);">${esc(l)}</span></div>`;
      }).join("");
      listings.innerHTML = `<div class="tr-mods-header" style="color:var(--poe-muted); margin-top:6px; font-size:11px;">Search manually on trade for:</div><div class="tr-mods">${modRows}</div>`;
    }
  } catch (err) {
    summary.innerHTML = `<div class="tr-error" style="color:var(--bad);">Error: ${esc(err.message)}</div>`;
  }
}

// ─── IPC ─────────────────────────────────────────────────────────────────────

window?.poe2Coach?.onItemDetected?.(({ itemText, session }) => {
  savedFullSession = session || null;

  if (session) {
    const ps = session.pobbBuild?.stats || {};
    const pStats = session.pobStats || session.pobbBuild?.stats || {};
    currentSession.playerLevel = Number(session.playerLevel) || Number(ps.level) || 1;
    currentSession.playerStr   = Number(session.playerStr)   || Number(ps.str)   || 0;
    currentSession.playerDex   = Number(session.playerDex)   || Number(ps.dex)   || 0;
    currentSession.playerInt   = Number(session.playerInt)   || Number(ps.int)   || 0;
    currentSession.hitChance   = pStats.hitChance !== undefined ? Number(pStats.hitChance) : null;
    currentSession.resistances = pStats.resistances || null;
    currentSession.keystones   = session.pobbBuild?.keystones || [];
    currentSession.actContext  = session.actContext || "auto";
    currentSession.league      = session.league || "poe2/Conquerors of Wraeclast";
    updatePlayerLevelDisplay();

    // Trigger ignore mouse state to match active HUD Mode when item is updated
    if (window.poe2Coach?.setIgnoreMouseEvents) {
      window.poe2Coach.setIgnoreMouseEvents(hudMode);
    }

    if (session.importedProfile) {
      activeProfile = deserializeProfile(session.importedProfile);
      noBuildWarn.style.display = "none";
    } else {
      activeProfile = PLACEHOLDER_PROFILE;
      noBuildWarn.style.display = "";
    }
    savedGearMap = buildGearMap(session.fullGearText || "");

    populateSlots(activeProfile);
    populateStages(activeProfile);

    if (session.slot  && slotSelect.querySelector(`option[value="${session.slot}"]`))   slotSelect.value  = session.slot;
    if (session.stage && stageSelect.querySelector(`option[value="${session.stage}"]`)) {
      stageSelect.value = session.stage;
    } else {
      // Auto-infer stage from actContext or player level
      const lvl = currentSession.playerLevel;
      const actCtx = currentSession.actContext;
      const inferredStage =
        actCtx === "act1"     ? "leveling"  :
        actCtx === "act2"     ? "leveling"  :
        actCtx === "act2plus" || actCtx === "act3plus" ? (lvl >= 35 ? "earlyMaps" : "leveling") :
        actCtx === "maps"     ? "endgame"   :
        lvl >= 65 ? "endgame" : lvl >= 35 ? "earlyMaps" : "leveling";
      if (stageSelect.querySelector(`option[value="${inferredStage}"]`)) {
        stageSelect.value = inferredStage;
      }
    }
  } else {
    noBuildWarn.style.display = "";
    populateSlots(activeProfile);
    populateStages(activeProfile);
    updatePlayerLevelDisplay();
  }

  render(itemText);
});

// Re-render on slot/stage change
slotSelect.addEventListener("change",  () => { if (lastItemText) render(lastItemText); });
stageSelect.addEventListener("change", () => { if (lastItemText) render(lastItemText); });

// Gained a level in-game? Bump the tracked player level in place, persist it to the
// session (so Settings and future item comparisons see it too), nudge the campaign
// stage forward if the new level crosses into the next bucket, and judge the
// displayed item again for the new level.
document.getElementById("level-up-btn").addEventListener("click", () => {
  const next = Math.min(100, (Number(currentSession.playerLevel) || 1) + 1);
  currentSession.playerLevel = next;
  updatePlayerLevelDisplay();

  if (savedFullSession) {
    savedFullSession.playerLevel = next;
    window.poe2Coach.saveSession(savedFullSession);
  }

  const inferredStage = inferStageForLevel(next, currentSession.actContext || "auto");
  if (stageSelect.querySelector(`option[value="${inferredStage}"]`)) {
    stageSelect.value = inferredStage;
  }

  if (lastItemText) render(lastItemText);
});

// Set, replace, or update the exact equipped item. Matching by Unique ID/name
// prevents an upgraded Ring 2 or second weapon from overwriting the first one.
// Shared by both the neutral "Set as equipped" action and the "Upgrade" action —
// they perform the identical swap; only the button label/confirmation differ.
function swapEquippedItem() {
  if (!savedFullSession || !lastItemText || lastSlot === "unknown") return null;
  const previousEntry = currentSavedEntry || savedGearMap[lastSlot];
  const previousName = previousEntry?.item?.names?.[0] || null;
  savedFullSession.fullGearText = replaceInGearMap(savedFullSession.fullGearText||"", lastSlot, lastMergedText || lastItemText, previousEntry?.raw);
  savedGearMap = buildGearMap(savedFullSession.fullGearText);
  window.poe2Coach.saveSession(savedFullSession);
  return previousName;
}

document.getElementById("set-equipped-btn").addEventListener("click", () => {
  swapEquippedItem();
  render(lastItemText);
});

document.getElementById("upgrade-btn").addEventListener("click", () => {
  const previousName = swapEquippedItem();
  const newName = lastItem?.names?.[0] || "this item";
  render(lastItemText);

  const note = document.getElementById("upgrade-confirm");
  if (note) {
    note.textContent = previousName ? `Upgraded: ${previousName} → ${newName}` : `Equipped: ${newName}`;
    note.style.display = "";
    clearTimeout(note._hideTimer);
    note._hideTimer = setTimeout(() => { note.style.display = "none"; }, 5000);
  }
});

document.getElementById("ai-btn").addEventListener("click", () => {
  if (lastItemText) judge({ force: true });
});

// Dismiss / settings / full compare
if (typeof document !== "undefined") {
  document.getElementById("close-btn")?.addEventListener("click",      () => window.poe2Coach?.dismiss?.());
  document.getElementById("settings-btn")?.addEventListener("click",   () => window.poe2Coach?.openSettings?.());
  document.getElementById("fullcompare-btn")?.addEventListener("click",() => window.poe2Coach?.openSettings?.());
  document.addEventListener?.("keydown", e => { if (e.key==="Escape") window.poe2Coach?.dismiss?.(); });
}

// HUD click-through toggle
let hudMode = false;
const hudToggleBtn = document.getElementById("hud-toggle-btn");
if (hudToggleBtn) {
  hudToggleBtn.addEventListener("click", () => {
    hudMode = !hudMode;
    if (hudMode) {
      hudToggleBtn.textContent = "🔒 HUD Mode";
      hudToggleBtn.title = "HUD Mode Active (clicks pass through to game)";
      hudToggleBtn.classList.add("primary");
      const hint = document.getElementById("footer-hint");
      if (hint) hint.textContent = "HUD Mode Active · Press Escape to close overlay";
      if (window.poe2Coach?.setIgnoreMouseEvents) {
        window.poe2Coach.setIgnoreMouseEvents(true);
      }
    } else {
      hudToggleBtn.textContent = "🔓 HUD Mode";
      hudToggleBtn.title = "Toggle Click-Through HUD Mode";
      hudToggleBtn.classList.remove("primary");
      const hint = document.getElementById("footer-hint");
      if (hint) hint.textContent = "Ctrl+C on item in-game · Esc to dismiss";
      if (window.poe2Coach?.setIgnoreMouseEvents) {
        window.poe2Coach.setIgnoreMouseEvents(false);
      }
    }
  });
}

if (typeof document !== "undefined") {
  // Trade Research
  document.getElementById("price-btn")?.addEventListener("click", () => {
    if (lastItem) fetchAndShowTradeValueForItem(lastItem, lastSlot, false);
  });

  const eqTradeBtn = document.getElementById("eq-trade-btn");
  if (eqTradeBtn) {
    eqTradeBtn.addEventListener("click", () => {
      const savedEntry = currentSavedEntry || savedGearMap[lastSlot];
      if (savedEntry?.item) {
        fetchAndShowTradeValueForItem(savedEntry.item, lastSlot, true);
      }
    });
  }

  // Initial populate
  if (typeof activeProfile !== "undefined" && typeof populateSlots === "function") {
    populateSlots(activeProfile);
    populateStages(activeProfile);
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    itemIdentity,
    sameItemIdentity,
    findSavedGearEntry,
    gemCoachPlan,
  };
}
