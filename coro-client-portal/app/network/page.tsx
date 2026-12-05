"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle,
  Building2,
  ClipboardCheck,
  Search,
  Users,
} from "lucide-react";
import dynamic from "next/dynamic";
import PortalLayout from "../components/PortalLayout";
import { apiGet } from "../store/auth";
import styles from "./network.module.css";
import { attentionList, levelFor } from "./network-attention";

const NetworkMap = dynamic(() => import("./NetworkMap"), { ssr: false });

type Freshness = "CURRENT" | "STALE" | "UNKNOWN" | "NOT_APPLICABLE";
type Summary = {
  active?: number;
  resolved?: number;
  present?: number | null;
  required?: number;
  evidence?: number;
  open?: number;
  overdue?: number;
  freshness: Freshness;
};
type Building = {
  id: string;
  name: string;
  address?: string | null;
  city?: string | null;
  province?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  portfolios?: string[];
  regions?: string[];
  incidentSummary: Summary;
  occupancySummary: Summary;
  documentSummary: Summary;
  actionSummary: Summary;
};
type Option = { id: string; name: string };
type Response = {
  generatedAt: string;
  canManage: boolean;
  filters?: { portfolios: Option[]; regions: Option[] };
  page: number;
  pageSize: number;
  total: number;
  items: Building[];
};

const freshnessLabel: Record<Freshness, string> = {
  CURRENT: "À jour",
  STALE: "À actualiser",
  UNKNOWN: "Inconnu",
  NOT_APPLICABLE: "Non applicable",
};

