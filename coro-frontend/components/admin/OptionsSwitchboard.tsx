"use client";

/**
 * Interrupteurs des options vendues à part (Sentinelle, Population, Network)
 * pour une organisation, ses clients et ses bâtiments. Un droit issu d’un
 * contrat est verrouillé (il suit le contrat : terme, renouvellement) ; les
 * essais et accès offerts se créent, se prolongent et se coupent ici, avec une
 * raison, et passent par le même moteur de droits que l’écran technique.
 */
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import api from "@/lib/api";

type Option = { code: string; label: string; priceNote: string; allowedScopes: string[] };
type Grant = {
  id: string;
  code: string;
  scope: "ORGANIZATION" | "CLIENT" | "SITE";
  clientId: string | null;
  buildingId: string | null;
  source: "CONTRACT" | "DISTRIBUTION" | "MANUAL_OVERRIDE" | "TRIAL" | "INTERNAL";
  lockVersion: number;
  revisionId: string | null;
  state: "ACTIVE" | "SCHEDULED" | "EXPIRED" | "DISABLED" | "SUSPENDED" | "REVOKED" | "UNKNOWN";
  effectiveFrom: string | null;
  effectiveUntil: string | null;
  reason: string | null;
  contract: null | {
    id: string;
    reference: string;
    title: string;
    status: string;
    termEndAt: string | null;
    renewalMode: string | null;
    renewalNoticeDays: number | null;
  };
};
type Matrix = {
  asOf: string;
  enforcementMode: "OFF" | "AUDIT" | "ENFORCE";
  organization: { id: string; name: string; commercialRelationship: "DIRECT" | "PARTNER" | "INTERNAL" | null } | null;
  options: Option[];
  clients: Array<{ id: string; name: string; buildings: Array<{ id: string; name: string }> }>;
  grants: Grant[];
};
type Target = { scope: Grant["scope"]; clientId: string | null; buildingId: string | null; label: string };
type Dialog =
  | { kind: "grant"; option: Option; target: Target }
  | { kind: "manage"; option: Option; target: Target; grant: Grant };

const C = { card: "#FFFFFF", border: "#DEE2E6", red: "#C0392B", text: "#2C3E50", muted: "#6C757D", faint: "#ADB5BD", green: "#1E7A46", greenSoft: "#E8F5EC", amber: "#B9770E", amberSoft: "#FEF5E7" };
const SOURCE_LABELS: Record<Grant["source"], string> = { CONTRACT: "Contrat", DISTRIBUTION: "Partenaire", MANUAL_OVERRIDE: "Offert", TRIAL: "Essai", INTERNAL: "Interne" };
const RENEWAL_LABELS: Record<string, string> = { NONE: "sans renouvellement", MANUAL: "renouvellement manuel", AUTO: "renouvellement automatique" };
const WARNING_LABELS: Record<string, string> = {
  NULL_RELATIONSHIP_TRIAL: "La relation commerciale de cette organisation n’est pas définie (fiche Organisation → Commercial).",
  SENTINELLE_ACTIVITY_OBSERVED: "Sentinelle est déjà utilisé ici : ce changement touche un usage réel.",
  CHILD_DISTRIBUTIONS_WILL_BECOME_INVALID: "Des accès redistribués par un partenaire deviendront invalides.",
};
const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("fr-CA", { day: "numeric", month: "short", year: "numeric" }) : "sans fin");
const isoDay = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (n: number) => isoDay(new Date(Date.now() + n * 86_400_000));
const errorText = (e: unknown) => {
  const m = (e as { response?: { data?: { message?: string | string[] } } }).response?.data?.message;
  return Array.isArray(m) ? m.join(" ") : (m ?? "L’opération n’a pas abouti.");
};

