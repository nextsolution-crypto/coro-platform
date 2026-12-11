"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import AppLayout from "@/components/layout/AppLayout";
import api from "@/lib/api";
import { confirmAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";
import { button, C, card, day, input } from "../billing/billing-shared";

type Status = {
  redirectUri: string;
  environment: "SANDBOX" | "PRODUCTION";
  credentialsSaved: boolean;
  clientId: string | null;
  connected: boolean;
  realmId: string | null;
  companyName: string | null;
  connectedAt: string | null;
  refreshExpiresAt: string | null;
  itemId: string | null;
  itemName: string | null;
  taxCodeId: string | null;
  taxCodeName: string | null;
  syncEnabled: boolean;
  syncFrom: string | null;
  lastError: string | null;
  counts: Record<string, number>;
  records: {
    id: string;
    entityType: string;
    status: string;
    attempts: number;
    quickbooksId: string | null;
    lastError: string | null;
    detail: { gapMinor?: number | null } | null;
    syncedAt: string | null;
    updatedAt: string;
    organizationName: string | null;
    invoiceNumber: string | null;
  }[];
};
type Refs = { items: { id: string; name: string }[]; taxCodes: { id: string; name: string; description: string | null }[] };

const ENTITY: Record<string, string> = { CUSTOMER: "Client", INVOICE: "Facture", PAYMENT: "Paiement", VOID: "Annulation" };
const STATE: Record<string, { label: string; color: string }> = {
  PENDING: { label: "En file", color: C.amber },
  SYNCED: { label: "Envoyé", color: C.green },
  MISMATCH: { label: "Envoyé — total différent", color: C.red },
  FAILED: { label: "Abandonné", color: C.red },
  SKIPPED: { label: "Sans objet", color: C.muted },
};
const CALLBACK_ERRORS: Record<string, string> = {
  etat: "Le retour d’Intuit n’a pas pu être vérifié (lien expiré ou déjà utilisé). Recommencez la connexion.",
  refus: "La connexion a été refusée ou annulée chez Intuit.",
  jeton: "Intuit n’a pas remis les jetons d’accès. Vérifiez l’identifiant, le secret et l’adresse de retour de l’application Intuit.",
};

export default function QuickBooksPageRoute() {
  return (
    <Suspense>
      <QuickBooksPage />
    </Suspense>
  );
}

function QuickBooksPage() {
  const params = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [refs, setRefs] = useState<Refs | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [form, setForm] = useState({ environment: "SANDBOX" as "SANDBOX" | "PRODUCTION", clientId: "", clientSecret: "" });
  const [mapping, setMapping] = useState({ itemId: "", taxCodeId: "" });

  const load = useCallback(async () => {
    try {
      const s: Status = (await api.get("/admin/v1/quickbooks")).data;
      setStatus(s);
      setForm((f) => ({ ...f, environment: s.environment, clientId: f.clientId || s.clientId || "" }));
      setMapping((m) => ({ itemId: m.itemId || s.itemId || "", taxCodeId: m.taxCodeId || s.taxCodeId || "" }));
      setError("");
      if (s.connected) {
        try {
          setRefs((await api.get("/admin/v1/quickbooks/references")).data);
        } catch {
          setRefs(null);
        }
      }
    } catch {
      setError("Impossible de charger la connexion QuickBooks.");
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  const callbackError = params.get("erreur");
  const justConnected = params.get("connecte") === "1";

  const run = async (key: string, fn: () => Promise<unknown>, ok: string, ko: string) => {
    setBusy(key);
    try {
      await fn();
      if (ok) toast(ok);
    } catch {
      toast(ko, "error");
    } finally {
      setBusy(null);
      await load();
    }
  };

  const saveCredentials = () =>
    run(
      "credentials",
      () => api.put("/admin/v1/quickbooks/credentials", { ...form, clientSecret: form.clientSecret || undefined, reason: "Identifiants de l’application Intuit enregistrés." }).then(() => setForm((f) => ({ ...f, clientSecret: "" }))),
      "Identifiants enregistrés.",
      "Identifiants non enregistrés (pour changer d’environnement, déconnectez d’abord).",
    );

  const connect = async () => {
    setBusy("connect");
    try {
      const { data } = await api.post("/admin/v1/quickbooks/connect", {});
      window.location.href = data.url;
    } catch {
      toast("Impossible de démarrer la connexion.", "error");
      setBusy(null);
    }
  };

  const disconnect = async () => {
    const ok = await confirmAction({ title: "Déconnecter QuickBooks", message: "Les envois s’arrêtent et l’accès de CORO est retiré chez Intuit. Le journal est conservé.", confirmLabel: "Déconnecter", danger: true });
    if (!ok) return;
    await run("disconnect", () => api.post("/admin/v1/quickbooks/disconnect", { reason: "Déconnexion de QuickBooks par le fondateur." }), "QuickBooks déconnecté.", "Déconnexion refusée.");
  };

  const saveMapping = async (syncEnabled: boolean) => {
    const item = refs?.items.find((i) => i.id === mapping.itemId);
    const tax = refs?.taxCodes.find((t) => t.id === mapping.taxCodeId);
    if (!item || !tax) return toast("Choisissez le produit/service et le code de taxe.", "error");
    if (syncEnabled && !status?.syncEnabled) {
      const ok = await confirmAction({
        title: "Activer la synchronisation",
        message: "Chaque facture émise à partir de maintenant, ses paiements et son annulation éventuelle seront envoyés à QuickBooks. Les factures déjà émises ne sont pas envoyées.",
        confirmLabel: "Activer",
      });
      if (!ok) return;
    }
    await run(
      "mapping",
      () => api.put("/admin/v1/quickbooks/mapping", { itemId: item.id, itemName: item.name, taxCodeId: tax.id, taxCodeName: tax.name, syncEnabled, reason: syncEnabled ? "Synchronisation QuickBooks réglée et active." : "Synchronisation QuickBooks mise en pause." }),
      "Réglages enregistrés.",
      "Réglages non enregistrés.",
    );
  };

  const s = status;
  return (
    <AppLayout>
      <div style={{ maxWidth: 1040 }}>
        <Link href="/admin/commercial/billing" style={{ fontSize: 13, color: C.red }}>← Facturation</Link>
        <h1 style={{ margin: "8px 0 4px", fontSize: 26, fontWeight: 600, color: C.text }}>QuickBooks en ligne</h1>
        <p style={{ margin: 0, fontSize: 14, color: C.muted }}>
          Les factures partent de CORO. QuickBooks reçoit la comptabilité : le client, chaque facture émise (TPS/TVQ calculées par QuickBooks), chaque paiement et chaque annulation. Rien n’est lu de QuickBooks pour modifier CORO.
        </p>
        {callbackError && <p role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 6, background: C.redSoft, color: C.red, fontSize: 14 }}>{CALLBACK_ERRORS[callbackError] ?? "La connexion a échoué."}</p>}
        {justConnected && <p style={{ marginTop: 14, padding: 12, borderRadius: 6, background: C.greenSoft, color: C.green, fontSize: 14 }}>QuickBooks est connecté. Choisissez maintenant le produit/service et le code de taxe, puis activez la synchronisation.</p>}
        {error && <p role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 6, background: C.redSoft, color: C.red, fontSize: 14 }}>{error}</p>}
        {s?.lastError && <p role="alert" style={{ marginTop: 14, padding: 12, borderRadius: 6, background: C.amberSoft, color: C.amber, fontSize: 14 }}>{s.lastError}</p>}

        {s && (
          <>
            <section style={{ ...card, marginTop: 16 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: C.text }}>1. Application Intuit</h2>
              <p style={{ margin: "0 0 10px", fontSize: 13, color: C.muted }}>
                Dans votre compte développeur Intuit, créez une application « QuickBooks Online and Payments » (accès comptable), ajoutez cette adresse de retour, puis copiez ici l’identifiant et le secret (environnement d’essai d’abord).
              </p>
              <p style={{ margin: "0 0 12px", fontSize: 13, color: C.text }}>
                Adresse de retour : <code style={{ background: C.bg, padding: "2px 6px", borderRadius: 4 }}>{s.redirectUri}</code>
              </p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                <label style={{ fontSize: 12, color: C.muted }}>Environnement<br />
                  <select value={form.environment} onChange={(e) => setForm({ ...form, environment: e.target.value as "SANDBOX" | "PRODUCTION" })} style={input}>
                    <option value="SANDBOX">Essai (sandbox)</option>
                    <option value="PRODUCTION">Production</option>
                  </select>
                </label>
                <label style={{ fontSize: 12, color: C.muted, flex: 1, minWidth: 220 }}>Identifiant (Client ID)<br />
                  <input value={form.clientId} onChange={(e) => setForm({ ...form, clientId: e.target.value })} style={{ ...input, width: "100%" }} autoComplete="off" />
                </label>
                <label style={{ fontSize: 12, color: C.muted, flex: 1, minWidth: 220 }}>Secret (Client Secret){s.credentialsSaved ? " — laisser vide pour garder" : ""}<br />
                  <input type="password" value={form.clientSecret} onChange={(e) => setForm({ ...form, clientSecret: e.target.value })} style={{ ...input, width: "100%" }} autoComplete="new-password" />
                </label>
                <button type="button" disabled={busy !== null || !form.clientId.trim()} onClick={() => void saveCredentials()} style={button("secondary", busy !== null || !form.clientId.trim())}>Enregistrer</button>
              </div>
            </section>

            <section style={{ ...card, marginTop: 14 }}>
              <h2 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: C.text }}>2. Connexion à l’entreprise QuickBooks</h2>
              {s.connected ? (
                <>
                  <p style={{ margin: "6px 0", fontSize: 14, color: C.green, fontWeight: 600 }}>
                    Connecté à {s.companyName ?? `l’entreprise ${s.realmId}`} ({s.environment === "PRODUCTION" ? "production" : "essai"}) depuis le {day(s.connectedAt)}
                  </p>
                  <p style={{ margin: "0 0 10px", fontSize: 13, color: C.muted }}>Autorisation valide jusqu’au {day(s.refreshExpiresAt)} au plus tard (renouvelée à chaque usage).</p>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" disabled={busy !== null} onClick={() => void connect()} style={button("secondary", busy !== null)}>Reconnecter</button>
                    <button type="button" disabled={busy !== null} onClick={() => void disconnect()} style={button("danger", busy !== null)}>Déconnecter</button>
                  </div>
                </>
              ) : (
                <>
                  <p style={{ margin: "6px 0 10px", fontSize: 13, color: C.muted }}>Vous serez dirigé chez Intuit pour choisir l’entreprise et autoriser CORO, puis ramené ici.</p>
                  <button type="button" disabled={busy !== null || !s.credentialsSaved} onClick={() => void connect()} style={button("primary", busy !== null || !s.credentialsSaved)}>Connecter QuickBooks</button>
                </>
              )}
            </section>

            {s.connected && (
              <section style={{ ...card, marginTop: 14 }}>
                <h2 style={{ margin: "0 0 4px", fontSize: 15, fontWeight: 700, color: C.text }}>3. Lignes et taxes</h2>
                <p style={{ margin: "0 0 10px", fontSize: 13, color: C.muted }}>
                  Produit/service QuickBooks utilisé pour chaque ligne (ex. « Abonnement CORO ») et code de taxe (au Québec : TPS/TVQ). Activez aussi les numéros de transaction personnalisés dans QuickBooks pour garder les numéros CORO.
                </p>
                {!refs && <p style={{ margin: 0, fontSize: 13, color: C.red }}>Les listes QuickBooks n’ont pas pu être lues. Essayez « Reconnecter ».</p>}
                {refs && (
                  <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "flex-end" }}>
                    <label style={{ fontSize: 12, color: C.muted, flex: 1, minWidth: 220 }}>Produit/service<br />
                      <select value={mapping.itemId} onChange={(e) => setMapping({ ...mapping, itemId: e.target.value })} style={{ ...input, width: "100%" }}>
                        <option value="">— Choisir —</option>
                        {refs.items.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                      </select>
                    </label>
                    <label style={{ fontSize: 12, color: C.muted, flex: 1, minWidth: 220 }}>Code de taxe<br />
                      <select value={mapping.taxCodeId} onChange={(e) => setMapping({ ...mapping, taxCodeId: e.target.value })} style={{ ...input, width: "100%" }}>
                        <option value="">— Choisir —</option>
                        {refs.taxCodes.map((t) => <option key={t.id} value={t.id}>{t.name}{t.description ? ` — ${t.description}` : ""}</option>)}
                      </select>
                    </label>
                    {s.syncEnabled ? (
                      <>
                        <button type="button" disabled={busy !== null} onClick={() => void saveMapping(true)} style={button("secondary", busy !== null)}>Enregistrer</button>
                        <button type="button" disabled={busy !== null} onClick={() => void saveMapping(false)} style={button("secondary", busy !== null)}>Mettre en pause</button>
                      </>
                    ) : (
                      <button type="button" disabled={busy !== null} onClick={() => void saveMapping(true)} style={button("primary", busy !== null)}>Activer la synchronisation</button>
                    )}
                  </div>
                )}
                <p style={{ margin: "10px 0 0", fontSize: 13, color: s.syncEnabled ? C.green : C.muted, fontWeight: 600 }}>
                  {s.syncEnabled ? `Synchronisation active — factures émises depuis le ${day(s.syncFrom)}, envoi toutes les 5 minutes.` : "Synchronisation inactive."}
                </p>
              </section>
            )}

            {s.connected && (
              <section style={{ ...card, marginTop: 14 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: C.text }}>Journal des envois</h2>
                  <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <span style={{ fontSize: 13, color: C.muted }}>
                      {Object.entries(s.counts).map(([k, v]) => `${STATE[k]?.label ?? k} : ${v}`).join(" · ") || "Aucun envoi"}
                    </span>
                    <button type="button" disabled={busy !== null || !s.syncEnabled} onClick={() => void run("sync", () => api.post("/admin/v1/quickbooks/sync", {}), "Passage terminé.", "Passage en échec.")} style={button("secondary", busy !== null || !s.syncEnabled)}>
                      {busy === "sync" ? "Envoi…" : "Envoyer maintenant"}
                    </button>
                  </div>
                </div>
                {s.records.length === 0 && <p style={{ margin: "10px 0 0", fontSize: 13, color: C.muted }}>Rien d’envoyé pour l’instant.</p>}
                <div style={{ overflowX: "auto" }}>
                  {s.records.length > 0 && (
                    <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, marginTop: 10 }}>
                      <thead>
                        <tr>
                          {["Objet", "Organisation", "Facture", "État", "QuickBooks", "Mis à jour", ""].map((h) => (
                            <th key={h} style={{ textAlign: "left", padding: "6px 8px", color: C.muted, fontWeight: 600, borderBottom: `1px solid ${C.border}` }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {s.records.map((r) => {
                          const st = STATE[r.status] ?? { label: r.status, color: C.text };
                          return (
                            <tr key={r.id}>
                              <td style={{ padding: "6px 8px" }}>{ENTITY[r.entityType] ?? r.entityType}</td>
                              <td style={{ padding: "6px 8px" }}>{r.organizationName ?? "—"}</td>
                              <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{r.invoiceNumber ?? "—"}</td>
                              <td style={{ padding: "6px 8px" }}>
                                <span style={{ color: st.color, fontWeight: 600 }}>{st.label}</span>
                                {r.status === "MISMATCH" && r.detail?.gapMinor ? <span style={{ color: C.muted }}> ({(r.detail.gapMinor / 100).toFixed(2).replace(".", ",")} $)</span> : null}
                                {r.lastError && <div style={{ fontSize: 12, color: C.muted, maxWidth: 380 }}>{r.lastError}{r.attempts ? ` · essai ${r.attempts}` : ""}</div>}
                              </td>
                              <td style={{ padding: "6px 8px" }}>{r.quickbooksId ?? "—"}</td>
                              <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{day(r.updatedAt)}</td>
                              <td style={{ padding: "6px 8px" }}>
                                {(r.status === "FAILED" || r.status === "MISMATCH") && (
                                  <button type="button" disabled={busy !== null} onClick={() => void run(r.id, () => api.post(`/admin/v1/quickbooks/records/${r.id}/retry`, {}), r.status === "MISMATCH" ? "Écart accepté." : "Remis en file.", "Action refusée.")} style={button("secondary", busy !== null)}>
                                    {r.status === "MISMATCH" ? "Accepter l’écart" : "Réessayer"}
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  )}
                </div>
              </section>
            )}
          </>
        )}
      </div>
    </AppLayout>
  );
}
