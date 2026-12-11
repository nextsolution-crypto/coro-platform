"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { apiGet, apiPost } from "../../../store/auth";
import {
  formatDuration,
  messagesMissing,
  messagesReady,
  outgoingPreview,
} from "./rapidSend.mjs";
import PopulationOperationalMap, {
  type MapAsset,
  type MapHalo,
} from "./PopulationOperationalMap";
import { useLiveWeather, WeatherStudyNotice } from "./EmergencyWeather";
import SmsPreview from "./SmsPreview";
import DeliveryProgress from "./DeliveryProgress";

type MapProps = React.ComponentProps<typeof PopulationOperationalMap>;

// Envoi rapide Sentinelle Population (déc. 2026).
// Un seul écran : choisir le scénario, voir qui sera averti et le message
// exact, confirmer. Le serveur enchaîne brouillon → approbation → liste
// figée → envoi, avec la même preuve que le parcours détaillé.

type Scenario = {
  id: string;
  nameFR: string;
  publicInstructionFR: string | null;
  alertTitleFR: string | null;
  alertMessageFR: string | null;
  allClearTitleFR: string | null;
  allClearMessageFR: string | null;
  messagesApprovedAt: string | null;
};

type Preview = {
  building: MapProps["building"];
  population: {
    uniqueTargetCount: number;
    uniqueSmsTargetCount: number;
    uniqueEmailTargetCount: number;
  };
  zones: MapProps["zones"];
  directionalPlanning: MapProps["directionalPlanning"];
  halos?: MapHalo[];
  sensitiveAssets?: MapAsset[];
};

type ActiveEvent = {
  id: string;
  emergencyScenarioId: string;
  emergencyScenario?: { nameFR: string } | null;
  alerts: Array<{ id?: string; type: string; status: string; cycleSequence?: number | null }>;
} | null;

type Result = {
  alertId: string;
  kind: "ALERT" | "ALL_CLEAR";
  deliveryMode: "SANDBOX" | "LIVE";
  steps: { key: string; label: string; at: string }[];
  durationMs: number;
  totalMs: number;
};

const card: React.CSSProperties = {
  marginBottom: 18,
  padding: "20px 22px",
  border: "2px solid #C0392B",
  borderRadius: 6,
  background: "#FFFFFF",
};
const big = (
  disabled: boolean,
  tone: "red" | "green" = "red",
): React.CSSProperties => ({
  width: "100%",
  padding: "16px 18px",
  borderRadius: 4,
  border: "none",
  background: disabled ? "#E9ECEF" : tone === "red" ? "#C0392B" : "#1E7E4F",
  color: disabled ? "#ADB5BD" : "#FFFFFF",
  fontSize: 17,
  fontWeight: 900,
  letterSpacing: "0.02em",
  cursor: disabled ? "not-allowed" : "pointer",
});

// Horloge hors du rendu (règle de pureté du compilateur React).
const nowMs = () => Date.now();

const newIntent = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : undefined;

