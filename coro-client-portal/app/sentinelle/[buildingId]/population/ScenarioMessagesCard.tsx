"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { apiGet, apiPost, apiPut } from "../../../store/auth";
import { messagesMissing, suggestedMessages } from "./rapidSend.mjs";
import SmsPreview from "./SmsPreview";

// Messages prévalidés du scénario (envoi rapide, déc. 2026).
// Rédigés et approuvés pendant la mise en service : pendant l'urgence, il
// ne reste qu'à confirmer. Toute modification retire l'approbation.

type Scenario = {
  id: string;
  nameFR: string;
  publicInstructionFR: string | null;
  alertTitleFR: string | null;
  alertMessageFR: string | null;
  alertTitleEN: string | null;
  alertMessageEN: string | null;
  allClearTitleFR: string | null;
  allClearMessageFR: string | null;
  allClearTitleEN: string | null;
  allClearMessageEN: string | null;
  messagesApprovedAt: string | null;
};

const FIELDS = [
  "alertTitleFR",
  "alertMessageFR",
  "alertTitleEN",
  "alertMessageEN",
  "allClearTitleFR",
  "allClearMessageFR",
  "allClearTitleEN",
  "allClearMessageEN",
] as const;
type Field = (typeof FIELDS)[number];
type Form = Record<Field, string>;

const emptyForm = (s?: Scenario | null): Form =>
  Object.fromEntries(
    FIELDS.map((f) => [f, (s?.[f] as string | null) ?? ""]),
  ) as Form;

const box: React.CSSProperties = {
  marginBottom: 18,
  padding: "20px 22px",
  border: "1px solid #DEE2E6",
  borderRadius: 6,
  background: "#FFFFFF",
};
const label: React.CSSProperties = {
  display: "block",
  margin: "10px 0 4px",
  fontSize: 12,
  fontWeight: 700,
  color: "#2C3E50",
};
const input: React.CSSProperties = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #CED4DA",
  borderRadius: 4,
  fontSize: 14,
  color: "#2C3E50",
  fontFamily: "inherit",
};
const button = (primary: boolean, disabled = false): React.CSSProperties => ({
  padding: "9px 14px",
  borderRadius: 4,
  border: primary ? "1px solid #C0392B" : "1px solid #CED4DA",
  background: disabled ? "#E9ECEF" : primary ? "#C0392B" : "#FFFFFF",
  color: disabled ? "#ADB5BD" : primary ? "#FFFFFF" : "#2C3E50",
  fontSize: 13,
  fontWeight: 700,
  cursor: disabled ? "not-allowed" : "pointer",
});

