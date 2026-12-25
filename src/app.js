// Used until something is imported: only the slot and stage lists. Its data-free
// stages also tell coach-data.js that this is not a guide.
const BUILD_PROFILES = {
  genericAttack: {
    name: "No build imported",
    imported: false,
    slots: ["weapon", "offhand", "quiver", "helmet", "body", "gloves", "boots", "ring", "amulet", "belt"],
    focus: { attack: true, melee: true },
    stages: {
      leveling: { label: "Leveling / Campaign" },
      earlyMaps: { label: "Early Maps" },
      endgame: { label: "Endgame" },
    },
    importedStages: [],
  },
};

const SAMPLE_CURRENT = `Item Class: Quivers
Rarity: Rare
Oblivion Quill
Fire Quiver
--------
Requires: Level 26
--------
Item Level: 40
--------
Adds 3 to 5 Fire damage to Attacks
--------
Adds 2 to 8 Physical Damage to Attacks
35% increased Damage with Bow Skills`;

const SAMPLE_NEW = `Item Class: Quivers
Rarity: Rare
Frost Needle
Feathered Quiver
--------
Requires: Level 30, 42 Dex, 22 Int
--------
Item Level: 44
--------
Adds 4 to 9 Cold Damage to Attacks
+18 to Intelligence
+22 to maximum Life
18% increased Damage with Bow Skills
+16% to Cold Resistance`;

const SAMPLE_GEAR_SET = `${SAMPLE_CURRENT}

Item Class: Boots
Rarity: Rare
Trail Leapers
Embossed Boots
--------
Requires: Level 18, 22 Dex
--------
+15% increased Movement Speed
+18 to maximum Life
+21% to Lightning Resistance

Item Class: Gloves
Rarity: Rare
Cold Grips
Bound Bracers
--------
Requires: Level 22, 18 Dex, 12 Int
--------
Adds 2 to 5 Cold Damage to Attacks
+14 to Dexterity
+17 to maximum Life

Item Class: Amulets
Rarity: Rare
Bright Talisman
Lapis Amulet
--------
Requires: Level 31
--------
+22 to Intelligence
+18% to Cold Resistance
+20 to maximum Life`;

const SAMPLE_MOBALYTICS_GUIDE_TEXT = `https://mobalytics.gg/poe-2/builds/ice-shot-deadeye-leveling-guide
0.5 Ice Shot Deadeye Leveling Guide
Ranger Deadeye
By Fubgun

Variants
lvl 1-14
lvl 15-23
lvl 24-30
lvl 31-41
lvl 42-59
lvl 60+

Skills
Ice Shot
Freezing Salvo
Freezing Mark
Herald of Ice
Wind Dancer
Combat Frenzy

Gear
Early on, prioritize flat damage on your bow and rings.
Look for movement speed on boots.
Life and resistances are strong on helmet, body armour, gloves, boots, belt and jewelry.
Use helmet, belt and amulet to fix attributes if you are missing Strength, Dexterity or Intelligence.
For gloves and rings, flat damage to attacks is very useful while leveling.
Upgrade flasks around levels 10, 16, 23, 30, 40, 50 and 60.
Later, look for bow damage, projectile damage, cold damage to attacks, attack speed, critical stats, life and resistances.`;

const qs = sel => (typeof document !== "undefined" ? document.querySelector(sel) : null);
const buildSelect = qs("#buildSelect");
const slotSelect = qs("#slotSelect");
const stageSelect = qs("#stageSelect");
const currentItem = qs("#currentItem");
const newItem = qs("#newItem");
const results = qs("#results");
const playerLevelInput = qs("#playerLevel");
const playerStrInput = qs("#playerStr");
const playerDexInput = qs("#playerDex");
const playerIntInput = qs("#playerInt");
const userPreferencesInput = qs("#userPreferences");
const fullGearText = qs("#fullGearText");
const healthResults = qs("#healthResults");
const equipmentFields = qs("#equipmentFields");
const buildFileInput = qs("#buildFileInput");
const buildFolderInput = qs("#buildFolderInput");
const importSummary = qs("#importSummary");
const mobalyticsUrlInput = qs("#mobalyticsUrlInput");
const mobalyticsGuideText = qs("#mobalyticsGuideText");
const mobalyticsSummary = qs("#mobalyticsSummary");
const pobbInput = qs("#pobbInput");
const pobbSummary = qs("#pobbSummary");
const stageDetails = qs("#stageDetails");
const exportStatus = qs("#exportStatus");

function init() {
  renderBuildOptions();
  updateSlotsAndStages();
  buildSelect.addEventListener("change", () => { updateSlotsAndStages(); if (hasEquipmentEntries()) analyzeBuildHealth(); });
  slotSelect.addEventListener("change", renderStageDetails);
  stageSelect.addEventListener("change", () => { renderStageDetails(); if (hasEquipmentEntries()) analyzeBuildHealth(); });
  buildFileInput.addEventListener("change", handleBuildImport);
  buildFolderInput?.addEventListener("change", handleBuildImport);
  document.querySelector("#refreshGameBuildsBtn")?.addEventListener("click", refreshGameBuilds);
  refreshGameBuilds();
  document.querySelector("#importMobalyticsUrlBtn")?.addEventListener("click", () => handleMobalyticsImport({ fromUrl: true }));
  mobalyticsUrlInput?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      handleMobalyticsImport({ fromUrl: true });
    }
  });
  document.querySelector("#importMobalyticsBtn").addEventListener("click", handleMobalyticsImport);
  document.querySelector("#importPobbBtn")?.addEventListener("click", handlePobbImport);
  document.querySelector("#sampleMobalyticsBtn").addEventListener("click", () => {
    mobalyticsGuideText.value = SAMPLE_MOBALYTICS_GUIDE_TEXT;
    handleMobalyticsImport();
  });
  document.querySelector("#analyzeBtn").addEventListener("click", analyze);
  document.querySelector("#clearBtn").addEventListener("click", clearItems);
  document.querySelector("#sampleCurrentBtn").addEventListener("click", () => currentItem.value = SAMPLE_CURRENT);
  document.querySelector("#sampleNewBtn").addEventListener("click", () => newItem.value = SAMPLE_NEW);
  document.querySelector("#loadTargetBtn").addEventListener("click", loadGuideTargetForSlot);
  document.querySelector("#sampleGearSetBtn").addEventListener("click", () => {
    fullGearText.value = SAMPLE_GEAR_SET;
    refreshEquipmentFromPaste({ runReport: true });
  });
  document.querySelector("#refreshEquipmentBtn").addEventListener("click", () => refreshEquipmentFromPaste({ runReport: true }));
  document.querySelector("#healthReportBtn").addEventListener("click", runHealthReport);
  document.querySelector("#saveSessionBtn").addEventListener("click", saveSession);
  document.querySelector("#loadSessionBtn").addEventListener("click", loadSession);
  document.querySelector("#exportReportBtn").addEventListener("click", exportHealthReport);
  fullGearText.addEventListener("input", debounce(() => refreshEquipmentFromPaste({ runReport: true, silent: true }), 650));
  playerLevelInput.addEventListener("change", () => { renderStageDetails(); if (hasEquipmentEntries()) analyzeBuildHealth(); });
  [playerStrInput, playerDexInput, playerIntInput].forEach(input => input.addEventListener("change", () => {
    if (!results.classList.contains("hidden") && currentItem.value.trim() && newItem.value.trim()) analyze();
    if (hasEquipmentEntries()) analyzeBuildHealth();
  }));
}


function renderBuildOptions() {
  buildSelect.innerHTML = "";
  Object.entries(BUILD_PROFILES).forEach(([key, profile]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = profile.name;
    buildSelect.append(option);
  });
}

function getProfile() {
  return BUILD_PROFILES[buildSelect.value];
}

function updateSlotsAndStages() {
  const profile = getProfile();
  slotSelect.innerHTML = "";
  profile.slots.forEach(slot => {
    const option = document.createElement("option");
    option.value = slot;
    option.textContent = label(slot);
    slotSelect.append(option);
  });

  stageSelect.innerHTML = "";
  Object.entries(profile.stages).forEach(([key, stage]) => {
    const option = document.createElement("option");
    option.value = key;
    option.textContent = stage.label || key;
    stageSelect.append(option);
  });
  renderStageDetails();
}

// Shows builds from the game's BuildPlanner folder so nobody has to browse
// into the Proton prefix. The folder is re-read on import to pick up edits.
async function refreshGameBuilds() {
  const list = document.querySelector("#gameBuildList");
  if (!list || !window.poe2Coach?.listGameBuilds) return;
  const { folders, builds } = await window.poe2Coach.listGameBuilds();
  list.textContent = "";
  if (!builds.length) {
    list.textContent = folders.length
      ? `No .build files in ${folders.join(", ")}`
      : "Could not find the PoE2 BuildPlanner folder. Start the game once, or choose files below.";
    return;
  }
  for (const build of builds) {
    const row = document.createElement("div");
    row.style.cssText = "display:flex; align-items:center; justify-content:space-between; gap:12px; padding:8px 0;";
    const info = document.createElement("div");
    const title = document.createElement("strong");
    title.textContent = build.name;
    const detail = document.createElement("div");
    detail.textContent = build.files.map(f => f.name.replace(/\.build$/i, "").split(" - ")[0]).join(" · ");
    detail.title = build.folder;
    info.append(title, detail);
    const button = document.createElement("button");
    button.className = "btn primary";
    button.style.flexShrink = "0";
    button.textContent = `Import ${build.files.length} file${build.files.length === 1 ? "" : "s"}`;
    button.addEventListener("click", async () => {
      const latest = (await window.poe2Coach.listGameBuilds()).builds
        .find(b => b.folder === build.folder && b.name === build.name) || build;
      await importBuildFiles(latest.files.map(f => ({ name: f.name, text: async () => f.text })));
    });
    row.append(info, button);
    list.append(row);
  }
}

async function handleBuildImport(event) {
  await importBuildFiles(Array.from(event.target.files || []));
}

async function importBuildFiles(files) {
  if (!files.length) return;

  const parsed = [];
  const failures = [];

  for (const file of files) {
    try {
      const text = await file.text();
      const data = JSON.parse(text);
      const stage = normalizeBuildFile(data, file.name);
      stage.variantName = file.name.replace(/\.build$/i, "").split(" - ")[0].trim();
      parsed.push(stage);
    } catch (error) {
      failures.push(`${file.name}: ${error.message}`);
    }
  }

  if (!parsed.length) {
    importSummary.innerHTML = `<strong>Import failed.</strong><br>${escapeHtml(failures.join("\n"))}`;
    return;
  }

  parsed.sort((a, b) => 
    a.minLevel - b.minLevel || 
    a.maxLevel - b.maxLevel || 
    (a.passiveCount || 0) - (b.passiveCount || 0) || 
    a.name.localeCompare(b.name)
  );
  // Two endgame variants can share a level range; name them so they can be told apart.
  const labels = parsed.map(stage => stage.label);
  for (const stage of parsed) {
    if (labels.filter(label => label === stage.label).length > 1) stage.label = `${stage.variantName} (${stage.minLevel}-${stage.maxLevel})`;
  }
  const importedProfile = createImportedProfile(parsed);
  BUILD_PROFILES.importedBuild = importedProfile;
  renderBuildOptions();
  buildSelect.value = "importedBuild";
  updateSlotsAndStages();
  saveSession();

  importSummary.innerHTML = renderImportSummary(importedProfile, failures);
}

const FETCHED_GUIDE_TEXT = /^(https?:\/\/(?:www\.)?mobalytics\.gg\/\S+)\n[\s\S]*?\nVariants\n/i;

async function handleMobalyticsImport(opts = {}) {
  const urlVal = (mobalyticsUrlInput?.value || "").trim();
  let text = (mobalyticsGuideText?.value || "").trim();

  let targetUrl = opts.url || "";
  if (opts.fromUrl) {
    targetUrl = urlVal;
  } else if (!targetUrl) {
    const urlMatch = text.match(/^https?:\/\/(?:www\.)?mobalytics\.gg\/\S+$/i) || text.match(FETCHED_GUIDE_TEXT);
    if (urlMatch) {
      // Text that "Import URL" put in the box is a summary. Parsing it would replace
      // the real stages with one vague one, so fetch the guide again instead.
      targetUrl = urlMatch[1] || urlMatch[0];
    } else if (!text && urlVal) {
      targetUrl = urlVal;
    }
  }

  // URL import path
  if (targetUrl) {
    if (!window.poe2Coach?.importMobalytics) {
      mobalyticsSummary.innerHTML = `<strong>Mobalytics importer is not available.</strong><br><span>Restart the app and ensure preload.js is loaded.</span>`;
      return;
    }

    const urlBtn = document.querySelector("#importMobalyticsUrlBtn");
    const textBtn = document.querySelector("#importMobalyticsBtn");
    if (urlBtn) { urlBtn.disabled = true; urlBtn.textContent = "Importing..."; }
    if (textBtn) { textBtn.disabled = true; textBtn.textContent = "Importing..."; }

    mobalyticsSummary.innerHTML = `<strong>Fetching Mobalytics build...</strong><br><span>Querying build variants, gear targets, and creator notes...</span>`;

    try {
      const fetched = await window.poe2Coach.importMobalytics(targetUrl);
      if (!fetched?.ok) {
        mobalyticsSummary.innerHTML = `<strong>Could not import Mobalytics build.</strong><br><span>${escapeHtml(fetched?.error || "Check the URL and try again, or paste copied guide text.")}</span>`;
        return;
      }

      if (mobalyticsUrlInput && fetched.url) mobalyticsUrlInput.value = fetched.url;
      if (mobalyticsGuideText && fetched.text) mobalyticsGuideText.value = fetched.text;

      if (Array.isArray(fetched.variants) && fetched.variants.length > 0) {
        const stages = fetched.variants.map((v, i) => normalizeBuildFile(v, `${v.name || `Variant ${i + 1}`}.build`));
        stages.forEach(st => {
          st.creatorInstructions = fetched.creatorInstructions || [];
          st.notes = fetched.notes || {};
          st.source = "mobalytics";
          st.url = fetched.url;
        });

        stages.sort((a, b) =>
          a.minLevel - b.minLevel ||
          a.maxLevel - b.maxLevel ||
          (a.passiveCount || 0) - (b.passiveCount || 0) ||
          a.name.localeCompare(b.name)
        );

        const focus = inferBuildFocus(`${fetched.name} ${buildFocusText(stages)} ${(fetched.creatorInstructions || []).join(" ")}`);
        const priorities = extractMobalyticsPriorities(fetched.text || "", focus);

        // Supplement stage inventory with priority notes if any slots lack items
        const allowedSlots = new Set(getAllowedSlotsForFocus(focus));
        for (const stage of stages) {
          stage.focus = focus;
          stage.priorityNotes = priorities.notes;
          stage.prioritySlots = priorities.bySlot;
          const existingSlots = new Set(stage.inventory.map(i => i.slot));
          const missingFallbacks = buildPriorityTargetsFromMobalytics(priorities, focus)
            .filter(p => allowedSlots.has(p.slot) && !existingSlots.has(p.slot));
          stage.inventory.push(...missingFallbacks);
          stage.inventory = stage.inventory.filter(item => allowedSlots.has(item.slot) || ["flask", "charm"].includes(item.slot));
        }

        const parsed = {
          name: fetched.name || "Mobalytics Build",
          author: fetched.author || "Mobalytics",
          stages,
          priorities,
          skills: stages.flatMap(s => s.skills),
          focus,
          creatorInstructions: fetched.creatorInstructions || [],
          notes: fetched.notes || {},
          url: fetched.url,
          isDirectExport: true,
        };

        const importedProfile = createMobalyticsProfile(parsed);
        const guideAscendancy = parsed.stages?.[0]?.ascendancy;
        const mismatchWarning = window.currentPobbBuild
          ? buildIdentityMismatchWarning({ source: "mobalytics", mobalytics: { stages: [{ ascendancy: guideAscendancy }] } }, window.currentPobbBuild.stats)
          : "";

        BUILD_PROFILES.mobalyticsBuild = importedProfile;
        renderBuildOptions();
        buildSelect.value = "mobalyticsBuild";
        updateSlotsAndStages();
        selectStageForPlayerLevel(Number(playerLevelInput.value) || 1);
        if (opts?.skipSave !== true) {
          saveSession();
        }
        mobalyticsSummary.innerHTML = renderMismatchBanner(mismatchWarning) + renderMobalyticsSummary(importedProfile, parsed);
        return;
      }

      // If no variants were returned, fall back to parsing the synthesized guide text
      text = fetched.text || "";
    } catch (err) {
      mobalyticsSummary.innerHTML = `<strong>Import error.</strong><br><span>${escapeHtml(err.message)}</span>`;
      return;
    } finally {
      if (urlBtn) { urlBtn.disabled = false; urlBtn.textContent = "Import URL"; }
      if (textBtn) { textBtn.disabled = false; textBtn.textContent = "Import guide text"; }
    }
  }

  // Fallback / manual text paste path
  if (!text) {
    mobalyticsSummary.innerHTML = `<strong>Enter a Mobalytics URL or paste guide text first.</strong><br><span>Supports mobalytics.gg/poe-2/profile/.../builds/... or mobalytics.gg/poe-2/builds/...</span>`;
    return;
  }

  const parsed = normalizeMobalyticsGuideText(text);
  if (!parsed.stages.length) {
    mobalyticsSummary.innerHTML = `<strong>Could not find stages.</strong><br><span>Try copying more of the guide text, especially the variant buttons like lvl 1-14, lvl 15-23, or Act 1, Act 2, etc.</span>`;
    return;
  }

  const importedProfile = createMobalyticsProfile(parsed);
  const guideAscendancy = parsed.stages?.[0]?.ascendancy;
  const mismatchWarning = window.currentPobbBuild
    ? buildIdentityMismatchWarning({ source: "mobalytics", mobalytics: { stages: [{ ascendancy: guideAscendancy }] } }, window.currentPobbBuild.stats)
    : "";
  BUILD_PROFILES.mobalyticsBuild = importedProfile;
  renderBuildOptions();
  buildSelect.value = "mobalyticsBuild";
  updateSlotsAndStages();
  selectStageForPlayerLevel(Number(playerLevelInput.value) || 1);
  if (opts?.skipSave !== true) {
    saveSession();
  }
  mobalyticsSummary.innerHTML = renderMismatchBanner(mismatchWarning) + renderMobalyticsSummary(importedProfile, parsed);
}


