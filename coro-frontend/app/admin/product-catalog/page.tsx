"use client";

/**
 * Catalogue et tarifs — vue d’ensemble lisible de ce que CORO vend :
 * le socle CORO Professional (et ce qu’il comprend), les options et la
 * grille tarifaire publiée. Les données viennent de la version ACTIVE du
 * catalogue tarifaire ; le périmètre socle / options suit
 * docs/CORO_PERIMETRE_MODULES.md.
 */
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Tier = { id: string; minimumQuantity: string; maximumQuantity: string | null; amountMinor: string };
type Component = { id: string; code: string; nameFr: string; pricingModel: string; amountMinor: string | null; billingPeriod: string | null; displayOrder: number; tiers: Tier[]; capability: { code: string; nameFr: string } };
type Version = { id: string; versionNumber: number; status: string; effectiveFrom: string | null; components: Component[] };
type Book = { id: string; code: string; name: string; audience: string; currency: string; archivedAt: string | null; versions: Version[] };

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const h2: React.CSSProperties = { margin: "0 0 10px", fontSize: 17, fontWeight: 700, color: C.text };
const money = (minor: string | number | null, digits = 0) =>
  minor === null ? "—" : (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", minimumFractionDigits: digits, maximumFractionDigits: digits });
const qty = (v: string) => Number(v);
/** Bornes de palier : le maximum est exclu (1–4 = 1 à 3). */
const bandLabel = (t: Tier, unit: string) => {
  const min = qty(t.minimumQuantity);
  if (t.maximumQuantity === null) return `${min} ${unit} et plus`;
  const max = qty(t.maximumQuantity) - 1;
  return max <= min ? `${min} ${unit}` : `${min} à ${max} ${unit}`;
};

const INCLUDED = [
  ["Documents et conformité", "PMU, PSI, PCA, approbation, versions, bibliothèque, procédures IA, consultation hors ligne"],
  ["Mandats, équipe et performance", "Projets, activités, heures, planification, capacité, rendement, exercices, REX, actions correctives, réservations"],
  ["Portail client et CORO AI", "Bâtiments et plans à jour, CORO AI et CORO Knowledge, mandats partenaires, fichiers partagés, manuel et soutien"],
  ["Urgence et opérations", "CORO Incident (15 types, SMS, mode exercice), alarme incendie, bouton panique, Poste de sécurité et CORO Report"],
] as const;

const OPTIONS_ON_QUOTE = [
  ["Sentinelle Population", "Portail population, alertes au voisinage, dossiers de preuve"],
  ["CORO Display", "Plans d’évacuation sur écrans, mode urgence"],
  ["CORO Network", "Supervision consolidée d’un parc de bâtiments"],
] as const;

export default function CatalogueEtTarifsPage() {
  const [books, setBooks] = useState<Book[] | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api
      .get("/admin/v1/commercial/price-books")
      .then((r) => setBooks(r.data))
      .catch(() => setError("Impossible de charger la grille tarifaire."));
  }, []);

  const active = useMemo(() => {
    const book = (books ?? []).find((b) => !b.archivedAt && b.audience === "DIRECT" && b.versions.some((v) => v.status === "ACTIVE"));
    const version = book?.versions.find((v) => v.status === "ACTIVE");
    const byCode = new Map((version?.components ?? []).map((c) => [c.code, c]));
    return { book, version, byCode };
  }, [books]);
  const pro = active.byCode.get("CORO_PROFESSIONAL_ANNUAL");
  const extraSite = active.byCode.get("CORO_PROFESSIONAL_ADDITIONAL_SITE");
  const sentinelle = active.byCode.get("CORO_SENTINELLE_SITE_ANNUAL");
  const sentinelleSetup = active.byCode.get("CORO_SENTINELLE_ACTIVATION");
  const services = ["CORO_PROFESSIONAL_IMPLEMENTATION_STANDARD", "CORO_PROFESSIONAL_IMPLEMENTATION_ADVANCED", "DOCUMENT_COMPLIANCE_DELIVERY_HOUR", "DOCUMENT_COMPLIANCE_SENIOR_REVIEW_HOUR"]
    .map((code) => active.byCode.get(code))
    .filter((c): c is Component => Boolean(c));
  const exclusivity = active.byCode.get("CORO_EXCLUSIVITY_ANNUAL");

  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "7px 10px", borderBottom: `1px solid ${C.border}` };
  const td: React.CSSProperties = { fontSize: 14, color: C.text, padding: "7px 10px", borderBottom: "1px solid #F1F3F5" };

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2200, margin: "0 auto", display: "grid", gap: 16 }}>
          <header style={{ display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "flex-end" }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Catalogue et tarifs</h1>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 940 }}>
                Ce que CORO vend, ce que comprend le socle CORO Professional et la grille tarifaire en vigueur. Les prix viennent de la version publiée du catalogue ; le simulateur et les offres utilisent les mêmes.
              </p>
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <Link href="/admin/product-catalog/price-books" style={{ padding: "9px 14px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 600, fontSize: 14, textDecoration: "none" }}>
                Grilles tarifaires et versions
              </Link>
              <Link href="/admin/product-catalog/capabilities" style={{ padding: "9px 14px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 600, fontSize: 14, textDecoration: "none" }}>
                Fonctions du catalogue
              </Link>
            </div>
          </header>
          {error && (
            <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
              {error}
            </p>
          )}
          {!books && !error && <p style={{ color: C.muted }}>Chargement…</p>}
          {books && (
            <>
              {active.version ? (
                <p style={{ margin: 0, fontSize: 13, color: C.muted }}>
                  Grille en vigueur : <strong style={{ color: C.text }}>{active.book?.name}</strong> · version {active.version.versionNumber}
                  {active.version.effectiveFrom ? ` · depuis le ${new Date(active.version.effectiveFrom).toLocaleDateString("fr-CA", { day: "numeric", month: "long", year: "numeric" })}` : ""} · montants avant taxes, en dollars canadiens.
                </p>
              ) : (
                <p role="alert" style={{ margin: 0, padding: 12, borderRadius: 6, background: "#FEF5E7", color: "#8A4B0F" }}>
                  Aucune grille tarifaire publiée pour les clients directs.
                </p>
              )}

              <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 520px), 1fr))" }}>
                <div style={{ ...box, borderTop: `6px solid ${C.red}` }}>
                  <h2 style={h2}>CORO Professional — le socle</h2>
                  <p style={{ margin: "0 0 10px", fontSize: 13, color: C.muted }}>Abonnement annuel selon le nombre de bâtiments (sites) actifs. Tout ce qui suit est inclus.</p>
                  {pro ? (
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={th}>Nombre de bâtiments</th>
                          <th style={{ ...th, textAlign: "right" }}>Prix annuel</th>
                          <th style={{ ...th, textAlign: "right" }}>Par mois</th>
                        </tr>
                      </thead>
                      <tbody>
                        {pro.tiers.map((t) => (
                          <tr key={t.id}>
                            <td style={td}>{bandLabel(t, "bâtiments")}</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600, fontVariantNumeric: "tabular-nums" }}>{money(t.amountMinor)}</td>
                            <td style={{ ...td, textAlign: "right", color: C.muted, fontVariantNumeric: "tabular-nums" }}>{money(Number(t.amountMinor) / 12)}</td>
                          </tr>
                        ))}
                        {extraSite && (
                          <tr>
                            <td style={td}>Chaque bâtiment au-delà de 200</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>+ {money(extraSite.amountMinor)} / bâtiment</td>
                            <td style={td} />
                          </tr>
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ fontSize: 13, color: C.muted }}>Composant CORO Professional absent de la grille active.</p>
                  )}
                </div>

                <div style={box}>
                  <h2 style={h2}>Inclus dans CORO Professional</h2>
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
                    {INCLUDED.map(([title, detail]) => (
                      <li key={title} style={{ display: "flex", gap: 10 }}>
                        <span aria-hidden="true" style={{ flex: "0 0 auto", width: 22, height: 22, borderRadius: 11, background: C.greenSoft, color: C.green, fontWeight: 700, fontSize: 13, display: "flex", alignItems: "center", justifyContent: "center" }}>
                          ✓
                        </span>
                        <span>
                          <strong style={{ display: "block", fontSize: 14, color: C.text }}>{title}</strong>
                          <span style={{ fontSize: 13, color: C.muted }}>{detail}</span>
                        </span>
                      </li>
                    ))}
                  </ul>
                  <p style={{ margin: "10px 0 0", fontSize: 12, color: C.faint }}>Référence du périmètre : docs/CORO_PERIMETRE_MODULES.md (validé le 1er déc. 2026).</p>
                </div>
              </section>

              <section style={{ display: "grid", gap: 16, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 420px), 1fr))" }}>
                <div style={box}>
                  <h2 style={h2}>Option CORO Sentinelle</h2>
                  <p style={{ margin: "0 0 10px", fontSize: 13, color: C.muted }}>Prix par bâtiment équipé, dégressif selon le nombre de bâtiments.</p>
                  {sentinelle ? (
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr>
                          <th style={th}>Bâtiments équipés</th>
                          <th style={{ ...th, textAlign: "right" }}>Par bâtiment / mois</th>
                          <th style={{ ...th, textAlign: "right" }}>Par bâtiment / an</th>
                        </tr>
                      </thead>
                      <tbody>
                        {sentinelle.tiers.map((t) => (
                          <tr key={t.id}>
                            <td style={td}>{bandLabel(t, "bâtiments")}</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{money(Number(t.amountMinor) / 12)}</td>
                            <td style={{ ...td, textAlign: "right", color: C.muted }}>{money(t.amountMinor)}</td>
                          </tr>
                        ))}
                        {sentinelleSetup && (
                          <tr>
                            <td style={td}>Mise en service (une fois)</td>
                            <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{money(sentinelleSetup.amountMinor)} / bâtiment</td>
                            <td style={td} />
                          </tr>
                        )}
                      </tbody>
                    </table>
                  ) : (
                    <p style={{ fontSize: 13, color: C.muted }}>Sentinelle absente de la grille active.</p>
                  )}
                </div>
                <div style={box}>
                  <h2 style={h2}>Options sur devis</h2>
                  <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
                    {OPTIONS_ON_QUOTE.map(([title, detail]) => (
                      <li key={title}>
                        <strong style={{ display: "block", fontSize: 14, color: C.text }}>{title}</strong>
                        <span style={{ fontSize: 13, color: C.muted }}>{detail}</span>
                      </li>
                    ))}
                  </ul>
                  <p style={{ margin: "10px 0 0", fontSize: 12, color: C.faint }}>Simulateur de prix à développer pour Population et Display. Les essais et accès offerts se gèrent dans « Fonctions actives par client ».</p>
                </div>
                <div style={box}>
                  <h2 style={h2}>Services et exclusivité</h2>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <tbody>
                      {services.map((c) => (
                        <tr key={c.id}>
                          <td style={td}>{c.nameFr}</td>
                          <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>
                            {money(c.amountMinor)}
                            {c.pricingModel === "PER_UNIT" ? " / heure" : " (forfait)"}
                          </td>
                        </tr>
                      ))}
                      {exclusivity && (
                        <tr>
                          <td style={td}>
                            Exclusivité sectorielle et territoriale
                            <div style={{ fontSize: 12, color: C.muted }}>Référence : sécurité commerciale, Québec, 3 ans. Prix exact selon domaines, territoire et durée (simulateur).</div>
                          </td>
                          <td style={{ ...td, textAlign: "right", fontWeight: 600 }}>{money(exclusivity.amountMinor)} / an</td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </>
          )}
        </div>
      </main>
    </AppLayout>
  );
}
