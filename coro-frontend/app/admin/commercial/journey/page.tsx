"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { loadAllTargets } from "./target-pagination.mjs";

type TargetType = "PROSPECT" | "ORGANIZATION";
type Target = {
  id: string;
  type: TargetType;
  displayName: string;
  secondaryLabel?: string | null;
  status: string;
  selectable: boolean;
};
type Dossier = {
  target: { id: string; type: TargetType; name: string };
  workspaces: Array<{
    id: string;
    title: string;
    resumeUrl: string;
    scenarios: Array<{
      name?: string;
      retained: boolean;
      currentOfficialRun: { current: boolean } | null;
    }>;
  }>;
  proposals: Array<{
    id: string;
    reference: string;
    detailUrl: string;
    status?: string;
    latestRevision: null | {
      status: string;
      documentReadiness: string;
      validUntil?: string | null;
      totals?: { annualRecurringMinor: string | null; oneTimeMinor: string | null };
      issuance?: { status: string; issuedAt: string | null };
      acceptance?: { status: string };
    };
  }>;
  progress: Array<{ code: string; complete: boolean }>;
  blockers: Array<{ code: string; label: string }>;
  nextActions: Array<{ code: string; label: string; href: string | null }>;
};

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", good: "#27AE60", goodBg: "#EAF7EF" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const primary: React.CSSProperties = { display: "inline-block", padding: "9px 16px", borderRadius: 4, background: C.red, color: "#FFF", fontSize: 14, fontWeight: 700, textDecoration: "none", border: 0 };
const secondary: React.CSSProperties = { display: "inline-block", padding: "9px 16px", borderRadius: 4, background: C.card, color: C.text, fontSize: 14, fontWeight: 600, textDecoration: "none", border: `1px solid ${C.border}` };
const money = (minor: string | null | undefined) =>
  minor === null || minor === undefined ? "—" : (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 });

const REVISION_LABELS: Record<string, string> = {
  DRAFT: "Brouillon",
  INTERNAL_REVIEW: "En revue interne",
  READY: "Prête à envoyer",
  SENT: "Envoyée au client",
  ACCEPTED: "Acceptée",
  REJECTED: "Refusée",
  SUPERSEDED: "Remplacée",
  CANCELLED: "Annulée",
};

type Step = { number: number; title: string; description: string; done: boolean };

/** Étapes calculées à partir du dossier réel (configuration, proposition, contrat, accès). */
function journeySteps(dossier: Dossier): Step[] {
  const stage = (code: string) => dossier.progress.some((p) => p.code === code && p.complete);
  const scenarios = dossier.workspaces.flatMap((w) => w.scenarios);
  const revision = dossier.proposals[0]?.latestRevision ?? null;
  const issued = revision?.issuance?.status === "ISSUED" || stage("OFFER_ISSUED");
  const accepted = revision?.status === "ACCEPTED" || stage("CUSTOMER_ACCEPTANCE");
  return [
    { number: 1, title: "Client", description: "Le prospect ou l’organisation est choisi.", done: true },
    { number: 2, title: "Solution", description: "Une configuration avec au moins un scénario (modules, sites).", done: scenarios.length > 0 || Boolean(revision) },
    { number: 3, title: "Configuration et prix", description: "Un scénario retenu et son prix calculé officiellement.", done: scenarios.some((s) => s.retained && s.currentOfficialRun?.current) || Boolean(revision) },
    { number: 4, title: "Document commercial", description: "La proposition et son document sont prêts à émettre.", done: revision?.documentReadiness === "ISSUANCE_READY" || issued },
    { number: 5, title: "Vérification et finalisation", description: "Revue interne faite, offre envoyée au client.", done: issued },
    { number: 6, title: "Acceptation du client", description: "La preuve d’acceptation est enregistrée.", done: accepted },
    { number: 7, title: "Contrat signé et actif", description: "Le contrat est signé puis activé.", done: stage("SIGNATURE_ACTIVATION") },
    { number: 8, title: "Accès ouverts", description: "Les modules vendus sont actifs pour le client.", done: stage("MODULES_RIGHTS") },
  ];
}