// Raise when PoB decoding changes so saved builds are decoded again.
const POB_IMPORT_VERSION = 3; // 3: hit DPS and poison/bleed/ignite DPS are kept apart

async function handlePobbImport() {
  const input = (pobbInput?.value || "").trim();
  if (!pobbSummary) return;
  if (!input) {
    pobbSummary.innerHTML = `<strong>Paste a pobb.in link first.</strong><br><span>Example: https://pobb.in/3bx3Lmue0gEf</span>`;
    return;
  }
  if (!window.poe2Coach?.importPobb) {
    pobbSummary.innerHTML = `<strong>pobb.in importer is not available.</strong><br><span>Restart the app and make sure preload.js is loaded.</span>`;
    return;
  }

  const button = document.querySelector("#importPobbBtn");
  const previousText = button?.textContent || "Import pobb.in";
  if (button) {
    button.disabled = true;
    button.textContent = "Importing...";
  }
  pobbSummary.innerHTML = `<strong>Importing pobb.in build...</strong><br><span>This can take a few seconds the first time.</span>`;

  try {
    const result = await window.poe2Coach.importPobb(input);
    if (!result?.ok) {
      pobbSummary.innerHTML = `<strong>Could not import pobb.in.</strong><br><span>${escapeHtml(result?.error || "Unknown error")}</span>`;
      return;
    }

    const build = {
      name: result.name || "pobb.in imported build",
      url: result.url || input,
      source: result.source || "pobb.in",
      stats: result.stats || {},
      gear: result.gear || [],
      gems: result.gems || [],
      skillGroups: result.skillGroups || [],
      keystones: result.keystones || [],
      passiveNodes: result.passiveNodes || [],
      notes: result.notes || "",
      exportCode: result.exportCode || "",
      equippedGearText: result.equippedGearText || "",
      decodedItemCount: result.decodedItemCount || 0,
      decodedPobOk: Boolean(result.decodedPobOk),
      rawTextPreview: result.rawTextPreview || "",
      importVersion: POB_IMPORT_VERSION,
    };

    const mismatchWarning = buildIdentityMismatchWarning(getProfile(), build.stats);

    window.currentPobbBuild = build;
    refreshImportedProfileFromCharacter(build);
    usePobProfile(build);
    applyPobbBuildToSettings(build);
    pobbSummary.innerHTML = renderMismatchBanner(mismatchWarning) + renderPobProfileNote() + renderPobbSummary(build);

    if (build.equippedGearText) {
      fullGearText.value = build.equippedGearText;
      refreshEquipmentFromPaste({ runReport: true, silent: true });
    } else if (hasEquipmentEntries()) {
      analyzeBuildHealth();
    }
    saveSession();
  } catch (error) {
    pobbSummary.innerHTML = `<strong>Could not import pobb.in.</strong><br><span>${escapeHtml(error.message || String(error))}</span>`;
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = previousText;
    }
  }
}

function refreshImportedProfileFromCharacter(build) {
  const profile = getProfile();
  if (!profile?.imported) return;
  const gearText = (build?.gear || []).map(g => `${g.slot} ${g.name}`).join(" ");
  const liveFocus = inferBuildFocus(`${build?.name || ""} ${gearText} ${(build?.gems || []).join(" ")} ${(build?.keystones || []).join(" ")}`);
  // The character can add to the guide's focus, but gear and gem names not
  // mentioning something must not erase what the guide says.
  const guideFocus = profile.importedStages?.length ? inferBuildFocus(buildFocusText(profile.importedStages)) : profile.focus;
  profile.focus = Object.fromEntries(Object.keys(liveFocus).map(key => [key, Boolean(liveFocus[key] || guideFocus?.[key])]));
  if (liveFocus.quarterstaff || liveFocus.unarmed) profile.focus.talisman = false;
  if (liveFocus.quarterstaff) {
    profile.focus.bow = false;
    profile.focus.quiver = false;
    profile.focus.crossbow = false;
  }
  if (liveFocus.unarmed) {
    profile.focus.bow = false;
    profile.focus.quiver = false;
    profile.focus.crossbow = false;
  }
  profile.slots = getAllowedSlotsForFocus(profile.focus);

  const allowedSlots = new Set(profile.slots);
  for (const st of profile.importedStages || []) {
    st.inventory = (st.inventory || []).filter(item => allowedSlots.has(item.slot) || ["flask", "charm"].includes(item.slot));
    if (st.prioritySlots) {
      if (!profile.focus.bow) delete st.prioritySlots.quiver;
      if (profile.focus.quarterstaff) delete st.prioritySlots.offhand;
    }
  }
  updateSlotsAndStages();
}

function buildIdentityMismatchWarning(profile, pobStats) {
  if (!profile || profile.source !== "mobalytics") return "";
  const rawGuideAscendancy = String(profile.mobalytics?.stages?.[0]?.ascendancy || "").trim();
  const guideAscendancy = cleanAscendancyName(rawGuideAscendancy);
  if (!guideAscendancy || /^unknown$/i.test(guideAscendancy)) return "";
  const rawPobAscendancy = String(pobStats?.ascendancy || "").trim();
  const pobAscendancy = /^(?:none|unknown|null)$/i.test(rawPobAscendancy) ? "" : cleanAscendancyName(rawPobAscendancy);
  const pobClassName = String(pobStats?.className || "").trim();
  const candidates = [pobAscendancy, pobClassName].filter(Boolean);
  if (!candidates.length) return "";
  const matches = pobAscendancy
    ? pobAscendancy.toLowerCase() === guideAscendancy.toLowerCase()
    : baseClassForAscendancy(guideAscendancy, rawGuideAscendancy).toLowerCase() === pobClassName.toLowerCase();
  if (matches) return "";
  return `This character is ${escapeHtml(candidates.join(" / "))}, but the currently loaded Mobalytics guide is for ${escapeHtml(guideAscendancy)}. The guide's creator instructions and gear priorities may be for a different build — re-import the matching Mobalytics guide, or switch the Build dropdown to Generic Attack Build until you do.`;
}

function baseClassForAscendancy(ascendancy, rawId = "") {
  const internalBase = String(rawId).match(/^(Ranger|Monk|Warrior|Mercenary|Sorceress|Witch|Huntress|Shadow|Duelist|Templar|Druid)\d+b?$/i)?.[1];
  if (internalBase) return internalBase;
  const byAscendancy = {
    deadeye: "Ranger", pathfinder: "Ranger",
    "martial artist": "Monk", invoker: "Monk", "acolyte of chayula": "Monk",
    titan: "Warrior", warbringer: "Warrior", "smith of kitava": "Warrior",
    witchhunter: "Mercenary", "gemling legionnaire": "Mercenary", tactician: "Mercenary",
    stormweaver: "Sorceress", chronomancer: "Sorceress", "disciple of varashta": "Sorceress",
    infernalist: "Witch", "blood mage": "Witch", lich: "Witch", "abyssal lich": "Witch",
    amazon: "Huntress", "spirit walker": "Huntress", ritualist: "Huntress",
    // Some 1.0 patch-note translations say Stalker / Weaponmaster.
    assassin: "Shadow", infiltrator: "Shadow", stalker: "Shadow",
    "master at arms": "Duelist", weaponmaster: "Duelist", knight: "Duelist",
    oracle: "Druid", shaman: "Druid",
  };
  return byAscendancy[String(ascendancy || "").toLowerCase()] || String(ascendancy || "");
}

function renderMismatchBanner(message) {
  if (!message) return "";
  return `<div class="import-result warn" style="margin-bottom:10px;"><strong>&#9888; Build mismatch detected.</strong><br><span>${message}</span></div>`;
}

function applyPobbBuildToSettings(build) {
  const stats = build?.stats || {};
  const level = Number(stats.level || 0);
  if (level && playerLevelInput) {
    selectStageForPlayerLevel(level);
    playerLevelInput.value = String(level);
  }
  if (Number.isFinite(Number(stats.str)) && Number(stats.str) > 0 && playerStrInput) playerStrInput.value = String(Math.floor(Number(stats.str)));
  if (Number.isFinite(Number(stats.dex)) && Number(stats.dex) > 0 && playerDexInput) playerDexInput.value = String(Math.floor(Number(stats.dex)));
  if (Number.isFinite(Number(stats.int)) && Number(stats.int) > 0 && playerIntInput) playerIntInput.value = String(Math.floor(Number(stats.int)));
}

function selectStageForPlayerLevel(level) {
  const profile = getProfile();
  if (!profile?.stages || !stageSelect) return;
  const entries = Object.entries(profile.stages);
  if (!entries.length) return;

  const eligible = entries.filter(([, stage]) => !stage?.data?.manualOnly);
  let bestKey = null;
  for (const [key, stage] of eligible) {
    const min = Number(stage?.data?.minLevel ?? stage?.minLevel ?? 0);
    const max = Number(stage?.data?.maxLevel ?? stage?.maxLevel ?? 100);
    if (level >= min && level <= max) {
      bestKey = key;
      break;
    }
  }

  if (!bestKey) {
    let bestDistance = Infinity;
    for (const [key, stage] of eligible.length ? eligible : entries) {
      const min = Number(stage?.data?.minLevel ?? stage?.minLevel ?? 0);
      const max = Number(stage?.data?.maxLevel ?? stage?.maxLevel ?? 100);
      const mid = (min + max) / 2;
      const distance = Math.abs(level - mid);
      if (distance < bestDistance) {
        bestDistance = distance;
        bestKey = key;
      }
    }
  }

  if (bestKey) {
    stageSelect.value = bestKey;
    renderStageDetails();
  }
}

function renderPobbImportQuality(build) {
  if (!build) return "";
  const stats = build?.stats || {};
  const r = stats.resistances || {};
  const checks = [];

  const ok = (text) => `<li class="pobb-quality-ok">&#10003; ${escapeHtml(text)}</li>`;
  const warn = (text) => `<li class="pobb-quality-warn">&#9888; ${escapeHtml(text)}</li>`;

  const level = Number(stats.level || 0);
  checks.push(level > 0 ? ok(`Player level imported (${level})`) : warn("Player level not detected — enter manually in the Character tab"));

  const hasRes = [r.fire, r.cold, r.lightning, r.chaos].some(v => v !== undefined && v !== null);
  checks.push(hasRes
    ? ok(`Resistances imported (Fire ${r.fire ?? "—"}% / Cold ${r.cold ?? "—"}% / Lightning ${r.lightning ?? "—"}% / Chaos ${r.chaos ?? "—"}%)`)
    : warn("Resistances not imported from this build"));

  checks.push((stats.life != null || stats.eHP != null)
    ? ok(`Life / eHP imported (${stats.life ?? "—"} / ${stats.eHP ?? "—"})`)
    : warn("Life / eHP not imported"));

  if (build.decodedPobOk) {
    checks.push(ok(`Full item affixes decoded (${build.decodedItemCount || build.gear?.length || 0} items)`));
  } else if ((build.gear || []).length) {
    checks.push(warn("Gear names imported, but full item affixes were not decoded from the PoB export"));
  } else {
    checks.push(warn("No gear detected in this build"));
  }

  const hasStr = Number(stats.str) > 0;
  const hasDex = Number(stats.dex) > 0;
  const hasInt = Number(stats.int) > 0;
  checks.push(hasStr && hasDex && hasInt
    ? ok(`Str/Dex/Int imported (${Math.floor(Number(stats.str))} / ${Math.floor(Number(stats.dex))} / ${Math.floor(Number(stats.int))})`)
    : warn("Str/Dex/Int not exposed by pobb.in — enter manually in the Character tab"));

  return `<div class="pobb-quality-box"><h4 style="margin:0 0 8px">Import quality</h4><ul class="pobb-quality-list">${checks.join("")}</ul></div>`;
}

function renderPobbSummary(build) {
  return `
    <div class="import-card">
      <h3>pobb.in current build imported</h3>
      ${renderPobbMiniCard(build)}
      ${renderPobbImportQuality(build)}
      <p class="mini-note"><strong>Imported:</strong> ${escapeHtml(build?.gear?.length || 0)} gear item(s), ${escapeHtml(build?.gems?.length || 0)} gem entry(s). ${build?.decodedPobOk ? `${escapeHtml(build?.decodedItemCount || build?.gear?.length || 0)} equipped item(s) were decoded from the PoB export and loaded into your saved gear.` : (build?.exportCode ? "PoB export code was found and saved locally, but equipped affixes were not decoded from it." : "No PoB export code was detected on the visible page.")}</p>
      <p class="mini-note">Player level and closest guide stage were updated automatically when possible. Strength, Dexterity, and Intelligence are auto-filled only when the decoded PoB export exposes them; otherwise enter them manually.</p>
    </div>
  `;
}

