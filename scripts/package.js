const { execSync } = require("node:child_process");
const { mkdirSync } = require("node:fs");
const path = require("node:path");
const pkg = require("../package.json");

const major = pkg.version.split(".")[0];
const outputDir = path.join(__dirname, "..", "dist", `${major}.0.1`);
mkdirSync(outputDir, { recursive: true });
execSync(`npx vsce package --out "${outputDir}"`, { stdio: "inherit" });