import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const helper = await readFile(
  new URL("./map-safety.ts", import.meta.url),
  "utf8",
);
// La page « Carte » est fusionnée dans CORO Network : la carte du parc vit là.
const map = await readFile(new URL("../network/NetworkMap.tsx", import.meta.url), "utf8");
const legacy = await readFile(new URL("./page.tsx", import.meta.url), "utf8");

test("la carte du parc utilise des coordonnées bornées, sans traiter zéro comme manquant", () => {
  assert.match(helper, /Number\.isFinite\(value\.longitude\)/);
  assert.match(helper, /value\.longitude >= -180/);
  assert.match(map, /hasValidMapCoordinate/);
  assert.doesNotMatch(map, /b\.latitude\s*&&\s*b\.longitude/);
});

test("les infobulles utilisent textContent et n'interpolent jamais de données en HTML", () => {
  assert.match(helper, /title\.textContent/);
  assert.match(map, /createSafeTooltip\(/);
  assert.doesNotMatch(map, /bindTooltip\(`<span[^`]*\$\{building\.name\}/s);
});

test("les tuiles publiques gardent leur attribution", () => {
  assert.match(map, /https:\/\/tile\.openstreetmap\.org\/\{z\}\/\{x\}\/\{y\}\.png/);
  assert.match(map, /OpenStreetMap contributors/);
});

test("l'ancienne adresse /map mène à CORO Network", () => {
  assert.match(legacy, /redirect\("\/network"\)/);
});