function normalizeMobalyticsGuideText(text) {
  const clean = text.replace(/\r/g, "");
  const urlMatch = clean.match(/https?:\/\/[^\s]+mobalytics\.gg\/poe-2\/builds\/([^\s?#]+)/i);
  const titleFromUrl = urlMatch ? slugToTitle(urlMatch[1]) : "";
  const titleLine = clean.split("\n").map(line => line.trim()).find(line => /guide|build/i.test(line) && line.length < 120 && !/^https?:/i.test(line));
  const name = titleLine || titleFromUrl || "Mobalytics Imported Guide";
  const authorMatch = clean.match(/(?:by|author)\s+([A-Za-z0-9_ -]{2,40})/i);
  const ascendancyMatch = clean.match(/\b(Deadeye|Pathfinder|Ranger|Amazon|Spirit Walker|Ritualist|Huntress|Witchhunter|Tactician|Gemling Legionnaire|Mercenary|Stormweaver|Chronomancer|Disciple of Varashta|Sorceress|Infernalist|Blood Mage|Abyssal Lich|Lich|Witch|Martial Artist|Invoker|Acolyte of Chayula|Monk|Titan|Warbringer|Smith of Kitava|Warrior|Assassin|Infiltrator|Shadow|Master at Arms|Knight|Duelist|Oracle|Shaman|Druid)\b/i);
  const stageRanges = extractMobalyticsStages(clean);
  const focus = inferBuildFocus(clean);
  const priorities = extractMobalyticsPriorities(clean, focus);
  const skills = extractMobalyticsSkills(clean);
  const creatorInstructions = extractCreatorInstructions(clean);

  const stages = stageRanges.map((range, index) => ({
    fileName: `Mobalytics guide text stage ${index + 1}`,
    name,
    author: authorMatch ? authorMatch[1].trim() : "Mobalytics",
    ascendancy: ascendancyMatch ? ascendancyMatch[1] : "Unknown",
    minLevel: range.min,
    maxLevel: range.max,
    label: range.label,
    inventory: buildPriorityTargetsFromMobalytics(priorities, focus),
    skills,
    passiveCount: 0,
    focus,
    priorityNotes: priorities.notes,
    prioritySlots: priorities.bySlot,
    creatorInstructions,
    source: "mobalytics",
    rawText: clean,
  }));

  return { name, author: authorMatch?.[1]?.trim() || "Mobalytics", stages, priorities, skills, focus, creatorInstructions, url: urlMatch?.[0] || "" };
}

function slugToTitle(slug) {
  return String(slug || "")
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, char => char.toUpperCase())
    .trim();
}

function extractMobalyticsStages(text) {
  const ranges = [];
  const seen = new Set();
  const regexes = [
    /\b(?:lvl|level)\s*(\d+)\s*[-–]\s*(\d+)\b/gi,
    /\b(?:lvl|level)\s*(\d+)\s*\+\b/gi,
  ];
  for (const regex of regexes) {
    for (const match of text.matchAll(regex)) {
      const min = Number(match[1]);
      const max = match[2] ? Number(match[2]) : 100;
      const label = max === 100 ? `Level ${min}+` : `Level ${min}-${max}`;
      const key = `${min}-${max}`;
      if (!seen.has(key)) {
        seen.add(key);
        ranges.push({ min, max, label });
      }
    }
  }
  ranges.sort((a, b) => a.min - b.min || a.max - b.max);
  if (!ranges.length && /ice[- ]shot[- ]deadeye[- ]leveling[- ]guide|ice shot deadeye leveling guide/i.test(text)) {
    return [
      { min: 1, max: 14, label: "Level 1-14" },
      { min: 15, max: 23, label: "Level 15-23" },
      { min: 24, max: 30, label: "Level 24-30" },
      { min: 31, max: 41, label: "Level 31-41" },
      { min: 42, max: 59, label: "Level 42-59" },
      { min: 60, max: 100, label: "Level 60+" },
    ];
  }
  if (!ranges.length) {
    ranges.push({ min: 1, max: 100, label: "Guide stage" });
  }
  return ranges;
}

function extractMobalyticsSkills(text) {
  const known = [
    "Ice Shot", "Freezing Salvo", "Freezing Mark", "Herald of Ice", "Wind Dancer", "Combat Frenzy",
    "Lightning Arrow", "Explosive Shot", "Gas Arrow", "Magnetic Salvo", "Rain of Arrows", "Escape Shot",
    "Permafrost Bolts", "Fragmentation Rounds", "Frozen Shot", "Load Permafrost Bolts",
    "Storm Wave", "Falling Thunder", "Killing Palm", "Conductive Runes", "Hollow Focus",
    "Herald of Thunder", "Quarterstaff Strike", "Charged Staff", "Rend", "Tempest Bell", "Siphoning Strike", "Vaulting Impact",
    "Devour", "Whirling Assault", "Herald of Ash", "Herald of Ice", "Flicker Strike"
  ];
  const found = [];
  for (const name of known) {
    if (new RegExp(`\\b${escapeRegExp(name)}\\b`, "i").test(text)) {
      found.push({ id: name, name, levelInterval: [1, 100], supports: [] });
    }
  }
  return found;
}

function extractCreatorInstructions(text) {
  const instructionCue = /\b(prioriti[sz]e|look for|use |swap|switch|replace|respec|keep |avoid|upgrade|until|later|early|then|after|before|recommend|need |important|focus on)\b/i;
  const ignored = /^(cookie|privacy|sign in|log in|download|advert|comments?|likes?|views?)\b/i;
  const lines = String(text || "")
    .split(/\r?\n+/)
    .map(line => line.replace(/^[-*•\d.)\s]+/, "").replace(/\s+/g, " ").trim())
    .filter(line => line.length >= 18 && line.length <= 500 && instructionCue.test(line) && !ignored.test(line));
  return Array.from(new Set(lines)).slice(0, 80);
}

function extractMobalyticsPriorities(text, buildFocus = null) {
  const lower = text.toLowerCase();
  const focus = buildFocus || inferBuildFocus(text);
  const bySlot = { weapon: [], offhand: [], quiver: [], helmet: [], body: [], gloves: [], boots: [], ring: [], amulet: [], belt: [], flask: [] };
  const notes = [];
  const add = (slot, note) => {
    // If the build does not use quiver (e.g. quarterstaff, unarmed, melee), NEVER add notes to quiver!
    if (slot === "quiver" && !focus.bow) return;
    // If unarmed, do not add notes to weapon or offhand or quiver!
    if (focus.unarmed && (slot === "weapon" || slot === "offhand" || slot === "quiver")) return;
    // If quarterstaff or two-handed, do not add notes to offhand or quiver!
    if (focus.quarterstaff && (slot === "offhand" || slot === "quiver")) return;
    if (!bySlot[slot].includes(note)) bySlot[slot].push(note);
    if (!notes.includes(note)) notes.push(note);
  };

  if (/flat damage|added damage|damage to attacks/.test(lower)) {
    if (!focus.unarmed) add("weapon", focus.quarterstaff ? "Flat physical/elemental attack damage is a high-value quarterstaff leveling stat." : "Flat attack damage is a high-value leveling stat.");
    add("ring", "Flat damage on rings is useful while leveling.");
    add("gloves", "Flat damage to attacks on gloves is useful while leveling.");
  }
  if (focus.quarterstaff) {
    add("weapon", "Quarterstaff flat physical/elemental damage and attack speed set your melee damage ceiling.");
    if (/critical|crit/.test(lower)) add("weapon", "Critical strike stats scale Quarterstaff burst damage.");
    if (/lightning|shock/.test(lower)) add("weapon", "Added lightning damage synergizes with Monk lightning combos.");
    if (/cold|ice|freeze/.test(lower)) add("weapon", "Added cold damage synergizes with Monk freeze / shatter strikes.");
    add("gloves", "Attack speed, accuracy, and flat damage on gloves improve Quarterstaff responsiveness.");
  }
  if (focus.bow && /bow damage|projectile damage|bow skills|projectile/.test(lower)) {
    add("weapon", "Bow/projectile damage fits the guide damage plan.");
    add("quiver", "Projectile or bow-skill damage is a strong quiver stat.");
  }
  if (focus.poison) {
    if (!focus.unarmed) add("weapon", "Flat physical damage and poison chance feed the guide's poison plan.");
    if (focus.bow) add("quiver", "Flat physical or chaos damage to attacks feeds poison; elemental damage does not.");
    add("gloves", "Flat physical or chaos damage to attacks feeds poison.");
  }
  if (!focus.poison && /cold|ice|freeze|chill/.test(lower)) {
    if (!focus.unarmed) add("weapon", "Cold damage matches the guide's detected cold-damage plan.");
    if (focus.bow) add("quiver", "Cold/projectile attack scaling matches the guide.");
    add("gloves", "Cold damage is relevant because the guide uses cold skills or mechanics.");
  }
  if (!focus.poison && /lightning|shock|electrocute|conductive/.test(lower)) {
    if (!focus.unarmed) add("weapon", "Lightning damage matches the guide's detected lightning plan.");
    add("gloves", "Lightning or elemental attack scaling is relevant to the guide.");
    add("ring", "Lightning or elemental attack scaling may be useful when defenses are covered.");
  }
  if (/attack speed|reload speed/.test(lower)) {
    if (!focus.unarmed) add("weapon", "Attack speed is a strong damage and feel stat.");
    add("gloves", "Attack speed on gloves is valuable.");
    if (focus.bow) add("quiver", "Attack speed is valuable if available.");
  }
  if (/movement speed|move speed/.test(lower)) {
    add("boots", "Movement speed is a priority on boots (aim for 15–20%+).");
  }
  if (/life|maximum life/.test(lower)) {
    ["helmet", "body", "gloves", "boots", "belt", "ring", "amulet"].forEach(slot => add(slot, "Life is a strong general defensive stat."));
  }
  if (/resist|resistance/.test(lower)) {
    ["helmet", "body", "gloves", "boots", "belt", "ring", "amulet"].forEach(slot => add(slot, "Resistances are important on armor and jewelry slots."));
  }
  if (/attribute|strength|dexterity|intelligence|str|dex|int/.test(lower)) {
    ["helmet", "belt", "amulet", "ring"].forEach(slot => add(slot, "Use this slot to fix Str/Dex/Int requirements if needed."));
  }
  if (/accuracy|hit chance/.test(lower) || focus.attack) {
    ["gloves", "helmet", "ring", "amulet"].forEach(slot => add(slot, "Accuracy rating improves hit chance consistency."));
  }
  if (/flask/.test(lower)) {
    add("flask", "Keep flasks upgraded as level breakpoints unlock stronger bases.");
  }
  if (/critical|crit/.test(lower)) {
    if (!focus.unarmed) add("weapon", "Crit can matter later if the build scales it.");
    if (focus.bow) add("quiver", "Crit stats may matter later if the guide scales them.");
  }

  if (!notes.length) {
    if (!focus.unarmed) add("weapon", focus.quarterstaff ? "Look for flat damage and attack speed on quarterstaff." : "Look for damage that matches the guide main skill.");
    add("boots", "Look for movement speed (15–20%+).");
    add("helmet", "Look for life, resistance, or needed attributes.");
  }

  return { notes, bySlot };
}

function buildPriorityTargetsFromMobalytics(priorities, focus = null) {
  const allowed = focus ? new Set(getAllowedSlotsForFocus(focus)) : null;
  return Object.entries(priorities.bySlot)
    .filter(([slot, notes]) => notes.length && (!allowed || allowed.has(slot)))
    .map(([slot, notes]) => ({
      id: `mobalytics-${slot}`,
      slot,
      text: notes.join("\n"),
      name: `${label(slot)} priorities`,
      levelInterval: [1, 100],
      priorityOnly: true,
    }));
}

function createMobalyticsProfile(parsed) {
  const profile = createImportedProfile(parsed.stages);
  profile.name = `${parsed.name} (${parsed.stages.length} Mobalytics stages)`;
  profile.source = "mobalytics";
  profile.mobalytics = parsed;
  profile.slots = getAllowedSlotsForFocus(parsed.focus);
  return profile;
}

function renderMobalyticsSummary(profile, parsed) {
  const stages = profile.importedStages || [];
  const priorityTags = (parsed.priorities?.notes || []).slice(0, 8).map(note => `<span class="tag">${escapeHtml(shortPriority(note))}</span>`).join(" ");
  const sourceDesc = parsed.isDirectExport
    ? `${stages.length} stage(s) imported directly from Mobalytics build planner. Creator: ${escapeHtml(parsed.author || "Mobalytics")}.`
    : `${stages.length} stage(s) created from guide text. Author/source: ${escapeHtml(parsed.author || "Mobalytics")}.`;
  return `
    <div class="summary-grid">
      <div><strong>${escapeHtml(profile.name)}</strong><br><span>${sourceDesc}</span></div>
      <div>${priorityTags || '<span class="tag">No priority tags detected</span>'}</div>
    </div>
    <div class="stage-chips">${stages.map(stage => `<span>${escapeHtml(stage.label)} · ${stage.skills?.length || 0} skills · ${stage.inventory?.length || 0} items/targets</span>`).join("")}</div>
  `;
}

function shortPriority(note) {
  return note
    .replace(" is a strong general defensive stat.", "")
    .replace(" are important on armor and jewelry slots.", "")
    .replace(" is a priority on boots.", "")
    .replace(" fits the Ice Shot plan.", "")
    .slice(0, 42);
}

function escapeRegExp(value) {
  return String(value).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function cleanStageLabel(name) {
  let text = String(name || "").trim();
  if (text.includes(" - ")) {
    text = text.split(" - ")[0].trim();
  }
  text = text.replace(/\b([Ll]eveli)n(?=[\s\-_]|$)/g, "$1ng").replace(/\b([Ll]eveli)N(?=[\s\-_]|$)/g, "$1NG");
  return text;
}

function normalizeGuideNameText(text) {
  return String(text || "")
    .replace(/\.build$/i, "")
    .replace(/\b([Ll]eveli)n(?=[\s\-_]|$)/g, "$1ng")
    .replace(/\b([Dd]eade|[Dd]eadey)\b/g, "Deadeye")
    .replace(/\s+/g, " ")
    .trim();
}

function stripStagePrefixFromName(text) {
  return normalizeGuideNameText(text)
    .replace(/^(?:early|live gear|uber endgame|crit hybrid|non[-\s]?crit\s+(?:midgame|hybrid swap)|midgame|hybrid swap|act\s*\d+|interludes?|mapping|maps|end[-\s]?game)\s*[-–—]\s*/i, "")
    .replace(/^(?:lvl|level)\s*\d+\s*(?:[-–—]\s*\d+|\+)?\s*[-–—]\s*/i, "")
    .trim();
}

function inferVariantRange(name, data = null) {
  const lower = normalizeGuideNameText(name).toLowerCase();
  // Mobalytics/Fubgun endgame export variants do not expose useful level ranges.
  // The item level_intervals mostly describe required gear levels, so use the guide variant names.
  if (/live gear/.test(lower)) return { min: 1, max: 100, label: "Live Gear", manualOnly: true };
  if (/uber endgame/.test(lower)) return { min: 95, max: 100, label: "Uber Endgame" };
  if (/crit hybrid/.test(lower) && !/non[-\s]?crit/.test(lower)) return { min: 90, max: 94, label: "Crit Hybrid" };
  if (/non[-\s]?crit.*hybrid swap|hybrid swap/.test(lower)) return { min: 85, max: 89, label: "non-crit Hybrid swap" };
  if (/non[-\s]?crit.*midgame|midgame/.test(lower)) return { min: 77, max: 84, label: "non-crit Midgame" };
  if (/\bearly[-\s]+end[-\s]?game\b/.test(lower)) return { min: 65, max: 84, label: "Early Endgame (65-84)" };
  if (/^early\b/.test(lower)) return { min: 1, max: 76, label: "Early" };

  // Acts and PoE2 progression stages
  if (/\bacts?\s*5\s*(?:&|and|[-–—+/])\s*6\b/.test(lower)) return { min: 54, max: 64, label: "Acts 5-6 (54-64)" };
  const actMatch = lower.match(/\bact\s*([1-6])\b/);
  if (actMatch) {
    const act = Number(actMatch[1]);
    const actRanges = {
      1: { min: 1, max: 15, label: "Act 1 (1-15)" },
      2: { min: 16, max: 28, label: "Act 2 (16-28)" },
      3: { min: 29, max: 42, label: "Act 3 (29-42)" },
      4: { min: 43, max: 53, label: "Act 4 (43-53)" },
      5: { min: 54, max: 60, label: "Act 5 (54-60)" },
      6: { min: 61, max: 64, label: "Act 6 (61-64)" },
    };
    return actRanges[act];
  }
  // Interludes were removed in 1.0; older guides still use them.
  if (/\binterludes?\b/.test(lower)) return { min: 54, max: 64, label: "Interludes (54-64)" };
  if (/\b(?:mapping|maps)\b/.test(lower)) return { min: 65, max: 84, label: "Mapping (65-84)" };
  if (/\b(?:end[-\s]?game|endgame)\b/.test(lower)) return { min: 85, max: 100, label: "Endgame (85-100)" };

  return null;
}

function normalizeBuildFile(data, fileName) {
  const fileBaseName = fileName.replace(/\.build$/i, "");
  const fileHasLevel = /(?:lvl|level|leveling|stage)\s*\d+|\b\d+\s*[-–—]\s*\d+|\b\d+\s*\+/i.test(fileBaseName);
  const jsonHasLevel = /(?:lvl|level|leveling|stage)\s*\d+|\b\d+\s*[-–—]\s*\d+|\b\d+\s*\+/i.test(data.name || "");
  
  let name = data.name || fileBaseName;
  if (fileHasLevel && !jsonHasLevel) {
    name = fileBaseName;
  }

  // Fix the typo-trimmer: change Levelin back to Leveling
  name = name.replace(/\b([Ll]eveli)n\b/g, "$1ng").replace(/\b([Ll]eveli)N\b/g, "$1NG");
  const range = inferVariantRange(name, data) || extractLevelRange(name, data, fileName);
  const inventory = Array.isArray(data.inventory_slots) ? data.inventory_slots.map(normalizeInventorySlot) : [];
  const skills = Array.isArray(data.skills) ? data.skills.map(normalizeSkill) : [];
  const inferred = inferBuildFocus(buildFocusText([{ name, skills, inventory }]));

  return {
    fileName,
    name,
    author: data.author || "Unknown",
    ascendancy: cleanAscendancyName(data.ascendancy) || data.ascendancy || "Unknown",
    minLevel: range.min,
    maxLevel: range.max,
    label: range.label || cleanStageLabel(name),
    manualOnly: Boolean(range.manualOnly),
    inventory,
    skills,
    passiveCount: Array.isArray(data.passives) ? data.passives.length : 0,
    passiveNodes: Array.isArray(data.passives) ? data.passives.map(passive => passive?.id || passive).filter(Boolean) : [],
    focus: inferred,
    raw: data,
  };
}

function extractLevelRange(name, data, fileName = "") {
  const text = String(name || "");
  const fileText = String(fileName || "");

  // Fubgun variant names mapping
  if (/early/i.test(text) || /early/i.test(fileText)) {
    return { min: 1, max: 76, label: "Early (1-76)" };
  }
  if (/non-crit midgame/i.test(text) || /non-crit midgame/i.test(fileText) || /midgame/i.test(text) || /midgame/i.test(fileText)) {
    return { min: 77, max: 84, label: "non-crit Midgame (77-84)" };
  }
  if (/non-crit hybrid swap/i.test(text) || /non-crit hybrid swap/i.test(fileText) || /hybrid swap/i.test(text) || /hybrid swap/i.test(fileText)) {
    return { min: 85, max: 89, label: "non-crit Hybrid swap (85-89)" };
  }
  if (/crit hybrid/i.test(text) || /crit hybrid/i.test(fileText)) {
    return { min: 90, max: 94, label: "Crit Hybrid (90-94)" };
  }
  if (/uber endgame/i.test(text) || /uber endgame/i.test(fileText) || /endgame/i.test(text) || /endgame/i.test(fileText)) {
    return { min: 95, max: 100, label: "Uber Endgame (95-100)" };
  }
  if (/live gear/i.test(text) || /live gear/i.test(fileText) || /live/i.test(text) || /live/i.test(fileText)) {
    return { min: 100, max: 100, label: "Live Gear Reference (100)" };
  }

  const rangeRegex = /(?:lvl|level|leveling|stage)\.?\s*(\d+)\s*[-–—]\s*(\d+)/i;
  const rawRangeRegex = /\b(\d+)\s*[-–—]\s*(\d+)\b/;
  const plusRegex = /(?:lvl|level|leveling|stage)\.?\s*(\d+)\s*\+/i;
  const rawPlusRegex = /\b(\d+)\s*\+/;
  const singleRegex = /(?:lvl|level|leveling|stage)\.?\s*(\d+)\b/i;

  let m = text.match(rangeRegex) || text.match(rawRangeRegex);
  if (m) {
    return { min: Number(m[1]), max: Number(m[2]), label: `Level ${m[1]}-${m[2]}` };
  }
  m = text.match(plusRegex) || text.match(rawPlusRegex);
  if (m) {
    return { min: Number(m[1]), max: 100, label: `Level ${m[1]}+` };
  }
  m = text.match(singleRegex);
  if (m) {
    const lvl = Number(m[1]);
    return { min: lvl, max: lvl >= 60 ? 100 : lvl + 9, label: lvl >= 60 ? `Level ${lvl}+` : `Level ${lvl}` };
  }

  // Fallback to checking filename
  if (fileName) {
    const fText = String(fileName).replace(/\.build$/i, "");
    m = fText.match(rangeRegex) || fText.match(rawRangeRegex);
    if (m) {
      return { min: Number(m[1]), max: Number(m[2]), label: `Level ${m[1]}-${m[2]}` };
    }
    m = fText.match(plusRegex) || fText.match(rawPlusRegex);
    if (m) {
      return { min: Number(m[1]), max: 100, label: `Level ${m[1]}+` };
    }
    m = fText.match(singleRegex);
    if (m) {
      const lvl = Number(m[1]);
      return { min: lvl, max: lvl >= 60 ? 100 : lvl + 9, label: lvl >= 60 ? `Level ${lvl}+` : `Level ${lvl}` };
    }
  }

  const intervals = [];
  for (const slot of data.inventory_slots || []) {
    if (Array.isArray(slot.level_interval)) intervals.push(slot.level_interval);
  }
  for (const skill of data.skills || []) {
    if (Array.isArray(skill.level_interval)) intervals.push(skill.level_interval);
  }
  if (intervals.length) {
    const starts = intervals.map(i => Number(i[0] || 1));
    const nonOneStarts = starts.filter(s => s > 1);
    const min = nonOneStarts.length ? Math.min(...nonOneStarts) : Math.min(...starts);
    return { min, max: 100, label: "" };
  }
  return { min: 1, max: 100, label: "" };
}

function normalizeInventorySlot(slot) {
  const text = String(slot.additional_text || slot.unique_name || slot.name || slot.base_item_name || "").replace(/^\s+|\s+$/g, "");
  const named = typeof GuideProgress !== "undefined" ? GuideProgress.guideItemName(text) : text.split(/\r?\n/).find(Boolean);
  const name = slot.unique_name || slot.name || slot.base_item_name || named || slot.inventory_id || "Guide item";
  return {
    id: slot.inventory_id || "UnknownSlot",
    slot: mapInventoryIdToSlot(slot.inventory_id || "", text, name),
    text,
    name,
    uniqueName: slot.unique_name || "",
    isUnique: Boolean(slot.unique_name),
    levelInterval: slot.level_interval || [1, 100],
    raw: slot,
  };
}

function mapInventoryIdToSlot(id, text = "", name = "") {
  const value = String(id).toLowerCase();
  const itemText = `${name} ${text}`.toLowerCase();

  // The game's own slot id is authoritative; item text is only a fallback.
  const known = value.match(/^(helm|bodyarmour|gloves|boots|amulet|ring|belt|flask|charm)\d*$/)?.[1];
  if (known) return { helm: "helmet", bodyarmour: "body" }[known] || known;
  if (/\btalisman\b/.test(itemText)) return "weapon";
  if (/amulet/.test(itemText)) return "amulet";
  if (/\bring\b/.test(itemText)) return "ring";
  if (/belt|sash/.test(itemText)) return "belt";
  if (/flask/.test(itemText)) return "flask";
  if (/charm/.test(itemText)) return "charm";

  // Prefer actual Weapon/Offhand IDs before reading modifier text
  if (value.includes("weapon")) return "weapon";
  if (value.includes("offhand")) return /quiver/.test(itemText) ? "quiver" : "offhand";

  if (/quiver/.test(itemText)) return "quiver";
  if (/shield|focus/.test(itemText)) return "offhand";
  if (value.includes("helm")) return "helmet";
  if (value.includes("body")) return "body";
  if (value.includes("glove")) return "gloves";
  if (value.includes("boot")) return "boots";
  if (value.includes("ring")) return "ring";
  if (value.includes("amulet")) return "amulet";
  if (value.includes("belt")) return "belt";
  if (value.includes("flask")) return "flask";
  if (value.includes("charm")) return "charm";
  if (value.includes("weapon")) return "weapon";
  return "other";
}

function normalizeSkill(skill) {
  return {
    id: skill.id || "UnknownSkill",
    name: cleanGemName(skill.id || "UnknownSkill"),
    levelInterval: skill.level_interval || [1, 100],
    supports: (skill.support_skills || []).map(support => cleanGemName(support.id || "UnknownSupport")),
  };
}

function cleanGemName(id) {
  const known = typeof Poe2GuideData !== "undefined" && Poe2GuideData.gems[String(id).split("/").pop()];
  if (known) return known;
  return String(id)
    .split("/").pop()
    .replace(/^SkillGem/i, "")
    .replace(/^SupportGem/i, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/Two$/i, " II")
    .trim() || id;
}

function cleanAscendancyName(id) {
  if (!id) return "Unknown";
  const map = {
    "Ranger1": "Deadeye",
    "Ranger3": "Pathfinder",
    "Huntress1": "Amazon",
    "Huntress2": "Spirit Walker",
    "Huntress3": "Ritualist",
    "Monk1": "Martial Artist",
    "Monk2": "Invoker",
    "Monk3": "Acolyte of Chayula",
    "Warrior1": "Titan",
    "Warrior2": "Warbringer",
    "Warrior3": "Smith of Kitava",
    "Mercenary1": "Tactician",
    "Mercenary2": "Witchhunter",
    "Mercenary3": "Gemling Legionnaire",
    "Sorceress1": "Stormweaver",
    "Sorceress2": "Chronomancer",
    "Sorceress3": "Disciple of Varashta",
    "Witch1": "Infernalist",
    "Witch2": "Blood Mage",
    "Witch3": "Lich",
    "Witch3b": "Abyssal Lich",
    "Shadow1": "Assassin",
    "Shadow2": "Infiltrator",
    "Duelist1": "Master at Arms",
    "Duelist2": "Knight",
    "Druid1": "Oracle",
    "Druid2": "Shaman",
  };
  return map[id] || id;
}

function inferBuildFocus(text, options = {}) {
  const plain = typeof GuideProgress !== "undefined" ? GuideProgress.stripMarkup(text) : String(text || "");
  const lower = plain.toLowerCase();
  // "+11% to Cold Resistance" or "Adds # to # Cold damage to Attacks" on guide
  // gear does not make this a cold build: the skills decide that.
  const elements = lower
    .replace(/(?:(?:fire|cold|lightning|chaos)\s*(?:,|\/|&|and)?\s*)+res(?:ist(?:ance)?s?)?\b/g, " ")
    .replace(/adds\s+(?:[\d#]+|\([\d-]+\))\s+to\s+(?:[\d#]+|\([\d-]+\))\s+(?:fire|cold|lightning|chaos|physical)\s+damage/g, " ")
    .replace(/\bto fire\b/g, " ");
  // Poison is inflicted by physical and chaos hits, so these builds want those, not elemental damage.
  const isPoison = /\b(poison\w*|plague\w*|toxic|virulen\w*|contagion)\b/i.test(elements);

  const isQuarterstaff = /\b(quarterstaff|quarterstaves|charged staff|storm wave|falling thunder|tempest bell|siphoning strike|whirling assault|flicker strike|rend)\b/i.test(lower) ||
    /quarterstaff strike/i.test(lower) ||
    Boolean(options.isQuarterstaff);

  const isUnarmed = /\b(unarmed|hollow palm|hollow focus|way of the stonefist|martial artist)\b/i.test(lower) ||
    Boolean(options.isUnarmed);

  const isCrossbow = !isQuarterstaff && !isUnarmed && /\b(crossbows?|bolts?|power siphoning|rapid fire)\b/i.test(lower);

  // Bow requires specific bow terms, not generic "projectile" or substring "shot"
  const hasExplicitBow = /\b(bows?|quivers?|arrows?|ice shot|tornado shot|lightning arrow|toxic rain|split shot|barrage|snipe|rain of arrows)\b/i.test(lower);
  const isBow = !isQuarterstaff && !isUnarmed && hasExplicitBow;

  const isMonk = /\b(monk|invoker|acolyte of chayula)\b/i.test(lower) || isQuarterstaff || isUnarmed;

  const isMelee = isQuarterstaff || isUnarmed || /\b(melee|spear|strike|cleave|slam|boneshatter|sunder|ground slam|swords?|daggers?|cyclone|eviscerate|whirling blades)\b/i.test(lower);

  return {
    cold: /\b(ice|cold|frost|freeze|chill)\b/i.test(elements),
    lightning: /\b(lightning|shock|electrocute|conductive)\b/i.test(elements),
    fire: /\b(fire|ignite|burn|flame|pyro|infernal|sun|flamethrower)\b/i.test(elements),
    chaos: isPoison || /\b(chaos|poison|wither|decay|void)\b/i.test(elements),
    poison: Boolean(isPoison),
    physical: /\b(physical|bleed|puncture|lacerate|rupture)\b/i.test(lower),
    bow: Boolean(isBow),
    quiver: Boolean(isBow),
    crossbow: Boolean(isCrossbow),
    attack: Boolean(isBow || isCrossbow || isMelee || /\battack\b/i.test(lower)),
    minion: /\b(minion|skeletal|zombie|skeleton|golem|spectre)\b/i.test(lower),
    spell: !isQuarterstaff && !isUnarmed && /\b(spell|cast|sorcer|wizard)\b/i.test(lower),
    melee: Boolean(isMelee),
    unarmed: Boolean(isUnarmed),
    quarterstaff: Boolean(isQuarterstaff),
    monk: Boolean(isMonk),
    talisman: !isQuarterstaff && !isUnarmed && !isCrossbow && !isBow && /\btalismans?\b/i.test(lower),
    spirit: /\b(spirit|reservation|aura)\b/i.test(lower),
  };
}

function getAllowedSlotsForFocus(focus) {
  if (focus?.unarmed) {
    return ["helmet", "body", "gloves", "boots", "ring", "amulet", "belt"];
  }
  if (focus?.quarterstaff || focus?.crossbow || focus?.talisman || focus?.trap) {
    return ["weapon", "helmet", "body", "gloves", "boots", "ring", "amulet", "belt"];
  }
  if (focus?.bow) {
    return ["weapon", "quiver", "helmet", "body", "gloves", "boots", "ring", "amulet", "belt"];
  }
  return ["weapon", "offhand", "helmet", "body", "gloves", "boots", "ring", "amulet", "belt"];
}

// Only weapon-like items say what the build scales; armour and rings list
// incidental added damage and resistances.
function buildFocusText(stages) {
  return stages.map(stage => {
    // The second weapon set is a utility swap (e.g. a dagger just for Shroud).
    const weapons = stage.inventory.filter(i => ["weapon", "offhand", "quiver"].includes(i.slot) && !i.priorityOnly && !/weapon2|offhand2/i.test(i.id || ""));
    return `${stage.name} ${stage.skills.map(s => s.name).join(" ")} ${weapons.map(weaponFocusText).join(" ")}`;
  }).join(" ");
}

/**
 * Marked-up guides (Maxroll-style) follow the weapon heading with notes and a
 * wish list of mods; only the heading says what the weapon is.
 */
function weaponFocusText(item) {
  const text = String(item.text || "");
  if (!/<[a-z]+(?:\([^)]*\))?>\{/i.test(text) || typeof GuideProgress === "undefined") return text;
  return GuideProgress.stripMarkup(text).split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => /^(?:WEAPON SET \d+ - )?[A-Z][A-Z -]*(?:\([a-z]+\))?:/.test(line) || /^Base:/i.test(line))
    .join(" ");
}

function createImportedProfile(stages) {
  const profileName = commonBuildName(stages);
  const focus = inferBuildFocus(buildFocusText(stages));
  const allowedSlots = getAllowedSlotsForFocus(focus);
  const allSlots = Array.from(new Set(stages.flatMap(stage => stage.inventory.map(item => item.slot)).filter(slot => slot !== "other")));
  const stageEntries = Object.fromEntries(stages.map((stage, index) => {
    const key = `stage_${index}`;
    return [key, {
      label: stage.label,
      data: stage,
    }];
  }));
  return {
    name: profileName,
    imported: true,
    focus,
    slots: allSlots.length ? allSlots.filter(s => allowedSlots.includes(s)) : allowedSlots,
    stages: stageEntries,
    importedStages: stages,
  };
}

// ─── Builds from a character alone ────────────────────────────────────────────

const WEAPON_FOCUS = {
  bow: { bow: true, quiver: true, attack: true },
  crossbow: { crossbow: true, attack: true },
  quarterstaff: { quarterstaff: true, monk: true, melee: true, attack: true },
  talisman: { talisman: true, melee: true, attack: true },
  trap: { trap: true, attack: true },
  melee: { melee: true, attack: true },
  caster: { spell: true },
};
const WEAPON_FOCUS_KEYS = ["bow", "quiver", "crossbow", "quarterstaff", "talisman", "trap", "unarmed", "melee", "attack", "spell"];

const SKILL_ELEMENTS = {
  lightning: /lightning|shock|spark|\barc\b|electr|thunder|tempest|storm wave|galvanic/i,
  cold: /\bice\b|cold|frost|freez|chill|comet|glacial|permafrost|snap/i,
  fire: /(?<!rapid )fire|flame|ignit|burn|incinerat|explosive|magma|molten|volcan|armageddon|solar/i,
  chaos: /chaos|poison|toxic|wither|plague|contagion|essence drain|dark effigy|gas arrow|vine arrow/i,
};
const MINION_SKILL = /skeletal|zombie|spectre|minion|companion|\bgolem\b|\bsummon\b|hellhound/i;

/** Weapon family of the equipped main-hand weapon, or "" when it is not known. */
function equippedWeaponFamily(build) {
  for (const text of String(build?.equippedGearText || "").split(/(?=^Item Class:)/m)) {
    const itemClass = text.match(/^Item Class:\s*(.+)$/m)?.[1] || "";
    if (!/^weapons$|bows|staves|wands|sceptres|maces|swords|axes|daggers|spears|flails|claws|traps|talismans/i.test(itemClass)) continue;
    // The base type is more reliable: imports label unfamiliar bases just "Weapons".
    const type = typeof GuideProgress !== "undefined" ? GuideProgress.weaponType(text) : "";
    const kind = type === "Staff" ? "quarterstaff" : type || itemClass;
    if (/quarterst/i.test(kind)) return "quarterstaff";
    if (/crossbow/i.test(kind)) return "crossbow";
    if (/bow/i.test(kind)) return "bow";
    if (/talisman/i.test(kind)) return "talisman";
    if (/trap/i.test(kind)) return "trap";
    if (/stave|staff|wand|sceptre/i.test(kind)) return "caster";
    if (/^weapons$/i.test(kind)) return "";
    return "melee";
  }
  return "";
}

/** Works out what a character scales from its weapon, skills and class, without a guide. */
function focusFromCharacter(build) {
  const stats = build?.stats || {};
  const skills = (build?.skillGroups || []).map(group => group.name).filter(Boolean);
  const skillText = [stats.mainSkill, ...(skills.length ? skills : build?.gems || [])].filter(Boolean).join(" ");
  const gear = build?.gear || [];
  const className = String(stats.className || "");
  const focus = inferBuildFocus(`${skillText} ${gear.filter(g => ["weapon", "quiver"].includes(g.slot)).map(g => `${g.slot === "quiver" ? "quiver" : ""} ${g.name}`).join(" ")}`);

  let family = equippedWeaponFamily(build);
  if (!family && !focus.attack && /sorcer|witch/i.test(className)) family = "caster";
  // Three or more other pieces: the weapon is missing on purpose, not from a partial import.
  const unarmed = !family && !gear.some(g => g.slot === "weapon") && gear.length >= 3 && /monk/i.test(className);
  if (family || unarmed) {
    for (const key of WEAPON_FOCUS_KEYS) focus[key] = false;
    Object.assign(focus, unarmed ? { unarmed: true, monk: true, melee: true, attack: true } : WEAPON_FOCUS[family]);
  }

  // Utility skills of another element should not decide the build, so the main skill goes first.
  const elementsOf = text => Object.keys(SKILL_ELEMENTS).filter(key => SKILL_ELEMENTS[key].test(text));
  const mainElements = elementsOf(stats.mainSkill || "");
  const elements = mainElements.length ? mainElements : elementsOf(skillText);
  for (const key of Object.keys(SKILL_ELEMENTS)) focus[key] = elements.includes(key);
  focus.poison = Number(stats.poisonDps || 0) > Number(stats.hitDps || 0) || /poison|toxic|plague/i.test(stats.mainSkill || "");
  if (focus.poison) focus.chaos = true;
  focus.minion = MINION_SKILL.test(stats.mainSkill || skillText);
  return focus;
}

/**
 * A profile made only from an imported Path of Building / poe.ninja character.
 * It is not marked as imported: it has no guide gear, skills or stages to follow.
 */
function createPobProfile(build) {
  const focus = focusFromCharacter(build);
  const generic = BUILD_PROFILES.genericAttack;
  const levels = { leveling: [1, 34], earlyMaps: [35, 64], endgame: [65, 100] };
  return {
    name: build?.name || "Path of Building character",
    source: "pob",
    imported: false,
    focus,
    slots: getAllowedSlotsForFocus(focus),
    stages: Object.fromEntries(Object.entries(generic.stages).map(([key, stage]) => [key, { ...stage, minLevel: levels[key][0], maxLevel: levels[key][1] }])),
    importedStages: [],
  };
}

/** Uses the character as the build, unless a guide is selected. */
function usePobProfile(build) {
  const selected = buildSelect.value;
  const hasGuide = Boolean(getProfile()?.imported);
  BUILD_PROFILES.pobBuild = createPobProfile(build);
  renderBuildOptions();
  buildSelect.value = hasGuide ? selected : "pobBuild";
  if (!hasGuide) updateSlotsAndStages();
  return !hasGuide;
}

function describePobFocus(focus) {
  const names = { bow: "Bow", crossbow: "Crossbow", quarterstaff: "Quarterstaff", talisman: "Talisman", trap: "Trap", unarmed: "Unarmed", minion: "Minion", spell: "Spell", lightning: "Lightning", cold: "Cold", fire: "Fire", chaos: "Chaos", poison: "Poison" };
  const found = Object.keys(names).filter(key => focus?.[key]).map(key => names[key]);
  if (focus?.melee && !focus.quarterstaff && !focus.unarmed && !focus.talisman) found.unshift("Melee");
  return found.join(", ") || "Attack";
}

function renderPobProfileNote() {
  if (getProfile()?.source !== "pob") return "";
  return `<p class="mini-note good-text"><strong>Judging items for this character:</strong> ${escapeHtml(describePobFocus(BUILD_PROFILES.pobBuild.focus))}. No guide is needed, but importing one adds target gear and gems for each stage.</p>`;
}

function commonBuildName(stages) {
  const cleaned = stages
    .map(stage => stripStagePrefixFromName(stage.name || stage.fileName || ""))
    .filter(Boolean);
  if (!cleaned.length) return `Imported PoE2 Build (${stages.length} stages)`;

  const counts = new Map();
  for (const name of cleaned) counts.set(name, (counts.get(name) || 0) + 1);
  const best = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0].length - a[0].length)[0]?.[0] || cleaned[0];
  return `${normalizeGuideNameText(best) || "Imported PoE2 Build"} (${stages.length} stages)`;
}

function renderImportSummary(profile, failures) {
  const stages = profile.importedStages || [];
  const first = stages[0];
  const focusTags = summarizeFocus(stages).map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join(" ");
  const warnings = failures.length ? `<p class="bad-text">Could not import: ${escapeHtml(failures.join("; "))}</p>` : "";
  return `
    <div class="summary-grid">
      <div><strong>${escapeHtml(profile.name)}</strong><br><span>${stages.length} stage(s) imported. Author: ${escapeHtml(first?.author || "Unknown")}. Ascendancy: ${escapeHtml(first?.ascendancy || "Unknown")}.</span></div>
      <div>${focusTags || '<span class="tag">No focus detected</span>'}</div>
    </div>
    <div class="stage-chips">${stages.map(stage => `<span>${escapeHtml(stage.label)} · ${stage.skills.length} skills · ${stage.inventory.length} gear targets</span>`).join("")}</div>
    ${warnings}
  `;
}

function summarizeFocus(stages) {
  const combined = stages.reduce((acc, stage) => {
    Object.entries(stage.focus || {}).forEach(([key, value]) => { if (value) acc.add(key); });
    return acc;
  }, new Set());
  const labelMap = {
    cold: "Cold/Ice", lightning: "Lightning", fire: "Fire", chaos: "Chaos", physical: "Physical", poison: "Poison",
    bow: "Bow", crossbow: "Crossbow", attack: "Attack", spell: "Spell", minion: "Minion", melee: "Melee",
    unarmed: "Unarmed", quarterstaff: "Quarterstaff", spirit: "Spirit"
  };
  return Array.from(combined).map(key => labelMap[key] || key);
}

function renderStageDetails() {
  const profile = getProfile();
  const stage = profile.stages[stageSelect.value];
  if (!profile.imported || !stage?.data) {
    stageDetails.classList.add("hidden");
    stageDetails.innerHTML = "";
    return;
  }
  const data = stage.data;
  syncPlayerLevelToStage(data);
  const target = findTargetItem(data, slotSelect.value);
  const skills = data.skills.slice(0, 12).map(skill => {
    const supports = skill.supports.length ? ` <span class="muted">(${skill.supports.slice(0, 4).join(", ")})</span>` : "";
    return `<li>${escapeHtml(skill.name)}${supports}</li>`;
  }).join("");
  const gear = data.inventory.slice(0, 14).map(item => `<li><strong>${escapeHtml(label(item.slot))}</strong>: ${escapeHtml(guideItemLabel(item))}</li>`).join("");
  const priorityNotes = (data.priorityNotes || []).slice(0, 8).map(note => `<li>${escapeHtml(note)}</li>`).join("");
  const selectedSlotNotes = (data.prioritySlots?.[slotSelect.value] || []).map(note => `<li>${escapeHtml(note)}</li>`).join("");

  stageDetails.classList.remove("hidden");
  stageDetails.innerHTML = `
    <div class="stage-detail-grid">
      <div>
        <h2>${escapeHtml(data.label)} guide stage</h2>
        <p class="subtitle small">${escapeHtml(data.name)} · ${data.passiveCount} passive entries · ${data.inventory.length} guide gear targets</p>
        <div class="target-callout ${target ? "" : "missing"}">
          <strong>Selected slot target:</strong> ${target ? escapeHtml(target.name) : `No guide target found for ${escapeHtml(label(slotSelect.value))}.`}
        </div>
      </div>
      <div class="stage-section skills-section">
        <h3>Skills detected</h3>
        <ul>${skills || "<li>No skills found.</li>"}</ul>
      </div>
      <div class="stage-section gear-section">
        <h3>Guide gear detected</h3>
        <ul>${gear || "<li>No guide gear found.</li>"}</ul>
      </div>
      ${priorityNotes ? `<div><h3>Guide priorities</h3><ul>${priorityNotes}</ul></div>` : ""}
      ${selectedSlotNotes ? `<div><h3>${escapeHtml(label(slotSelect.value))} priorities</h3><ul>${selectedSlotNotes}</ul></div>` : ""}
    </div>
  `;
}

/** The item a guide inventory entry names, without markup or leading notes. */
function guideItemLabel(item) {
  if (item?.uniqueName) return item.uniqueName;
  if (typeof GuideProgress === "undefined") return item?.name || "";
  return GuideProgress.guideItemName(item?.text || item?.name) || `any ${label(item?.slot || "item").toLowerCase()}`;
}

function findTargetItem(stageData, slot, index = 0) {
  if (!stageData) return null;
  const targets = stageData.inventory.filter(item => item.slot === slot && !/^weapon2/i.test(item.id || ""));
  const target = targets[index] || targets[0] || null;
  if (!target || typeof GuideProgress === "undefined") return target;
  // Guide text can open with a note or markup; show the item it actually names.
  return { ...target, name: guideItemLabel(target) };
}

function loadGuideTargetForSlot() {
  const profile = getProfile();
  const stage = profile.stages[stageSelect.value];
  const target = findTargetItem(stage?.data, slotSelect.value);
  if (!target) {
    results.classList.remove("hidden");
    results.innerHTML = `<article class="panel result-header"><div class="verdict warn">No guide target for this slot</div><p class="subtitle">The imported stage does not include a target item for <strong>${escapeHtml(label(slotSelect.value))}</strong>.</p></article>`;
    return;
  }
  currentItem.value = convertGuideItemToPasteText(target);
}

function convertGuideItemToPasteText(item) {
  const profile = typeof getProfile === "function" ? getProfile() : null;
  const focus = profile?.focus || inferBuildFocus(profile?.name || "");
  const textCheck = `${item.name || ""} ${item.text || ""}`.toLowerCase();

  let weaponClass = "Weapons";
  if (focus.quarterstaff || /quarterstaff/.test(textCheck)) weaponClass = "Quarterstaves";
  else if (/staff|staves/.test(textCheck)) weaponClass = "Staves";
  else if (focus.crossbow || /crossbow/.test(textCheck)) weaponClass = "Crossbows";
  else if (focus.bow || /bow|quiver/.test(textCheck)) weaponClass = "Bows";
  else if (/wand/.test(textCheck)) weaponClass = "Wands";
  else if (/sceptre|scepter/.test(textCheck)) weaponClass = "Sceptres";

  const classMap = { weapon: weaponClass, quiver: "Quivers", helmet: "Helmets", body: "Body Armours", gloves: "Gloves", boots: "Boots", amulet: "Amulets", ring: "Rings", belt: "Belts", flask: "Flasks", charm: "Charms", offhand: "Shields" };
  const slotLabel = classMap[item.slot] || label(item.slot);
  const rarity = item.isUnique || item.uniqueName ? "Unique" : "Rare";
  const guide = typeof GuideProgress !== "undefined" ? GuideProgress : null;
  if (guide && /<[a-z]+(?:\([^)]*\))?>\{/i.test(item.text || "")) {
    // Guide markup: keep the named base and the listed stats, drop notes and tags.
    const name = item.uniqueName || guide.guideItemName(item.text) || item.name;
    const stats = guide.stageTargets({ inventory: [{ ...item, priorityOnly: false }] })[0]?.stats || [];
    return `Item Class: ${slotLabel}\nRarity: ${rarity}\n${name}\n--------\n${stats.join("\n")}`;
  }
  const lines = item.text.split(/\r?\n/).map(line => line.replace(/^\d+\.\s*/, "")).filter(Boolean);
  const name = lines.shift() || item.name;
  return `Item Class: ${slotLabel}\nRarity: ${rarity}\n${name}\n--------\n${lines.join("\n")}`;
}

function parseItem(text) {
  const lines = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(Boolean)
    .filter(line => line !== "--------")
    .map(line => line.replace(/^\d+\.\s*/, ""));

  return {
    raw: text,
    lines,
    itemClass: findValue(lines, /^Item Class:\s*(.+)$/i),
    rarity: findValue(lines, /^Rarity:\s*(.+)$/i),
    name: detectName(lines),
    requirements: lines.filter(line => /^Requires:/i.test(line)),
    requiredLevel: extractRequiredLevel(lines),
    requiredAttributes: extractRequiredAttributes(lines),
    itemLevel: extractItemLevel(lines),
    mods: lines.filter(isLikelyMod),
    stats: extractItemStats(lines),
  };
}

function findValue(lines, regex) {
  const line = lines.find(l => regex.test(l));
  return line ? line.match(regex)[1] : "";
}

function detectName(lines) {
  const rarityIndex = lines.findIndex(l => /^Rarity:/i.test(l));
  if (rarityIndex >= 0 && lines[rarityIndex + 1]) return lines[rarityIndex + 1];
  const firstNonMeta = lines.find(line => !/^(Item Class|Rarity|Requires|Item Level):/i.test(line));
  return firstNonMeta || "Unnamed item";
}

function isLikelyMod(line) {
  if (/^(Item Class|Rarity|Requires|Item Level):/i.test(line)) return false;
  if (/^(Superior|Normal|Magic|Rare|Unique)$/i.test(line)) return false;
  if (/^[A-Z][a-z]+( [A-Z][a-z]+){0,4}$/.test(line)) return false;
  return /\d|adds|increased|reduced|resistance|maximum|speed|damage|life|strength|dexterity|intelligence|armour|evasion|energy shield|projectile|bow|crossbow/i.test(line);
}

function inferSlotFromItem(item) {
  const itemClass = String(item.itemClass || "").toLowerCase();
  const nameAndBase = `${item.name} ${item.lines.slice(0, 5).join(" ")}`.toLowerCase();
  const allText = `${item.itemClass} ${item.name} ${item.lines.join(" ")}`.toLowerCase();

  // Prefer explicit Item Class first. This prevents belt text such as
  // "Charm Slots: 1" from being misclassified as a charm.
  if (/\bflasks?\b/.test(itemClass)) return "flask";
  if (/\bcharms?\b/.test(itemClass)) return "charm";
  if (/\bbelts?\b/.test(itemClass)) return "belt";
  if (/\brings?\b/.test(itemClass)) return "ring";
  if (/\bamulets?\b/.test(itemClass)) return "amulet";
  if (/\bquivers?\b/.test(itemClass)) return "quiver";
  if (/\bgloves?\b/.test(itemClass)) return "gloves";
  if (/\bboots?\b/.test(itemClass)) return "boots";
  if (/\bhelmets?\b/.test(itemClass)) return "helmet";
  if (/\bbody\s+armou?rs?\b/.test(itemClass)) return "body";
  if (/^weapons?$|\bbows?\b|\bcrossbows?\b|\bstaves\b|\bstaff\b|\bwands?\b|\bsceptres?\b|\bmaces?\b|\bswords?\b|\baxes\b|\bdaggers?\b|\bquarterstaves\b|\bspears?\b|\bflails?\b|\bclaws?\b|\btraps?\b|\btalismans?\b/.test(itemClass)) return "weapon";
  if (/\bshields?\b|\bbucklers?\b|\btarges?\b|\bfoci\b|\bfocus\b/.test(itemClass)) return "offhand";

  // Then use name/base text. Do not let mods like "Charm Slots" override a belt base.
  if (/\blong belt\b|\bbelt\b|\bsash\b/.test(nameAndBase)) return "belt";
  if (/\bflask\b/.test(nameAndBase)) return "flask";
  if (/\bcharm\b/.test(nameAndBase)) return "charm";
  if (/quiver/.test(nameAndBase)) return "quiver";
  if (/bow|crossbow|staff|wand|sceptre|mace|sword|axe|dagger|quarterstaff/.test(nameAndBase)) return "weapon";
  if (/helmet|helm|cap|hood|mask|crown/.test(nameAndBase)) return "helmet";
  if (/body armour|body armor|vestments|vest|robe|coat|plate|garb|jacket|mail/.test(nameAndBase)) return "body";
  if (/glove|bracer|gauntlet|mitt/.test(nameAndBase)) return "gloves";
  if (/boot|greave|shoe|sandal|slipper/.test(nameAndBase)) return "boots";
  if (/amulet|talisman/.test(nameAndBase)) return "amulet";
  if (/ring/.test(nameAndBase)) return "ring";

  // Last-resort fallback for oddly formatted copied text.
  if (/\bflasks?\b|\bflask\b/.test(allText)) return "flask";
  if (/\bcharms?\b|\bcharm\b/.test(allText)) return "charm";
  if (/\bbelts?\b|\bbelt\b|\bsash\b/.test(allText)) return "belt";
  return "unknown";
}

/** Asks the AI about the replacement, with the pasted current item as the equipped one. */
async function analyze() {
  const currentText = currentItem.value.trim();
  const itemText = newItem.value.trim();
  results.classList.remove("hidden");
  if (!itemText) {
    results.innerHTML = `<article class="panel result-header"><div class="verdict warn">Paste the replacement item first</div></article>`;
    return;
  }
  const button = document.querySelector("#analyzeBtn");
  button.disabled = true;
  results.innerHTML = `<article class="panel result-header"><div class="verdict warn">Thinking…</div></article>`;
  const res = await window.poe2Coach.judgeItem({ itemText, currentText, session: buildSessionData() })
    .catch(err => ({ ok: false, error: err.message }));
  button.disabled = false;
  results.innerHTML = renderJudgement(res);
}

const VERDICTS = {
  equip: ["good", "Equip"], use: ["good", "Use"], sidegrade: ["warn", "Sidegrade"], later: ["warn", "Save for later"],
  keep: ["bad", "Keep what you have"], skip: ["bad", "Skip"], avoid: ["bad", "Avoid"],
};

function renderJudgement(res) {
  const facts = res.facts || {};
  const factLines = [
    ...(facts.unmetRequirements || []).map(text => `Can't be worn yet: needs ${text}`),
    ...(facts.swaps || []).filter(swap => !res.advice?.replaces || swap.replaces === res.advice.replaces).flatMap(swap => swap.facts),
  ];
  const factCard = `<article class="panel analysis-card"><h3>What changes</h3>${renderList(factLines, "", "No computed changes.")}
    ${(facts.dataWarnings || []).map(text => `<p class="mini-note">${escapeHtml(text)}</p>`).join("")}</article>`;
  if (!res.ok) {
    return `<article class="panel result-header"><div class="verdict warn">No recommendation</div><p class="subtitle">${escapeHtml(res.error)}</p></article>
      <section class="analysis-grid">${factCard}</section>`;
  }
  const { advice } = res;
  const [tone, name] = VERDICTS[advice.verdict];
  const cited = claims => claims.map(claim => `${claim.stat} — ${claim.why}`);
  return `
    <article class="panel result-header">
      <div class="verdict ${tone}">${name}</div>
      <h2>${escapeHtml(advice.headline)}</h2>
      <p class="subtitle">${escapeHtml(advice.reason)}</p>
      <p class="mini-note">Confidence: ${escapeHtml(advice.confidence)} · ${escapeHtml(res.model)}</p>
    </article>
    <section class="analysis-grid">
      <article class="panel analysis-card"><h3>What you gain</h3>${renderList(cited(advice.gains), "good", "Nothing that helps this character.")}</article>
      <article class="panel analysis-card"><h3>What you give up</h3>${renderList(cited(advice.losses), "bad", "Nothing important.")}</article>
      ${factCard}
      <article class="panel analysis-card"><h3>Good to know</h3>${renderList([advice.lookFor && `A real upgrade here: ${advice.lookFor}`, ...advice.unknowns.map(note => `Not known: ${note}`)].filter(Boolean), "warn", "—")}</article>
    </section>`;
}

function renderList(items, className, empty) {
  if (!items.length) return `<p class="subtitle small">${escapeHtml(empty)}</p>`;
  return `<ul>${items.map(item => `<li class="${className}">${escapeHtml(item)}</li>`).join("")}</ul>`;
}

function getPlayerLevel() {
  const value = Number(playerLevelInput?.value || 1);
  return Math.max(1, Math.min(100, Number.isFinite(value) ? value : 1));
}

function getPlayerAttributes() {
  return {
    str: safeNumber(playerStrInput?.value, 0),
    dex: safeNumber(playerDexInput?.value, 0),
    int: safeNumber(playerIntInput?.value, 0),
  };
}

function safeNumber(value, fallback = 0) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : fallback;
}

function getAttributeRequirementProblem(item, playerAttrs) {
  const reqs = item.requiredAttributes || {};
  const missing = Object.entries(reqs)
    .map(([key, required]) => ({ key, required, current: playerAttrs[key] || 0, shortBy: required - (playerAttrs[key] || 0) }))
    .filter(entry => entry.required > 0 && entry.shortBy > 0);
  return missing.length ? { missing, playerAttrs } : null;
}

function formatAttributeRequirementProblem(problem) {
  const names = { str: "Strength", dex: "Dexterity", int: "Intelligence" };
  const parts = problem.missing.map(entry => `${names[entry.key]} ${entry.current}/${entry.required} — short ${entry.shortBy}`);
  return `Missing attribute requirement: ${parts.join(", ")}.`;
}

function syncPlayerLevelToStage(stageData) {
  if (!stageData || document.activeElement === playerLevelInput) return;
  const current = Number(playerLevelInput.value || 0);
  // Do not overwrite an imported/manual player level just because a guide stage was rendered.
  // Stage selection picks the guide stage, while actual player level stays whatever the user/PoB import says.
  if (!current) {
    playerLevelInput.value = stageData.minLevel || 1;
  }
}

function extractRequiredLevel(lines) {
  const joined = lines.join(" ");
  const match = joined.match(/Requires:[^\n]*?Level\s+(\d+)/i) || joined.match(/Requires\s+Level\s+(\d+)/i);
  return match ? Number(match[1]) : 0;
}

function extractItemLevel(lines) {
  const joined = lines.join(" ");
  const match = joined.match(/Item Level:\s*(\d+)/i);
  return match ? Number(match[1]) : 0;
}

function extractRequiredAttributes(lines) {
  const joined = lines.join(" ");
  const attrs = {};
  for (const [name, regex] of Object.entries({ str: /(\d+)\s*Str/i, dex: /(\d+)\s*Dex/i, int: /(\d+)\s*Int/i })) {
    const match = joined.match(regex);
    if (match) attrs[name] = Number(match[1]);
  }
  return attrs;
}


function hasEquipmentEntries() {
  return Boolean((fullGearText?.value || "").trim()) || Boolean(equipmentFields?.querySelectorAll(".equipment-item-text").length);
}

function extractItemStats(lines) {
  const stats = {
    str: 0, dex: 0, int: 0,
    life: 0,
    fireRes: 0, coldRes: 0, lightningRes: 0, chaosRes: 0, allRes: 0,
    movementSpeed: 0,
    addedColdMin: 0, addedColdMax: 0,
    addedPhysicalMin: 0, addedPhysicalMax: 0,
    addedLightningMin: 0, addedLightningMax: 0,
    addedFireMin: 0, addedFireMax: 0,
    attackSpeed: 0,
    bowSkillDamage: 0,
    projectileDamage: 0,
  };

  for (const rawLine of lines) {
    const line = rawLine.replace(/\([^)]*\)/g, "");
    addSignedStat(stats, "str", line, /([+-]?\d+)\s+to\s+Strength/i);
    addSignedStat(stats, "dex", line, /([+-]?\d+)\s+to\s+Dexterity/i);
    addSignedStat(stats, "int", line, /([+-]?\d+)\s+to\s+Intelligence/i);
    addSignedStat(stats, "life", line, /([+-]?\d+)\s+to\s+maximum Life/i);
    addSignedStat(stats, "fireRes", line, /([+-]?\d+)%\s+to\s+Fire Resistance/i);
    addSignedStat(stats, "coldRes", line, /([+-]?\d+)%\s+to\s+Cold Resistance/i);
    addSignedStat(stats, "lightningRes", line, /([+-]?\d+)%\s+to\s+Lightning Resistance/i);
    addSignedStat(stats, "chaosRes", line, /([+-]?\d+)%\s+to\s+Chaos Resistance/i);
    addSignedStat(stats, "allRes", line, /([+-]?\d+)%\s+to\s+All Elemental Resistances/i);
    addSignedStat(stats, "movementSpeed", line, /([+-]?\d+)%\s+increased Movement Speed/i);
    addSignedStat(stats, "attackSpeed", line, /([+-]?\d+)%\s+increased Attack Speed/i);
    addSignedStat(stats, "bowSkillDamage", line, /([+-]?\d+)%\s+increased Damage with Bow Skills/i);
    addSignedStat(stats, "projectileDamage", line, /([+-]?\d+)%\s+increased Projectile Damage/i);

    const added = line.match(/Adds\s+(\d+)\s+to\s+(\d+)\s+(Cold|Physical|Lightning|Fire)\s+Damage\s+to\s+Attacks/i);
    if (added) {
      const min = Number(added[1]);
      const max = Number(added[2]);
      const type = added[3].toLowerCase();
      const cap = type.charAt(0).toUpperCase() + type.slice(1);
      stats[`added${cap}Min`] += min;
      stats[`added${cap}Max`] += max;
    }
  }
  return stats;
}

