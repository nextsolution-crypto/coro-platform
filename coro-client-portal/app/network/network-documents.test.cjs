require("../../design-system/test-loader.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const { documentStateFor } = require("./network-documents.ts");

const now = Date.parse("2026-12-05T12:00:00Z");
const recent = "2026-10-01T00:00:00Z";
const old = "2025-06-01T00:00:00Z";

test("aucun plan (ou seulement archivés) : aucun document", () => {
  assert.equal(documentStateFor([], now), "NONE");
  assert.equal(documentStateFor([{ id: "p", status: "ARCHIVED" }], now), "NONE");
});

test("un plan validé de plus d'un an demande une vérification", () => {
  assert.equal(documentStateFor([{ id: "p", status: "VALIDATED", updatedAt: old }], now), "CHECK");
});

test("un plan en rédaction ou en révision : en cours", () => {
  assert.equal(documentStateFor([{ id: "a", status: "VALIDATED", updatedAt: recent }, { id: "b", status: "REVIEW" }], now), "IN_PROGRESS");
});

test("tous les plans validés ou exportés et récents : à jour", () => {
  assert.equal(documentStateFor([{ id: "a", status: "VALIDATED", updatedAt: recent }, { id: "b", status: "EXPORTED", updatedAt: recent }], now), "UP_TO_DATE");
});
