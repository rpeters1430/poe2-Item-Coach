// Run with: node scripts/test-build-folder.js
"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { listBuilds } = require("../src/build-folder.js");

const home = fs.mkdtempSync(path.join(os.tmpdir(), "poe2-coach-"));
try {
  const library = path.join(home, "games");
  const steam = path.join(home, ".local/share/Steam/steamapps");
  fs.mkdirSync(steam, { recursive: true });
  fs.writeFileSync(path.join(steam, "libraryfolders.vdf"), `"0" { "path" "${library}" }`);
  const suffix = "My Games/Path of Exile 2/BuildPlanner";
  const proton = path.join(library, "steamapps/compatdata/2694490/pfx/drive_c/users/steamuser/Documents", suffix);
  fs.mkdirSync(proton, { recursive: true });
  const write = (dir, name, data) => fs.writeFileSync(path.join(dir, name), JSON.stringify(data));
  write(proton, "Act 1 - [1.0] Bear Titan.build", { link: "https://example.test/a" });
  write(proton, "Early Endgame - [1.0] Bear T.build", { link: "https://example.test/a" });
  write(proton, "Leveling - Dagger Master.build", {});
  fs.writeFileSync(path.join(proton, "notes.txt"), "ignored");

  const linux = listBuilds({ platform: "linux", home, documents: "" });
  assert.deepEqual(linux.folders, [fs.realpathSync(proton)]);
  assert.deepEqual(linux.builds.map(b => [b.name, b.files.length]), [["[1.0] Bear Titan", 2], ["Dagger Master", 1]]);
  console.log("  PASS: finds Proton BuildPlanner in an extra Steam library and groups by guide");

  const documents = path.join(home, "Documents");
  fs.mkdirSync(path.join(documents, suffix), { recursive: true });
  write(path.join(documents, suffix), "Act 2 - Windows Build.build", {});
  assert.equal(listBuilds({ platform: "win32", home, documents }).builds[0].name, "Windows Build");
  assert.deepEqual(listBuilds({ platform: "win32", home, documents: home }), { folders: [], builds: [] });
  console.log("  PASS: uses Documents off Linux and handles a missing folder");
} finally {
  fs.rmSync(home, { recursive: true, force: true });
}
