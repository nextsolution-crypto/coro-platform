const test = require("node:test");
const assert = require("node:assert/strict");
const { attentionFor, attentionList, levelFor } = require("./network-attention.ts");

const base = {
  id: "b1",
  name: "Tour A",
  incidentSummary: { active: 0 },
  occupancySummary: { present: 10, freshness: "CURRENT" },
  documentSummary: { required: 4, evidence: 4 },
  actionSummary: { open: 2, overdue: 0 },
};

test("un incident en cours est critique", () => {
  assert.equal(levelFor({ ...base, incidentSummary: { active: 1 } }), "CRITICAL");
});

test("retard et documents manquants demandent de l’attention", () => {
  const items = attentionFor({ ...base, actionSummary: { overdue: 2 }, documentSummary: { required: 5, evidence: 3 } });
  assert.deepEqual(items.map((item) => item.message), [
    "2 actions correctives en retard",
    "2 document(s) exigé(s) sans preuve",
  ]);
  assert.equal(levelFor({ ...base, actionSummary: { overdue: 1 } }), "ATTENTION");
});

test("rien à signaler", () => {
  assert.equal(levelFor(base), "OK");
  assert.deepEqual(attentionFor(base), []);
});

test("les points critiques passent en premier", () => {
  const list = attentionList([
    { ...base, id: "a", name: "Alpha", actionSummary: { overdue: 1 } },
    { ...base, id: "z", name: "Zulu", incidentSummary: { active: 1 } },
  ]);
  assert.equal(list[0].buildingName, "Zulu");
  assert.equal(list[0].level, "CRITICAL");
});