export default function OptionsSwitchboard({ organizationId }: { organizationId: string }) {
  const [data, setData] = useState<Matrix | null>(null);
  const [error, setError] = useState("");
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [notice, setNotice] = useState("");

  const load = useCallback(() => {
    api
      .get(`/admin/v1/capability-coverage/organizations/${organizationId}/options`)
      .then((r) => {
        setData(r.data);
        setError("");
      })
      .catch(() => setError("Impossible de charger les options de cette organisation."));
  }, [organizationId]);
  useEffect(() => {
    const t = setTimeout(load, 0);
    return () => clearTimeout(t);
  }, [load]);

  /** Droit propre à une cellule, et droit hérité d’un niveau supérieur. */
  const lookup = useCallback(
    (code: string, target: Target) => {
      const grants = (data?.grants ?? []).filter((g) => g.code === code);
      const own = grants.find((g) => g.scope === target.scope && g.clientId === target.clientId && g.buildingId === target.buildingId);
      const parents = grants.filter(
        (g) =>
          g.state === "ACTIVE" &&
          ((g.scope === "ORGANIZATION" && target.scope !== "ORGANIZATION") || (g.scope === "CLIENT" && target.scope === "SITE" && g.clientId === target.clientId)),
      );
      return { own, inherited: parents[0] };
    },
    [data],
  );

  const rows = useMemo(() => {
    if (!data?.organization) return [];
    const list: Array<Target & { depth: number }> = [{ scope: "ORGANIZATION", clientId: null, buildingId: null, label: `Toute l’organisation (${data.organization.name})`, depth: 0 }];
    for (const c of data.clients) {
      list.push({ scope: "CLIENT", clientId: c.id, buildingId: null, label: c.name, depth: 1 });
      for (const b of c.buildings) list.push({ scope: "SITE", clientId: c.id, buildingId: b.id, label: b.name, depth: 2 });
    }
    return list;
  }, [data]);

  if (error)
    return (
      <p role="alert" style={{ padding: 12, borderRadius: 6, background: "#FDEDEC", color: C.red }}>
        {error}
      </p>
    );
  if (!data) return <p style={{ color: C.muted }}>Chargement des options…</p>;

  const th: React.CSSProperties = { textAlign: "left", fontSize: 12, fontWeight: 600, color: C.muted, padding: "10px 12px", borderBottom: `1px solid ${C.border}`, background: "#F8F9FA" };
  const td: React.CSSProperties = { padding: "8px 12px", borderBottom: "1px solid #F1F3F5", fontSize: 13, color: C.text, verticalAlign: "middle" };

  return (
    <section style={{ background: C.card, border: `1px solid ${C.border}`, borderRadius: 6, marginBottom: 24 }}>
      <div style={{ padding: "14px 16px", borderBottom: `1px solid ${C.border}`, display: "flex", flexWrap: "wrap", gap: 12, justifyContent: "space-between", alignItems: "flex-start" }}>
        <div>
          <h2 style={{ margin: 0, fontSize: 17, color: C.text }}>Options de {data.organization?.name}</h2>
          <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted, maxWidth: 900 }}>
            Activez un essai ou un accès offert d’un clic, au niveau où l’option se vend (organisation, client ou bâtiment ; « — » : pas à ce niveau). Un accès issu d’un contrat suit le contrat (terme, renouvellement) et se gère dans le dossier commercial.
          </p>
        </div>
        <span style={{ fontSize: 12, fontWeight: 600, padding: "4px 10px", borderRadius: 4, background: data.enforcementMode === "ENFORCE" ? C.greenSoft : C.amberSoft, color: data.enforcementMode === "ENFORCE" ? C.green : C.amber }}>
          {data.enforcementMode === "ENFORCE" ? "Contrôle strict : les options coupées sont masquées au client" : "Mode observation : les interrupteurs sont enregistrés, rien n’est encore bloqué"}
        </span>
      </div>
      {notice && (
        <p role="status" style={{ margin: 0, padding: "10px 16px", fontSize: 13, color: C.green, background: C.greenSoft }}>
          {notice}
        </p>
      )}
      <div style={{ overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={th}>Organisation, client ou bâtiment</th>
              {data.options.map((o) => (
                <th key={o.code} style={th}>
                  {o.label}
                  <div style={{ fontWeight: 400, color: C.faint }}>{o.priceNote}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={`${row.scope}-${row.clientId}-${row.buildingId}`} style={{ background: row.depth === 0 ? "#FBFCFD" : undefined }}>
                <td style={{ ...td, paddingLeft: 12 + row.depth * 22, fontWeight: row.depth < 2 ? 700 : 400, color: row.depth === 2 ? C.muted : C.text }}>{row.label}</td>
                {data.options.map((o) => {
                  const { own, inherited } = lookup(o.code, row);
                  if (!o.allowedScopes.includes(row.scope) && !own)
                    return (
                      <td key={o.code} style={{ ...td, color: C.faint, fontSize: 12 }} title="Cette option ne se vend pas à ce niveau.">
                        {inherited ? `Hérité (${inherited.scope === "ORGANIZATION" ? "organisation" : "client"})` : "—"}
                      </td>
                    );
                  return (
                    <td key={o.code} style={td}>
                      <Cell option={o} own={own} inherited={inherited} onGrant={() => setDialog({ kind: "grant", option: o, target: row })} onManage={(g) => setDialog({ kind: "manage", option: o, target: row, grant: g })} />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data.clients.length === 0 && <p style={{ margin: 0, padding: 14, fontSize: 13, color: C.muted }}>Cette organisation n’a encore aucun client actif : seule la ligne « Toute l’organisation » est disponible.</p>}
      {dialog && (
        <SwitchDialog
          organizationId={organizationId}
          dialog={dialog}
          relationship={data.organization?.commercialRelationship ?? null}
          onClose={() => setDialog(null)}
          onDone={(msg) => {
            setDialog(null);
            setNotice(msg);
            load();
          }}
        />
      )}
    </section>
  );
}

function Toggle({ on, disabled, label, onClick }: { on: boolean; disabled?: boolean; label: string; onClick?: () => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
      style={{ width: 42, height: 24, borderRadius: 12, border: 0, padding: 2, cursor: disabled ? "not-allowed" : "pointer", background: on ? C.green : "#CED4DA", opacity: disabled ? 0.6 : 1, flex: "0 0 auto" }}
    >
      <span style={{ display: "block", width: 20, height: 20, borderRadius: 10, background: "#FFF", transform: on ? "translateX(18px)" : "none", transition: "transform .15s" }} />
    </button>
  );
}

function Cell({ option, own, inherited, onGrant, onManage }: { option: Option; own?: Grant; inherited?: Grant; onGrant: () => void; onManage: (g: Grant) => void }) {
  const activeOwn = own && own.state === "ACTIVE" ? own : undefined;
  if (activeOwn) {
    const locked = activeOwn.source === "CONTRACT" || activeOwn.source === "DISTRIBUTION";
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <Toggle on label={`${option.label} actif`} onClick={() => onManage(activeOwn)} />
        <button type="button" onClick={() => onManage(activeOwn)} style={{ border: 0, background: "none", padding: 0, textAlign: "left", cursor: "pointer" }}>
          <span style={{ display: "block", fontSize: 12, fontWeight: 700, color: locked ? C.text : C.green }}>
            {locked ? "🔒 " : ""}
            {SOURCE_LABELS[activeOwn.source]}
            {activeOwn.contract ? ` ${activeOwn.contract.reference}` : ""}
          </span>
          <span style={{ display: "block", fontSize: 11, color: C.muted }}>
            {activeOwn.contract ? `terme ${day(activeOwn.contract.termEndAt)}` : `jusqu’au ${day(activeOwn.effectiveUntil)}`}
          </span>
        </button>
      </div>
    );
  }
  if (inherited)
    return (
      <div style={{ display: "flex", gap: 8, alignItems: "center" }} title="Accès donné à un niveau supérieur : il couvre ce niveau.">
        <Toggle on disabled label={`${option.label} hérité`} />
        <span style={{ fontSize: 11, color: C.muted }}>Hérité ({inherited.scope === "ORGANIZATION" ? "organisation" : "client"})</span>
      </div>
    );
  return (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <Toggle on={false} label={`Activer ${option.label}`} onClick={onGrant} />
      {own && own.state !== "ACTIVE" && (
        <button type="button" onClick={() => onManage(own)} style={{ border: 0, background: "none", padding: 0, fontSize: 11, color: C.amber, cursor: "pointer", textAlign: "left" }}>
          {own.state === "EXPIRED" ? `${SOURCE_LABELS[own.source]} échu le ${day(own.effectiveUntil)}` : own.state === "DISABLED" ? `${SOURCE_LABELS[own.source]} désactivé` : own.state === "SCHEDULED" ? `Débute le ${day(own.effectiveFrom)}` : "Suspendu"}
        </button>
      )}
    </div>
  );
}

/** Règles du moteur de droits : un essai ou un accès offert dure 30 jours au plus ; une organisation interne reçoit un accès interne, sans fin. */
const MAX_TEMPORARY_DAYS = 30;
type Kind = "TRIAL" | "MANUAL_OVERRIDE" | "INTERNAL";
const KIND_CHOICES: Record<string, Array<[Kind, string]>> = {
  INTERNAL: [["INTERNAL", "Interne (sans date de fin)"]],
  DIRECT: [["TRIAL", "Essai"], ["MANUAL_OVERRIDE", "Offert"]],
  PARTNER: [["TRIAL", "Essai"], ["MANUAL_OVERRIDE", "Offert"]],
  NONE: [["TRIAL", "Essai"]],
};

function SwitchDialog({ organizationId, dialog, relationship, onClose, onDone }: { organizationId: string; dialog: Dialog; relationship: string | null; onClose: () => void; onDone: (msg: string) => void }) {
  const choices = KIND_CHOICES[relationship ?? "NONE"] ?? KIND_CHOICES.NONE;
  const [kind, setKind] = useState<Kind>(choices[0][0]);
  const [until, setUntil] = useState(addDays(MAX_TEMPORARY_DAYS));
  const [reason, setReason] = useState("");
  const [warnings, setWarnings] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const base = `/admin/v1/organizations/${organizationId}/entitlements`;
  const { option, target } = dialog;
  const grant = dialog.kind === "manage" ? dialog.grant : null;
  const locked = grant && (grant.source === "CONTRACT" || grant.source === "DISTRIBUTION");

  const [openedAt] = useState(() => Date.now());
  const nowIso = new Date(openedAt).toISOString();
  // Fin de journée, sans dépasser 30 jours après le début (règle du moteur).
  const endOf = (from: string | null) => {
    const end = new Date(`${until}T23:59:59`);
    const cap = new Date((from ? new Date(from).getTime() : openedAt) + MAX_TEMPORARY_DAYS * 86_400_000 - 60_000);
    return (end > cap ? cap : end).toISOString();
  };
  const createBody = (ack: string[]) => ({
    capabilityCode: option.code,
    scope: target.scope,
    clientId: target.clientId ?? undefined,
    buildingId: target.buildingId ?? undefined,
    enabled: true,
    ...(kind === "INTERNAL" ? {} : { distributable: false, effectiveUntil: endOf(null) }),
    effectiveFrom: new Date().toISOString(),
    reason: reason.trim(),
    acknowledgedWarningCodes: ack,
  });
  const temporary = kind !== "INTERNAL";
  const grantTemporary = grant ? grant.source === "TRIAL" || grant.source === "MANUAL_OVERRIDE" : temporary;
  const maxDate = grant && grantTemporary && grant.effectiveFrom ? isoDay(new Date(new Date(grant.effectiveFrom).getTime() + (MAX_TEMPORARY_DAYS - 1) * 86_400_000)) : addDays(MAX_TEMPORARY_DAYS);

  /** Aperçu du moteur de droits : affiche les avertissements à confirmer avant d’écrire. */
  const run = async (operation: string, send: (ack: string[]) => Promise<unknown>, previewExtra: Record<string, unknown>, message: string) => {
    setBusy(true);
    setError("");
    try {
      if (warnings === null) {
        const preview = await api.post(`${base}/preview`, { operation, reason: reason.trim(), ...previewExtra });
        const required: string[] = preview.data?.requiredConfirmations ?? [];
        if (required.length) {
          setWarnings(required);
          return;
        }
        await send([]);
      } else await send(warnings);
      onDone(message);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const grantNow = () =>
    run(
      kind === "TRIAL" ? "CREATE_TRIAL" : kind === "MANUAL_OVERRIDE" ? "CREATE_MANUAL_OVERRIDE" : "CREATE_INTERNAL",
      (ack) => api.post(`${base}/${kind === "TRIAL" ? "trials" : kind === "MANUAL_OVERRIDE" ? "manual-overrides" : "internal"}`, createBody(ack)),
      { ...createBody([]), source: kind },
      kind === "INTERNAL"
        ? `${option.label} activé (interne, sans fin) : ${target.label}.`
        : `${option.label} activé (${kind === "TRIAL" ? "essai" : "offert"}) jusqu’au ${day(endOf(null))} : ${target.label}.`,
    );
  const transition = (op: "DISABLE" | "ENABLE" | "CHANGE_DATES", path: string, extra: Record<string, unknown>, message: string) =>
    run(
      op,
      (ack) => api.post(`${base}/${grant!.id}/${path}`, { reason: reason.trim(), expectedLockVersion: grant!.lockVersion, expectedRevisionId: grant!.revisionId ?? undefined, acknowledgedWarningCodes: ack, ...extra }),
      { entitlementId: grant!.id, expectedLockVersion: grant!.lockVersion, expectedRevisionId: grant!.revisionId ?? undefined, ...extra },
      message,
    );

  const label: React.CSSProperties = { display: "block", fontSize: 13, fontWeight: 600, color: C.text, marginTop: 12 };
  const input: React.CSSProperties = { display: "block", width: "100%", boxSizing: "border-box", marginTop: 4, padding: "8px 10px", borderRadius: 4, border: `1px solid ${C.border}`, fontSize: 14 };
  const primary: React.CSSProperties = { padding: "9px 16px", borderRadius: 4, border: 0, background: C.red, color: "#FFF", fontWeight: 700, fontSize: 14, cursor: "pointer" };
  const secondary: React.CSSProperties = { padding: "9px 16px", borderRadius: 4, border: `1px solid ${C.border}`, background: C.card, color: C.text, fontWeight: 600, fontSize: 14, cursor: "pointer" };
  const reasonOk = reason.trim().length >= 3;

  return (
    <div role="dialog" aria-modal="true" aria-label={`${option.label} : ${target.label}`} style={{ position: "fixed", inset: 0, background: "rgba(20,30,40,.45)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 60, padding: 16 }}>
      <div style={{ width: "100%", maxWidth: 560, background: C.card, borderRadius: 8, padding: 22, boxShadow: "0 16px 48px rgba(0,0,0,.2)" }}>
        <h3 style={{ margin: 0, fontSize: 18, color: C.text }}>{option.label}</h3>
        <p style={{ margin: "4px 0 0", fontSize: 13, color: C.muted }}>{target.label}</p>

        {grant && (
          <div style={{ marginTop: 12, padding: 12, borderRadius: 6, background: "#F8F9FA", fontSize: 13, color: C.text }}>
            <strong>{SOURCE_LABELS[grant.source]}</strong>
            {grant.contract ? (
              <>
                {" "}
                {grant.contract.reference} · {grant.contract.title}
                <div style={{ color: C.muted, marginTop: 4 }}>
                  Fin du terme : {day(grant.contract.termEndAt)} · {RENEWAL_LABELS[grant.contract.renewalMode ?? "NONE"] ?? grant.contract.renewalMode}
                  {grant.contract.renewalNoticeDays ? ` · préavis ${grant.contract.renewalNoticeDays} j` : ""}
                </div>
              </>
            ) : (
              <div style={{ color: C.muted, marginTop: 4 }}>
                Du {day(grant.effectiveFrom)} au {day(grant.effectiveUntil)} · {grant.reason}
              </div>
            )}
          </div>
        )}

        {locked ? (
          <>
            <p style={{ margin: "12px 0 0", fontSize: 13, color: C.text }}>Cet accès vient d’un contrat : il suit son terme et son renouvellement. Pour le modifier ou y mettre fin, passez par le dossier commercial (avenant, résiliation ou renouvellement).</p>
            <div style={{ display: "flex", gap: 8, marginTop: 16 }}>
              <Link href={`/admin/commercial/dossier/ORGANIZATION/${organizationId}`} style={{ ...primary, textDecoration: "none" }}>
                Ouvrir le dossier commercial
              </Link>
              <button type="button" onClick={onClose} style={secondary}>
                Fermer
              </button>
            </div>
          </>
        ) : (
          <>
            {dialog.kind === "grant" && (
              <>
                <span style={label}>Type d’accès</span>
                <div style={{ display: "flex", gap: 8, marginTop: 4 }}>
                  {choices.map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={kind === k} onClick={() => { setKind(k); setWarnings(null); }} style={{ ...secondary, borderColor: kind === k ? C.red : C.border, color: kind === k ? C.red : C.text }}>
                      {l}
                    </button>
                  ))}
                </div>
                <p style={{ margin: "6px 0 0", fontSize: 12, color: C.muted }}>
                  {relationship === "INTERNAL"
                    ? "Organisation interne : l’accès est interne et n’a pas de date de fin."
                    : relationship
                      ? "Un essai ou un accès offert dure 30 jours au plus. Au-delà, l’option se vend par contrat."
                      : "Relation commerciale non définie : seul un essai de 30 jours au plus est possible. Définissez-la dans la fiche Organisation → Commercial."}
                </p>
              </>
            )}
            {((dialog.kind === "grant" && temporary) || (grant && grant.state !== "DISABLED" && grantTemporary)) && (
              <label style={label}>
                {dialog.kind === "grant" ? "Actif jusqu’au" : "Nouvelle date de fin"}
                <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 4 }}>
                  {[7, 14, 30].map((n) => (
                    <button key={n} type="button" onClick={() => { setUntil(addDays(n)); setWarnings(null); }} style={{ ...secondary, padding: "4px 10px", fontSize: 12 }}>
                      {n} j
                    </button>
                  ))}
                </div>
                <input type="date" value={until} min={addDays(1)} max={maxDate} onChange={(e) => { setUntil(e.target.value); setWarnings(null); }} style={input} />
              </label>
            )}
            <label style={label}>
              Raison (journal d’audit)
              <input value={reason} onChange={(e) => { setReason(e.target.value); setWarnings(null); }} placeholder={dialog.kind === "grant" ? "Ex. : pilote 30 jours, démo client" : "Ex. : fin du pilote, client sans suite"} style={input} maxLength={300} />
            </label>
            {warnings && warnings.length > 0 && (
              <div role="alert" style={{ marginTop: 12, padding: 10, borderRadius: 6, background: C.amberSoft, color: "#7E5109", fontSize: 13 }}>
                <strong>À confirmer :</strong>
                <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                  {warnings.map((w) => (
                    <li key={w}>{WARNING_LABELS[w] ?? w}</li>
                  ))}
                </ul>
              </div>
            )}
            {grant && grant.state === "EXPIRED" && grantTemporary && endOf(grant.effectiveFrom) <= nowIso && (
              <p style={{ margin: "12px 0 0", fontSize: 13, color: C.text }}>
                Cet essai a atteint sa durée maximale de 30 jours. Pour continuer, préparez une offre : à la signature, le contrat ouvre l’accès.
              </p>
            )}
            {error && (
              <p role="alert" style={{ margin: "12px 0 0", padding: 10, borderRadius: 6, background: "#FDEDEC", color: C.red, fontSize: 13 }}>
                {error}
              </p>
            )}
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 16 }}>
              {dialog.kind === "grant" && (
                <button type="button" disabled={busy || !reasonOk} onClick={grantNow} style={{ ...primary, opacity: busy || !reasonOk ? 0.6 : 1 }}>
                  {warnings?.length ? "Confirmer et activer" : "Activer"}
                </button>
              )}
              {grant && grant.state === "ACTIVE" && (
                <>
                  {grantTemporary && <button type="button" disabled={busy || !reasonOk} onClick={() => transition("CHANGE_DATES", "change-dates", { effectiveFrom: grant.effectiveFrom, effectiveUntil: endOf(grant.effectiveFrom) }, `${option.label} : nouvelle fin le ${day(endOf(grant.effectiveFrom))}.`)} style={{ ...secondary, opacity: busy || !reasonOk ? 0.6 : 1 }}>
                    {warnings?.length ? "Confirmer la date" : "Changer la date de fin"}
                  </button>}
                  <button type="button" disabled={busy || !reasonOk} onClick={() => transition("DISABLE", "disable", { effectiveFrom: new Date().toISOString() }, `${option.label} désactivé : ${target.label}.`)} style={{ ...primary, opacity: busy || !reasonOk ? 0.6 : 1 }}>
                    {warnings?.length ? "Confirmer et désactiver" : "Désactiver maintenant"}
                  </button>
                </>
              )}
              {grant && grant.state === "DISABLED" && (
                <button type="button" disabled={busy || !reasonOk} onClick={() => transition("ENABLE", "enable", { effectiveFrom: new Date().toISOString() }, `${option.label} réactivé : ${target.label}.`)} style={{ ...primary, opacity: busy || !reasonOk ? 0.6 : 1 }}>
                  Réactiver
                </button>
              )}
              {grant && grant.state === "EXPIRED" && grant.source !== "INTERNAL" && endOf(grant.effectiveFrom) > nowIso && (
                <button type="button" disabled={busy || !reasonOk} onClick={() => transition("CHANGE_DATES", "change-dates", { effectiveFrom: grant.effectiveFrom, effectiveUntil: endOf(grant.effectiveFrom) }, `${option.label} prolongé jusqu’au ${day(endOf(grant.effectiveFrom))}.`)} style={{ ...primary, opacity: busy || !reasonOk ? 0.6 : 1 }}>
                  Prolonger
                </button>
              )}
              <button type="button" onClick={onClose} style={secondary}>
                Annuler
              </button>
            </div>
            {dialog.kind === "grant" && (
              <p style={{ margin: "12px 0 0", fontSize: 12, color: C.muted }}>
                Pour vendre l’option, préparez plutôt une offre : à la signature, le contrat ouvre l’accès et suit son terme et son renouvellement.{" "}
                <Link href={`/admin/commercial/journey?targetType=ORGANIZATION&targetId=${organizationId}`} style={{ color: C.red }}>
                  Préparer une offre
                </Link>
              </p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