export default function ScenarioMessagesCard({
  buildingId,
  scenarioId,
  canPrepare,
  canApprove,
  onChanged,
}: {
  buildingId: string;
  scenarioId?: string | null;
  canPrepare: boolean;
  canApprove: boolean;
  onChanged: () => void;
}) {
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [site, setSite] = useState<{
    name?: string;
    address?: string | null;
    city?: string | null;
  }>({});
  // Repliée d'office une fois les messages approuvés : une ligne suffit.
  const [expanded, setExpanded] = useState<boolean | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(
    scenarioId ?? null,
  );
  const [form, setForm] = useState<Form>(emptyForm());
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showEnglish, setShowEnglish] = useState(false);

  type Site = {
    building: { name: string; address?: string | null; city?: string | null };
    profile: { emergencyScenarios: Scenario[] } | null;
  };

  const fetchSite = async () =>
    (await apiGet(
      `/client-portal/buildings/${buildingId}/population/rue`,
    )) as Site;

  const apply = (site: Site, keepId?: string | null) => {
    const list = site.profile?.emergencyScenarios ?? [];
    setScenarios(list);
    setSite(site.building ?? {});
    const id = keepId ?? selectedId ?? scenarioId ?? list[0]?.id ?? null;
    setSelectedId(id);
    setForm(emptyForm(list.find((s) => s.id === id)));
    setDirty(false);
  };

  const load = async (keepId?: string | null) =>
    apply(await fetchSite(), keepId);

  useEffect(() => {
    fetchSite()
      .then((site) => apply(site, scenarioId))
      .catch((e) =>
        setError(e instanceof Error ? e.message : "Chargement impossible"),
      );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buildingId, scenarioId]);

  const scenario = useMemo(
    () => scenarios.find((s) => s.id === selectedId) ?? null,
    [scenarios, selectedId],
  );
  const missing = scenario ? messagesMissing({ ...scenario, ...form }) : [];
  const approved = Boolean(scenario?.messagesApprovedAt) && !dirty;
  const open = expanded ?? !approved;

  const set = (field: Field, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setDirty(true);
    setNotice(null);
  };

  const fillSuggestion = () => {
    const suggestion = suggestedMessages(site) as Form;
    setForm((f) => {
      const next = { ...f };
      for (const k of FIELDS) if (!next[k].trim()) next[k] = suggestion[k];
      return next;
    });
    setShowEnglish(true);
    setDirty(true);
    setNotice(
      "Textes proposés dans les cases vides : relisez-les et adaptez-les, puis enregistrez.",
    );
  };

  const save = async () => {
    if (!scenario) return;
    setBusy(true);
    setError(null);
    try {
      await apiPut(
        `/client-portal/buildings/${buildingId}/population/rue/scenarios/${scenario.id}/messages`,
        form,
      );
      await load(scenario.id);
      setNotice("Messages enregistrés. Il reste à les faire approuver.");
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Enregistrement impossible");
    } finally {
      setBusy(false);
    }
  };

  const approve = async () => {
    if (!scenario) return;
    setBusy(true);
    setError(null);
    try {
      await apiPost(
        `/client-portal/buildings/${buildingId}/population/rue/scenarios/${scenario.id}/messages/approve`,
        {},
      );
      await load(scenario.id);
      setNotice(
        "Messages approuvés : l’envoi rapide est disponible pour ce scénario.",
      );
      setExpanded(false);
      onChanged();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Approbation impossible");
    } finally {
      setBusy(false);
    }
  };

  const area = (field: Field, rows = 3) => (
    <textarea
      style={{ ...input, resize: "vertical" }}
      rows={rows}
      value={form[field]}
      disabled={!canPrepare || busy}
      onChange={(e) => set(field, e.target.value)}
    />
  );
  const line = (field: Field) => (
    <input
      style={input}
      value={form[field]}
      disabled={!canPrepare || busy}
      onChange={(e) => set(field, e.target.value)}
    />
  );

  return (
    <section id="population-messages" style={{ ...box, scrollMarginTop: 130 }}>
      <p
        style={{
          margin: 0,
          fontSize: 11,
          fontWeight: 800,
          letterSpacing: "0.06em",
          color: "#C0392B",
          textTransform: "uppercase",
        }}
      >
        Préparer à l’avance
      </p>
      <h2 style={{ margin: "4px 0 6px", fontSize: 20, color: "#2C3E50" }}>
        Messages prêts à envoyer
      </h2>
      <p style={{ margin: 0, fontSize: 14, color: "#6C757D", lineHeight: 1.5 }}>
        On rédige et on approuve maintenant, au calme, ce que recevront les
        citoyens. Pendant une urgence, il ne restera qu’à confirmer : l’alerte
        part en moins d’une minute.
      </p>

      {scenarios.length > 1 && (
        <>
          <label style={label}>Scénario</label>
          <select
            style={input}
            value={selectedId ?? ""}
            onChange={(e) => {
              const s = scenarios.find((x) => x.id === e.target.value);
              setSelectedId(e.target.value);
              setForm(emptyForm(s));
              setDirty(false);
              setNotice(null);
              setExpanded(null);
            }}
          >
            {scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.nameFR}
                {s.messagesApprovedAt ? " — messages approuvés" : ""}
              </option>
            ))}
          </select>
        </>
      )}

      {!scenario ? (
        <p style={{ marginTop: 12, fontSize: 14, color: "#6C757D" }}>
          Créez d’abord un scénario dans les données du site.
        </p>
      ) : (
        <>
          <div
            style={{
              margin: "14px 0 4px",
              padding: "10px 12px",
              borderRadius: 4,
              background: approved ? "#E8F6EF" : "#FEF5E7",
              color: approved ? "#1E7E4F" : "#8A5A00",
              fontSize: 13,
              fontWeight: 700,
            }}
          >
            {approved
              ? `Approuvés le ${new Date(scenario.messagesApprovedAt!).toLocaleString("fr-CA")} — l’envoi rapide est disponible.`
              : missing.length
                ? `À rédiger : ${missing.join(", ")}.`
                : dirty
                  ? "Modifications non enregistrées."
                  : "Rédigés, en attente d’approbation."}
          </div>

          {!open ? (
            <div style={{ marginTop: 10 }}>
              <p style={{ margin: 0, fontSize: 14, color: "#2C3E50" }}>
                <strong>Alerte :</strong> {scenario.alertTitleFR} ·{" "}
                <strong>Fin d’alerte :</strong> {scenario.allClearTitleFR}
              </p>
              <button
                type="button"
                style={{ ...button(false), marginTop: 10 }}
                onClick={() => setExpanded(true)}
              >
                Revoir ou modifier les messages
              </button>
            </div>
          ) : (
            <>
              <h3
                style={{ margin: "16px 0 0", fontSize: 15, color: "#2C3E50" }}
              >
                1. Message d’alerte
              </h3>
              <label style={label}>
                Titre (court, il s’affiche en premier)
              </label>
              {line("alertTitleFR")}
              <label style={label}>
                Texte : ce qui se passe, en mots simples
              </label>
              {area("alertMessageFR")}
              <label style={label}>Consigne (envoyée avec le message)</label>
              <div style={{ ...input, background: "#F8F9FA", minHeight: 38 }}>
                {scenario.publicInstructionFR || (
                  <em style={{ color: "#ADB5BD" }}>
                    Aucune consigne : à ajouter dans les données du site
                  </em>
                )}
              </div>
              <p style={{ margin: "4px 0 0", fontSize: 12, color: "#6C757D" }}>
                La consigne vient du scénario.{" "}
                <Link
                  href={`/sentinelle/${buildingId}/population/rue`}
                  style={{ color: "#C0392B" }}
                >
                  La modifier dans les données du site
                </Link>{" "}
                (il faudra réapprouver les messages).
              </p>
              <SmsPreview
                title={form.alertTitleFR}
                instruction={scenario.publicInstructionFR}
                message={form.alertMessageFR}
              />

              <h3
                style={{ margin: "18px 0 0", fontSize: 15, color: "#2C3E50" }}
              >
                2. Message de fin d’alerte
              </h3>
              <label style={label}>Titre</label>
              {line("allClearTitleFR")}
              <label style={label}>Texte</label>
              {area("allClearMessageFR")}
              <SmsPreview
                title={form.allClearTitleFR}
                message={form.allClearMessageFR}
              />

              <button
                type="button"
                onClick={() => setShowEnglish((v) => !v)}
                style={{ ...button(false), marginTop: 14 }}
              >
                {showEnglish
                  ? "Masquer la version anglaise"
                  : "Version anglaise (facultative)"}
              </button>
              {showEnglish && (
                <div style={{ marginTop: 6 }}>
                  <label style={label}>Alert title (EN)</label>
                  {line("alertTitleEN")}
                  <label style={label}>Alert message (EN)</label>
                  {area("alertMessageEN")}
                  <label style={label}>All clear title (EN)</label>
                  {line("allClearTitleEN")}
                  <label style={label}>All clear message (EN)</label>
                  {area("allClearMessageEN")}
                </div>
              )}

              {error && (
                <p
                  style={{
                    margin: "12px 0 0",
                    color: "#C0392B",
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {error}
                </p>
              )}
              {notice && (
                <p
                  style={{
                    margin: "12px 0 0",
                    color: "#1E7E4F",
                    fontSize: 13,
                    fontWeight: 700,
                  }}
                >
                  {notice}
                </p>
              )}

              <div
                style={{
                  display: "flex",
                  gap: 8,
                  flexWrap: "wrap",
                  marginTop: 16,
                }}
              >
                {canPrepare && (
                  <button
                    type="button"
                    style={button(false, busy)}
                    disabled={busy}
                    onClick={fillSuggestion}
                  >
                    Proposer un texte simple
                  </button>
                )}
                {canPrepare && (
                  <button
                    type="button"
                    style={button(!approved && dirty, busy || !dirty)}
                    disabled={busy || !dirty}
                    onClick={save}
                  >
                    Enregistrer
                  </button>
                )}
                {canApprove && (
                  <button
                    type="button"
                    style={button(
                      true,
                      busy || dirty || approved || missing.length > 0,
                    )}
                    disabled={busy || dirty || approved || missing.length > 0}
                    onClick={approve}
                    title={
                      dirty
                        ? "Enregistrez d’abord"
                        : missing.length
                          ? "Messages incomplets"
                          : undefined
                    }
                  >
                    Approuver les messages
                  </button>
                )}
              </div>
              {!canApprove && (
                <p
                  style={{ margin: "8px 0 0", fontSize: 12, color: "#6C757D" }}
                >
                  L’approbation demande la permission « Approuver » de
                  Population.
                </p>
              )}
              {approved && (
                <button
                  type="button"
                  style={{ ...button(false), marginTop: 10 }}
                  onClick={() => setExpanded(false)}
                >
                  Replier
                </button>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