function addSignedStat(stats, key, line, regex) {
  const match = line.match(regex);
  if (match) stats[key] += Number(match[1]);
}

function aggregateGearTotals(items) {
  const totals = {
    str: 0, dex: 0, int: 0,
    life: 0,
    fireRes: 0, coldRes: 0, lightningRes: 0, chaosRes: 0, allRes: 0,
    movementSpeed: 0,
    attackSpeed: 0,
    bowSkillDamage: 0,
    projectileDamage: 0,
    addedColdAvg: 0,
    addedPhysicalAvg: 0,
    addedLightningAvg: 0,
    addedFireAvg: 0,
  };
  for (const entry of items) {
    const stats = entry.item?.stats || {};
    for (const key of ["str", "dex", "int", "life", "fireRes", "coldRes", "lightningRes", "chaosRes", "allRes", "movementSpeed", "attackSpeed", "bowSkillDamage", "projectileDamage"]) {
      totals[key] += stats[key] || 0;
    }
    totals.addedColdAvg += ((stats.addedColdMin || 0) + (stats.addedColdMax || 0)) / 2;
    totals.addedPhysicalAvg += ((stats.addedPhysicalMin || 0) + (stats.addedPhysicalMax || 0)) / 2;
    totals.addedLightningAvg += ((stats.addedLightningMin || 0) + (stats.addedLightningMax || 0)) / 2;
    totals.addedFireAvg += ((stats.addedFireMin || 0) + (stats.addedFireMax || 0)) / 2;
  }
  return totals;
}

