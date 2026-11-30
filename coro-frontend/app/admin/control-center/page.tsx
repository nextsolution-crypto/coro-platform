"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import {
  ControlCenterSummaryCard,
  CommercialRelationshipBadge,
  OrganizationStatusBadge,
} from "@/components/admin/control-center/ControlCenterComponents";

type AttentionReason =
  | "SUSPENDED"
  | "RELATIONSHIP_NOT_CONFIGURED"
  | "CONTRACT_WITHOUT_ENTITLEMENT";
type AttentionOrganization = {
  id: string;
  name: string;
  isActive: boolean;
  commercialRelationship?: string | null;
  reasons?: AttentionReason[];
};
type AuditEvent = {
  id: string;
  action: string;
  targetType: string;
  targetId: string;
  targetLabel?: string | null;
  organizationId?: string | null;
  createdAt: string;
};
type ControlOverview = {
  organizations: Record<string, number>;
  commercial: Record<string, number>;
  entitlements: Record<string, number>;
  operational: Record<string, { value: number }>;
  attentionItems: AttentionOrganization[];
  recentAdministrativeActivity?: AuditEvent[];
  measurement: {
    supportedMetrics: number;
    currentResults: number;
    correctedResultRows: number;
    organizationsWithMeasurements: number;
    billingStatus: string;
  };
};

const REASON_LABELS: Record<AttentionReason, string> = {
  SUSPENDED: "Organisation suspendue",
  RELATIONSHIP_NOT_CONFIGURED:
    "Relation commerciale non définie (client direct, partenaire ou interne)",
  CONTRACT_WITHOUT_ENTITLEMENT: "Contrat actif sans droits d’accès",
};

// Dernier mot du code d’action → verbe lisible (ex. QR_CODE_CREATED → « créé »).
const VERBS: Record<string, string> = {
  CREATED: "créé",
  UPDATED: "modifié",
  CHANGED: "modifié",
  ARCHIVED: "archivé",
  APPROVED: "approuvé",
  SUBMITTED: "soumis",
  PUBLISHED: "publié",
  REVOKED: "révoqué",
  ACTIVATED: "activé",
  ENABLED: "activé",
  DISABLED: "désactivé",
  SUSPENDED: "suspendu",
  RESTORED: "rétabli",
  DELETED: "supprimé",
  COMPLETED: "terminé",
  GRANTED: "accordé",
  PREPARED: "préparé",
  SIGNED: "signé",
  ACCEPTED: "accepté",
  REJECTED: "refusé",
  RESET: "remis à zéro",
};
function describeAction(event: AuditEvent) {
  const verb = VERBS[event.action.split("_").pop() ?? ""];
  const subject =
    event.targetLabel ||
    event.targetType.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/_/g, " ");
  return verb ? `${subject} — ${verb}` : `${subject} — ${event.action.toLowerCase().replace(/_/g, " ")}`;
}

const sectionTitle = "mt-8 text-xl font-semibold text-slate-900";