export default function FounderJourneyPage() {
  const router = useRouter();
  const [targetType, setTargetType] = useState<TargetType>(() => {
    if (typeof window === "undefined") return "PROSPECT";
    return new URLSearchParams(window.location.search).get("targetType") === "ORGANIZATION" ? "ORGANIZATION" : "PROSPECT";
  });
  const [requestedTargetId] = useState(() =>
    typeof window === "undefined" ? "" : (new URLSearchParams(window.location.search).get("targetId") ?? ""),
  );
  const [query, setQuery] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [selected, setSelected] = useState<Target>();
  const [dossier, setDossier] = useState<Dossier>();
  const [dossierState, setDossierState] = useState<"IDLE" | "LOADING" | "READY" | "ERROR" | "UNAUTHORIZED">("IDLE");
  const [dossierReloadKey, setDossierReloadKey] = useState(0);
  const [reloadKey, setReloadKey] = useState(0);
  const [state, setState] = useState<"LOADING" | "READY" | "EMPTY" | "ERROR" | "UNAUTHORIZED">("LOADING");

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      const resource = targetType === "PROSPECT" ? "prospects" : "organizations";
      void loadAllTargets<Target>(({ page, pageSize }) =>
        api
          .get(`/admin/v1/commercial/simulator/configurator/targets/${resource}`, {
            params: {
              search: query || undefined,
              page,
              pageSize,
            },
          })
          .then((response) => response.data),
      )
        .then((items) => {
          if (!active) return;
          setTargets(items);
          setState(items.length ? "READY" : "EMPTY");
        })
        .catch((error: unknown) => {
          if (!active) return;
          const status = (error as { response?: { status?: number } }).response?.status;
          setState(status === 401 || status === 403 ? "UNAUTHORIZED" : "ERROR");
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [query, reloadKey, targetType]);

  useEffect(() => {
    if (!requestedTargetId || selected) return;
    const requested = targets.find((target) => target.id === requestedTargetId);
    if (!requested) return;
    // The URL restores the selected commercial context after a browser reload.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDossierState("LOADING");
    setSelected(requested);
  }, [requestedTargetId, selected, targets]);

  useEffect(() => {
    if (!selected) return;
    void api
      .get(`/admin/v1/commercial/dossiers/${selected.type}/${selected.id}`)
      .then((response) => {
        setDossier(response.data);
        setDossierState("READY");
      })
      .catch((error: unknown) => {
        const status = (error as { response?: { status?: number } }).response?.status;
        setDossierState(status === 401 || status === 403 ? "UNAUTHORIZED" : "ERROR");
      });
  }, [dossierReloadKey, selected]);

  const steps = useMemo(() => (dossier ? journeySteps(dossier) : []), [dossier]);
  const current = steps.find((s) => !s.done);
  const newOfferUrl = selected ? `/admin/commercial/configurator?targetType=${selected.type}&targetId=${selected.id}` : "/admin/commercial/configurator";

  const choose = (target: Target) => {
    setDossier(undefined);
    setDossierState("LOADING");
    setSelected(target);
    router.replace(`/admin/commercial/journey?targetType=${target.type}&targetId=${target.id}`);
  };

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2200, margin: "0 auto", display: "grid", gap: 16 }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Préparer une offre</h1>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 860 }}>
                Choisissez le client : CORO affiche où en est son offre, de la configuration jusqu’à l’ouverture des accès, et la prochaine chose à faire.
              </p>
            </div>
            <Link href="/admin/commercial/prospects" style={secondary} className="focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2">
              Nouveau prospect
            </Link>
          </header>

          <section aria-labelledby="client-step" style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(min(100%, 320px), 380px) minmax(0, 1fr)", alignItems: "start" }} className="journey-grid">
            <div style={box}>
              <h2 id="client-step" style={{ margin: 0, fontSize: 16, fontWeight: 700, color: C.text }}>
                1. Choisir le client
              </h2>
              <div role="group" aria-label="Type de client" style={{ display: "flex", marginTop: 12, padding: 3, borderRadius: 6, background: "#EEF0F2" }}>
                {(["PROSPECT", "ORGANIZATION"] as const).map((type) => (
                  <button
                    key={type}
                    type="button"
                    aria-pressed={targetType === type}
                    onClick={() => {
                      setTargetType(type);
                      setDossier(undefined);
                      setDossierState("IDLE");
                      setSelected(undefined);
                      router.replace("/admin/commercial/journey");
                    }}
                    style={{ flex: 1, padding: "7px 10px", borderRadius: 4, border: 0, fontSize: 13, fontWeight: 600, cursor: "pointer", color: C.text, background: targetType === type ? C.card : "transparent", boxShadow: targetType === type ? "0 1px 2px rgba(0,0,0,.08)" : "none" }}
                  >
                    {type === "PROSPECT" ? "Prospects" : "Clients existants"}
                  </button>
                ))}
              </div>
              <label style={{ display: "block", marginTop: 12, fontSize: 13, fontWeight: 600, color: C.text }}>
                Rechercher
                <input
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Nom ou référence"
                  className="focus-visible:outline focus-visible:outline-2"
                  style={{ display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 }}
                />
              </label>
              <TargetState state={state} retry={() => setReloadKey((value) => value + 1)} />
              <ul style={{ listStyle: "none", margin: "12px 0 0", padding: 0, display: "grid", gap: 6, maxHeight: "32rem", overflowY: "auto" }}>
                {targets.map((target) => {
                  const on = selected?.id === target.id;
                  return (
                    <li key={target.id}>
                      <button
                        type="button"
                        disabled={!target.selectable}
                        onClick={() => choose(target)}
                        className="focus-visible:outline focus-visible:outline-2"
                        style={{ width: "100%", textAlign: "left", padding: "9px 12px", borderRadius: 6, cursor: target.selectable ? "pointer" : "not-allowed", border: `1px solid ${on ? C.red : C.border}`, background: on ? "#FDEDEC" : C.card, opacity: target.selectable ? 1 : 0.55 }}
                      >
                        <strong style={{ display: "block", fontSize: 14, color: C.text }}>{target.displayName}</strong>
                        <span style={{ display: "block", fontSize: 12, color: C.muted }}>{target.secondaryLabel ?? target.status}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>

            <div aria-live="polite" style={{ display: "grid", gap: 16, minWidth: 0 }}>
              {!selected && (
                <div style={{ ...box, borderStyle: "dashed", textAlign: "center", color: C.muted, padding: 40 }}>
                  Choisissez un prospect ou un client existant pour afficher où en est son offre.
                </div>
              )}
              {selected && dossierState === "LOADING" && <p role="status" style={{ color: C.muted }}>Chargement du dossier commercial…</p>}
              {selected && dossierState === "UNAUTHORIZED" && (
                <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
                  Accès au dossier refusé.
                </p>
              )}
              {selected && dossierState === "ERROR" && (
                <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
                  Impossible de charger le dossier.{" "}
                  <button type="button" onClick={() => setDossierReloadKey((value) => value + 1)} style={{ border: 0, background: "none", color: C.red, textDecoration: "underline", cursor: "pointer" }}>
                    Réessayer
                  </button>
                </p>
              )}
              {selected && dossier && (
                <>
                  <section style={box}>
                    <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12, alignItems: "flex-start" }}>
                      <div>
                        <div style={{ fontSize: 12, color: C.muted }}>{selected.type === "PROSPECT" ? "Prospect" : "Client existant"}</div>
                        <h2 style={{ margin: "2px 0 0", fontSize: 22, fontWeight: 700, color: C.text }}>{dossier.target.name}</h2>
                      </div>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <Link href={`/admin/commercial/dossier/${selected.type}/${selected.id}`} style={secondary}>
                          Ouvrir le dossier commercial
                        </Link>
                        <Link href={newOfferUrl} style={dossier.workspaces.length ? secondary : primary}>
                          Créer une nouvelle offre
                        </Link>
                      </div>
                    </div>

                    <div style={{ marginTop: 16, padding: 14, borderRadius: 6, background: current ? "#FEF5E7" : C.goodBg, border: `1px solid ${current ? "#F5CBA7" : "#A9DFBF"}` }}>
                      <div style={{ fontSize: 12, fontWeight: 700, color: current ? "#B9770E" : C.good }}>{current ? `Prochaine étape : ${current.number}. ${current.title}` : "Parcours terminé"}</div>
                      {current ? (
                        <>
                          <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 8 }}>
                            {dossier.nextActions.length === 0 && !dossier.workspaces.length && (
                              <Link href={newOfferUrl} style={primary}>
                                Configurer l’offre
                              </Link>
                            )}
                            {dossier.nextActions.map((action, i) =>
                              action.href ? (
                                <Link key={action.code} href={action.href} style={i === 0 ? primary : secondary}>
                                  {action.label}
                                </Link>
                              ) : (
                                <span key={action.code} style={{ ...secondary, cursor: "default" }}>
                                  {action.label}
                                </span>
                              ),
                            )}
                          </div>
                          {dossier.blockers.length > 0 && (
                            <ul style={{ margin: "8px 0 0", paddingLeft: 18, fontSize: 13, color: "#8A4B0F" }}>
                              {dossier.blockers.map((blocker) => (
                                <li key={blocker.code}>{blocker.code === "NO_RETAINED_SCENARIO" ? "Aucun scénario n’est encore retenu : ouvrez la configuration et retenez le scénario à proposer." : blocker.label}</li>
                              ))}
                            </ul>
                          )}
                        </>
                      ) : (
                        <p style={{ margin: "4px 0 0", fontSize: 13, color: C.text }}>Le contrat est actif et les accès sont ouverts. Le suivi continue dans le dossier commercial.</p>
                      )}
                    </div>
                  </section>

                  <nav aria-label="Progression de l’offre" style={box}>
                    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 150px), 1fr))" }}>
                      {steps.map((step) => {
                        const isCurrent = current?.number === step.number;
                        return (
                          <li
                            key={step.number}
                            aria-current={isCurrent ? "step" : undefined}
                            style={{ padding: 12, borderRadius: 6, border: `1px solid ${isCurrent ? C.red : step.done ? "#A9DFBF" : C.border}`, background: step.done ? C.goodBg : isCurrent ? "#FDEDEC" : C.card }}
                          >
                            <div style={{ fontSize: 11, fontWeight: 700, color: step.done ? C.good : isCurrent ? C.red : C.faint }}>
                              {step.done ? "✓ " : ""}Étape {step.number}
                            </div>
                            <div style={{ fontSize: 14, fontWeight: 700, color: C.text, marginTop: 2 }}>{step.title}</div>
                            <div style={{ fontSize: 12, color: C.muted, marginTop: 4 }}>{step.description}</div>
                            <div style={{ fontSize: 11, fontWeight: 600, marginTop: 6, color: step.done ? C.good : isCurrent ? C.red : C.faint }}>{step.done ? "Faite" : isCurrent ? "En cours" : "À venir"}</div>
                          </li>
                        );
                      })}
                    </ol>
                  </nav>

                  <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" }}>
                    <div style={box}>
                      <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Reprendre une offre existante</h3>
                      {dossier.workspaces.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune configuration pour ce client.</p>
                      ) : (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                          {dossier.workspaces.map((workspace) => {
                            const retained = workspace.scenarios.find((s) => s.retained);
                            return (
                              <li key={workspace.id} style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center", padding: "8px 0", borderBottom: "1px solid #F1F3F5" }}>
                                <span style={{ minWidth: 0 }}>
                                  <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.text }}>{workspace.title}</span>
                                  <span style={{ fontSize: 12, color: C.muted }}>
                                    {workspace.scenarios.length} scénario(s) · {retained ? (retained.currentOfficialRun?.current ? "scénario retenu, prix calculé" : "scénario retenu, prix à recalculer") : "aucun scénario retenu"}
                                  </span>
                                </span>
                                <Link href={workspace.resumeUrl} style={{ ...secondary, padding: "6px 12px", fontSize: 13 }}>
                                  Reprendre
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    <div style={box}>
                      <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Propositions</h3>
                      {dossier.proposals.length === 0 ? (
                        <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune proposition pour ce client.</p>
                      ) : (
                        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
                          {dossier.proposals.map((proposal) => {
                            const r = proposal.latestRevision;
                            return (
                              <li key={proposal.id} style={{ padding: "8px 0", borderBottom: "1px solid #F1F3F5" }}>
                                <Link href={proposal.detailUrl} style={{ display: "flex", justifyContent: "space-between", gap: 10, textDecoration: "none" }}>
                                  <span>
                                    <span style={{ display: "block", fontSize: 14, fontWeight: 600, color: C.text }}>{proposal.reference}</span>
                                    <span style={{ fontSize: 12, color: C.muted }}>{r ? (REVISION_LABELS[r.status] ?? r.status) : "Sans révision"}</span>
                                  </span>
                                  {r?.totals && (
                                    <span style={{ textAlign: "right", fontSize: 13, color: C.text }}>
                                      {money(r.totals.annualRecurringMinor)} / an
                                      {Number(r.totals.oneTimeMinor ?? 0) > 0 && <span style={{ display: "block", fontSize: 11, color: C.muted }}>+ {money(r.totals.oneTimeMinor)} unique</span>}
                                    </span>
                                  )}
                                </Link>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                  </section>
                </>
              )}
            </div>
          </section>
        </div>
        <style>{`@media (max-width: 1100px) { .journey-grid { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
      </main>
    </AppLayout>
  );
}

function TargetState({ state, retry }: { state: string; retry: () => void }) {
  const p: React.CSSProperties = { margin: "12px 0 0", fontSize: 13 };
  if (state === "LOADING")
    return (
      <p role="status" style={{ ...p, color: C.muted }}>
        Chargement…
      </p>
    );
  if (state === "EMPTY") return <p style={{ ...p, color: C.muted }}>Aucun résultat.</p>;
  if (state === "UNAUTHORIZED")
    return (
      <p role="alert" style={{ ...p, color: C.red }}>
        Accès réservé aux administrateurs de plateforme.
      </p>
    );
  if (state === "ERROR")
    return (
      <p role="alert" style={{ ...p, color: C.red }}>
        Recherche indisponible.{" "}
        <button type="button" onClick={retry} style={{ border: 0, background: "none", color: C.red, textDecoration: "underline", cursor: "pointer" }}>
          Réessayer
        </button>
      </p>
    );
  return null;
}