function renderGearTotals(totals) {
  const entries = [
    ["Attributes", `+${totals.str} Str / +${totals.dex} Dex / +${totals.int} Int`],
    ["Life", `+${totals.life}`],
    ["Resists", `Fire ${totals.fireRes + totals.allRes}% / Cold ${totals.coldRes + totals.allRes}% / Lightning ${totals.lightningRes + totals.allRes}% / Chaos ${totals.chaosRes}%`],
    ["Mobility", `${totals.movementSpeed}% movement speed`],
    ["Attack speed", `${totals.attackSpeed}%`],
    ["Flat attack damage", `Cold avg ${round1(totals.addedColdAvg)} / Phys avg ${round1(totals.addedPhysicalAvg)} / Lightning avg ${round1(totals.addedLightningAvg)} / Fire avg ${round1(totals.addedFireAvg)}`],
    ["Build scaling", `${totals.bowSkillDamage}% bow skill / ${totals.projectileDamage}% projectile`],
  ];
  return `<div class="totals-grid">${entries.map(([name, value]) => `<div class="total-pill"><span>${escapeHtml(name)}</span><strong>${escapeHtml(value)}</strong></div>`).join("")}</div>`;
}

function buildExportText(report) {
  if (!report) return "No health report generated yet.";
  const { profile, stage, playerLevel, playerAttrs, rows, missing, levelProblems, attributeProblems, gearTotals, guideProgress } = report;
  const lines = [
    "PoE2 Gear Coach Report",
    `Build: ${profile.name}`,
    `Stage: ${stage?.label || stageSelect.value}`,
    `Player: Level ${playerLevel}, ${playerAttrs.str} Str / ${playerAttrs.dex} Dex / ${playerAttrs.int} Int`,
  ];
  const section = (title, items) => { if (items.length) lines.push("", `${title}:`, ...items.map(item => `- ${item}`)); };
  const pob = window.currentPobbBuild;
  if (pob) {
    const st = pob.stats || {};
    const r = st.resistances || {};
    section("Imported character", [`Life ${st.life ?? "—"}, ES ${st.es ?? "—"}, eHP ${st.eHP ?? "—"}, DPS ${describeDps(st)}`, `Resistances: Fire ${r.fire ?? "—"}% / Cold ${r.cold ?? "—"}% / Lightning ${r.lightning ?? "—"}% / Chaos ${r.chaos ?? "—"}%`]);
  }
  if (window.lastPlan) {
    lines.push("", window.lastPlan.summary);
    section("Build health (AI)", window.lastPlan.health.map(entry => `${label(entry.area)}: ${HEALTH_LABELS[entry.state][1]}. ${entry.finding}`));
    section("Equipped gear (AI)", window.lastPlan.gear.map(entry => `${label(entry.slot)}: ${entry.name}: ${GEAR_LABELS[entry.verdict]?.[1] || "Not judged"}. ${entry.reason}${entry.lookFor ? ` Look for: ${entry.lookFor}` : ""}`));
    section("What to do next (AI)", window.lastPlan.steps.map(step => `${step.title}: ${step.why} ${step.how}`));
  }
  section("Requirements and empty slots", [...levelProblems, ...attributeProblems, ...missing]);
  if (guideProgress) section(`Differences from the guide (${guideProgress.stageLabel})`, guideProgress.steps);
  section("Gear totals", [
    `Attributes: +${gearTotals.str} Str / +${gearTotals.dex} Dex / +${gearTotals.int} Int`,
    `Life: +${gearTotals.life}`,
    `Resistances: Fire ${gearTotals.fireRes + gearTotals.allRes}% / Cold ${gearTotals.coldRes + gearTotals.allRes}% / Lightning ${gearTotals.lightningRes + gearTotals.allRes}% / Chaos ${gearTotals.chaosRes}%`,
  ]);
  section("Slots", rows.map(row => `${row.displaySlot}: ${row.entry?.item.name || "missing"}; requires ${summarizeRequirements(row.entry?.item)}; guide target ${row.guideTarget?.name || "—"}`));
  return lines.join("\n");
}

