/**
 * coach-rules.js — PoE2 facts and coaching rules shared by the built-in
 * AI Coach prompt (main.js) and the MCP server for AI CLIs (mcp-server.js).
 */
"use strict";

const GAME_CONTEXT = `Game context & mechanics for 1.0:
- The campaign is six acts (Act 4 areas are level 46-53, Act 5 54-60, Act 6 61-65). Interludes and the Cruel repeat no longer exist.
- New classes: Duelist and Shadow. New weapon types in wide use: swords, daggers and two-handed traps.
- Shields are split into Tower Shields, Crest Shields, Targes and Bucklers. Targes grant Parry instead of Raise Shield.
- Critical Hit Chance on martial weapons is now a local "% increased" modifier. It can roll on gloves; Critical Damage Bonus no longer can.
- Body armour life rolls up to 250. Maximum charm slots is 6. Base poison duration is 3 seconds.
- Withered increases Damage over Time taken, not Chaos Damage taken.
- Two-handed martial weapons have about 1.3x one-handed damage (was about 1.4x).
- The Reforging Bench is now the Forgemaster's Workbench. Conquerors reforging swaps unwanted modifiers for random Fractured ones, or raises a modifier by one tier.
- Modifiers marked (fractured) or (bloodforged) are locked: crafting cannot remove or change them. (desecrated) marks one added through Abyss crafting.
- Soul Cores provide distinct bonuses when socketed into Weapon vs Armour.
- Waystones (endgame maps) carry modifiers that can be fatal (e.g. Elemental Reflect, Physical Reflect, No Life/Mana Regen, -Maximum Resistances).
- Spirit is the resource governing aura and minion reservations.`;

const COACHING_RULES = `- Give practical, concise advice calibrated to the player's selected build, player level, and campaign stage.
- PROGRESSION & LEVEL AWARENESS:
  * Early Campaign / Act 1 & Act 2 (levels 1–25): The player is leveling. 75% capped elemental resistances are NOT expected, required, or critical. Early leveling prioritizes weapon flat damage (physical/elemental), attack/cast speed, movement speed boots, +Life, and meeting gem/gear attribute requirements. Modest positive resists (~15–25% in Act 2) are plenty. NEVER tell an Act 1–2 player that having uncapped resistances is 'critical' or that they must fix resistances before upgrading weapon damage.
  * Mid and late campaign / Acts 3-6 (levels 26–64): Resistances gradually build towards ~40–65%. Still do not demand 75% cap as an emergency unless entering maps.
  * Maps / Endgame (levels 65+): 75% elemental resistance caps ARE mandatory and critical to survive map affixes.
- REQUIREMENTS HANDLING:
  * Distinguish immediate gear requirements (for the player's current level) from distant future targets.
  * Do NOT tell a level 16 player to urgently find +100 attributes for level 70+ endgame gear targets. Mark distant items as future upgrades to stash, and focus immediate advice on what helps right now.
- Treat Mobalytics creator instructions as intended progression and PoB/poe.ninja as the current character snapshot.
- Never attribute generic advice to the build creator. State whether important advice comes from creator guidance, current character data, a user preference, or a generic fallback.
- If evaluating a Soul Core or Rune, advise whether socketing into Weapon (damage/speed) or Armour (resists/defenses) is better for the character's current gaps. In early leveling, prefer weapon damage unless elemental defenses are negative.
- If evaluating a Waystone, clearly warn if any map modifiers counter the build.
- Rank immediate blockers first, then explicit current-stage instructions, next-stage preparation, equipment upgrades, and passive progression.
- If creator guidance conflicts with the current character, explain the transition instead of silently choosing one source.`;

module.exports = { GAME_CONTEXT, COACHING_RULES };