export default function NetworkPage() {
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [requestVersion, setRequestVersion] = useState(0);
  const [data, setData] = useState<Response | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [portfolioId, setPortfolioId] = useState("");
  const [regionId, setRegionId] = useState("");
  const [view, setView] = useState<"map" | "list">("map");

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ pageSize: "100" });
    if (search) params.set("search", search);
    if (portfolioId) params.set("portfolioId", portfolioId);
    if (regionId) params.set("regionId", regionId);
    void apiGet(`/client-portal/network/supervision?${params.toString()}`)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active)
          setError(
            "La supervision Network est indisponible ou hors de votre périmètre.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [search, requestVersion, portfolioId, regionId]);

  const attention = data ? attentionList(data.items) : [];

  return (
    <PortalLayout>
      <main className={styles.page}>
        <header className={styles.header}>
          <div>
            <p className={styles.eyebrow}>Supervision immobilière</p>
            <h1>CORO Network</h1>
            <p>Vue consolidée de votre parc : incidents, présences, conformité documentaire et actions correctives.</p>
          </div>
          {data && (
            <time dateTime={data.generatedAt}>
              Actualisé {new Date(data.generatedAt).toLocaleString("fr-CA")}
            </time>
          )}
          {data?.canManage && (
            <Link href="/network/administration">Organiser le parc et déléguer</Link>
          )}
          {data && <Link href="/network/analytics">Analyser les risques</Link>}
        </header>

        <div className={styles.workspace}>
        <aside className={styles.side} aria-label="Indicateurs et points à surveiller">
        <section className={styles.stats} aria-label="Indicateurs consolidés">
          <article>
            <Building2 aria-hidden="true" />
            <span>Bâtiments</span>
            <strong>{data?.total ?? 0}</strong>
          </article>
          <article>
            <AlertTriangle aria-hidden="true" />
            <span>Incidents</span>
            <strong>
              {data?.items.reduce(
                (sum, item) => sum + (item.incidentSummary.active ?? 0),
                0,
              ) ?? 0}
            </strong>
          </article>
          <article>
            <Users aria-hidden="true" />
            <span>Occupants présents</span>
            <strong>
              {data?.items.some(
                (item) => item.occupancySummary.present !== null,
              )
                ? data.items.reduce(
                    (sum, item) => sum + (item.occupancySummary.present ?? 0),
                    0,
                  )
                : "—"}
            </strong>
          </article>
          <article>
            <ClipboardCheck aria-hidden="true" />
            <span>Actions ouvertes</span>
            <strong>
              {data?.items.reduce(
                (sum, item) => sum + (item.actionSummary.open ?? 0),
                0,
              ) ?? 0}
            </strong>
          </article>
        </section>

        <form
          className={styles.search}
          onSubmit={(event) => {
            event.preventDefault();
            setLoading(true);
            setError("");
            setSearch(query.trim());
            setRequestVersion((version) => version + 1);
          }}
        >
          <label htmlFor="network-search">Rechercher un bâtiment</label>
          <div>
            <Search aria-hidden="true" />
            <input
              id="network-search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Nom, ville ou adresse"
            />
            <button type="submit">Rechercher</button>
          </div>
        </form>

        {data?.filters && (data.filters.portfolios.length > 0 || data.filters.regions.length > 0) && (
          <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <label style={{ display: "grid", gap: 4, fontSize: 13, color: "#6C757D" }}>
              Portefeuille
              <select value={portfolioId} onChange={(event) => { setLoading(true); setPortfolioId(event.target.value); }} style={{ minHeight: 40, padding: "6px 10px", borderRadius: 4, border: "1px solid #DEE2E6" }}>
                <option value="">Tous</option>
                {data.filters.portfolios.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
            <label style={{ display: "grid", gap: 4, fontSize: 13, color: "#6C757D" }}>
              Région
              <select value={regionId} onChange={(event) => { setLoading(true); setRegionId(event.target.value); }} style={{ minHeight: 40, padding: "6px 10px", borderRadius: 4, border: "1px solid #DEE2E6" }}>
                <option value="">Toutes</option>
                {data.filters.regions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
              </select>
            </label>
          </div>
        )}

        {!loading && data && (
          <section aria-label="À surveiller" className={styles.watch}>
            <h2 style={{ margin: "0 0 10px", fontSize: 15, color: "#2C3E50" }}>
              À surveiller {attention.length ? `(${attention.length})` : ""}
            </h2>
            {attention.length === 0 ? (
              <p style={{ margin: 0, fontSize: 14, color: "#1E8449" }}>Rien à signaler dans ce périmètre.</p>
            ) : (
              <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
                {attention.slice(0, 50).map((item, index) => (
                  <li key={`${item.buildingId}-${index}`}>
                    <button
                      type="button"
                      onClick={() => router.push(`/network/buildings/${item.buildingId}`)}
                      style={{ width: "100%", textAlign: "left", display: "flex", flexWrap: "wrap", gap: "2px 8px", alignItems: "baseline", padding: "8px 10px", borderRadius: 4, border: "none", cursor: "pointer", background: item.level === "CRITICAL" ? "#FDEDEC" : "#FEF5E7", color: "#2C3E50", fontSize: 14 }}
                    >
                      <strong style={{ color: item.level === "CRITICAL" ? "#C0392B" : "#B9770E" }}>
                        {item.level === "CRITICAL" ? "Critique" : "Attention"}
                      </strong>
                      <span style={{ fontWeight: 700 }}>{item.buildingName}</span>
                      <span style={{ color: "#6C757D", flexBasis: "100%" }}>{item.message}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {attention.length > 50 && (
              <p style={{ margin: "8px 0 0", fontSize: 13, color: "#6C757D" }}>
                {attention.length - 50} autre(s) point(s) : voir la liste ou l’analyse.
              </p>
            )}
          </section>
        )}

        </aside>

        <section className={styles.mainColumn} aria-label="Carte et liste du parc">
        {!loading && data?.items.length ? (
          <div style={{ display: "flex", gap: 6 }} role="tablist" aria-label="Affichage">
            {(["map", "list"] as const).map((option) => (
              <button
                key={option}
                type="button"
                role="tab"
                aria-selected={view === option}
                onClick={() => setView(option)}
                style={{ minHeight: 36, padding: "6px 14px", borderRadius: 4, border: "1px solid #DEE2E6", background: view === option ? "#2C3E50" : "#FFFFFF", color: view === option ? "#FFFFFF" : "#2C3E50", fontWeight: 600, cursor: "pointer" }}
              >
                {option === "map" ? "Carte" : "Liste"}
              </button>
            ))}
          </div>
        ) : null}

        {!loading && data?.items.length && view === "map" ? (
          <NetworkMap
            buildings={data.items.map((item) => ({
              id: item.id,
              name: item.name,
              latitude: item.latitude,
              longitude: item.longitude,
              level: levelFor(item),
            }))}
            onOpen={(path) => router.push(path)}
            fill
          />
        ) : null}

        {data && data.total > data.items.length && (
          <p className={styles.state}>
            {data.items.length} bâtiments affichés sur {data.total} : utilisez la recherche ou les filtres.
          </p>
        )}

        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {loading ? (
          <p className={styles.state}>Chargement de la supervision…</p>
        ) : null}
        {!loading && !error && data?.items.length === 0 ? (
          <p className={styles.state}>Aucun bâtiment dans ce périmètre.</p>
        ) : null}

        {!loading && data?.items.length && view === "list" ? (
          <section className={styles.grid} aria-label="Bâtiments supervisés">
            {data.items.map((building) => (
              <button
                key={building.id}
                type="button"
                className={styles.card}
                onClick={() => router.push(`/network/buildings/${building.id}`)}
              >
                <span className={styles.cardTitle}>{building.name}</span>
                <span className={styles.address}>
                  {[building.address, building.city, building.province]
                    .filter(Boolean)
                    .join(", ")}
                </span>
                {(building.portfolios?.length || building.regions?.length) ? (
                  <span className={styles.address}>
                    {[...(building.portfolios ?? []), ...(building.regions ?? [])].join(" · ")}
                  </span>
                ) : null}
                <span className={styles.metrics}>
                  <span>
                    Incidents actifs{" "}
                    <b>{building.incidentSummary.active ?? 0}</b>
                  </span>
                  <span>
                    Présents <b>{building.occupancySummary.present ?? "—"}</b>
                  </span>
                  <span>
                    Documents{" "}
                    <b>
                      {building.documentSummary.evidence ?? 0}/
                      {building.documentSummary.required ?? 0}
                    </b>
                  </span>
                  <span>
                    Actions <b>{building.actionSummary.open ?? 0}</b>
                  </span>
                </span>
                <span className={styles.freshness}>
                  {(
                    [
                      "incidentSummary",
                      "occupancySummary",
                      "documentSummary",
                      "actionSummary",
                    ] as const
                  ).map((key) => (
                    <span key={key} data-state={building[key].freshness}>
                      {freshnessLabel[building[key].freshness]}
                    </span>
                  ))}
                </span>
              </button>
            ))}
          </section>
        ) : null}
        </section>
        </div>
      </main>
    </PortalLayout>
  );
}