async function exportHealthReport() {
  if (!window.lastHealthReport) analyzeBuildHealth();
  const text = buildExportText(window.lastHealthReport);
  try {
    await navigator.clipboard.writeText(text);
    setExportStatus("Copied health report. Paste it here when you want me to tune the advice.", "good");
  } catch (error) {
    setExportStatus("Could not copy automatically. The report is shown below so you can select/copy it.", "warn");
    healthResults.classList.remove("hidden");
    healthResults.insertAdjacentHTML("afterbegin", `<article class="panel health-card"><h3>Copyable report</h3><textarea class="export-textarea" readonly>${escapeHtml(text)}</textarea></article>`);
  }
}

function setExportStatus(message, tone = "warn") {
  if (!exportStatus) return;
  exportStatus.className = `mini-note export-status ${tone}`;
  exportStatus.textContent = message;
  setTimeout(() => { if (exportStatus.textContent === message) exportStatus.textContent = ""; }, 5000);
}


function getCleanFullGearTextForSession() {
  const fieldTextareas = Array.from(equipmentFields?.querySelectorAll(".equipment-item-text") || []);
  const source = fieldTextareas.length
    ? fieldTextareas.map(textarea => textarea.value.trim()).filter(Boolean).join("\n\n")
    : (fullGearText.value || "");
  return splitMultipleItems(source).filter(isRealItemChunk).join("\n\n");
}

