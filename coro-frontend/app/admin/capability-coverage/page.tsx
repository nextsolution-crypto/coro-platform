"use client";

/**
 * M8-07 — Fonctions actives par client, comparées à ce que promet le site.
 * Lecture seule. Les données restent dans l'application (jamais dans un
 * journal public).
 */
import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { useAuthStore } from "@/stores/auth.store";
import OptionsSwitchboard from "@/components/admin/OptionsSwitchboard";

type Offer = { key: string; label: string; siteRoute: string | null; includedIn?: string | null; technicallyEnabled: boolean };
type Gap = { offer: string; kind: string; message: string };
type Summary = {
  generatedAt: string;
  enforcementMode: "OFF" | "AUDIT" | "ENFORCE";
  offers: Offer[];
  organizations: Array<{ id: string; name: string; isInternal: boolean; offers: Record<string, boolean>; partial: boolean }>;
  gaps: Gap[];
};
type Coverage = {
  generatedAt: string;
  enforcementMode: "OFF" | "AUDIT" | "ENFORCE";
  offers: Offer[];
  clients: Array<{
    id: string;
    name: string;
    offers: Record<string, boolean>;
    buildings: Array<{ id: string; name: string; offers: Record<string, boolean> }>;
  }>;
  gaps: Gap[];
};

const MODE_LABEL: Record<Coverage["enforcementMode"], string> = {
  OFF: "Contrôle désactivé : tout est accessible",
  AUDIT: "Mode observation : rien n’est bloqué, les écarts sont journalisés",
  ENFORCE: "Contrôle strict : seules les fonctions actives sont accessibles",
};

const GAP_LABEL: Record<string, string> = {
  PROMISED_NOT_ACTIVE: "Sur le site, mais encore vendu à personne",
  ACTIVE_NOT_ON_SITE: "Ouvert chez un client, mais aucune page du site ne le présente",
  LICENSED_NOT_DEPLOYED: "Vendu, mais désactivé sur le serveur",
  INCLUDED_NOT_DEPLOYED: "Inclus d’office, mais désactivé sur le serveur",
};

const cell: React.CSSProperties = { padding: "8px 10px", borderBottom: "1px solid #E9ECEF", fontSize: 13 };

function Mark({ on }: { on: boolean }) {
  return (
    <span
      aria-label={on ? "Actif" : "Inactif"}
      style={{ display: "inline-block", minWidth: 22, textAlign: "center", fontWeight: 700, color: on ? "#1E8449" : "#ADB5BD" }}
    >
      {on ? "✓" : "—"}
    </span>
  );
}

