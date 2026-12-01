"use client";

import Link from "next/link";
import { FormEvent, useEffect, useMemo, useState } from "react";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";

type Language = "FR" | "EN";
type Status = "ACTIVE" | "CONVERTED" | "DISQUALIFIED";
type Prospect = {
  id: string;
  reference: string;
  legalName: string;
  displayName: string;
  preferredLanguage: Language;
  country: string;
  contactName: string | null;
  contactTitle: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  status: Status;
  disqualificationReason?: string | null;
  disqualifiedAt?: string | null;
  convertedOrganizationId?: string | null;
  createdByDisplayName?: string | null;
  createdAt: string;
  updatedAt: string;
  _count?: { proposals: number; simulationWorkspaces: number };
  proposals?: Array<{ status: string; revisions: Array<{ status: string; annualRecurringEquivalentMinor: string | null }> }>;
  webAIRequests?: Array<{ requestType: string; createdAt: string }>;
};
type ProspectProposal = {
  id: string;
  reference: string;
  title: string;
  status: string;
  revisions: Array<{ revisionNumber: number; status: string }>;
};
type ProspectWorkspace = {
  id: string;
  reference: string;
  title: string;
  status: string;
  updatedAt: string;
  conversions: Array<{
    proposal: { id: string; reference: string; status: string };
  }>;
};
type WebRequest = {
  id: string;
  requestType: string;
  sector: string | null;
  buildingCount: number | null;
  estimatedUsers: number | null;
  primaryNeed: string | null;
  interestedModules: string[];
  timeline: string | null;
  marketingConsent: boolean;
  createdAt: string;
};
type ProspectDetailModel = Omit<Prospect, "proposals" | "webAIRequests"> & {
  proposals: ProspectProposal[];
  simulationWorkspaces: ProspectWorkspace[];
  webAIRequests?: WebRequest[];
  convertedOrganization?: { id: string; name: string } | null;
};
type ProspectForm = {
  reference: string;
  legalName: string;
  displayName: string;
  preferredLanguage: Language;
  country: string;
  contactName: string;
  contactTitle: string;
  contactEmail: string;
  contactPhone: string;
};
const emptyForm: ProspectForm = {
  reference: "",
  legalName: "",
  displayName: "",
  preferredLanguage: "FR",
  country: "CA",
  contactName: "",
  contactTitle: "",
  contactEmail: "",
  contactPhone: "",
};
const statusLabels: Record<Status, string> = {
  ACTIVE: "Actif",
  CONVERTED: "Devenu client",
  DISQUALIFIED: "Écarté",
};
const STATUS_STYLE: Record<Status, { color: string; bg: string }> = {
  ACTIVE: { color: "#1D6FB8", bg: "#EAF2FB" },
  CONVERTED: { color: "#1E8449", bg: "#EAF7EF" },
  DISQUALIFIED: { color: "#6C757D", bg: "#F1F3F5" },
};
const REVISION_LABELS: Record<string, string> = {
  DRAFT: "Proposition en brouillon",
  INTERNAL_REVIEW: "Proposition en revue",
  READY: "Proposition prête",
  SENT: "Proposition envoyée",
  ACCEPTED: "Proposition acceptée",
  REJECTED: "Proposition refusée",
  SUPERSEDED: "Proposition remplacée",
  CANCELLED: "Proposition annulée",
};
const REQUEST_LABELS: Record<string, string> = { DEMO: "Démonstration", QUOTE: "Devis", CONTACT: "Prise de contact", PARTNERSHIP: "Partenariat" };
type Source = "SOPHIE" | "SIMULATOR" | "MANUAL";
const sourceOf = (p: Pick<Prospect, "reference">): Source => (p.reference.startsWith("WEB-") ? "SOPHIE" : p.reference.startsWith("SIM-") ? "SIMULATOR" : "MANUAL");
const SOURCE_LABELS: Record<Source, string> = { SOPHIE: "Sophie (site web)", SIMULATOR: "Simulateur", MANUAL: "Saisie manuelle" };
const optional = (value: string) => value.trim() || undefined;
const day = (iso: string) => new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" });
const money = (minor: string | null | undefined) => (minor ? (Number(minor) / 100).toLocaleString("fr-CA", { style: "currency", currency: "CAD", maximumFractionDigits: 0 }) : null);

