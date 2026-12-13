/**
 * parser.js — Pure PoE2 item text parsing (DOM-independent)
 *
 * Safe to import in both Node.js (tests) and Electron renderer context.
 */
"use strict";

function parseItem(text) {
  const raw = String(text || "");
  const allLines = raw.split(/\r?\n/).map(l => l.trim()).filter(Boolean);

  const itemClass = extractMeta(allLines, /^Item Class:\s*(.+)$/i);
  const rarity    = extractMeta(allLines, /^Rarity:\s*(.+)$/i);
  const ilvl      = extractMeta(allLines, /^Item Level:\s*(\d+)$/i);
  const quality   = extractMeta(allLines, /^Quality:\s*([^(]+)/i);

  // Name(s): lines right after Rarity: line, not matching meta patterns
  const rarityIdx = allLines.findIndex(l => /^Rarity:/i.test(l));
  const names = [];
  if (rarityIdx !== -1) {
    for (let i = rarityIdx + 1; i < allLines.length && names.length < 2; i++) {
      if (/^(Item Class|Requires|Item Level|Quality|Unidentified|Corrupted|Mirrored):/i.test(allLines[i])) break;
      if (allLines[i] === "--------") break;
      names.push(allLines[i]);
    }
  } else {
    // If no Rarity header (e.g. some manual copies or simple lines), name is the first line
    if (allLines.length && !allLines[0].startsWith("Item Class:")) {
      names.push(allLines[0]);
    }
  }

  // Requirements section
  const reqLine = allLines.find(l => /^Requires:/i.test(l)) || "";
  const reqLevel  = Number((reqLine.match(/Level\s+(\d+)/i)||[])[1]||0) || Number((allLines.join(" ").match(/Requires.*?Level\s+(\d+)/i)||[])[1]||0);
  const reqStr    = Number((reqLine.match(/(\d+)\s*Str/i)||[])[1]||0);
  const reqDex    = Number((reqLine.match(/(\d+)\s*Dex/i)||[])[1]||0);
  const reqInt    = Number((reqLine.match(/(\d+)\s*Int/i)||[])[1]||0);

  // Properties (armour, evasion, energy shield, damage, etc)
  const propLines = [];
  const modLines  = [];
  let inMods = false;
  for (const line of allLines) {
    if (/^(Item Class|Rarity|Requires|Item Level|Quality|Unidentified|Corrupted|Mirrored):/i.test(line)) continue;
    if (/^--------$/.test(line)) { inMods = true; continue; }
    if (!inMods && /^(Armour|Evasion Rating|Energy Shield|Physical Damage|Elemental Damage|Critical Hit Chance|Attacks per Second|Weapon Range):\s*[\d(]/i.test(line)) {
      propLines.push(line);
    } else if (inMods) {
      modLines.push(line);
    }
  }

  // Socket bonuses for Soul Cores / Runes
  const socketBonuses = {};
  for (const line of allLines) {
    const sm = line.match(/^(Weapon|Armour|Armor|Shield|Focus|Helmet|Boots|Gloves|Body Armour):\s*(.+)$/i);
    if (sm) {
      const target = sm[1].toLowerCase().replace("armor", "armour");
      socketBonuses[target] = sm[2].trim();
    }
  }

  // Map / Waystone & Ultimatum metadata
  const waystoneTier = Number(extractMeta(allLines, /^Waystone Tier:\s*(\d+)$/i)) ||
    Number((allLines.join(" ").match(/Waystone\s*\(Tier\s*(\d+)\)/i)||[])[1]||0) ||
    Number((allLines.join(" ").match(/Tier\s*(\d+)\s*Waystone/i)||[])[1]||0) || null;
  const ultimatumReq = extractMeta(allLines, /^Requires:\s*(.+)$/i) || null;
  const ultimatumReward = extractMeta(allLines, /^Reward:\s*(.+)$/i) || null;

  // Separate implicits from explicits
  const sections2 = raw.split(/\r?\n--------\r?\n/);
  const modSections = sections2
    .map(sec => sec.split(/\r?\n/).map(l => l.trim()).filter(Boolean))
    .filter(lines => !lines.some(l => /^Rarity:/i.test(l)))
    .map(parseModSection)
    .filter(section => section.mods.length);
  // With several sections the first holds implicits/runes, unless its own markers say otherwise.
  const hasImplicitSection = modSections.length >= 2 && !modSections[0].isExplicit;
  const implicitMods = hasImplicitSection ? modSections[0].mods : [];
  const explicitMods = modSections.slice(hasImplicitSection ? 1 : 0).flatMap(s => s.mods);
  const implicits = implicitMods.map(m => m.line);
  const explicits = explicitMods.map(m => m.line);

  const parsed = {
    raw, itemClass, rarity, ilvl, quality, names,
    reqLevel, reqStr, reqDex, reqInt, reqLine,
    propLines, implicits, explicits,
    mods: [...implicits, ...explicits],
    // Parallel to implicits/explicits: "fractured", "desecrated", "rune", ... or null
    implicitTags: implicitMods.map(m => m.tag),
    explicitTags: explicitMods.map(m => m.tag),
    // The copy says the item is fractured but not which modifier (plain Ctrl+C)
    hasUnlistedFracture: allLines.some(l => /^Fractured Item$/i.test(l))
      && !explicitMods.some(m => m.tag === "fractured"),
    socketBonuses,
    waystoneTier,
    ultimatumReq,
    ultimatumReward,
  };

  parsed.slot = inferSlot(parsed);
  return parsed;
}

// Where a modifier came from, most specific first. The game writes these as
// "{ Fractured Prefix Modifier ... }" headers or "(desecrated)" suffixes, PoB as "{fractured}" prefixes.
const MOD_TAGS = ["bloodforged", "fractured", "desecrated", "crafted", "rune", "enchant", "implicit"];
// League-crafted modifiers, which a copy of the item may leave out or not mark
const SPECIAL_MOD_TAGS = ["bloodforged", "fractured", "desecrated"];
// Nothing can remove or change these once they are on the item
const LOCKED_MOD_TAGS = ["bloodforged", "fractured"];

const MOD_HEADER = /^\{\s*([^"{}]*?)\bModifier\b.*\}$/i;

function cleanModLine(line) {
  return String(line || "").replace(/\{[a-zA-Z0-9_]+\}/g, "").replace(/\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
}

function inlineModTag(line) {
  const markers = (String(line).match(/\{[a-z]+\}|\([a-z]+\)/gi) || []).map(m => m.slice(1, -1).toLowerCase());
  return MOD_TAGS.find(tag => markers.includes(tag)) || null;
}

function parseModSection(lines) {
  const mods = [];
  let isExplicit = false;
  let header = null;
  let inReminder = false;
  for (const raw of lines) {
    // Reminder text in parentheses can wrap over several lines
    if (inReminder || (raw.startsWith("(") && !raw.includes(")"))) {
      inReminder = !raw.includes(")");
      continue;
    }
    const headerMatch = raw.match(MOD_HEADER);
    if (headerMatch) {
      const kind = headerMatch[1].toLowerCase();
      header = { tag: MOD_TAGS.find(tag => kind.includes(tag)) || null };
      if (/prefix|suffix|unique/.test(kind)) isExplicit = true;
      continue;
    }
    const line = cleanModLine(raw);
    const tag = inlineModTag(raw) || header?.tag || null;
    // A header or marker proves the line is a modifier even when its wording is unfamiliar
    if (!line || !(header || tag || isModLike(line))) continue;
    if (SPECIAL_MOD_TAGS.includes(tag)) isExplicit = true;
    mods.push({ line, tag });
  }
  return { mods, isExplicit };
}

/**
 * Adds up lines for the same stat. The game lists each modifier separately
 * (+7 and +27 to maximum Mana), Path of Building only the total (+34).
 */
function combineModLines(lines) {
  const NUMBER = /[+-]?\d+(?:\.\d+)?/g;
  const combined = new Map();
  for (const line of lines || []) {
    const numbers = line.match(NUMBER) || [];
    const additive = numbers.length === 1 || /^Adds \d+ to \d+ /i.test(line);
    const key = additive ? line.toLowerCase().replace(NUMBER, "#") : line.toLowerCase();
    const entry = combined.get(key);
    if (!entry) combined.set(key, { line, numbers: numbers.map(Number), additive });
    else if (additive) {
      entry.numbers = entry.numbers.map((n, i) => Math.round((n + Number(numbers[i])) * 100) / 100);
      let i = 0;
      entry.line = entry.line.replace(NUMBER, old => {
        const total = entry.numbers[i++];
        return /^[+-]/.test(old) && total >= 0 ? `+${total}` : String(total);
      });
    }
  }
  return [...combined.values()].map(entry => entry.line);
}

function comparableMods(item) {
  return [
    ...item.implicits.map((line, i) => ({ line, tag: item.implicitTags[i] })),
    ...item.explicits.map((line, i) => ({ line, tag: item.explicitTags[i] })),
  ]
    // Imports and game copies write these differently
    .filter(m => !/^(Bonded|Charm Slots):/i.test(m.line))
    .map(m => ({ ...m, key: m.line.toLowerCase(), stat: m.line.toLowerCase().replace(/[+-]?\d+(?:\.\d+)?/g, "#") }));
}

/**
 * Compares a fresh copy with the saved version of the same item. The caller
 * has already matched them by name or Unique ID.
 *
 * Returns null when they turn out to be different items, otherwise:
 *   status   "unchanged" | "changed"
 *   text     the copy, with marks and locked modifiers it left out put back
 *   restored modifier lines taken from the saved version
 *   added / removed  modifier lines that differ
 */
function reconcileItemCopy(text, saved) {
  const copy = parseItem(text);
  if (!saved) return null;
  let remaining = comparableMods(saved);
  const matched = [];
  let added = [];
  for (const mod of comparableMods(copy)) {
    const index = remaining.findIndex(m => m.key === mod.key);
    if (index < 0) { added.push(mod); continue; }
    matched.push({ copy: mod, saved: remaining.splice(index, 1)[0] });
  }

  // The same total, split differently between the two sources, is no change
  const total = (mods, stat) => combineModLines(mods.filter(m => m.stat === stat).map(m => m.line)).join("\n").toLowerCase();
  for (const stat of new Set(added.map(m => m.stat))) {
    if (total(added, stat) !== total(remaining, stat)) continue;
    added = added.filter(m => m.stat !== stat);
    remaining = remaining.filter(m => m.stat !== stat);
  }

  const isRare = [copy, saved].every(item => /^rare$/i.test(item.rarity));
  const differs = added.length > 0 || remaining.length > 0;
  if (!matched.length || (copy.ilvl && saved.ilvl && copy.ilvl !== saved.ilvl)) return null;
  // Magic and unique names repeat between items, so only a rare name proves a changed item is the same one
  if (differs && !isRare) return null;

  // Locked modifiers cannot leave an item. A desecrated one can, so only assume
  // the copy left it out when nothing else about the item changed.
  const onlySpecialMissing = !added.length && remaining.every(m => SPECIAL_MOD_TAGS.includes(m.tag));
  const restored = remaining.filter(m =>
    !added.some(other => other.stat === m.stat)
    && (LOCKED_MOD_TAGS.includes(m.tag) || (onlySpecialMissing && m.tag === "desecrated")));
  const removed = remaining.filter(m => !restored.includes(m));

  const lines = String(text).split(/\r?\n/);
  for (const pair of matched) {
    if (pair.copy.tag || !SPECIAL_MOD_TAGS.includes(pair.saved.tag)) continue;
    const index = lines.findIndex(l => !inlineModTag(l) && cleanModLine(l).toLowerCase() === pair.copy.key);
    if (index >= 0) lines[index] = `{${pair.saved.tag}}${lines[index].trim()}`;
  }
  if (restored.length) {
    const restoredLines = restored.map(m => `{${m.tag}}${m.line}`);
    const lastMod = copy.explicits[copy.explicits.length - 1];
    const index = lastMod ? lines.findLastIndex(l => cleanModLine(l) === lastMod) : -1;
    if (index >= 0) lines.splice(index + 1, 0, ...restoredLines);
    else lines.push("--------", ...restoredLines);
  }

  return {
    status: added.length || removed.length ? "changed" : "unchanged",
    text: lines.join("\n"),
    restored: restored.map(m => m.line),
    added: combineModLines(added.map(m => m.line)),
    removed: combineModLines(removed.map(m => m.line)),
  };
}

/** Modifier lines with their source spelled out, for the AI coach. */
function describeMods(item) {
  const describe = (lines, tags) => (lines || []).map((line, i) =>
    SPECIAL_MOD_TAGS.includes(tags?.[i]) ? `${line} (${tags[i]})` : line);
  return [...describe(item.implicits, item.implicitTags), ...describe(item.explicits, item.explicitTags)];
}

function extractMeta(lines, regex) {
  const l = lines.find(x => regex.test(x));
  return l ? (l.match(regex)||[])[1]?.trim() || "" : "";
}

function isModLike(line) {
  if (!line) return false;
  if (line.startsWith("{") && line.endsWith("}")) return false;
  if (/^(Item Class|Rarity|Requires|Item Level|Quality|Unidentified|Corrupted|Mirrored):?/i.test(line)) return false;
  if (/^(Armour|Evasion Rating|Energy Shield|Physical Damage|Critical Hit Chance|Attacks per Second|Weapon Range|Elemental Damage):\s*[\d(]/i.test(line)) return false;
  if (/^(Rune|Sockets|Evasion):/i.test(line)) return false;
  if (/^(Normal|Magic|Rare|Unique|Currency|Gem|Superior)$/i.test(line)) return false;
  if (/^--------$/.test(line)) return false;
  return /[+\-%\d]|adds|increased|reduced|maximum|speed|damage|life|strength|dexterity|intelligence|armour|evasion|energy shield|projectile|bow|crossbow|resistance|reload|chance|bonus|more|less|wither|poison|ignite|shock|freeze|chill|spirit|tribute|altar|tier|wisp/i.test(line);
}

function inferSlot(item) {
  if (!item || (!item.rarity && !item.names?.length)) return null;

  const cls  = String(item.itemClass || "").toLowerCase();
  const name = String((item.names[1] || item.names[0] || "")).toLowerCase();

  if (/uncut\s+support\s+gems?/.test(cls) || /uncut\s+support\s+gem/.test(name)) return "uncut_support";
  if (/uncut\s+skill\s+gems?/.test(cls) || /uncut\s+skill\s+gem/.test(name)) return "uncut_skill";
  
  if (/flasks?/.test(cls))    return "flask";
  if (/charms?/.test(cls))    return "charm";
  if (/belts?/.test(cls))     return "belt";
  if (/rings?/.test(cls))     return "ring";
  if (/amulets?/.test(cls))   return "amulet";
  if (/quivers?/.test(cls))   return "quiver";
  if (/gloves?/.test(cls))    return "gloves";
  if (/boots?/.test(cls))     return "boots";
  if (/helmets?/.test(cls))   return "helmet";
  if (/body\s+armou?rs?/.test(cls)) return "body";
  if (/shields?|bucklers?|targes?/.test(cls) || /foc(?:us|i)/.test(cls)) return "offhand";
  if (/^weapons?$|bows?|crossbows?|staves|staff|wands?|sceptres?|maces?|swords?|axes|daggers?|quarterstaves|spears?|flails?|claws?|traps?|talismans?/.test(cls)) return "weapon";
  if (/soul\s*cores?/.test(cls) || /soul\s*core/i.test(name)) return "soul_core";
  if (/runes?/.test(cls) || /\brune\b/i.test(name))           return "rune";
  if (/tablets?/.test(cls) || /tablet/i.test(name))           return "tablet";
  if (/waystones?/.test(cls) || /waystone/i.test(name))       return "waystone";
  if (/ultimatum/.test(cls) || /inscribed\s+ultimatum/i.test(name)) return "ultimatum";
  if (/jewels?/.test(cls) || /jewel/i.test(name))             return "jewel";
  if (/relics?/.test(cls) || /relic/i.test(name))             return "relic";

  // fallback: base name
  if (/quiver/.test(name))    return "quiver";
  if (/bow|crossbow|staff|wand|sceptre|mace|sword|axe|dagger|quarterstaff|\bspear\b|\bflail\b|\bclaw\b|\btrap\b|\bshank\b|\bknife\b/.test(name)) return "weapon";
  if (/helmet|helm|cap|hood|mask|crown/.test(name)) return "helmet";
  if (/body armour|body armor|vestments|vest|robe|coat|plate|garb|jacket|mail/.test(name)) return "body";
  if (/glove|bracer|gauntlet|mitt/.test(name)) return "gloves";
  if (/boot|greave|shoe|sandal|slipper/.test(name)) return "boots";
  if (/amulet|talisman/.test(name)) return "amulet";
  if (/ring/.test(name)) return "ring";
  if (/belt|sash/.test(name)) return "belt";
  if (/soul\s*core/.test(name)) return "soul_core";
  if (/\brune\b/.test(name)) return "rune";
  if (/tablet/.test(name)) return "tablet";
  if (/waystone/.test(name)) return "waystone";
  if (/ultimatum/.test(name)) return "ultimatum";
  if (/jewel/.test(name)) return "jewel";
  if (/relic/.test(name)) return "relic";

  return "unknown";
}

function getModType(line) {
  const clean = String(line || "").toLowerCase().trim();
  if (
    /maximum life/i.test(clean) ||
    /maximum mana/i.test(clean) ||
    /adds \d+ to \d+ (physical|cold|lightning|fire|chaos) damage/i.test(clean) ||
    /to armour/i.test(clean) ||
    /to evasion rating/i.test(clean) ||
    /maximum energy shield/i.test(clean) ||
    /maximum ward/i.test(clean) ||
    /increased (armour|evasion|energy shield|ward|physical damage|spell damage)/i.test(clean) ||
    /\+?\d+ to level of/i.test(clean)
  ) {
    return "prefix";
  }
  if (
    /resistance/i.test(clean) ||
    /(strength|dexterity|intelligence|attributes)/i.test(clean) ||
    /speed/i.test(clean) ||
    /critical/i.test(clean) ||
    /accuracy/i.test(clean) ||
    /rarity of items/i.test(clean) ||
    /reduced enemy/i.test(clean) ||
    /penetrates/i.test(clean)
  ) {
    return "suffix";
  }
  return "unknown";
}

function analyzeCraftingPotential(item) {
  if (!item || !item.mods) return null;
  const rarity = String(item.rarity || "").toLowerCase();
  if (rarity !== "rare" && rarity !== "magic") return null;

  let prefixes = 0;
  let suffixes = 0;
  const details = [];

  for (const mod of item.explicits || []) {
    const type = getModType(mod);
    if (type === "prefix") {
      prefixes++;
      details.push({ mod, type: "Prefix" });
    } else if (type === "suffix") {
      suffixes++;
      details.push({ mod, type: "Suffix" });
    } else {
      if (/life|mana|damage/i.test(mod)) {
        prefixes++;
        details.push({ mod, type: "Prefix (inferred)" });
      } else {
        suffixes++;
        details.push({ mod, type: "Suffix (inferred)" });
      }
    }
  }

  const maxPrefix = rarity === "rare" ? 3 : 1;
  const maxSuffix = rarity === "rare" ? 3 : 1;

  const openPrefixes = Math.max(0, maxPrefix - prefixes);
  const openSuffixes = Math.max(0, maxSuffix - suffixes);

  return {
    prefixes,
    suffixes,
    maxPrefix,
    maxSuffix,
    openPrefixes,
    openSuffixes,
    details
  };
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

const esc = escapeHtml;

if (typeof module !== "undefined" && module.exports) {
  module.exports = { parseItem, reconcileItemCopy, combineModLines, describeMods, extractMeta, isModLike, inferSlot, getModType, analyzeCraftingPotential, escapeHtml, esc };
}

