"use client";

import Link from "next/link";
import { statusLabel } from "./configurator-labels";
import { useRouter } from "next/navigation";
import { FormEvent, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import {
  CONFIGURATOR_API_BASE,
  CONFIGURATOR_BOUNDARY_NOTICE,
  LEGACY_SIMULATOR_ROUTE,
} from "./configurator-contract.mjs";
import { GuidedWorkspace } from "./GuidedWorkspace";

type TargetType = "ORGANIZATION" | "PROSPECT";
type Audience = "DIRECT" | "PARTNER";
type Readiness = "READY" | "AVAILABLE" | "NOT_CONFIGURED" | "SETUP_REQUIRED";
type Family = {
  code: string;
  labelFr: string;
  descriptionFr: string;
  displayOrder: number;
  availability: "AVAILABLE" | "LIMITED" | "FUTURE";
  capabilityCodes: string[];
  applicableDriverCodes: string[];
  optionalDriverCodes: string[];
  includedFeatureKeys: string[];
};
type Driver = {
  code: string;
  version: string;
  valueType: "DECIMAL" | "INTEGER" | "MONEY" | "TEXT";
  category: string;
  unit: string | null;
  labelFr: string;
  helpFr: string;
  required: boolean;
  visibility: string;
};
type Bootstrap = {
  families: Family[];
  drivers: Driver[];
  currencies: string[];
  readiness: { catalog: Readiness; cost: Readiness; value: Readiness };
};
type Target = {
  id: string;
  reference?: string;
  type: TargetType;
  displayName: string;
  secondaryLabel?: string | null;
  status: string;
  selectable: boolean;
  commercialRelationship?: Audience | null;
  convertedOrganizationId?: string | null;
};
type PriceBookOption = {
  priceBookVersionId: string;
  label: string;
  audience: Audience;
  currency: string;
  versionNumber: number;
  status: string;
  effectiveFrom: string | null;
};
type Workspace = {
  id: string;
  title: string;
  reference: string;
  status: string;
  organization?: { name: string };
  prospect?: { displayName: string };
};

const readinessStyle: Record<Readiness, string> = {
  READY: "bg-emerald-50 text-emerald-800",
  AVAILABLE: "bg-emerald-50 text-emerald-800",
  NOT_CONFIGURED: "bg-amber-50 text-amber-800",
  SETUP_REQUIRED: "bg-red-50 text-red-800",
};

export default function CommercialConfiguratorPage() {
  const router = useRouter();
  const [bootstrap, setBootstrap] = useState<Bootstrap>();
  const [targetType, setTargetType] = useState<TargetType>("ORGANIZATION");
  const [query, setQuery] = useState("");
  const [targets, setTargets] = useState<Target[]>([]);
  const [target, setTarget] = useState<Target>();
  const [audience, setAudience] = useState<Audience>("DIRECT");
  const [books, setBooks] = useState<PriceBookOption[]>([]);
  const [bookId, setBookId] = useState("");
  const [familyCode, setFamilyCode] = useState("PROFESSIONAL");
  const [newProspectName, setNewProspectName] = useState("");
  const [creatingProspect, setCreatingProspect] = useState(false);
  const [workspaces, setWorkspaces] = useState<Workspace[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [searching, setSearching] = useState(false);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [workspaceId, setWorkspaceId] = useState("");
  const [requestedTargetId, setRequestedTargetId] = useState("");

  useEffect(() => {
    // The browser URL is the external source for the selected workspace.
    const params = new URLSearchParams(window.location.search);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setWorkspaceId(params.get("workspace") ?? "");
    const requestedType = params.get("targetType");
    const targetId = params.get("targetId") ?? params.get("prospectId") ?? "";
    if (
      (requestedType === "PROSPECT" || requestedType === "ORGANIZATION") &&
      targetId
    ) {
      setTargetType(requestedType);
      setRequestedTargetId(targetId);
      setAudience(params.get("audience") === "PARTNER" ? "PARTNER" : "DIRECT");
    }
  }, []);

  useEffect(() => {
    Promise.all([
      api.get(`${CONFIGURATOR_API_BASE}/bootstrap`),
      api.get("/admin/v1/commercial/simulator/workspaces"),
    ])
      .then(([boot, existing]) => {
        setBootstrap(boot.data);
        setWorkspaces(existing.data);
      })
      .catch(() =>
        setMessage("Impossible de charger le configurateur commercial."),
      );
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(async () => {
      setSearching(true);
      try {
        const resource =
          targetType === "ORGANIZATION" ? "organizations" : "prospects";
        const response = await api.get(
          `${CONFIGURATOR_API_BASE}/targets/${resource}`,
          {
            params: { search: query || undefined, pageSize: 10 },
          },
        );
        setTargets(response.data.items);
      } catch {
        setTargets([]);
        setMessage("Recherche indisponible.");
      } finally {
        setSearching(false);
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [query, targetType]);

  useEffect(() => {
    if (!requestedTargetId || target) return;
    const requestedTarget = targets.find(
      (item) => item.id === requestedTargetId,
    );
    if (!requestedTarget?.selectable) return;
    // The requested URL target becomes the local controlled selection once found.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTarget(requestedTarget);
    setQuery(requestedTarget.displayName);
    setTitle(`${requestedTarget.displayName} — Nouvelle configuration`);
    setRequestedTargetId("");
  }, [requestedTargetId, target, targets]);

  useEffect(() => {
    if (!target) return;
    const authoritativeAudience = target.commercialRelationship ?? audience;
    api
      .get(`${CONFIGURATOR_API_BASE}/price-books`, {
        params: {
          targetType,
          targetId: target.id,
          audience: authoritativeAudience,
          currency: "CAD",
        },
      })
      .then((response) => {
        setBooks(response.data.candidates);
        if (response.data.candidates.length === 1)
          setBookId(response.data.candidates[0].priceBookVersionId);
        if (!response.data.candidates.length)
          setMessage(
            "Aucun catalogue actif admissible. Configuration du catalogue requise.",
          );
      })
      .catch(() =>
        setMessage("Impossible de résoudre un catalogue admissible."),
      );
  }, [target, audience, targetType]);

  const selectedFamily = bootstrap?.families.find(
    (item) => item.code === familyCode,
  );
  const familyDrivers = useMemo(() => {
    if (!selectedFamily || !bootstrap) return [];
    const codes = new Set([
      ...selectedFamily.applicableDriverCodes,
      ...selectedFamily.optionalDriverCodes,
    ]);
    return bootstrap.drivers.filter((driver) => codes.has(driver.code));
  }, [bootstrap, selectedFamily]);

  function chooseTarget(item: Target) {
    if (!item.selectable) return;
    setTarget(item);
    if (item.commercialRelationship) setAudience(item.commercialRelationship);
    setBooks([]);
    setBookId("");
    setQuery(item.displayName);
    setMessage("");
    setTitle(`${item.displayName} — Nouvelle configuration`);
  }

  // Création rapide d'un prospect sans quitter le configurateur.
  async function createProspect() {
    const name = newProspectName.trim();
    if (!name || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const reference = `P-${Date.now().toString(36).toUpperCase()}`;
      const response = await api.post("/admin/v1/commercial/prospects", {
        reference,
        legalName: name,
        displayName: name,
        preferredLanguage: "FR",
        country: "CA",
      });
      setCreatingProspect(false);
      setNewProspectName("");
      chooseTarget({
        id: response.data.id,
        reference,
        type: "PROSPECT",
        displayName: name,
        secondaryLabel: reference,
        status: "ACTIVE",
        selectable: true,
      });
      setMessage("Prospect créé et sélectionné.");
    } catch {
      setMessage("Le prospect n’a pas pu être créé.");
    } finally {
      setBusy(false);
    }
  }

  async function createWorkspace(event: FormEvent) {
    event.preventDefault();
    if (!target || !bookId) return;
    setBusy(true);
    setMessage("");
    try {
      const response = await api.post(`${CONFIGURATOR_API_BASE}/workspaces`, {
        title,
        description: description || undefined,
        [targetType === "ORGANIZATION" ? "organizationId" : "prospectId"]:
          target.id,
        priceBookVersionId: bookId,
        audience,
      });
      const nextId = response.data.id as string;
      setWorkspaceId(nextId);
      router.replace(`?workspace=${encodeURIComponent(nextId)}`, {
        scroll: false,
      });
    } catch {
      setMessage(
        "La configuration n’a pas pu être créée. Vérifiez la cible et le catalogue actif.",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppLayout>
      <main className="mx-auto max-w-7xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-sm font-semibold uppercase tracking-wider text-emerald-700">
              Commercial
            </p>
            <h1 className="text-3xl font-semibold">Configurateur d’offres</h1>
            <p className="mt-2 max-w-3xl text-sm text-slate-600">
              {CONFIGURATOR_BOUNDARY_NOTICE}
            </p>
          </div>
          <Link
            href={LEGACY_SIMULATOR_ROUTE}
            className="rounded border px-3 py-2 text-sm"
          >
            Simulateur avancé / historique
          </Link>
        </div>

        {workspaceId && bootstrap ? (
          <GuidedWorkspace
            workspaceId={workspaceId}
            families={bootstrap.families}
            drivers={bootstrap.drivers}
            onClose={() => {
              setWorkspaceId("");
              router.replace("/admin/commercial/configurator", {
                scroll: false,
              });
            }}
          />
        ) : (
          <>
            {bootstrap && (
              <section
                className="mt-6 grid gap-3 sm:grid-cols-3"
                aria-label="Préparation commerciale"
              >
                {(["catalog", "cost", "value"] as const).map((key) => (
                  <div key={key} className="rounded-xl border bg-white p-4">
                    <p className="text-xs font-semibold uppercase text-slate-500">
                      {key === "catalog"
                        ? "Catalogue commercial"
                        : key === "cost"
                          ? "Hypothèses de coûts"
                          : "Hypothèses de valeur"}
                    </p>
                    <span
                      className={`mt-2 inline-block rounded-full px-2 py-1 text-xs font-semibold ${readinessStyle[bootstrap.readiness[key]]}`}
                    >
                      {statusLabel(bootstrap.readiness[key])}
                    </span>
                  </div>
                ))}
              </section>
            )}

            <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_380px]">
              <section className="space-y-6">
                <div className="rounded-xl border bg-white p-5">
                  <h2 className="text-lg font-semibold">1. Client</h2>
                  <div className="mt-4 flex gap-2">
                    {(["ORGANIZATION", "PROSPECT"] as const).map((type) => (
                      <button
                        key={type}
                        type="button"
                        onClick={() => {
                          setTargetType(type);
                          setQuery("");
                          setTarget(undefined);
                          setBooks([]);
                          setBookId("");
                        }}
                        className={`rounded-lg border px-3 py-2 text-sm ${targetType === type ? "bg-slate-900 text-white" : "bg-white"}`}
                      >
                        {type === "ORGANIZATION" ? "Organisation" : "Prospect"}
                      </button>
                    ))}
                  </div>
                  <label className="mt-4 block text-sm font-medium">
                    Rechercher par nom
                    <input
                      value={query}
                      onChange={(event) => {
                        setQuery(event.target.value);
                        setTarget(undefined);
                        setBooks([]);
                        setBookId("");
                      }}
                      className="mt-1 w-full rounded-lg border p-3"
                      placeholder={
                        targetType === "ORGANIZATION"
                          ? "Nom de l’organisation"
                          : "Nom ou référence du prospect"
                      }
                    />
                  </label>
                  <div
                    className="mt-2 max-h-60 overflow-y-auto rounded-lg border"
                    role="listbox"
                  >
                    {searching ? (
                      <p className="p-3 text-sm text-slate-500">Recherche…</p>
                    ) : targets.length ? (
                      targets.map((item) => (
                        <button
                          key={item.id}
                          type="button"
                          disabled={!item.selectable}
                          onClick={() => chooseTarget(item)}
                          className="block w-full border-b p-3 text-left last:border-b-0 disabled:bg-slate-50 disabled:text-slate-400"
                        >
                          <span className="font-medium">
                            {item.displayName}
                          </span>
                          <span className="ml-2 text-xs">
                            {statusLabel(item.status)}
                          </span>
                          {item.secondaryLabel && (
                            <p
                              className="text-xs"
                              style={{
                                color: "var(--cg-text-secondary, #475569)",
                              }}
                            >
                              {item.secondaryLabel}
                            </p>
                          )}
                          {item.convertedOrganizationId && (
                            <p className="text-xs text-amber-700">
                              Converti — utilisez l’organisation pour les
                              nouveaux travaux.
                            </p>
                          )}
                        </button>
                      ))
                    ) : (
                      <p
                        className="p-3 text-sm"
                        style={{ color: "var(--cg-text-secondary, #475569)" }}
                      >
                        Aucune cible correspondante.
                      </p>
                    )}
                  </div>
                  {targetType === "PROSPECT" &&
                    (creatingProspect ? (
                      <div className="mt-3 flex flex-wrap gap-2">
                        <input
                          aria-label="Nom du nouveau prospect"
                          value={newProspectName}
                          onChange={(event) =>
                            setNewProspectName(event.target.value)
                          }
                          placeholder="Nom du prospect"
                          className="min-w-64 flex-1 rounded-lg border p-2"
                        />
                        <button
                          type="button"
                          disabled={busy || !newProspectName.trim()}
                          onClick={createProspect}
                          className="rounded-lg bg-slate-900 px-3 py-2 text-sm text-white disabled:opacity-50"
                        >
                          Créer
                        </button>
                        <button
                          type="button"
                          onClick={() => setCreatingProspect(false)}
                          className="rounded-lg border px-3 py-2 text-sm"
                        >
                          Annuler
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setCreatingProspect(true)}
                        className="mt-3 text-sm font-medium text-emerald-700 underline"
                      >
                        + Nouveau prospect
                      </button>
                    ))}
                  {target && (
                    <p className="mt-3 rounded bg-emerald-50 p-3 text-sm">
                      <strong>Sélection :</strong> {target.displayName} ·{" "}
                      {statusLabel(target.status)}
                    </p>
                  )}
                </div>

                <div className="rounded-xl border bg-white p-5">
                  <h2 className="text-lg font-semibold">
                    2. Famille commerciale
                  </h2>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {bootstrap?.families.map((family) => (
                      <button
                        key={family.code}
                        type="button"
                        disabled={family.availability === "FUTURE"}
                        onClick={() => setFamilyCode(family.code)}
                        className={`rounded-xl border p-4 text-left disabled:cursor-not-allowed disabled:opacity-55 ${familyCode === family.code ? "border-emerald-600 bg-emerald-50" : "bg-white"}`}
                      >
                        <div className="flex justify-between gap-2">
                          <strong>{family.labelFr}</strong>
                          <span className="text-xs">
                            {statusLabel(family.availability)}
                          </span>
                        </div>
                        <p className="mt-2 text-sm text-slate-600">
                          {family.descriptionFr}
                        </p>
                        {!!family.includedFeatureKeys.length && (
                          <p className="mt-2 text-xs text-slate-500">
                            Inclus / dépendances :{" "}
                            {family.includedFeatureKeys.join(" · ")}
                          </p>
                        )}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="rounded-xl border bg-white p-5">
                  <h2 className="text-lg font-semibold">
                    Données commerciales
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Aperçu seulement : les valeurs se saisissent dans le
                    scénario.
                  </p>
                  <div className="mt-4 grid gap-3 md:grid-cols-2">
                    {familyDrivers.map((driver) => (
                      <div key={driver.code} className="rounded-lg border p-3">
                        <div className="flex justify-between gap-2">
                          <strong>{driver.labelFr}</strong>
                          <span className="text-xs text-slate-500">
                            {statusLabel(driver.valueType)}
                            {driver.unit ? ` · ${driver.unit}` : ""}
                          </span>
                        </div>
                        <p className="mt-1 text-sm text-slate-600">
                          {driver.helpFr}
                        </p>
                        <p className="mt-1 text-xs text-slate-400">
                          {statusLabel(driver.visibility)} ·{" "}
                          {driver.required ? "Requis" : "Facultatif"}
                        </p>
                      </div>
                    ))}
                    {!familyDrivers.length && (
                      <p className="text-sm text-slate-500">
                        Aucune donnée requise pour cette famille.
                      </p>
                    )}
                  </div>
                </div>
              </section>

              <aside className="space-y-6">
                <form
                  onSubmit={createWorkspace}
                  className="rounded-xl border bg-white p-5"
                >
                  <h2 className="text-lg font-semibold">
                    3. Démarrer la configuration
                  </h2>
                  {!target?.commercialRelationship && target && (
                    <label className="mt-4 block text-sm font-medium">
                      Public commercial
                      <select
                        value={audience}
                        onChange={(event) => {
                          setAudience(event.target.value as Audience);
                          setBooks([]);
                          setBookId("");
                        }}
                        className="mt-1 w-full rounded-lg border p-3"
                      >
                        <option value="DIRECT">Direct</option>
                        <option value="PARTNER">Partenaire</option>
                      </select>
                    </label>
                  )}
                  <label className="mt-4 block text-sm font-medium">
                    Catalogue tarifaire actif
                    <select
                      required
                      disabled={!target || !books.length}
                      value={bookId}
                      onChange={(event) => setBookId(event.target.value)}
                      className="mt-1 w-full rounded-lg border p-3"
                    >
                      <option value="">Choisissez un catalogue actif</option>
                      {books.map((book) => (
                        <option
                          key={book.priceBookVersionId}
                          value={book.priceBookVersionId}
                        >
                          {book.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  {target && !books.length && (
                    <p className="mt-2 text-sm text-red-700">
                      Catalogue à configurer.{" "}
                      <Link
                        className="underline"
                        href="/admin/product-catalog/price-books"
                      >
                        Ouvrir l’administration du catalogue
                      </Link>
                      .
                    </p>
                  )}
                  <label className="mt-4 block text-sm font-medium">
                    Titre de l’espace de travail
                    <input
                      required
                      value={title}
                      onChange={(event) => setTitle(event.target.value)}
                      className="mt-1 w-full rounded-lg border p-3"
                    />
                  </label>
                  <label className="mt-4 block text-sm font-medium">
                    Description (facultative)
                    <input
                      value={description}
                      onChange={(event) => setDescription(event.target.value)}
                      className="mt-1 w-full rounded-lg border p-3"
                    />
                  </label>
                  <button
                    disabled={busy || !target || !bookId || !title.trim()}
                    className="mt-5 w-full rounded-lg bg-emerald-700 px-4 py-3 font-semibold text-white disabled:opacity-40"
                  >
                    {busy ? "Creating…" : "Créer la configuration commerciale"}
                  </button>
                  <p className="mt-3 text-xs text-slate-500">
                    La devise est celle du catalogue tarifaire choisi. Aucun
                    prix, coût ni valeur n’est créé ici.
                  </p>
                </form>
                <section className="rounded-xl border bg-white p-5">
                  <h2 className="font-semibold">Configurations récentes</h2>
                  <div className="mt-3 space-y-2">
                    {workspaces.slice(0, 6).map((workspace) => (
                      <Link
                        key={workspace.id}
                        href={`?workspace=${encodeURIComponent(workspace.id)}`}
                        onClick={() => setWorkspaceId(workspace.id)}
                        className="block rounded border p-3 text-sm"
                      >
                        <strong>{workspace.title}</strong>
                        <p className="text-xs text-slate-500">
                          {workspace.organization?.name ??
                            workspace.prospect?.displayName}{" "}
                          · {statusLabel(workspace.status)}
                        </p>
                      </Link>
                    ))}
                    {!workspaces.length && (
                      <p className="text-sm text-slate-500">
                        Aucune configuration existante.
                      </p>
                    )}
                  </div>
                </section>
              </aside>
            </div>
            {message && (
              <p
                role="status"
                className="mt-5 rounded border bg-white p-3 text-sm"
              >
                {message}
              </p>
            )}
          </>
        )}
      </main>
    </AppLayout>
  );
}