const C = { bg: "#F8F9FA", card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD" };
const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, padding: 18, minWidth: 0 };
const primary: React.CSSProperties = { display: "inline-block", padding: "8px 14px", borderRadius: 4, background: C.red, color: "#FFF", fontSize: 14, fontWeight: 700, textDecoration: "none", border: 0, cursor: "pointer" };
const secondary: React.CSSProperties = { display: "inline-block", padding: "8px 14px", borderRadius: 4, background: C.card, color: C.text, fontSize: 14, fontWeight: 600, textDecoration: "none", border: `1px solid ${C.border}`, cursor: "pointer" };
const inputStyle: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14, fontWeight: 400, color: C.text, background: C.card };
const labelStyle: React.CSSProperties = { fontSize: 13, fontWeight: 600, color: C.text };

function stageOf(p: Prospect): string {
  const rev = p.proposals?.[0]?.revisions[0];
  if (rev) {
    const value = money(rev.annualRecurringEquivalentMinor);
    return `${REVISION_LABELS[rev.status] ?? rev.status}${value ? ` · ${value} / an` : ""}`;
  }
  if (p._count?.simulationWorkspaces) return "Configuration en cours";
  return "Aucune offre encore";
}

export default function ProspectsPage() {
  const [items, setItems] = useState<Prospect[]>([]);
  const [selected, setSelected] = useState<ProspectDetailModel>();
  const [form, setForm] = useState<ProspectForm>(emptyForm);
  const [mode, setMode] = useState<"LIST" | "CREATE" | "EDIT">("LIST");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<Status | "ALL">("ACTIVE");
  const [sourceFilter, setSourceFilter] = useState<Source | "ALL">("ALL");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  async function load(selectId?: string) {
    const response = await api.get("/admin/v1/commercial/prospects");
    const prospects: Prospect[] = Array.isArray(response.data) ? response.data : (response.data?.items ?? []);
    setItems(prospects);
    if (selectId) await selectProspect(selectId);
  }
  async function selectProspect(id: string) {
    try {
      const response = await api.get(`/admin/v1/commercial/prospects/${id}`);
      setSelected(response.data as ProspectDetailModel);
      window.history.replaceState(null, "", `/admin/commercial/prospects?selected=${id}`);
    } catch {
      setMessage("Impossible de charger la fiche commerciale du prospect.");
    }
  }
  useEffect(() => {
    // Initial synchronization with the server-owned Prospect index.
    const selectedId = new URLSearchParams(window.location.search).get("selected");
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void load(selectedId ?? undefined)
      .catch(() => setMessage("Impossible de charger les prospects."))
      .finally(() => setLoading(false));
    // The initial URL selection is intentionally read once on mount.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const counts = useMemo(() => {
    const c: Record<Status | "ALL", number> = { ACTIVE: 0, CONVERTED: 0, DISQUALIFIED: 0, ALL: items.length };
    for (const p of items) c[p.status] += 1;
    return c;
  }, [items]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase("fr-CA");
    return items.filter(
      (prospect) =>
        (statusFilter === "ALL" || prospect.status === statusFilter) &&
        (sourceFilter === "ALL" || sourceOf(prospect) === sourceFilter) &&
        (!needle || [prospect.displayName, prospect.legalName, prospect.reference, prospect.contactName ?? "", prospect.contactEmail ?? ""].some((value) => value.toLocaleLowerCase("fr-CA").includes(needle))),
    );
  }, [items, query, statusFilter, sourceFilter]);

  function beginCreate() {
    setForm(emptyForm);
    setSelected(undefined);
    setMode("CREATE");
    setMessage("");
  }
  function beginEdit(prospect: Pick<Prospect, "reference" | "legalName" | "displayName" | "preferredLanguage" | "country" | "contactName" | "contactTitle" | "contactEmail" | "contactPhone">) {
    setForm({
      reference: prospect.reference,
      legalName: prospect.legalName,
      displayName: prospect.displayName,
      preferredLanguage: prospect.preferredLanguage,
      country: prospect.country,
      contactName: prospect.contactName ?? "",
      contactTitle: prospect.contactTitle ?? "",
      contactEmail: prospect.contactEmail ?? "",
      contactPhone: prospect.contactPhone ?? "",
    });
    setMode("EDIT");
    setMessage("");
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setMessage("");
    const body = {
      ...(mode === "CREATE" ? { reference: form.reference.trim() } : {}),
      legalName: form.legalName.trim(),
      displayName: form.displayName.trim(),
      preferredLanguage: form.preferredLanguage,
      country: form.country,
      contactName: optional(form.contactName),
      contactTitle: optional(form.contactTitle),
      contactEmail: optional(form.contactEmail),
      contactPhone: optional(form.contactPhone),
    };
    try {
      const response = mode === "CREATE" ? await api.post("/admin/v1/commercial/prospects", body) : await api.patch(`/admin/v1/commercial/prospects/${selected!.id}`, body);
      await load(response.data.id);
      setMode("LIST");
      setMessage(mode === "CREATE" ? "Prospect créé avec succès." : "Prospect mis à jour.");
    } catch (error) {
      setMessage(errorText(error, "Le prospect n’a pas pu être enregistré."));
    } finally {
      setBusy(false);
    }
  }
  async function changeStatus(action: "disqualify" | "reactivate", reason: string) {
    if (!selected || busy) return false;
    setBusy(true);
    setMessage("");
    try {
      await api.post(`/admin/v1/commercial/prospects/${selected.id}/${action}`, { reason });
      await load(selected.id);
      setMessage(action === "disqualify" ? "Prospect écarté. Il reste consultable dans le filtre « Écartés »." : "Prospect réactivé.");
      return true;
    } catch (error) {
      setMessage(errorText(error, "Le changement n’a pas pu être enregistré."));
      return false;
    } finally {
      setBusy(false);
    }
  }

  return (
    <AppLayout>
      <main style={{ background: C.bg, minHeight: "100%", padding: "24px 24px 40px" }}>
        <div style={{ maxWidth: 2200, margin: "0 auto", display: "grid", gap: 16 }}>
          <header style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: 12 }}>
            <div>
              <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, color: C.text }}>Dossiers commerciaux</h1>
              <p style={{ margin: "6px 0 0", fontSize: 14, color: C.muted, maxWidth: 900 }}>
                Tous tes prospects : d’où ils viennent, où en est leur offre et ce qu’ils ont demandé. Un prospect devient client lors de l’activation de son contrat.
              </p>
            </div>
            <button type="button" onClick={beginCreate} style={primary}>
              Nouveau prospect
            </button>
          </header>
          {message && (
            <p role="status" style={{ margin: 0, padding: "10px 14px", borderRadius: 6, background: C.card, border: `1px solid ${C.border}`, fontSize: 14, color: C.text }}>
              {message}
            </p>
          )}
          {mode !== "LIST" && <ProspectEditor form={form} setForm={setForm} editing={mode === "EDIT"} busy={busy} onSubmit={submit} onCancel={() => setMode("LIST")} />}
          {mode === "LIST" && (
            <div style={{ display: "grid", gap: 16, gridTemplateColumns: "minmax(0, 1.25fr) minmax(min(100%, 420px), 1fr)", alignItems: "start" }} className="prospects-grid">
              <section style={{ ...box, display: "grid", gap: 12 }}>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }} role="group" aria-label="Filtrer par statut">
                  {(["ACTIVE", "CONVERTED", "DISQUALIFIED", "ALL"] as const).map((s) => (
                    <button key={s} type="button" aria-pressed={statusFilter === s} onClick={() => setStatusFilter(s)} style={{ padding: "6px 12px", borderRadius: 4, fontSize: 13, fontWeight: 600, cursor: "pointer", border: `1px solid ${statusFilter === s ? C.red : C.border}`, background: statusFilter === s ? "#FDEDEC" : C.card, color: statusFilter === s ? C.red : C.text }}>
                      {s === "ALL" ? "Tous" : s === "ACTIVE" ? "Actifs" : s === "CONVERTED" ? "Devenus clients" : "Écartés"} ({counts[s]})
                    </button>
                  ))}
                </div>
                <div style={{ display: "grid", gap: 10, gridTemplateColumns: "minmax(0, 2fr) minmax(0, 1fr)" }}>
                  <label style={labelStyle}>
                    Rechercher
                    <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Nom ou référence, contact, courriel" style={inputStyle} />
                  </label>
                  <label style={labelStyle}>
                    Provenance
                    <select value={sourceFilter} onChange={(e) => setSourceFilter(e.target.value as Source | "ALL")} style={inputStyle}>
                      <option value="ALL">Toutes</option>
                      <option value="SOPHIE">{SOURCE_LABELS.SOPHIE}</option>
                      <option value="MANUAL">{SOURCE_LABELS.MANUAL}</option>
                      <option value="SIMULATOR">{SOURCE_LABELS.SIMULATOR}</option>
                    </select>
                  </label>
                </div>
                <ul style={{ listStyle: "none", margin: 0, padding: 0, border: `1px solid ${C.border}`, borderRadius: 6 }}>
                  {filtered.map((prospect) => {
                    const on = selected?.id === prospect.id;
                    const st = STATUS_STYLE[prospect.status];
                    return (
                      <li key={prospect.id} style={{ borderBottom: "1px solid #F1F3F5" }}>
                        <button type="button" onClick={() => void selectProspect(prospect.id)} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) auto", gap: 12, width: "100%", textAlign: "left", padding: "10px 14px", border: 0, cursor: "pointer", background: on ? "#FDEDEC" : "transparent", borderLeft: `3px solid ${on ? C.red : "transparent"}` }}>
                          <span style={{ minWidth: 0 }}>
                            <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: C.text }}>{prospect.displayName}</span>
                            <span style={{ display: "block", fontSize: 12, color: C.muted }}>
                              {prospect.contactName ? `${prospect.contactName} · ` : ""}
                              {prospect.reference}
                            </span>
                            <span style={{ display: "block", fontSize: 12, color: C.text, marginTop: 2 }}>{stageOf(prospect)}</span>
                          </span>
                          <span style={{ textAlign: "right", display: "grid", gap: 4, justifyItems: "end", alignContent: "start" }}>
                            <span style={{ fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 4, color: st.color, background: st.bg }}>{statusLabels[prospect.status]}</span>
                            <span style={{ fontSize: 11, color: C.muted }}>{SOURCE_LABELS[sourceOf(prospect)]}</span>
                            <span style={{ fontSize: 11, color: C.faint }}>{day(prospect.createdAt)}</span>
                          </span>
                        </button>
                      </li>
                    );
                  })}
                  {!loading && !items.length && (
                    <li style={{ padding: 24, textAlign: "center" }}>
                      <p style={{ margin: 0, fontWeight: 600, color: C.text }}>Aucun prospect pour le moment.</p>
                      <p style={{ margin: "6px 0 12px", fontSize: 13, color: C.muted }}>Créez un prospect pour préparer une configuration commerciale ou une proposition. Les demandes reçues par Sophie apparaissent ici automatiquement.</p>
                      <button type="button" onClick={beginCreate} style={primary}>
                        Nouveau prospect
                      </button>
                    </li>
                  )}
                  {!loading && items.length > 0 && !filtered.length && <li style={{ padding: 14, fontSize: 13, color: C.muted }}>Aucun résultat pour ces filtres.</li>}
                  {loading && <li style={{ padding: 14, fontSize: 13, color: C.muted }}>Chargement…</li>}
                </ul>
              </section>
              {selected ? (
                <ProspectDetail key={selected.id} prospect={selected} busy={busy} onEdit={() => beginEdit(selected)} onStatus={changeStatus} />
              ) : (
                <aside style={{ ...box, borderStyle: "dashed", color: C.muted, fontSize: 14, textAlign: "center", padding: 32 }}>Sélectionnez un prospect pour consulter sa fiche et préparer une offre.</aside>
              )}
            </div>
          )}
        </div>
        <style>{`@media (max-width: 1100px) { .prospects-grid { grid-template-columns: minmax(0, 1fr) !important; } }`}</style>
      </main>
    </AppLayout>
  );
}