export default function RapidAlertPanel({
  buildingId,
  deliveryMode,
  activeEvent,
  canSend,
  onSent,
  onPrepareMessages,
  refreshKey = 0,
}: {
  buildingId: string;
  deliveryMode: "SANDBOX" | "LIVE";
  activeEvent: ActiveEvent;
  canSend: boolean;
  onSent: () => void;
  onPrepareMessages: () => void;
  refreshKey?: number;
}) {
  const sandbox = deliveryMode !== "LIVE";
  const [scenarios, setScenarios] = useState<Scenario[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [confirming, setConfirming] = useState<"ALERT" | "ALL_CLEAR" | null>(
    null,
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<Result | null>(null);
  const startedAt = useRef<number | null>(null);

  useEffect(() => {
    apiGet(`/client-portal/buildings/${buildingId}/population/rue`)
      .then((site: { profile?: { emergencyScenarios?: Scenario[] } | null }) =>
        setScenarios(site?.profile?.emergencyScenarios ?? []),
      )
      .catch(() => setScenarios([]));
  }, [buildingId, activeEvent?.id, refreshKey]);

  const ready = useMemo(
    () => scenarios.filter((s) => messagesReady(s)),
    [scenarios],
  );
  const notReady = useMemo(
    () => scenarios.filter((s) => !messagesReady(s)),
    [scenarios],
  );
  const selected = scenarios.find((s) => s.id === selectedId) ?? null;
  // Météo en direct : halos orientés sous le vent et comparaison avec l'étude.
  const liveWeather = useLiveWeather(buildingId, selectedId, Boolean(selectedId));

  const allClearSent = Boolean(
    activeEvent?.alerts.some(
      (a) => a.type === "ALL_CLEAR" && ["ACTIVE", "ENDED"].includes(a.status),
    ),
  );
  const eventScenario = activeEvent
    ? (scenarios.find((s) => s.id === activeEvent.emergencyScenarioId) ?? null)
    : null;

  const choose = async (id: string) => {
    if (startedAt.current === null) startedAt.current = nowMs();
    setSelectedId(id);
    setPreview(null);
    setError(null);
    setResult(null);
    try {
      setPreview(
        (await apiGet(
          `/client-portal/buildings/${buildingId}/population/scenarios/${id}/preview`,
        )) as Preview,
      );
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : "Calcul des personnes touchées impossible",
      );
    }
  };

  // Le chrono démarre au premier geste : le choix du scénario (alerte) ou
  // le bouton « Envoyer la fin d'alerte » (fin d'alerte).
  const askConfirmation = (kind: "ALERT" | "ALL_CLEAR") => {
    if (startedAt.current === null) startedAt.current = nowMs();
    setResult(null);
    setConfirming(kind);
  };

  const send = async (kind: "ALERT" | "ALL_CLEAR") => {
    const scenarioId =
      kind === "ALERT" ? selected?.id : activeEvent?.emergencyScenarioId;
    if (!scenarioId) return;
    if (startedAt.current === null) startedAt.current = nowMs();
    setBusy(true);
    setError(null);
    try {
      const response = (await apiPost(
        `/client-portal/buildings/${buildingId}/population/rapid-send`,
        {
          scenarioId,
          kind,
          clientIntentId: newIntent(),
        },
      )) as Omit<Result, "totalMs">;
      setResult({
        ...response,
        totalMs: nowMs() - (startedAt.current ?? nowMs()),
      });
      startedAt.current = null;
      setConfirming(null);
      setSelectedId(null);
      setPreview(null);
      onSent();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Envoi impossible");
      setConfirming(null);
      onSent();
    } finally {
      setBusy(false);
    }
  };

  const outgoing = (s: Scenario, kind: "ALERT" | "ALL_CLEAR") => {
    const o = outgoingPreview(s, kind, sandbox);
    return (
      <div
        style={{
          marginTop: 10,
          padding: "12px 14px",
          borderRadius: 4,
          background: "#F8F9FA",
          border: "1px solid #DEE2E6",
        }}
      >
        <p
          style={{
            margin: 0,
            fontSize: 11,
            fontWeight: 800,
            color: "#6C757D",
            textTransform: "uppercase",
          }}
        >
          Ce que recevront les citoyens (courriel)
        </p>
        <p
          style={{
            margin: "6px 0 0",
            fontSize: 15,
            fontWeight: 800,
            color: "#2C3E50",
          }}
        >
          {o.title}
        </p>
        <p
          style={{
            margin: "4px 0 0",
            fontSize: 14,
            color: "#2C3E50",
            lineHeight: 1.5,
          }}
        >
          {o.message}
        </p>
        {o.instruction && (
          <p
            style={{
              margin: "6px 0 0",
              fontSize: 14,
              fontWeight: 800,
              color: "#C0392B",
            }}
          >
            {o.instruction}
          </p>
        )}
        <SmsPreview title={o.title} instruction={o.instruction} message={o.message} />
        <p style={{ margin: "6px 0 0", fontSize: 12, color: "#6C757D" }}>
          Par courriel : le titre, le texte et la consigne au complet. Les
          SMS partent d’abord aux personnes les plus proches du site.
        </p>
      </div>
    );
  };

  const confirmBox = (kind: "ALERT" | "ALL_CLEAR", people: number | null) => (
    <div
      style={{
        marginTop: 12,
        padding: "14px 16px",
        borderRadius: 4,
        background: "#FDEDEC",
        border: "1px solid #E6B0AA",
      }}
    >
      <p style={{ margin: 0, fontSize: 15, fontWeight: 800, color: "#922B21" }}>
        {kind === "ALERT"
          ? "Envoyer l’alerte maintenant ?"
          : "Envoyer la fin d’alerte maintenant ?"}
      </p>
      <p style={{ margin: "6px 0 0", fontSize: 14, color: "#2C3E50" }}>
        {people !== null
          ? `${people} personne${people > 1 ? "s" : ""} inscrite${people > 1 ? "s" : ""} dans la zone ${sandbox ? "seraient averties (mode test : rien n’est envoyé)" : "vont recevoir ce message"}.`
          : sandbox
            ? "Mode test : rien n’est envoyé aux citoyens."
            : "Les personnes averties par l’alerte recevront ce message."}
      </p>
      <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
        <button
          type="button"
          onClick={() => {
            setConfirming(null);
            if (kind === "ALL_CLEAR") startedAt.current = null;
          }}
          disabled={busy}
          style={{
            flex: 1,
            padding: "12px",
            borderRadius: 4,
            border: "1px solid #CED4DA",
            background: "#FFFFFF",
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          Annuler
        </button>
        <button
          type="button"
          onClick={() => send(kind)}
          disabled={busy}
          style={{ ...big(busy, kind === "ALERT" ? "red" : "green"), flex: 2 }}
        >
          {busy ? "ENVOI…" : sandbox ? "OUI, SIMULER L’ENVOI" : "OUI, ENVOYER"}
        </button>
      </div>
    </div>
  );

  const resultBox = result && (
    <div
      style={{
        marginTop: 12,
        padding: "14px 16px",
        borderRadius: 4,
        background: "#E8F6EF",
        border: "1px solid #A9DFBF",
      }}
    >
      <p style={{ margin: 0, fontSize: 16, fontWeight: 900, color: "#1E7E4F" }}>
        {result.kind === "ALERT" ? "Alerte" : "Fin d’alerte"}{" "}
        {result.deliveryMode === "LIVE" ? "envoyée" : "simulée (mode test)"} en{" "}
        {formatDuration(result.totalMs)}
      </p>
      <p style={{ margin: "4px 0 8px", fontSize: 13, color: "#2C3E50" }}>
        Dont {formatDuration(result.durationMs)} de traitement par CORO. Chaque
        étape est inscrite dans la preuve :
      </p>
      <ol
        style={{
          margin: 0,
          paddingLeft: 20,
          fontSize: 13,
          color: "#2C3E50",
          lineHeight: 1.6,
        }}
      >
        {result.steps.map((s) => (
          <li key={s.key}>
            {s.label} — {new Date(s.at).toLocaleTimeString("fr-CA")}
          </li>
        ))}
      </ol>
    </div>
  );

  // Suivi en direct : la dernière alerte envoyée (celle qui vient de partir,
  // ou celle de l'événement en cours après un rechargement de la page).
  const trackedAlertId =
    result?.alertId ??
    [...(activeEvent?.alerts ?? [])]
      .filter((a) => a.id && ["SENDING", "ACTIVE", "ENDED", "FAILED"].includes(a.status))
      .sort((a, b) => (b.cycleSequence ?? 0) - (a.cycleSequence ?? 0))[0]?.id ??
    null;
  const trackedKind =
    result?.kind ??
    activeEvent?.alerts.find((a) => a.id === trackedAlertId)?.type ??
    null;

  return (
    <section id="population-rapid-send" style={card}>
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
        Envoi rapide{" "}
        {sandbox
          ? "· mode test, rien n’est envoyé aux citoyens"
          : "· envoi réel"}
      </p>

      {!activeEvent ? (
        <>
          <h2 style={{ margin: "4px 0 6px", fontSize: 22, color: "#2C3E50" }}>
            Alerter la population
          </h2>
          <p style={{ margin: "0 0 12px", fontSize: 14, color: "#6C757D" }}>
            1. Touchez le scénario · 2. Vérifiez la zone et le message · 3.
            Confirmez.
          </p>

          {ready.length === 0 ? (
            <div
              style={{
                padding: "12px 14px",
                borderRadius: 4,
                background: "#FEF5E7",
                color: "#8A5A00",
                fontSize: 14,
              }}
            >
              Aucun scénario n’a encore de messages approuvés. Préparez-les à
              l’avance : l’alerte partira ensuite en une confirmation.{" "}
              <button
                type="button"
                onClick={onPrepareMessages}
                style={{
                  border: "none",
                  background: "none",
                  color: "#C0392B",
                  fontWeight: 800,
                  cursor: "pointer",
                  padding: 0,
                }}
              >
                Préparer les messages
              </button>
            </div>
          ) : (
            <div style={{ display: "grid", gap: 8 }}>
              {ready.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  disabled={!canSend || busy}
                  onClick={() => choose(s.id)}
                  style={{
                    textAlign: "left",
                    padding: "14px 16px",
                    borderRadius: 4,
                    border:
                      s.id === selectedId
                        ? "2px solid #C0392B"
                        : "1px solid #CED4DA",
                    background: s.id === selectedId ? "#FDEDEC" : "#FFFFFF",
                    color: "#2C3E50",
                    fontSize: 15,
                    fontWeight: 800,
                    cursor: canSend ? "pointer" : "not-allowed",
                  }}
                >
                  {s.nameFR}
                </button>
              ))}
            </div>
          )}

          {notReady.length > 0 && ready.length > 0 && (
            <p style={{ margin: "8px 0 0", fontSize: 12, color: "#6C757D" }}>
              Sans envoi rapide (messages à préparer) :{" "}
              {notReady.map((s) => s.nameFR).join(" · ")}
            </p>
          )}

          {selected && (
            <div style={{ marginTop: 14 }}>
              {!preview && !error && (
                <p style={{ fontSize: 14, color: "#6C757D" }}>
                  Calcul des personnes touchées…
                </p>
              )}
              {preview && (
                <div
                  style={{
                    display: "flex",
                    gap: 10,
                    flexWrap: "wrap",
                    fontSize: 14,
                    color: "#2C3E50",
                  }}
                >
                  <strong style={{ fontSize: 16 }}>
                    {preview.population.uniqueTargetCount} personne
                    {preview.population.uniqueTargetCount > 1 ? "s" : ""} dans
                    la zone
                  </strong>
                  <span>
                    ({preview.population.uniqueSmsTargetCount} SMS ·{" "}
                    {preview.population.uniqueEmailTargetCount} courriel
                    {preview.population.uniqueEmailTargetCount > 1 ? "s" : ""})
                  </span>
                  <span style={{ flexBasis: "100%", color: "#6C757D" }}>
                    Zone :{" "}
                    {preview.zones
                      .map(
                        (z) =>
                          `${z.nameFR || z.code}${z.maxDistanceKm ? ` (${z.maxDistanceKm} km)` : ""}`,
                      )
                      .join(", ") || "—"}
                  </span>
                </div>
              )}
              {preview && (
                <div style={{ marginTop: 12 }}>
                  <PopulationOperationalMap
                    building={preview.building}
                    zones={preview.zones}
                    directionalPlanning={preview.directionalPlanning}
                    halos={preview.halos}
                    weather={liveWeather?.weather ?? null}
                    sensitiveAssets={preview.sensitiveAssets}
                  />
                  <WeatherStudyNotice state={liveWeather} />
                  {liveWeather?.comparison?.verdict === "LESS_FAVORABLE" && (
                    <p
                      style={{
                        margin: "8px 0 0",
                        fontSize: 13,
                        color: "#922B21",
                        fontWeight: 700,
                      }}
                    >
                      L’envoi rapide avertit la zone d’alerte approuvée. Pour
                      élargir, utilisez le parcours détaillé ou faites approuver
                      une zone plus grande.
                    </p>
                  )}
                </div>
              )}
              {outgoing(selected, "ALERT")}
              {confirming === "ALERT" ? (
                confirmBox(
                  "ALERT",
                  preview?.population.uniqueTargetCount ?? null,
                )
              ) : (
                <button
                  type="button"
                  style={{
                    ...big(!canSend || busy || !preview),
                    marginTop: 12,
                  }}
                  disabled={!canSend || busy || !preview}
                  onClick={() => askConfirmation("ALERT")}
                >
                  {sandbox
                    ? "ENVOYER L’ALERTE (MODE TEST)"
                    : "ENVOYER L’ALERTE"}
                </button>
              )}
            </div>
          )}
        </>
      ) : (
        <>
          <h2 style={{ margin: "4px 0 6px", fontSize: 22, color: "#2C3E50" }}>
            Alerte en cours —{" "}
            {activeEvent.emergencyScenario?.nameFR ??
              eventScenario?.nameFR ??
              "scénario"}
          </h2>
          {allClearSent ? (
            <p style={{ margin: 0, fontSize: 14, color: "#2C3E50" }}>
              La fin d’alerte est envoyée. Dernière étape :{" "}
              <strong>clore l’événement</strong> (bouton « Clore l’événement »
              dans la carte « Événement en cours », plus bas).
            </p>
          ) : eventScenario && messagesReady(eventScenario) ? (
            <>
              <p style={{ margin: 0, fontSize: 14, color: "#6C757D" }}>
                Quand le danger est écarté : envoyez la fin d’alerte.
              </p>
              {outgoing(eventScenario, "ALL_CLEAR")}
              {confirming === "ALL_CLEAR" ? (
                confirmBox("ALL_CLEAR", null)
              ) : (
                <button
                  type="button"
                  style={{ ...big(!canSend || busy, "green"), marginTop: 12 }}
                  disabled={!canSend || busy}
                  onClick={() => askConfirmation("ALL_CLEAR")}
                >
                  {sandbox
                    ? "ENVOYER LA FIN D’ALERTE (MODE TEST)"
                    : "ENVOYER LA FIN D’ALERTE"}
                </button>
              )}
            </>
          ) : (
            <p style={{ margin: 0, fontSize: 14, color: "#6C757D" }}>
              {eventScenario && messagesMissing(eventScenario).length
                ? "Ce scénario n’a pas de message de fin d’alerte approuvé : utilisez « Préparer la fin d’alerte » dans la carte « Événement en cours »."
                : "Utilisez « Préparer la fin d’alerte » dans la carte « Événement en cours »."}
            </p>
          )}
        </>
      )}

      {!canSend && (
        <p style={{ margin: "10px 0 0", fontSize: 12, color: "#6C757D" }}>
          L’envoi rapide demande les trois permissions Population : préparer,
          approuver et envoyer.
        </p>
      )}
      {error && (
        <p
          style={{
            margin: "12px 0 0",
            fontSize: 14,
            fontWeight: 700,
            color: "#C0392B",
          }}
        >
          {error}
        </p>
      )}
      {resultBox}
      {trackedAlertId && (
        <DeliveryProgress
          key={trackedAlertId}
          buildingId={buildingId}
          alertId={trackedAlertId}
          title={
            trackedKind === "ALL_CLEAR"
              ? "Suivi de la fin d’alerte en direct"
              : "Suivi de l’alerte en direct"
          }
        />
      )}
    </section>
  );
}