function buildSessionData() {
  const profile = getProfile();
  const userPreferences = String(userPreferencesInput?.value || "").split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  return {
    version: 32,
    buildKey: buildSelect.value,
    league: document.getElementById("trade-league")?.value || "poe2/Conquerors of Wraeclast",
    startWithWindows: document.getElementById("startupCheckbox")?.checked || false,
    actContext: document.getElementById("actSelect")?.value || "auto",
    slot: slotSelect.value,
    stage: stageSelect.value,
    playerLevel: playerLevelInput.value,
    playerStr: playerStrInput.value,
    playerDex: playerDexInput.value,
    playerInt: playerIntInput.value,
    userPreferences,
    fullGearText: getCleanFullGearTextForSession(),
    currentItem: currentItem.value,
    newItem: newItem.value,
    mobalyticsUrlInput: mobalyticsUrlInput?.value || "",
    mobalyticsGuideText: mobalyticsGuideText.value,
    pobbInput: pobbInput?.value || "",
    pobbBuild: window.currentPobbBuild || null,
    importedProfile: profile ? serializeProfileForSession(profile) : null,
  };
}

function serializeProfileForSession(profile) {
  try {
    return JSON.parse(JSON.stringify(profile));
  } catch (_err) {
    return null;
  }
}

function saveSession() {
  const data = buildSessionData();
  localStorage.setItem("poe2GearCoachSession", JSON.stringify(data));
  if (window.poe2Coach?.saveSession) {
    try { window.poe2Coach.saveSession(data); } catch (_err) {}
  }
  setExportStatus("Session saved for settings and overlay.", "good");
}

function deserializeProfile(raw) {
  if (!raw) return null;
  try {
    const p = JSON.parse(JSON.stringify(raw));
    const allStages = [...(p.importedStages || []), ...Object.values(p.stages || {}).map(stage => stage?.data)];
    for (const item of allStages.flatMap(stage => stage?.inventory || [])) {
      if (item.raw) item.slot = mapInventoryIdToSlot(item.id, item.text, item.name);
    }
    if (p.imported && !p.source && p.importedStages?.length) {
      // Re-derive the focus from the stored guide so detection fixes
      // apply to saved builds without a re-import.
      const fresh = createImportedProfile(p.importedStages);
      p.focus = fresh.focus;
    }
    // Left over from versions that scored items with fixed rules.
    delete p.statRules;
    delete p.slotRules;
    delete p.baseWeights;
    return p;
  } catch { return null; }
}

function loadSession() {
  const raw = localStorage.getItem("poe2GearCoachSession");
  if (!raw) {
    setExportStatus("No saved session found in this browser.", "warn");
    return;
  }
  const data = JSON.parse(raw);
  if (data.league && document.getElementById("trade-league")) {
    document.getElementById("trade-league").value = data.league;
  }
  if (typeof data.startWithWindows === "boolean" && document.getElementById("startupCheckbox")) {
    document.getElementById("startupCheckbox").checked = data.startWithWindows;
  }
  if (data.mobalyticsUrlInput && mobalyticsUrlInput) {
    mobalyticsUrlInput.value = data.mobalyticsUrlInput;
  }
  if (data.mobalyticsGuideText) {
    mobalyticsGuideText.value = data.mobalyticsGuideText;
  }
  if (data.pobbInput && pobbInput) pobbInput.value = data.pobbInput;
  if (data.pobbBuild) { window.currentPobbBuild = data.pobbBuild; if (pobbSummary) pobbSummary.innerHTML = renderPobbSummary(data.pobbBuild); BUILD_PROFILES.pobBuild = createPobProfile(data.pobbBuild); }
  
  let focusRefreshed = false;
  if (data.importedProfile) {
    const profile = deserializeProfile(data.importedProfile);
    focusRefreshed = Boolean(profile) && JSON.stringify(profile.focus) !== JSON.stringify(data.importedProfile.focus);
    if (profile) {
      if (data.buildKey === "importedBuild" || (!data.buildKey && profile.imported)) {
        BUILD_PROFILES.importedBuild = profile;
      } else if (data.buildKey === "mobalyticsBuild") {
        BUILD_PROFILES.mobalyticsBuild = profile;
        if (mobalyticsSummary && profile.mobalytics) {
          mobalyticsSummary.innerHTML = renderMobalyticsSummary(profile, profile.mobalytics);
        }
      }
    }
  } else if (data.mobalyticsGuideText) {
    handleMobalyticsImport({ skipSave: true });
  }

  renderBuildOptions(); // the saved build must be in the list before it can be selected
  if (data.buildKey && BUILD_PROFILES[data.buildKey]) buildSelect.value = data.buildKey;
  updateSlotsAndStages();
  if (data.slot) slotSelect.value = data.slot;
  if (data.stage) stageSelect.value = data.stage;
  const actSel = document.getElementById("actSelect");
  if (actSel && data.actContext) actSel.value = data.actContext;
  playerLevelInput.value = data.playerLevel || 1;
  playerStrInput.value = data.playerStr || 0;
  playerDexInput.value = data.playerDex || 0;
  playerIntInput.value = data.playerInt || 0;
  if (userPreferencesInput) userPreferencesInput.value = Array.isArray(data.userPreferences) ? data.userPreferences.join("\n") : (data.userPreferences || "");
  fullGearText.value = data.fullGearText || "";
  currentItem.value = data.currentItem || "";
  newItem.value = data.newItem || "";
  renderStageDetails();
  refreshEquipmentFromPaste({ runReport: true, silent: true });
  setExportStatus("Session loaded.", "good");
  // The overlay reads the saved profile, so write back a corrected build focus.
  if (focusRefreshed) saveSession();
  return repairOldImports(data);
}

/** Re-imports builds saved by versions that dropped guide stages or PoB stats. */
async function repairOldImports(data) {
  const guide = data.buildKey === "mobalyticsBuild" ? data.importedProfile : null;
  if (guide && (guide.importedStages || []).length <= 1 && FETCHED_GUIDE_TEXT.test(data.mobalyticsGuideText || "")) {
    await handleMobalyticsImport();
  }
  const pob = data.pobbBuild;
  // Only when the gear box still holds exactly what that import put there.
  if (pob?.exportCode && pobbInput?.value && (pob.importVersion || 1) < POB_IMPORT_VERSION && data.fullGearText === pob.equippedGearText) {
    await handlePobbImport();
  }
}

function round1(value) {
  return Math.round((Number(value) || 0) * 10) / 10;
}


function debounce(fn, wait = 400) {
  let timer = null;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
}

function refreshEquipmentFromPaste({ runReport = false, silent = false } = {}) {
  const text = fullGearText.value.trim();
  if (!text) {
    equipmentFields.classList.add("hidden");
    equipmentFields.innerHTML = "";
    if (runReport && !silent) analyzeBuildHealth();
    return;
  }

  const chunks = splitMultipleItems(text);
  if (!chunks.length) {
    equipmentFields.classList.add("hidden");
    equipmentFields.innerHTML = "";
    return;
  }

  const entries = chunks.filter(isRealItemChunk).map((chunk, index) => {
    const item = parseItem(chunk);
    const detectedSlot = inferSlotFromItem(item);
    const slot = detectedSlot === "unknown" ? "other" : detectedSlot;
    return { index, slot, item, text: chunk };
  });

  renderEquipmentFields(entries);
  if (runReport) analyzeBuildHealth();
}

function renderEquipmentFields(entries) {
  const slotCounts = {};
  equipmentFields.classList.remove("hidden");
  equipmentFields.innerHTML = `
    <div class="equipment-fields-header">
      <div>
        <h3>Detected equipment fields</h3>
        <p class="mini-note">These fields are generated from the pasted gear set. Edit a field and the health report recalculates. Flasks/charms are kept as utility items and are not treated as armor slots.</p>
      </div>
      <span class="tag">${entries.length} item(s)</span>
    </div>
    <div class="equipment-card-grid">
      ${entries.map(entry => {
        slotCounts[entry.slot] = (slotCounts[entry.slot] || 0) + 1;
        const slotSuffix = slotCounts[entry.slot] > 1 ? ` ${slotCounts[entry.slot]}` : "";
        return `
          <article class="equipment-card" data-slot="${escapeHtml(entry.slot)}">
            <div class="equipment-card-title">
              <strong>${escapeHtml(label(entry.slot))}${escapeHtml(slotSuffix)}</strong>
              <span>${escapeHtml(entry.item.name)}</span>
            </div>
            <textarea class="equipment-item-text" data-slot="${escapeHtml(entry.slot)}" spellcheck="false">${escapeHtml(entry.text)}</textarea>
          </article>
        `;
      }).join("")}
    </div>
  `;

  equipmentFields.querySelectorAll(".equipment-item-text").forEach(textarea => {
    textarea.addEventListener("input", debounce(() => analyzeBuildHealth(), 450));
  });
}

function getEquipmentEntriesForHealthReport() {
  const fieldTextareas = Array.from(equipmentFields?.querySelectorAll(".equipment-item-text") || []);
  if (fieldTextareas.length) {
    return fieldTextareas
      .map(textarea => ({ text: textarea.value.trim(), slotHint: textarea.dataset.slot || "other" }))
      .filter(entry => entry.text && isRealItemChunk(entry.text))
      .map(entry => {
        const item = parseItem(entry.text);
        const detectedSlot = inferSlotFromItem(item);
        const slot = detectedSlot === "unknown" ? entry.slotHint : detectedSlot;
        return { slot, item };
      });
  }

  const text = fullGearText.value.trim();
  if (!text) return [];
  return splitMultipleItems(text).filter(isRealItemChunk).map(parseItem).map(item => {
    const detectedSlot = inferSlotFromItem(item);
    const slot = detectedSlot === "unknown" ? "other" : detectedSlot;
    return { slot, item };
  });
}

function splitMultipleItems(text) {
  const source = String(text || "").replace(/\r/g, "");
  const lines = source.split("\n");
  const chunks = [];
  let current = [];
  let currentHasRarity = false;
  let currentHasRealContent = false;

  const flush = () => {
    const chunk = current.join("\n").trim();
    if (isRealItemChunk(chunk)) chunks.push(chunk);
    current = [];
    currentHasRarity = false;
    currentHasRealContent = false;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    const isItemClass = /^Item Class:/i.test(line);
    const isRarity = /^Rarity:\s*(Normal|Magic|Rare|Unique|Currency|Gem)/i.test(line);

    if (isItemClass && current.length && currentHasRealContent) {
      flush();
    } else if (isRarity && current.length && currentHasRarity && currentHasRealContent) {
      // Normal/white items may start directly with Rarity. Start a new item only
      // when the current chunk already has a rarity/name. Do not split the normal
      // Item Class -> Rarity layout into two fake items.
      flush();
    }

    current.push(rawLine);
    if (isRarity) currentHasRarity = true;
    if (line && line !== "--------" && !/^Item Class:/i.test(line)) currentHasRealContent = true;
  }
  flush();
  return chunks;
}

function isRealItemChunk(chunk) {
  const text = String(chunk || "").trim();
  if (!text) return false;
  const parsed = parseItem(text);
  if (!parsed.rarity) return false;
  if (!parsed.name || /^Unnamed item$/i.test(parsed.name)) return false;
  const meaningful = parsed.lines.filter(line => !/^(Item Class|Rarity|Unique ID|Item Level|LevelReq|Quality):/i.test(line) && line !== "--------");
  return meaningful.length >= 2;
}

function analyzeBuildHealth() {
  const text = fullGearText.value.trim();
  const hasEquipmentFields = equipmentFields && equipmentFields.querySelectorAll(".equipment-item-text").length > 0;
  if (!text && !hasEquipmentFields) {
    healthResults.classList.remove("hidden");
    healthResults.innerHTML = `<article class="panel health-card"><div class="verdict warn">Paste gear first</div><p class="subtitle small">Paste multiple copied items into the build health box, then run the report.</p></article>`;
    return;
  }

  const profile = getProfile();
  const stageKey = stageSelect.value;
  const stage = profile.stages[stageKey];
  const playerLevel = getPlayerLevel();
  const playerAttrs = getPlayerAttributes();
  const items = getEquipmentEntriesForHealthReport();

  if (!items.length) {
    healthResults.classList.remove("hidden");
    healthResults.innerHTML = `<article class="panel health-card"><div class="verdict warn">No equipment detected</div><p class="subtitle small">Paste gear, click Refresh equipment, or load the sample set.</p></article>`;
    return;
  }

  const entriesBySlot = new Map();
  for (const entry of items) {
    if (!entriesBySlot.has(entry.slot)) entriesBySlot.set(entry.slot, []);
    entriesBySlot.get(entry.slot).push(entry);
  }

  const targetSlots = Array.from(new Set([...(profile.slots || []), ...(stage?.data?.inventory || []).map(i => i.slot), ...entriesBySlot.keys()]))
    .filter(slot => !["other", "flask", "charm"].includes(slot));
  const makeRow = (slot, entry, index) => {
    const levelProblem = Boolean(entry && entry.item.requiredLevel > playerLevel);
    const attrProblem = entry ? getAttributeRequirementProblem(entry.item, playerAttrs) : null;
    return {
      slot, entry, levelProblem, attrProblem,
      displaySlot: index ? `${label(slot)} ${index + 1}` : label(slot),
      guideTarget: findTargetItem(stage?.data, slot, index),
      reqProblem: levelProblem || attrProblem,
    };
  };
  const rows = targetSlots.flatMap(slot => (entriesBySlot.get(slot) || [undefined]).map((entry, index) => makeRow(slot, entry, index)));

  const missing = rows.filter(row => !row.entry && row.guideTarget).map(row => `${label(row.slot)}: no pasted item detected; guide target is ${row.guideTarget.name}.`);
  const levelProblems = rows
    .filter(row => row.levelProblem)
    .map(row => `${label(row.slot)}: ${row.entry.item.name} requires level ${row.entry.item.requiredLevel}, but player level is ${playerLevel}.`);
  const attributeProblems = rows
    .filter(row => row.attrProblem)
    .map(row => `${label(row.slot)}: ${row.entry.item.name} — ${formatAttributeRequirementProblem(row.attrProblem)}`);
  const equippedRows = rows.filter(row => row.entry && !row.reqProblem);
  const futureRows = rows.filter(row => row.entry && row.reqProblem);
  const gearTotals = aggregateGearTotals(equippedRows.map(row => row.entry));
  const guideProgress = typeof GuideProgress !== "undefined" ? GuideProgress.build({
    profile,
    stageKey,
    playerLevel,
    equipped: rows.filter(row => row.entry).map(row => ({ slot: row.slot, item: row.entry.item })),
    pobBuild: window.currentPobbBuild,
    slotLabel: label,
    focus: profile.focus,
  }) : null;

  window.lastHealthReport = { guideProgress, profile, stage, playerLevel, playerAttrs, rows, missing, levelProblems, attributeProblems, gearTotals, count: items.length, equippedCount: equippedRows.length, futureCount: futureRows.length };
  if (window.lastPlan) document.querySelector("#planStale")?.classList.remove("hidden");

  healthResults.classList.remove("hidden");
  healthResults.innerHTML = renderHealthReport(window.lastHealthReport);
}

