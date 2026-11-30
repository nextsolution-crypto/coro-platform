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
type AttentionOrganization = {
  id: string;
  name: string;
  isActive: boolean;
  commercialRelationship?: string | null;
};
type ControlOverview = {
  organizations: Record<string, number>;
  commercial: Record<string, number>;
  entitlements: Record<string, number>;
  operational: Record<string, { value: number }>;
  attentionItems: AttentionOrganization[];
  measurement: { supportedMetrics: number; currentResults: number; correctedResultRows: number; organizationsWithMeasurements: number; billingStatus: string };
};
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
          Poste de pilotage de la plateforme · Observation seulement · Aucune contrainte appliquée
        </p>
        {error ? (
          <p className="mt-6 text-red-700">{error}</p>
        ) : !data ? (
          <p className="mt-6">Chargement…</p>
        ) : (
          <>
            <h2 className="mt-8 text-xl font-semibold">Vue d’ensemble de la plateforme</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-3 lg:grid-cols-6">
              <ControlCenterSummaryCard
                label="Organisations actives"
                value={data.organizations.active}
                href="/admin/organizations"
              />
              <ControlCenterSummaryCard
                label="Suspendues"
                value={data.organizations.suspended}
                href="/admin/organizations"
              />
              <ControlCenterSummaryCard
                label="Partenaires"
                value={data.organizations.PARTNER}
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
                label="Sites"
                value={data.operational.sites.value}
                href="/admin/map"
              />
            </div>
            <h2 className="mt-8 text-xl font-semibold">Points d’attention commerciaux</h2>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <ControlCenterSummaryCard
                label="Acceptées sans contrat"
                value={data.commercial.acceptedProposalsWithoutContract}
                href="/admin/commercial/reconciliation"
              />
              <ControlCenterSummaryCard
                label="Contrats sans droits d’accès"
                value={data.commercial.contractsWithoutEntitlement}
                href="/admin/commercial/reconciliation"
              />
              <ControlCenterSummaryCard
                label="Droits d’accès arrivant à échéance"
                value={data.entitlements.expiring}
                href="/admin/commercial/entitlements"
              />
            </div>
            <h2 className="mt-8 text-xl font-semibold">
              Points d’attention opérationnels
            </h2>
            <div className="mt-3 grid gap-3 md:grid-cols-3">
              <ControlCenterSummaryCard
                label="Incidents actifs"
                value={data.operational.activeIncidents.value}
              />
              <ControlCenterSummaryCard
                label="Programmes Population"
                value={data.operational.populationPrograms.value}
              />
              <ControlCenterSummaryCard
                label="Actions correctives ouvertes"
                value={data.operational.openCorrectiveActions.value}
              />
              <ControlCenterSummaryCard label="Évacuations en cours" value={data.operational.activeEvacuations.value} />
              <ControlCenterSummaryCard label="Opérations Population actives" value={data.operational.activePopulationOperations.value} />
            </div>
            <h2 className="mt-8 text-xl font-semibold">Mesure de l’usage</h2>
            <p className="text-sm text-slate-600">Mesures opérationnelles · Aucune évaluation commerciale</p>
            <div className="mt-3 grid gap-3 md:grid-cols-4">
              <ControlCenterSummaryCard label="Mesures prises en charge" value={data.measurement.supportedMetrics} href="/admin/metering" />
              <ControlCenterSummaryCard label="Résultats courants" value={data.measurement.currentResults} href="/admin/metering" />
              <ControlCenterSummaryCard label="Résultats corrigés" value={data.measurement.correctedResultRows} href="/admin/metering" />
              <ControlCenterSummaryCard label="Organisations mesurées" value={data.measurement.organizationsWithMeasurements} href="/admin/metering" />
            </div>
            <h2 className="mt-8 text-xl font-semibold">
              Organisations à surveiller
            </h2>
            <div className="mt-3 rounded-xl border bg-white">
              {data.attentionItems.map((o) => (
                <Link
                  className="flex items-center gap-3 border-b p-3 last:border-0"
                  key={o.id}
                  href={`/admin/organizations/${o.id}`}
                >
                  <span className="flex-1 font-medium">{o.name}</span>
                  <OrganizationStatusBadge active={o.isActive} />
                  <CommercialRelationshipBadge
                    value={o.commercialRelationship}
                  />
                </Link>
              ))}
            </div>
            <h2 className="mt-8 text-xl font-semibold">Accès rapide</h2>
            <div className="mt-3 flex flex-wrap gap-3">
              {[
                ["Organizations", "/admin/organizations"],
                ["Map", "/admin/map"],
                ["Health", "/admin/health"],
                ["Commercial", "/admin/commercial"],
                ["Product", "/admin/product-catalog"],
                ["Metering", "/admin/metering"],
              ].map(([label, href]) => (
                <Link
                  className="rounded-lg border bg-white px-4 py-2"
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
