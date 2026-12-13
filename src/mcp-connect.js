/**
 * mcp-connect.js — Builds the commands that connect an AI CLI to mcp-server.js.
 *
 * The app's own binary runs the server (ELECTRON_RUN_AS_NODE), so players do not
 * need Node.js installed.
 */
"use strict";

const path = require("node:path");

const NAME = "poe2-coach";
const ENV = "ELECTRON_RUN_AS_NODE=1";

function quote(value, platform) {
  if (/^[\w@%+=:,./\\-]+$/.test(value) && !(platform !== "win32" && value.includes("\\"))) return value;
  return platform === "win32" ? `"${value}"` : `'${value.replace(/'/g, "'\\''")}'`;
}

function connectCommands({ platform = process.platform, execPath, appImage = "", srcDir }) {
  // An AppImage is mounted at a new path on every run, so find the script from inside.
  const command = appImage || execPath;
  const args = appImage
    ? ["-e", "require(require('path').join(process.execPath, '../resources/app.asar/src/mcp-server.js')).start()"]
    : [path.join(srcDir, "mcp-server.js")];
  const launch = [command, ...args].map(part => quote(part, platform)).join(" ");
  return [
    { id: "claude", label: "Claude Code", text: `claude mcp add ${NAME} --scope user --env ${ENV} -- ${launch}` },
    { id: "agy", label: "Antigravity (agy)", text: `agy mcp add --env ${ENV} ${NAME} -- ${launch}` },
    { id: "codex", label: "Codex", text: `codex mcp add ${NAME} --env ${ENV} -- ${launch}` },
    { id: "json", label: "Other tools (JSON config)", text: JSON.stringify({ mcpServers: { [NAME]: { command, args, env: { ELECTRON_RUN_AS_NODE: "1" } } } }, null, 2) },
  ];
}

module.exports = { connectCommands };