function renderGuideProgress(guide) {
  if (!guide) return "";
  const marks = { met: ["✓", "good"], low: ["↑", "warn"], missing: ["✗", "bad"] };
  const mark = state => `<span style="color: var(--${marks[state][1]});">${marks[state][0]}</span>`;
  const status = { done: "Matches guide", open: "Needs work", empty: "Empty", later: "Later" };
  const skillStatus = { done: "Matches guide", open: "Change supports", missing: "Not found", later: "Later" };
  const gearRows = guide.gear.map(t => `<tr>
    <td>${escapeHtml(label(t.slot))}</td>
    <td>${escapeHtml(t.itemName || "—")}</td>
    <td>${escapeHtml(t.name || "Any base")}${t.optional ? ` <span class="muted">(optional)</span>` : ""}${t.level > 1 ? ` <span class="muted">(level ${t.level})</span>` : ""}</td>
    <td>${t.checks.map(c => `${mark(c.state)} ${escapeHtml(c.text)}${c.state === "low" ? ` <span class="muted">(yours: ${c.have})</span>` : ""}${c.hitOnly ? ` <span class="muted">(hit damage only: elemental damage does not poison)</span>` : ""}`).join("<br>") || "—"}</td>
    <td>${escapeHtml(t.status === "later" ? `At level ${t.level}` : t.status === "done" && t.olderBase ? "Better base available" : status[t.status])}</td>
  </tr>`).join("");
  const skillRows = guide.skills.map(s => `<tr>
    <td>${escapeHtml(s.name)}</td>
    <td>${s.supports.map(x => `${mark(x.state)} ${escapeHtml(x.name)}${x.state === "low" ? ` <span class="muted">(yours: ${escapeHtml(x.have)})</span>` : ""}`).join("<br>") || "—"}</td>
    <td>${escapeHtml(s.otherSupports.join(", ") || "—")}</td>
    <td>${escapeHtml(s.state !== "later" ? skillStatus[s.state] : s.lockedReason === "ascendancy" ? "After your ascendancy trial" : `Unlocks at level ${s.level}`)}</td>
  </tr>`).join("");
  const p = guide.passives;
  const next = guide.next;
  return `<article class="panel health-card" style="margin-top: 16px;">
    <h3>Guide checklist: ${escapeHtml(guide.stageLabel)}</h3>
    <p class="mini-note">Your character compared with what the guide lists for this stage. Any elemental resistance or attribute counts, and so does any added damage type outside the weapon slot.</p>
    <h4>Differences</h4>
    ${renderList(guide.steps.slice(0, 6), "warn", "You match everything the guide lists for this stage.")}
    ${gearRows ? `<h4>Gear</h4><table class="slot-table"><thead><tr><th>Slot</th><th>Yours</th><th>Guide item</th><th>Guide stats</th><th>Status</th></tr></thead><tbody>${gearRows}</tbody></table>` : ""}
    ${skillRows ? `<h4>Skills</h4><table class="slot-table"><thead><tr><th>Skill</th><th>Guide supports</th><th>Your other supports</th><th>Status</th></tr></thead><tbody>${skillRows}</tbody></table>
    ${guide.extraSkills.length ? `<p class="mini-note">You also use: ${escapeHtml(guide.extraSkills.join(", "))}. The guide does not list these for this stage.</p>` : ""}` : `<p class="mini-note">Import your PoB or poe.ninja code to compare skills and passives.</p>`}
    ${p ? `<h4>Passives</h4><p class="mini-note">You have ${p.have} of the ${p.total} passives the guide takes by the end of this stage.${p.missingMajor.length ? ` Notables still to take: ${escapeHtml(p.missingMajor.join(", "))}.` : ""}${p.lockedAscendancy?.length ? ` Ascendancy notables for after your first trial: ${escapeHtml(p.lockedAscendancy.join(", "))}.` : ""}${p.extraCount ? ` ${p.extraCount} of your passives are not in this or any later stage${p.extraMajor.length ? ` (including ${escapeHtml(p.extraMajor.join(", "))})` : ""}.` : ""}</p>` : ""}
    ${next ? `<h4>Coming up: ${escapeHtml(next.label)}</h4><ul>
      ${next.newSkills.length ? `<li>New skills: ${escapeHtml(next.newSkills.join(", "))}</li>` : ""}
      ${next.newPassives.length ? `<li>New notables: ${escapeHtml(next.newPassives.join(", "))}</li>` : ""}
      ${next.gear.map(t => `<li>${escapeHtml(label(t.slot))}${t.secondSet ? " (second weapon set)" : ""}: ${escapeHtml(t.name || "any base")}${t.level > 1 ? ` (level ${t.level})` : ""}${t.stats.length ? `: ${escapeHtml(t.stats.join(", "))}` : ""}</li>`).join("")}
    </ul>` : ""}
  </article>`;
}

function renderHealthReport({ guideProgress = null, profile, stage, playerLevel, playerAttrs, rows, missing, levelProblems, attributeProblems, gearTotals = {}, count, equippedCount = 0, futureCount = 0 }) {
  const stageLabel = stage?.label || stageSelect.value;
  const rowHtml = rows.map(row => `<tr${row.reqProblem ? " class=\"requirement-warning\"" : ""}><td>${escapeHtml(row.displaySlot)}</td><td>${escapeHtml(row.entry?.item.name || "—")}</td><td>${escapeHtml(summarizeRequirements(row.entry?.item))}</td><td>${escapeHtml(row.guideTarget?.name || "—")}</td></tr>`).join("");
  const problems = [...levelProblems, ...attributeProblems, ...missing];

  return `<details id="healthFacts" style="margin-top:16px"${window.lastPlan ? "" : " open"}><summary>The data behind this report</summary>
    <div class="muted-box"><strong>Your character</strong><br>${count} item(s) parsed: ${equippedCount} can be worn now, ${futureCount} can't yet. Build: ${escapeHtml(profile.name)}. Stage: ${escapeHtml(stageLabel)}. Player level: ${playerLevel}. Attributes: ${playerAttrs.str} Str / ${playerAttrs.dex} Dex / ${playerAttrs.int} Int.</div>
    ${problems.length ? `<article class="panel health-card" style="margin-top: 16px;"><h3>Requirements and empty slots</h3>${renderList(problems, "warn", "")}</article>` : ""}
    ${renderGuideProgress(guideProgress)}
    ${!guideProgress && profile.imported ? `<article class="panel health-card" style="margin-top: 16px;"><h3>No guide gear in this stage</h3><p class="mini-note">This build was imported without the guide's items, skills or passives. Use Import URL on the Mobalytics page, or import the .build files.</p></article>` : ""}
    ${window.currentPobbBuild ? `<article class="panel health-card" style="margin-top: 16px;"><h3>Imported character</h3>${renderPobbMiniCard(window.currentPobbBuild)}</article>` : ""}
    <article class="panel health-card" style="margin-top: 16px;">
      <h3>Gear affix totals</h3>
      <p class="mini-note">Added up from the modifiers of the items you can wear, not your final character stats.</p>
      ${renderGearTotals(gearTotals)}
    </article>
    <article class="panel health-card" style="margin-top: 16px;">
      <h3>Slot summary</h3>
      <table class="slot-table"><thead><tr><th>Slot</th><th>Your item</th><th>Requires</th><th>Guide target</th></tr></thead><tbody>${rowHtml}</tbody></table>
    </article>
  </details>`;
}

// ─── AI health report ──────────────────────────────────────────────────────────────────

/** The AI writes the report. The data it is based on is shown below it. */
async function runHealthReport() {
  analyzeBuildHealth();
  const box = document.querySelector("#aiPlan");
  const button = document.querySelector("#healthReportBtn");
  button.disabled = true;
  box.innerHTML = `<article class="panel health-card"><h3>Build health</h3><p class="mini-note">Checking every item, your skills and your guide…</p></article>`;
  const res = await window.poe2Coach.planUpgrades({ session: buildSessionData() }).catch(err => ({ ok: false, error: err.message }));
  button.disabled = false;
  window.lastPlan = res.ok ? res.advice : null;
  box.innerHTML = renderPlan(res);
  // Without a report the data is all there is, so open it.
  const facts = document.querySelector("#healthFacts");
  if (facts) facts.open = !res.ok;
}

const HEALTH_LABELS = { good: ["good-text", "Good"], fair: ["warn-text", "Fair"], weak: ["bad-text", "Weak"], unknown: ["", "Not known"] };
const GEAR_LABELS = { keep: ["good-text", "Keep equipped"], upgrade: ["warn-text", "Upgrade when you can"], replace: ["bad-text", "Replace"] };

function renderPlan(res) {
  if (!res.ok) return `<article class="panel health-card"><h3>No report</h3><p class="mini-note">${escapeHtml(res.error)}</p></article>`;
  const { summary, health, gear, steps, notYet, unknowns } = res.advice;
  const extra = (title, items) => (items.length ? `<h4>${title}</h4>${renderList(items, "", "")}` : "");
  const healthRows = health.map(entry => {
    const [tone, name] = HEALTH_LABELS[entry.state];
    return `<tr><td>${escapeHtml(label(entry.area))}</td><td><strong class="${tone}">${name}</strong></td><td>${escapeHtml(entry.finding)}</td></tr>`;
  }).join("");
  const gearRows = gear.map(entry => {
    const [tone, name] = GEAR_LABELS[entry.verdict] || ["", "Not judged"];
    return `<tr><td>${escapeHtml(label(entry.slot))}</td><td>${escapeHtml(entry.name)}</td><td><strong class="${tone}">${name}</strong></td><td>${escapeHtml(entry.reason)}${entry.lookFor ? `<p class="mini-note">Look for: ${escapeHtml(entry.lookFor)}</p>` : ""}</td></tr>`;
  }).join("");
  return `<article class="panel health-card">
    <h3>Build health</h3>
    <p id="planStale" class="mini-note warn-text hidden">Your gear or stage may have changed since this report was written. Run the report again to update it.</p>
    <p>${escapeHtml(summary)}</p>
    ${healthRows ? `<table class="slot-table"><tbody>${healthRows}</tbody></table>` : ""}
    <h3 style="margin-top:24px">What to do next</h3>
    <ol>${steps.map(step => `<li style="margin-bottom:10px"><strong>${escapeHtml(step.title)}</strong>${step.slot ? ` <span class="tag">${escapeHtml(label(step.slot))}</span>` : ""}<br>
      ${escapeHtml(step.why)} ${escapeHtml(step.how)}
      <p class="mini-note">${step.evidence ? `From your data: ${escapeHtml(step.evidence)}` : "General advice, not taken from your data."}</p></li>`).join("")}</ol>
    ${gearRows ? `<h3 style="margin-top:24px">Your equipped gear</h3><table class="slot-table"><thead><tr><th>Slot</th><th>Item</th><th>Verdict</th><th>Why</th></tr></thead><tbody>${gearRows}</tbody></table>` : ""}
    ${extra("Not yet", notYet)}${extra("Not known", unknowns)}
    <p class="mini-note">${escapeHtml(res.model)}${res.cached ? " · saved answer" : ` · ${escapeHtml(res.durationSec)}s`}</p>
  </article>`;
}

/** PoB's DPS with hits and damage over time apart, e.g. "Hit 88 · Poison 140 (Poisonburst Arrow)". */
function describeDps(stats = {}) {
  const parts = [];
  if (Number.isFinite(stats.hitDps)) parts.push(`Hit ${stats.hitDps}`);
  for (const [key, name] of [["poisonDps", "Poison"], ["bleedDps", "Bleed"], ["igniteDps", "Ignite"]]) {
    if (stats[key] > 0) parts.push(`${name} ${stats[key]}`);
  }
  const text = parts.length ? parts.join(" · ") : String(stats.dps ?? "—");
  return stats.mainSkill ? `${text} (${stats.mainSkill})` : text;
}

function renderPobbMiniCard(build) {
  const stats = build?.stats || {};
  const r = stats.resistances || {};
  const gear = (build?.gear || []).slice(0, 14).map(item => `${label(item.slot)}: ${item.name}`).join(" · ");
  const gems = (build?.gems || []).slice(0, 10).join(" · ");
  return `
    <p class="subtitle small"><strong>${escapeHtml(build?.name || "pobb.in imported build")}</strong></p>
    <div class="totals-grid">
      <div class="total-pill"><span>Life / ES / eHP</span><strong>${escapeHtml(stats.life ?? "—")} / ${escapeHtml(stats.es ?? "—")} / ${escapeHtml(stats.eHP ?? "—")}</strong></div>
      <div class="total-pill"><span>DPS / Hit chance</span><strong>${escapeHtml(describeDps(stats))} / ${escapeHtml(stats.hitChance ?? stats.pobHitChance ?? "—")}%</strong></div>
      <div class="total-pill"><span>Resists</span><strong>F ${escapeHtml(r.fire ?? "—")}% / C ${escapeHtml(r.cold ?? "—")}% / L ${escapeHtml(r.lightning ?? "—")}% / Ch ${escapeHtml(r.chaos ?? "—")}%</strong></div>
      <div class="total-pill"><span>Attributes</span><strong>Str ${escapeHtml(stats.str ?? "—")} / Dex ${escapeHtml(stats.dex ?? "—")} / Int ${escapeHtml(stats.int ?? "—")}</strong></div>
      <div class="total-pill"><span>Spirit</span><strong>${escapeHtml(stats.spirit ?? "—")}</strong></div>
    </div>
    ${(stats.pobNotes || []).map(note => `<p class="mini-note">${escapeHtml(note)}</p>`).join("")}
    <p class="mini-note"><strong>Gear:</strong> ${escapeHtml(gear || "not found")}</p>
    ${build?.equippedGearText ? `<p class="mini-note good-text"><strong>Equipped gear loaded:</strong> full PoB item text is now in the gear set box and will be used for overlay comparisons.</p>` : `<p class="mini-note warn-text"><strong>Equipped affixes not loaded:</strong> using gear names only until the PoB export can be decoded.</p>`}
    <p class="mini-note"><strong>Gems:</strong> ${escapeHtml(gems || "not found")}</p>
  `;
}

function summarizeRequirements(item) {
  if (!item) return "—";
  const parts = [];
  if (item.requiredLevel) parts.push(`Lvl ${item.requiredLevel}`);
  const attrs = item.requiredAttributes || {};
  if (attrs.str) parts.push(`${attrs.str} Str`);
  if (attrs.dex) parts.push(`${attrs.dex} Dex`);
  if (attrs.int) parts.push(`${attrs.int} Int`);
  return parts.length ? parts.join(" / ") : "—";
}

function clearItems() {
  currentItem.value = "";
  newItem.value = "";
  results.classList.add("hidden");
  results.innerHTML = "";
}

function label(key) {
  const labels = { body: "Body Armor", quiver: "Quiver", offhand: "Offhand", flask: "Flask", charm: "Charm" };
  return labels[key] || String(key).charAt(0).toUpperCase() + String(key).slice(1);
}

if (typeof window !== "undefined" && typeof document !== "undefined" && document.querySelector && document.querySelector("#buildSelect")) {
  init();
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    BUILD_PROFILES, inferBuildFocus, buildFocusText, describeDps, getAllowedSlotsForFocus,
    createPobProfile, convertGuideItemToPasteText,
  };
}
