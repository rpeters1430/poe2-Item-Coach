#!/usr/bin/env node
// Launches Electron. On Linux the overlay must run through X11/XWayland:
// native Wayland clients cannot position their own windows or stay above a
// fullscreen game. The switch only works on the command line, not from main.js.
"use strict";

const { spawn } = require("node:child_process");
const path = require("node:path");

const args = [path.join(__dirname, "..")];
if (process.platform === "linux" && process.env.DISPLAY) args.push("--ozone-platform=x11");
args.push(...process.argv.slice(2));

const child = spawn(require("electron"), args, { stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => child.kill(signal));
child.on("close", code => process.exit(code ?? 1));