export default function CapabilityCoveragePage() {
  const user = useAuthStore((state) => state.user);
  const initialOrganizationId = useMemo(() => {
    if (typeof window !== "undefined") {
      const fromUrl = new URLSearchParams(window.location.search).get("organizationId");
      if (fromUrl) return fromUrl;
    }
    return user?.organizationId ?? "";
  }, [user?.organizationId]);
  const [picked, setPicked] = useState<string | null>(null);
  const organizationId = picked ?? initialOrganizationId;
  const [data, setData] = useState<Coverage | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .get("/admin/v1/capability-coverage/summary")
      .then((response) => setSummary(response.data as Summary))
      .catch(() => setSummary(null));
  }, []);

  useEffect(() => {
    if (!organizationId) return;
    api
      .get(`/admin/v1/organizations/${organizationId}/capability-coverage`)
      .then((response) => setData(response.data as Coverage))
      .catch(() => setError("Impossible de charger les fonctions actives. Vérifiez vos droits de super administrateur."));
  }, [organizationId]);

  return (
    <AppLayout>
      <div style={{ padding: 24, maxWidth: 2200, margin: "0 auto" }}>
        <p style={{ margin: 0, fontSize: 12, fontWeight: 700, color: "#ADB5BD", textTransform: "uppercase" }}>
          Administration commerciale
        </p>
        <h1 style={{ margin: "4px 0 6px", fontSize: 24, color: "#2C3E50" }}>Fonctions actives par client</h1>
        <p style={{ margin: "0 0 18px", fontSize: 14, color: "#6C757D" }}>
          Ce qui est réellement actif dans chaque organisation, puis pour chaque client et chaque bâtiment de l’organisation choisie, comparé à ce que présente getcoro.io.
        </p>

        {summary && (
          <>
            <div style={{ padding: 12, borderRadius: 6, background: "#FFFFFF", border: "1px solid #E9ECEF", marginBottom: 16, fontSize: 13, color: "#2C3E50" }}>
              <strong>Contrôle des droits :</strong> {MODE_LABEL[summary.enforcementMode]}
            </div>
            <section style={{ background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, marginBottom: 16 }}>
              <h2 style={{ margin: 0, padding: "12px 14px", fontSize: 15, color: "#2C3E50", borderBottom: "1px solid #E9ECEF" }}>
                Écarts avec le site, toutes organisations clientes ({summary.gaps.length})
              </h2>
              {summary.gaps.length === 0 ? (
                <p style={{ margin: 0, padding: 14, fontSize: 13, color: "#1E8449" }}>Aucun écart : le site et les droits actifs concordent.</p>
              ) : (
                <ul style={{ margin: 0, padding: "8px 14px 12px 32px", fontSize: 13, color: "#2C3E50" }}>
                  {summary.gaps.map((gap) => (
                    <li key={`${gap.offer}-${gap.kind}`} style={{ marginBottom: 6 }}>
                      <strong>{summary.offers.find((offer) => offer.key === gap.offer)?.label ?? gap.offer}</strong> — {GAP_LABEL[gap.kind] ?? gap.kind}.{" "}
                      <span style={{ color: "#6C757D" }}>{gap.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section style={{ background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, overflowX: "auto", marginBottom: 24 }}>
              <h2 style={{ margin: 0, padding: "12px 14px", fontSize: 15, color: "#2C3E50", borderBottom: "1px solid #E9ECEF" }}>Vue d’ensemble par organisation</h2>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "#F8F9FA", textAlign: "left" }}>
                    <th style={cell}>Organisation</th>
                    {summary.offers.map((offer) => (
                      <th key={offer.key} style={{ ...cell, fontSize: 12 }}>
                        {offer.label}
                        <div style={{ fontWeight: 400, color: "#ADB5BD" }}>{offer.includedIn ? `inclus : ${offer.includedIn}` : "option vendue à part"}</div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {summary.organizations.map((org) => (
                    <tr key={org.id} style={{ background: org.id === organizationId ? "#FDEDEC" : undefined }}>
                      <td style={cell}>
                        <button type="button" onClick={() => { setData(null); setError(""); setPicked(org.id); }} style={{ border: 0, background: "none", padding: 0, cursor: "pointer", fontWeight: 700, color: "#2C3E50", textAlign: "left" }}>
                          {org.name}
                        </button>
                        {org.isInternal && <span style={{ marginLeft: 6, fontSize: 11, color: "#6C757D" }}>(interne)</span>}
                        {org.partial && <div style={{ fontSize: 11, color: "#6C757D" }}>certains droits limités à des clients ou bâtiments</div>}
                      </td>
                      {summary.offers.map((offer) => (
                        <td key={offer.key} style={cell}><Mark on={org.offers[offer.key]} /></td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p style={{ margin: 0, padding: "8px 14px", fontSize: 12, color: "#ADB5BD" }}>Cliquez sur une organisation pour gérer ses options (interrupteurs) et voir le détail par client et par bâtiment ci-dessous.</p>
            </section>
            {organizationId && <OptionsSwitchboard key={organizationId} organizationId={organizationId} />}
            <h2 style={{ margin: "0 0 10px", fontSize: 17, color: "#2C3E50" }}>
              Détail (lecture seule) : {summary.organizations.find((o) => o.id === organizationId)?.name ?? "organisation"}
            </h2>
          </>
        )}

        {error && <div role="alert" style={{ padding: 12, borderRadius: 6, background: "#FDEDEC", color: "#A93226" }}>{error}</div>}
        {!data && !error && <p style={{ color: "#6C757D" }}>Chargement…</p>}

        {data && (
          <>
            {!summary && (
            <section style={{ background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, marginBottom: 16 }}>
              <h2 style={{ margin: 0, padding: "12px 14px", fontSize: 15, color: "#2C3E50", borderBottom: "1px solid #E9ECEF" }}>
                Écarts avec le site ({data.gaps.length})
              </h2>
              {data.gaps.length === 0 ? (
                <p style={{ margin: 0, padding: 14, fontSize: 13, color: "#1E8449" }}>Aucun écart : le site et les droits actifs concordent.</p>
              ) : (
                <ul style={{ margin: 0, padding: "8px 14px 12px 32px", fontSize: 13, color: "#2C3E50" }}>
                  {data.gaps.map((gap) => (
                    <li key={`${gap.offer}-${gap.kind}`} style={{ marginBottom: 6 }}>
                      <strong>{data.offers.find((offer) => offer.key === gap.offer)?.label ?? gap.offer}</strong> —{" "}
                      {GAP_LABEL[gap.kind] ?? gap.kind}. <span style={{ color: "#6C757D" }}>{gap.message}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            )}

            <section style={{ background: "#FFFFFF", border: "1px solid #E9ECEF", borderRadius: 6, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr style={{ background: "#F8F9FA", textAlign: "left" }}>
                    <th style={cell}>Client / bâtiment</th>
                    {data.offers.map((offer) => (
                      <th key={offer.key} style={{ ...cell, fontSize: 12 }}>
                        {offer.label}
                        <div style={{ fontWeight: 400, color: "#ADB5BD" }}>
                          {offer.includedIn ? `inclus : ${offer.includedIn}` : offer.siteRoute ? `option · site : ${offer.siteRoute}` : "option · absente du site"}
                        </div>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {data.clients.length === 0 && (
                    <tr>
                      <td style={cell} colSpan={data.offers.length + 1}>Aucun client actif.</td>
                    </tr>
                  )}
                  {data.clients.map((client) => (
                    <FragmentRows key={client.id} client={client} offers={data.offers} />
                  ))}
                </tbody>
              </table>
            </section>
            <p style={{ fontSize: 12, color: "#ADB5BD", marginTop: 10 }}>
              Généré le {new Date(data.generatedAt).toLocaleString("fr-CA")}. Un droit accordé à l’organisation ou au client s’applique à tous ses bâtiments.
            </p>
          </>
        )}
      </div>
    </AppLayout>
  );
}

function FragmentRows({ client, offers }: { client: Coverage["clients"][number]; offers: Offer[] }) {
  return (
    <>
      <tr style={{ background: "#FBFCFC" }}>
        <td style={{ ...cell, fontWeight: 700, color: "#2C3E50" }}>{client.name}</td>
        {offers.map((offer) => (
          <td key={offer.key} style={cell}><Mark on={client.offers[offer.key]} /></td>
        ))}
      </tr>
      {client.buildings.map((building) => (
        <tr key={building.id}>
          <td style={{ ...cell, paddingLeft: 26, color: "#6C757D" }}>{building.name}</td>
          {offers.map((offer) => (
            <td key={offer.key} style={cell}><Mark on={building.offers[offer.key]} /></td>
          ))}
        </tr>
      ))}
    </>
  );
}
