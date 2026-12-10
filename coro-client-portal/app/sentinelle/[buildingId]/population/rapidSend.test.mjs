import assert from "node:assert/strict";
import test from "node:test";
import { formatDuration, messagesMissing, messagesReady, outgoingPreview, placePhrase, suggestedMessages } from "./rapidSend.mjs";

const full = {
  alertTitleFR: "Fuite",
  alertMessageFR: "Votre secteur est touché.",
  publicInstructionFR: "Restez à l’intérieur.",
  allClearTitleFR: "Fin",
  allClearMessageFR: "C’est terminé.",
};

test("messages : prêts seulement si complets et approuvés", () => {
  assert.equal(messagesMissing({}).length, 3);
  assert.equal(messagesReady(full), false);
  assert.equal(messagesReady({ ...full, messagesApprovedAt: "2026-12-09" }), true);
});

test("aperçu en mode test : mention TEST et consigne d’exercice", () => {
  const o = outgoingPreview(full, "ALERT", true);
  assert.equal(o.title, "TEST – Fuite");
  assert.match(o.message, /^CECI EST UN TEST/);
  assert.match(o.instruction, /exercice/);
});

test("aperçu en envoi réel : texte exact, consigne du scénario", () => {
  const o = outgoingPreview(full, "ALERT", false);
  assert.deepEqual(o, { title: "Fuite", message: "Votre secteur est touché.", instruction: "Restez à l’intérieur." });
  assert.equal(outgoingPreview(full, "ALL_CLEAR", false).instruction, null);
});

test("textes proposés : nomment le lieu en mots simples, complets", () => {
  const s = suggestedMessages({ name: "Entrepôt", address: "1500, boul. de Montarville", city: "Boucherville" });
  assert.match(s.alertMessageFR, /s’est produit au 1500, boul\. de Montarville, à Boucherville\./);
  assert.equal(messagesMissing({ ...s, publicInstructionFR: "x" }).length, 0);
});

test("lieu : adresse, sinon nom du site entre guillemets", () => {
  assert.equal(placePhrase({ address: "Rue Principale", city: "Lévis" }), "à l’adresse Rue Principale, à Lévis");
  assert.equal(placePhrase({ name: "Usine Nord" }), "sur le site « Usine Nord »");
  assert.equal(placePhrase({}), "sur notre site");
});

test("durée lisible", () => {
  assert.equal(formatDuration(38_400), "38 s");
  assert.equal(formatDuration(72_000), "1 min 12 s");
});

test("SMS envoyé : titre + consigne, 1 segment, caractères compatibles", async () => {
  const { smsPreview } = await import("./rapidSend.mjs");
  const sms = smsPreview({ title: "ALERTE – Fuite", instruction: "Restez à l’intérieur." });
  assert.equal(sms.text, "ALERTE - Fuite. Restez à l'intérieur.");
  assert.equal(sms.segments, 1);
  const long = smsPreview({ title: "x".repeat(100), instruction: "y".repeat(100) });
  assert.equal(long.segments, 2);
});