function errorText(error: unknown, fallback: string) {
  const detail = (error as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(detail) ? detail.join(" ") : (detail ?? fallback);
}

function ProspectEditor({
  form,
  setForm,
  editing,
  busy,
  onSubmit,
  onCancel,
}: {
  form: ProspectForm;
  setForm: (form: ProspectForm) => void;
  editing: boolean;
  busy: boolean;
  onSubmit: (event: FormEvent) => void;
  onCancel: () => void;
}) {
  const field = (name: keyof ProspectForm, value: string) => setForm({ ...form, [name]: value });
  return (
    <form onSubmit={onSubmit} style={{ ...box, display: "grid", gap: 16, maxWidth: 1100 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: C.text }}>{editing ? "Modifier le prospect" : "Nouveau prospect"}</h2>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>Les coordonnées sont conservées sans envoyer de communication.</p>
      </div>
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 260px), 1fr))" }}>
        <Field label="Nom légal" required value={form.legalName} onChange={(v) => field("legalName", v)} />
        <Field label="Nom d’affichage" required value={form.displayName} onChange={(v) => field("displayName", v)} />
        <Field label="Référence" required disabled={editing} value={form.reference} onChange={(v) => field("reference", v)} />
        <label style={labelStyle}>
          Relation commerciale
          <select style={{ ...inputStyle, background: "#F1F3F5" }} disabled value="DIRECT">
            <option value="DIRECT">Direct</option>
          </select>
          <span style={{ display: "block", marginTop: 4, fontSize: 11, fontWeight: 400, color: C.muted }}>Confirmée lors de la préparation de l’offre.</span>
        </label>
        <label style={labelStyle}>
          Pays
          <select style={inputStyle} value={form.country} onChange={(e) => field("country", e.target.value)}>
            <option value="CA">Canada</option>
          </select>
        </label>
        <label style={labelStyle}>
          Langue
          <select style={inputStyle} value={form.preferredLanguage} onChange={(e) => field("preferredLanguage", e.target.value)}>
            <option value="FR">Français</option>
            <option value="EN">English</option>
          </select>
        </label>
        <Field label="Nom du contact" value={form.contactName} onChange={(v) => field("contactName", v)} />
        <Field label="Titre du contact" value={form.contactTitle} onChange={(v) => field("contactTitle", v)} />
        <Field label="Courriel" type="email" value={form.contactEmail} onChange={(v) => field("contactEmail", v)} />
        <Field label="Téléphone" type="tel" value={form.contactPhone} onChange={(v) => field("contactPhone", v)} />
      </div>
      <div style={{ display: "flex", gap: 8 }}>
        <button disabled={busy} style={{ ...primary, opacity: busy ? 0.6 : 1 }}>
          {busy ? "Enregistrement…" : "Enregistrer"}
        </button>
        <button type="button" onClick={onCancel} style={secondary}>
          Annuler
        </button>
      </div>
    </form>
  );
}
function Field({ label, value, onChange, required = false, disabled = false, type = "text" }: { label: string; value: string; onChange: (value: string) => void; required?: boolean; disabled?: boolean; type?: string }) {
  return (
    <label style={labelStyle}>
      {label}
      <input type={type} required={required} disabled={disabled} value={value} onChange={(event) => onChange(event.target.value)} style={{ ...inputStyle, background: disabled ? "#F1F3F5" : C.card }} />
    </label>
  );
}

