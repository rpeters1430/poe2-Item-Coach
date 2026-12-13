/**
 * build-folder.js — finds PoE2's in-game BuildPlanner folder and reads its
 * .build files, grouped by the guide they came from. Main process / Node only.
 */
"use strict";

const fs = require("fs");
const path = require("path");

const POE2_APP_ID = "2694490";
const GAME_FOLDER = path.join("My Games", "Path of Exile 2", "BuildPlanner");
const MAX_FILE_BYTES = 2 * 1024 * 1024;

// Every Steam library can hold the game's Proton prefix.
function steamLibraries(home) {
  const roots = [
    path.join(home, ".local/share/Steam"),
    path.join(home, ".steam/steam"),
    path.join(home, ".var/app/com.valvesoftware.Steam/.local/share/Steam"),
  ];
  const libraries = [...roots];
  for (const root of roots) {
    try {
      const vdf = fs.readFileSync(path.join(root, "steamapps/libraryfolders.vdf"), "utf8");
      for (const m of vdf.matchAll(/"path"\s+"([^"]+)"/g)) libraries.push(m[1]);
    } catch { /* not installed here */ }
  }
  return libraries;
}

function findBuildFolders({ platform, home, documents }) {
  const candidates = platform === "linux"
    ? steamLibraries(home).map(lib =>
      path.join(lib, "steamapps/compatdata", POE2_APP_ID, "pfx/drive_c/users/steamuser/Documents", GAME_FOLDER))
    : [path.join(documents, GAME_FOLDER)];
  const found = new Set();
  for (const dir of candidates) {
    try { found.add(fs.realpathSync(dir)); } catch { /* missing */ }
  }
  return [...found];
}

// "Act 1 - [1.0] Bear Titan.build" → "[1.0] Bear Titan"
function guideName(fileName) {
  const base = fileName.replace(/\.build$/i, "");
  const at = base.indexOf(" - ");
  return at === -1 ? base : base.slice(at + 3);
}

function listBuilds(options) {
  const folders = findBuildFolders(options);
  const groups = new Map();
  for (const folder of folders) {
    let names = [];
    try { names = fs.readdirSync(folder).filter(n => /\.build$/i.test(n)).sort(); } catch { continue; }
    for (const name of names) {
      try {
        const file = path.join(folder, name);
        if (fs.statSync(file).size > MAX_FILE_BYTES) continue;
        const text = fs.readFileSync(file, "utf8");
        let link = "";
        try { link = String(JSON.parse(text)?.link || ""); } catch { /* reported on import */ }
        const key = `${folder}\n${link || guideName(name)}`;
        if (!groups.has(key)) groups.set(key, { name: "", folder, files: [] });
        const group = groups.get(key);
        group.files.push({ name, text });
        // The game truncates long file names, so keep the longest title.
        if (guideName(name).length > group.name.length) group.name = guideName(name);
      } catch { /* unreadable file */ }
    }
  }
  return { folders, builds: [...groups.values()] };
}

module.exports = { findBuildFolders, listBuilds };
