"use client";

import { useCallback, useEffect, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Version = {
  id: string;
  versionNumber: number;
  status: string;
  lockVersion: number;
  legalName: string;
  tradeName: string | null;
  legalForm: string | null;
  country: string | null;
  subdivision: string | null;
  addressLine1: string | null;
  addressLine2: string | null;
  city: string | null;
  postalCode: string | null;
  officialEmail: string | null;
  officialPhone: string | null;
  website: string | null;
  businessNumber: string | null;
  businessNumberApplicability: string;
  federalTaxNumber: string | null;
  federalTaxApplicability: string;
  provincialTaxNumber: string | null;
  provincialTaxApplicability: string;
  referenceCurrency: string | null;
  representativeName: string | null;
  representativeTitle: string | null;
  representativeEmail: string | null;
  authorizedSignatoryName: string | null;
  authorizedSignatoryTitle: string | null;
  authorizedSignatoryEmail: string | null;
  provenance: string;
  contentHash: string;
  verifiedAt?: string | null;
};
type Issuer = { id: string; code: string; versions: Version[] };

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7" };
/** Valeurs techniques conservées (UNSPECIFIED, APPLICABLE, NOT_APPLICABLE), libellés en français. */
const APPLICABILITY: [string, string][] = [
  ["UNSPECIFIED", "À préciser"],
  ["APPLICABLE", "Inscrit"],
  ["NOT_APPLICABLE", "Non inscrit (exempté)"],
];
const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  DRAFT: { label: "Brouillon", color: C.amber, bg: C.amberSoft },
  VERIFIED: { label: "Vérifiée", color: C.green, bg: C.greenSoft },
  ARCHIVED: { label: "Archivée", color: C.muted, bg: "#F1F3F5" },
};
const card: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18 };
const inputStyle = (disabled: boolean): React.CSSProperties => ({ marginTop: 4, width: "100%", padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14, color: C.text, background: disabled ? C.bg : C.card });
const btn = (primary: boolean, disabled: boolean): React.CSSProperties => ({ padding: "8px 14px", borderRadius: 4, border: primary ? "none" : `1px solid ${C.border}`, background: primary ? C.red : C.card, color: primary ? "#FFFFFF" : C.text, fontWeight: 600, fontSize: 14, cursor: disabled ? "not-allowed" : "pointer", opacity: disabled ? 0.6 : 1 });
const phone = (raw: string | null) => {
  const d = (raw ?? "").replace(/\D/g, "");
  const t = d.length === 11 && d.startsWith("1") ? d.slice(1) : d;
  return t.length === 10 ? `${t.slice(0, 3)} ${t.slice(3, 6)}-${t.slice(6)}` : raw ?? "";
};