export default function ControlCenterPage() {
  const [data, setData] = useState<ControlOverview>();
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .get("/admin/v1/control-center/overview")
      .then((r) => setData(r.data))
      .catch(() => setError("Centre de contrôle indisponible."));
  }, []);
  return (
    <AppLayout>
      <div className="mx-auto max-w-7xl p-6">
        <h1 className="text-3xl font-semibold">Centre de contrôle</h1>
        <p className="text-sm text-slate-600">
          Vue d’ensemble de toute la plateforme, en lecture seule. Cliquez sur
          une carte pour voir le détail.
        </p>
        {error ? (
          <p className="mt-6 text-red-700">{error}</p>
        ) : !data ? (
          <p className="mt-6">Chargement…</p>
        ) : (
          <>
            <h2 className={sectionTitle}>Plateforme</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
              <ControlCenterSummaryCard
                label="Organisations actives"
                value={data.organizations.active}
                href="/admin/organizations"
              />
              <ControlCenterSummaryCard
                label="Organisations suspendues"
                value={data.organizations.suspended}
                href="/admin/organizations"
              />
              <ControlCenterSummaryCard
                label="Partenaires"
                value={data.organizations.PARTNER}
                href="/admin/organizations"
              />
              <ControlCenterSummaryCard
                label="Contrats actifs"
                value={data.commercial.activeContracts}
                href="/admin/commercial/contracts"
              />
              <ControlCenterSummaryCard
                label="Droits d’accès en vigueur"
                value={data.entitlements.effective}
                href="/admin/commercial/entitlements"
              />
              <ControlCenterSummaryCard
                label="Bâtiments"
                value={data.operational.sites.value}
                href="/admin/map"
              />
            </div>

            <h2 className={sectionTitle}>À surveiller — commercial</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <ControlCenterSummaryCard
                label="Offres acceptées sans contrat"
                value={data.commercial.acceptedProposalsWithoutContract}
                href="/admin/commercial/reconciliation"
              />
              <ControlCenterSummaryCard
                label="Contrats actifs sans droits d’accès"
                value={data.commercial.contractsWithoutEntitlement}
                href="/admin/commercial/reconciliation"
              />
              <ControlCenterSummaryCard
                label="Droits d’accès échéant d’ici 30 jours"
                value={data.entitlements.expiring}
                href="/admin/commercial/entitlements"
              />
              <ControlCenterSummaryCard
                label="Relation commerciale non définie"
                value={data.organizations.NOT_CONFIGURED}
                href="/admin/organizations"
              />
            </div>

            <h2 className={sectionTitle}>À surveiller — opérations</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-3 lg:grid-cols-5">
              <ControlCenterSummaryCard
                label="Incidents en cours"
                value={data.operational.activeIncidents.value}
              />
              <ControlCenterSummaryCard
                label="Évacuations en cours"
                value={data.operational.activeEvacuations.value}
              />
              <ControlCenterSummaryCard
                label="Dénombrements en cours"
                value={data.operational.activePopulationOperations.value}
              />
              <ControlCenterSummaryCard
                label="Programmes de dénombrement"
                value={data.operational.populationPrograms.value}
              />
              <ControlCenterSummaryCard
                label="Actions correctives ouvertes"
                value={data.operational.openCorrectiveActions.value}
              />
            </div>

            <h2 className={sectionTitle}>Mesure de l’usage</h2>
            <p className="text-sm text-slate-600">
              Compteurs d’utilisation par organisation (rien n’est facturé à
              partir de ces chiffres).
            </p>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <ControlCenterSummaryCard
                label="Types de mesure disponibles"
                value={data.measurement.supportedMetrics}
                href="/admin/metering"
              />
              <ControlCenterSummaryCard
                label="Mesures enregistrées"
                value={data.measurement.currentResults}
                href="/admin/metering"
              />
              <ControlCenterSummaryCard
                label="Mesures corrigées"
                value={data.measurement.correctedResultRows}
                href="/admin/metering"
              />
              <ControlCenterSummaryCard
                label="Organisations mesurées"
                value={data.measurement.organizationsWithMeasurements}
                href="/admin/metering"
              />
            </div>

            <h2 className={sectionTitle}>Organisations à surveiller</h2>
            {data.attentionItems.length === 0 ? (
              <p className="mt-3 text-sm text-slate-600">
                Aucune organisation ne demande d’attention.
              </p>
            ) : (
              <div className="mt-3 rounded-xl border bg-white">
                {data.attentionItems.map((o) => (
                  <Link
                    className="flex flex-wrap items-center gap-3 border-b p-3 last:border-0 hover:bg-slate-50"
                    key={o.id}
                    href={`/admin/organizations/${o.id}`}
                  >
                    <span className="min-w-48 flex-1">
                      <span className="block font-medium">{o.name}</span>
                      {o.reasons?.length ? (
                        <span className="block text-xs text-slate-500">
                          {o.reasons.map((r) => REASON_LABELS[r] ?? r).join(" · ")}
                        </span>
                      ) : null}
                    </span>
                    <OrganizationStatusBadge active={o.isActive} />
                    <CommercialRelationshipBadge
                      value={o.commercialRelationship}
                    />
                  </Link>
                ))}
              </div>
            )}

            {data.recentAdministrativeActivity?.length ? (
              <>
                <h2 className={sectionTitle}>Dernières actions d’administration</h2>
                <ol className="mt-3 rounded-xl border bg-white text-sm">
                  {data.recentAdministrativeActivity.map((event) => (
                    <li
                      key={event.id}
                      className="flex flex-wrap gap-3 border-b p-3 last:border-0"
                      title={event.action}
                    >
                      <span className="w-40 shrink-0 text-slate-500">
                        {new Date(event.createdAt).toLocaleString("fr-CA", {
                          dateStyle: "medium",
                          timeStyle: "short",
                        })}
                      </span>
                      <span className="flex-1 text-slate-800">
                        {describeAction(event)}
                      </span>
                    </li>
                  ))}
                </ol>
              </>
            ) : null}

            <h2 className={sectionTitle}>Accès rapide</h2>
            <div className="mt-3 flex flex-wrap gap-3">
              {[
                ["Organisations", "/admin/organizations"],
                ["Carte des bâtiments", "/admin/map"],
                ["Santé de la plateforme", "/admin/health"],
                ["Commercial", "/admin/commercial"],
                ["Catalogue des fonctions", "/admin/product-catalog"],
                ["Mesure de l’usage", "/admin/metering"],
              ].map(([label, href]) => (
                <Link
                  className="rounded-lg border bg-white px-4 py-2 hover:bg-slate-50"
                  key={href}
                  href={href}
                >
                  {label}
                </Link>
              ))}
            </div>
          </>
        )}
      </div>
    </AppLayout>
  );
}