function ProspectDetail({ prospect, busy, onEdit, onStatus }: { prospect: ProspectDetailModel; busy: boolean; onEdit: () => void; onStatus: (action: "disqualify" | "reactivate", reason: string) => Promise<boolean> }) {
  const offerUrl = `/admin/commercial/configurator?targetType=PROSPECT&prospectId=${encodeURIComponent(prospect.id)}&audience=DIRECT`;
  const [statusAction, setStatusAction] = useState<"disqualify" | "reactivate" | null>(null);
  const [reason, setReason] = useState("");
  const request = prospect.webAIRequests?.[0];
  const st = STATUS_STYLE[prospect.status];
  const rows: Array<[string, React.ReactNode]> = [
    ["Référence", prospect.reference],
    ["Provenance", `${SOURCE_LABELS[sourceOf(prospect)]} · ${day(prospect.createdAt)}`],
    ["Relation", "Direct pour la prochaine offre"],
    ["Pays", prospect.country === "CA" ? "Canada" : prospect.country],
    ["Langue", prospect.preferredLanguage === "FR" ? "Français" : "English"],
    ["Contact", [prospect.contactName, prospect.contactTitle].filter(Boolean).join(", ") || "—"],
    ["Courriel", prospect.contactEmail ? <a href={`mailto:${prospect.contactEmail}`} style={{ color: C.text }}>{prospect.contactEmail}</a> : "—"],
    ["Téléphone", prospect.contactPhone ? <a href={`tel:${prospect.contactPhone}`} style={{ color: C.text }}>{prospect.contactPhone}</a> : "—"],
  ];
  return (
    <aside style={{ ...box, display: "grid", gap: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "flex-start" }}>
        <div>
          <div style={{ fontSize: 12, color: C.muted }}>Fiche prospect</div>
          <h2 style={{ margin: "2px 0 0", fontSize: 20, fontWeight: 700, color: C.text }}>{prospect.displayName}</h2>
          {prospect.legalName !== prospect.displayName && <div style={{ fontSize: 13, color: C.muted }}>{prospect.legalName}</div>}
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: 4, color: st.color, background: st.bg }}>{statusLabels[prospect.status]}</span>
      </div>

      {prospect.status === "DISQUALIFIED" && (
        <p style={{ margin: 0, padding: 10, borderRadius: 6, background: "#F1F3F5", fontSize: 13, color: C.text }}>
          Écarté {prospect.disqualifiedAt ? `le ${day(prospect.disqualifiedAt)}` : ""} : {prospect.disqualificationReason ?? "raison non précisée"}.
        </p>
      )}
      {prospect.status === "CONVERTED" && prospect.convertedOrganization && (
        <p style={{ margin: 0, padding: 10, borderRadius: 6, background: "#EAF7EF", fontSize: 13, color: C.text }}>
          Devenu client : <Link href={`/admin/organizations/${prospect.convertedOrganization.id}`} style={{ color: "#1E8449", fontWeight: 600 }}>{prospect.convertedOrganization.name}</Link>
        </p>
      )}

      <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "6px 16px", margin: 0, fontSize: 14 }}>
        {rows.map(([k, v]) => (
          <div key={k} style={{ display: "contents" }}>
            <dt style={{ color: C.muted }}>{k}</dt>
            <dd style={{ margin: 0, color: C.text, minWidth: 0, overflowWrap: "anywhere" }}>{v}</dd>
          </div>
        ))}
      </dl>

      {request && (
        <section style={{ padding: 12, borderRadius: 6, background: "#FEF9E7", border: "1px solid #FAD7A0" }}>
          <h3 style={{ margin: "0 0 6px", fontSize: 14, fontWeight: 700, color: "#7D6608" }}>
            Demande reçue par Sophie · {REQUEST_LABELS[request.requestType] ?? request.requestType} · {day(request.createdAt)}
          </h3>
          <dl style={{ display: "grid", gridTemplateColumns: "auto 1fr", gap: "4px 14px", margin: 0, fontSize: 13, color: C.text }}>
            {(
              [
                ["Besoin", request.primaryNeed],
                ["Secteur", request.sector],
                ["Bâtiments", request.buildingCount?.toLocaleString("fr-CA")],
                ["Utilisateurs", request.estimatedUsers?.toLocaleString("fr-CA")],
                ["Modules", request.interestedModules.join(", ")],
                ["Échéancier", request.timeline],
                ["Infolettre", request.marketingConsent ? "Accepte les communications marketing" : "Pas de communications marketing"],
              ] as Array<[string, string | undefined | null]>
            )
              .filter(([, v]) => v)
              .map(([k, v]) => (
                <div key={k} style={{ display: "contents" }}>
                  <dt style={{ color: "#7D6608" }}>{k}</dt>
                  <dd style={{ margin: 0, overflowWrap: "anywhere" }}>{v}</dd>
                </div>
              ))}
          </dl>
        </section>
      )}

      <section style={{ borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Configurations commerciales</h3>
        {prospect.simulationWorkspaces.length ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {prospect.simulationWorkspaces.map((workspace) => (
              <li key={workspace.id} style={{ padding: 10, borderRadius: 6, border: `1px solid ${C.border}` }}>
                <div style={{ fontSize: 14, fontWeight: 600, color: C.text }}>{workspace.title}</div>
                <div style={{ fontSize: 12, color: C.muted }}>
                  {workspace.reference} · {workspace.status === "ACTIVE" ? "En cours" : "Archivée"} · modifiée le {day(workspace.updatedAt)}
                </div>
                <div style={{ marginTop: 6, display: "flex", gap: 12, fontSize: 13 }}>
                  <Link style={{ color: C.red, fontWeight: 600 }} href={`/admin/commercial/configurator?workspace=${encodeURIComponent(workspace.id)}`}>
                    Reprendre la configuration
                  </Link>
                  {workspace.conversions[0] && (
                    <Link style={{ color: C.text }} href={`/admin/commercial/proposals/${workspace.conversions[0].proposal.id}`}>
                      {workspace.conversions[0].proposal.reference}
                    </Link>
                  )}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune configuration existante.</p>
        )}
      </section>
      <section style={{ borderTop: `1px solid ${C.border}`, paddingTop: 12 }}>
        <h3 style={{ margin: "0 0 8px", fontSize: 15, fontWeight: 700, color: C.text }}>Propositions</h3>
        {prospect.proposals.length ? (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 6 }}>
            {prospect.proposals.map((proposal) => {
              const revision = proposal.revisions[0];
              return (
                <li key={proposal.id} style={{ padding: 10, borderRadius: 6, border: `1px solid ${C.border}` }}>
                  <Link style={{ fontSize: 14, fontWeight: 600, color: C.text }} href={`/admin/commercial/proposals/${proposal.id}`}>
                    {proposal.reference}
                  </Link>
                  <div style={{ fontSize: 12, color: C.muted }}>
                    {revision ? (REVISION_LABELS[revision.status] ?? revision.status) : proposal.status}
                    {revision ? ` · version ${revision.revisionNumber}` : ""}
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: C.muted }}>Aucune proposition enregistrée pour ce prospect.</p>
        )}
      </section>

      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {prospect.status === "ACTIVE" && (
          <Link href={offerUrl} style={primary}>
            {prospect.simulationWorkspaces.length ? "Créer une nouvelle configuration" : "Préparer une offre"}
          </Link>
        )}
        <Link href={`/admin/commercial/dossier/PROSPECT/${prospect.id}`} style={secondary}>
          Ouvrir le dossier commercial
        </Link>
        {prospect.status === "ACTIVE" && (
          <button type="button" onClick={onEdit} style={secondary}>
            Modifier
          </button>
        )}
        {prospect.status === "ACTIVE" && !statusAction && (
          <button type="button" onClick={() => setStatusAction("disqualify")} style={{ ...secondary, color: C.muted }}>
            Écarter
          </button>
        )}
        {prospect.status === "DISQUALIFIED" && !statusAction && (
          <button type="button" onClick={() => setStatusAction("reactivate")} style={secondary}>
            Réactiver
          </button>
        )}
      </div>
      {statusAction && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (await onStatus(statusAction, reason.trim())) {
              setStatusAction(null);
              setReason("");
            }
          }}
          style={{ padding: 12, borderRadius: 6, background: "#F8F9FA", border: `1px solid ${C.border}`, display: "grid", gap: 8 }}
        >
          <label style={labelStyle}>
            {statusAction === "disqualify" ? "Pourquoi écarter ce prospect ? (pas de budget, hors cible, doublon…)" : "Pourquoi le réactiver ?"}
            <input value={reason} onChange={(e) => setReason(e.target.value)} required minLength={3} maxLength={500} style={inputStyle} />
          </label>
          <p style={{ margin: 0, fontSize: 12, color: C.muted }}>Rien n’est supprimé : le prospect reste consultable et peut être réactivé.</p>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" disabled={busy || reason.trim().length < 3} style={{ ...primary, opacity: busy || reason.trim().length < 3 ? 0.6 : 1 }}>
              {statusAction === "disqualify" ? "Écarter le prospect" : "Réactiver le prospect"}
            </button>
            <button type="button" onClick={() => setStatusAction(null)} style={secondary}>
              Annuler
            </button>
          </div>
        </form>
      )}
    </aside>
  );
}