export default function LegalIssuerPage() {
  const [issuers, setIssuers] = useState<Issuer[]>([]);
  const [selected, setSelected] = useState<Version>();
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState("");
  const load = useCallback(async (id?: string) => {
    const { data } = await api.get("/admin/v1/commercial/legal-issuers");
    setIssuers(data);
    const versions = (data as Issuer[]).flatMap((issuer) => issuer.versions);
    setSelected(versions.find((version) => version.id === id) ?? versions.find((v) => v.status === "DRAFT") ?? versions[0]);
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function action(run: () => Promise<{ data: Version }>, success: string) {
    setBusy(true);
    setMessage("");
    try {
      const { data } = await run();
      await load(data.id);
      setReason("");
      setMessage(success);
    } catch (error) {
      setMessage((error as { response?: { data?: { message?: string } } }).response?.data?.message ?? "Action impossible.");
    } finally {
      setBusy(false);
    }
  }

  // La version en vigueur dans les offres : la vérifiée la plus récente.
  const allVersions = issuers.flatMap((issuer) => issuer.versions);
  const current = allVersions
    .filter((v) => v.status === "VERIFIED")
    .sort((a, b) => (b.verifiedAt ?? "").localeCompare(a.verifiedAt ?? "") || b.versionNumber - a.versionNumber)[0];
  const editable = selected?.status === "DRAFT";

  const field = (key: keyof Version, value: string) => setSelected((cur) => (cur ? { ...cur, [key]: value || null } : cur));
  const input = (label: string, key: keyof Version, hint?: string) => (
    <label style={{ fontSize: 13, color: C.muted }}>
      {label}
      <input style={inputStyle(!editable)} value={String(selected?.[key] ?? "")} disabled={!editable} onChange={(e) => field(key, e.target.value)} />
      {hint && <span style={{ fontSize: 11, color: C.faint }}>{hint}</span>}
    </label>
  );
  const selectApplicability = (label: string, key: keyof Version) => (
    <label style={{ fontSize: 13, color: C.muted }}>
      {label}
      <select style={inputStyle(!editable)} value={String(selected?.[key] ?? "UNSPECIFIED")} disabled={!editable} onChange={(e) => field(key, e.target.value)}>
        {APPLICABILITY.map(([value, text]) => (
          <option key={value} value={value}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
  const group = (title: string, children: React.ReactNode) => (
    <fieldset style={{ border: `1px solid ${C.border}`, borderRadius: 6, padding: "12px 14px 14px", margin: 0 }}>
      <legend style={{ padding: "0 6px", fontSize: 13, fontWeight: 700, color: C.text }}>{title}</legend>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 12 }}>{children}</div>
    </fieldset>
  );
  const payload = () =>
    selected && {
      lockVersion: selected.lockVersion,
      legalName: selected.legalName,
      tradeName: selected.tradeName || undefined,
      legalForm: selected.legalForm || undefined,
      country: selected.country || undefined,
      subdivision: selected.subdivision || undefined,
      addressLine1: selected.addressLine1 || undefined,
      addressLine2: selected.addressLine2 || undefined,
      city: selected.city || undefined,
      postalCode: selected.postalCode || undefined,
      officialEmail: selected.officialEmail || undefined,
      officialPhone: selected.officialPhone || undefined,
      website: selected.website || undefined,
      businessNumber: selected.businessNumber || undefined,
      businessNumberApplicability: selected.businessNumberApplicability,
      federalTaxNumber: selected.federalTaxNumber || undefined,
      federalTaxApplicability: selected.federalTaxApplicability,
      provincialTaxNumber: selected.provincialTaxNumber || undefined,
      provincialTaxApplicability: selected.provincialTaxApplicability,
      referenceCurrency: selected.referenceCurrency || undefined,
      representativeName: selected.representativeName || undefined,
      representativeTitle: selected.representativeTitle || undefined,
      representativeEmail: selected.representativeEmail || undefined,
      authorizedSignatoryName: selected.authorizedSignatoryName || undefined,
      authorizedSignatoryTitle: selected.authorizedSignatoryTitle || undefined,
      authorizedSignatoryEmail: selected.authorizedSignatoryEmail || undefined,
      provenance: selected.provenance,
    };
  const s = selected;
  const ids = s
    ? [
        s.businessNumberApplicability === "APPLICABLE" && s.businessNumber ? `NEQ ${s.businessNumber}` : "",
        s.federalTaxApplicability === "APPLICABLE" && s.federalTaxNumber ? `TPS ${s.federalTaxNumber}` : "",
        s.provincialTaxApplicability === "APPLICABLE" && s.provincialTaxNumber ? `TVQ ${s.provincialTaxNumber}` : "",
      ].filter(Boolean)
    : [];

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 1300, margin: "0 auto", display: "grid", gap: 16 }}>
          <header>
            <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Administration commerciale</p>
            <h1 style={{ margin: "4px 0 0", fontSize: 26, fontWeight: 700, color: C.text }}>Émetteur légal</h1>
            <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 900 }}>
              L’identité légale de CORO imprimée sur chaque offre de service et chaque facture : nom, adresse, numéros NEQ, TPS et TVQ, signataire. Seule la version vérifiée la plus récente est utilisée ; pour modifier, préparez une nouvelle version puis vérifiez-la.
            </p>
          </header>
          {message && <p role="status" style={{ margin: 0, padding: 10, borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, fontSize: 14 }}>{message}</p>}
          {issuers.length === 0 && (
            <button style={btn(true, busy)} disabled={busy} onClick={() => void action(() => api.post("/admin/v1/commercial/legal-issuers/coro-draft"), "Brouillon CORO préparé.")}>
              Préparer le brouillon CORO
            </button>
          )}
          <div style={{ display: "grid", gridTemplateColumns: "minmax(220px, 260px) 1fr", gap: 16, alignItems: "start" }}>
            <aside style={card} aria-label="Versions">
              {issuers.map((issuer) => (
                <div key={issuer.id}>
                  <strong style={{ color: C.text }}>{issuer.code}</strong>
                  {issuer.versions.map((version) => {
                    const st = STATUS[version.status] ?? STATUS.ARCHIVED;
                    const active = version.id === selected?.id;
                    return (
                      <button
                        key={version.id}
                        onClick={() => setSelected(version)}
                        style={{ display: "block", width: "100%", textAlign: "left", marginTop: 8, padding: "8px 10px", borderRadius: 4, border: `1px solid ${active ? C.red : C.border}`, background: active ? "#FDF2F1" : C.card, cursor: "pointer" }}
                      >
                        <span style={{ fontWeight: 600, color: C.text }}>Version {version.versionNumber}</span>
                        <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, padding: "1px 6px", borderRadius: 4, color: st.color, background: st.bg }}>{st.label}</span>
                        {current?.id === version.id && <div style={{ fontSize: 11, color: C.green, marginTop: 2 }}>En vigueur dans les offres</div>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </aside>
            {s && (
              <section style={{ ...card, display: "grid", gap: 14 }}>
                {s.status !== "DRAFT" && (
                  <p style={{ margin: 0, fontSize: 13, color: C.muted }}>
                    Version {s.versionNumber} en lecture seule. Pour la modifier, utilisez « Préparer une nouvelle version ».
                  </p>
                )}
                {group("Identité", <>{input("Nom légal", "legalName")}{input("Nom commercial", "tradeName")}{input("Forme juridique", "legalForm")}{input("Devise", "referenceCurrency")}</>)}
                {group("Adresse", <>{input("Adresse", "addressLine1")}{input("Complément d’adresse", "addressLine2")}{input("Ville", "city")}{input("Province", "subdivision")}{input("Code postal", "postalCode")}{input("Pays (code à 2 lettres)", "country", "CA pour le Canada")}</>)}
                {group("Coordonnées", <>{input("Courriel officiel", "officialEmail")}{input("Téléphone officiel", "officialPhone")}{input("Site Web", "website")}</>)}
                {group("Numéros d’inscription", <>{selectApplicability("Numéro d’entreprise du Québec (NEQ)", "businessNumberApplicability")}{input("NEQ", "businessNumber")}{selectApplicability("TPS (fédérale)", "federalTaxApplicability")}{input("Numéro de TPS", "federalTaxNumber")}{selectApplicability("TVQ (Québec)", "provincialTaxApplicability")}{input("Numéro de TVQ", "provincialTaxNumber")}</>)}
                {group("Représentant et signataire", <>{input("Représentant", "representativeName")}{input("Titre du représentant", "representativeTitle")}{input("Courriel du représentant", "representativeEmail")}{input("Signataire autorisé", "authorizedSignatoryName")}{input("Titre du signataire", "authorizedSignatoryTitle")}{input("Courriel du signataire", "authorizedSignatoryEmail")}</>)}

                <div style={{ background: C.bg, border: `1px solid ${C.border}`, borderRadius: 6, padding: 14 }}>
                  <p style={{ margin: "0 0 6px", fontSize: 11, textTransform: "uppercase", letterSpacing: 0.8, color: C.muted }}>Aperçu sur l’offre de service</p>
                  <strong style={{ color: C.text }}>{s.tradeName || s.legalName}</strong>
                  <div style={{ fontSize: 13, color: C.text }}>{s.legalName}</div>
                  <div style={{ fontSize: 13, color: C.text }}>{[s.addressLine1, s.addressLine2, s.city, s.subdivision, s.postalCode].filter(Boolean).join(", ")}</div>
                  <div style={{ fontSize: 13, color: C.text }}>{[s.officialEmail, phone(s.officialPhone), s.website].filter(Boolean).join(" · ")}</div>
                  {ids.length > 0 && <div style={{ fontSize: 12, color: C.muted }}>{ids.join(" · ")}</div>}
                  <div style={{ fontSize: 12, color: C.muted, marginTop: 6 }}>Signataire : {s.authorizedSignatoryName || "—"}{s.authorizedSignatoryTitle ? `, ${s.authorizedSignatoryTitle}` : ""}</div>
                </div>

                <details>
                  <summary style={{ cursor: "pointer", fontSize: 13, color: C.muted }}>Informations avancées</summary>
                  <p style={{ fontSize: 12, color: C.muted, margin: "6px 0 0" }}>
                    Provenance : {s.provenance}
                    <br />
                    <span style={{ fontFamily: "monospace" }}>SHA-256 : {s.contentHash}</span>
                  </p>
                </details>

                {(s.status === "DRAFT" || s.status === "VERIFIED") && (
                  <label style={{ fontSize: 13, color: C.muted }}>
                    Raison (obligatoire pour vérifier ou archiver)
                    <input style={inputStyle(false)} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="ex. Nouvelle adresse du siège" />
                  </label>
                )}
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {s.status === "DRAFT" && (
                    <>
                      <button style={btn(false, busy)} disabled={busy} onClick={() => void action(() => api.patch(`/admin/v1/commercial/legal-issuers/versions/${s.id}`, payload()), "Brouillon enregistré.")}>
                        Enregistrer
                      </button>
                      <button style={btn(true, busy || !reason.trim())} disabled={busy || !reason.trim()} onClick={() => void action(() => api.post(`/admin/v1/commercial/legal-issuers/versions/${s.id}/verify`, { lockVersion: s.lockVersion, reason: reason.trim() }), "Version vérifiée : elle est maintenant utilisée dans les offres.")}>
                        Vérifier explicitement
                      </button>
                    </>
                  )}
                  {s.status === "VERIFIED" && (
                    <>
                      <button style={btn(true, busy)} disabled={busy} onClick={() => void action(() => api.post("/admin/v1/commercial/legal-issuers/CORO/revisions"), "Nouvelle version préparée : modifiez-la puis vérifiez-la.")}>
                        Préparer une nouvelle version
                      </button>
                      <button style={btn(false, busy || !reason.trim())} disabled={busy || !reason.trim()} onClick={() => void action(() => api.post(`/admin/v1/commercial/legal-issuers/versions/${s.id}/archive`, { lockVersion: s.lockVersion, reason: reason.trim() }), "Version archivée.")}>
                        Archiver
                      </button>
                    </>
                  )}
                </div>
                <p style={{ margin: 0, fontSize: 11, color: C.faint }}>Valeurs techniques : UNSPECIFIED (à préciser), APPLICABLE (inscrit), NOT_APPLICABLE (non inscrit).</p>
              </section>
            )}
          </div>
        </div>
      </main>
    </AppLayout>
  );
}
