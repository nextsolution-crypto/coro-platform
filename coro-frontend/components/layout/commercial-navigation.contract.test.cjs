/* eslint-disable @typescript-eslint/no-require-imports */
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const source = fs.readFileSync(path.join(__dirname, "AppLayout.tsx"), "utf8");

assert.match(source, /label: ["']Commercial["']/);
assert.match(source, /label: ["']Administration commerciale["']/);
assert.match(
  source,
  /label: ["']Préparer une offre["'][\s\S]*?path: ["']\/admin\/commercial\/journey["']/,
);
assert.match(
  source,
  /label: ["']Configuration tarifaire["'][\s\S]*?path: ["']\/admin\/commercial\/configuration["']/,
);
// Le configurateur guidé s'ouvre depuis « Préparer une offre » (menu actif).
assert.match(
  source,
  /path: ["']\/admin\/commercial\/journey["'], matchPaths: \[["']\/admin\/commercial\/configurator["']\]/,
);
assert.doesNotMatch(source, /label: 'Commercial Configurator'/);
assert.doesNotMatch(source, /label: 'Commercial Configuration'/);

console.log("commercial navigation contract: PASS");
