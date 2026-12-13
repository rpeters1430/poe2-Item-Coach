/**
 * leagues.js — current PoE2 league names (pure, DOM-independent)
 *
 * Trade ids verified against https://www.pathofexile.com/api/trade2/data/leagues
 * (2026-12-12). Update CHALLENGE_LEAGUE when a new league launches.
 */
"use strict";

const CHALLENGE_LEAGUE = "Conquerors of Wraeclast";
const DEFAULT_LEAGUE = `poe2/${CHALLENGE_LEAGUE}`;

// SSF characters cannot trade, so SSF leagues are selectable but price lookups
// use the matching trade league.
const VALID_LEAGUES = [
  DEFAULT_LEAGUE,
  `poe2/HC ${CHALLENGE_LEAGUE}`,
  `poe2/SSF ${CHALLENGE_LEAGUE}`,
  `poe2/HC SSF ${CHALLENGE_LEAGUE}`,
  "poe2/Standard",
  "poe2/Hardcore",
];

// Maps any saved value, including retired Early Access leagues, to a current league.
function normalizeLeague(value) {
  const name = String(value || "").trim().replace(/^poe2\//i, "");
  if (!name) return DEFAULT_LEAGUE;
  const exact = VALID_LEAGUES.find(l => l.slice(5).toLowerCase() === name.toLowerCase());
  if (exact) return exact;

  const hardcore = /\b(hardcore|hc)\b/i.test(name);
  const ssf = /\b(solo self-found|ssf)\b/i.test(name);
  if (/^(hardcore )?solo self-found$/i.test(name)) return hardcore ? "poe2/Hardcore" : "poe2/Standard";
  return `poe2/${hardcore ? "HC " : ""}${ssf ? "SSF " : ""}${CHALLENGE_LEAGUE}`;
}

function tradeLeague(value) {
  return normalizeLeague(value).replace(/\bSSF /, "");
}

module.exports = { CHALLENGE_LEAGUE, DEFAULT_LEAGUE, VALID_LEAGUES, normalizeLeague, tradeLeague };
