"use client";

import { useCallback, useEffect, useState } from "react";
import api from "@/lib/api";
import { confirmAction } from "@/lib/confirm-dialog";
import { toast } from "@/lib/toast";

type Authority = {
  id: string;
  status: "DRAFT" | "ACTIVE" | "REVOKED";
  mandateReference: string;
  responsibleUserId: string;
  responsibleName: string | null;
  activatedAt: string | null;
  lockVersion: number;
};
type Overview = {
  authority: Authority | null;
  users: Array<{ id: string; name: string | null; email: string }>;
};

const STATUS: Record<Authority["status"], string> = {
  DRAFT: "Préparé, à activer",
  ACTIVE: "Actif",
  REVOKED: "Révoqué",
};

/**
 * Super admin : activer CORO Network pour une organisation. Le responsable
 * désigné amorce ensuite le parc depuis l'application (menu CORO Network).
 */
export function NetworkAuthorityPanel({
  organizationId,
}: {
  organizationId: string;
}) {
  const base = `/admin/v1/customer-network/${organizationId}`;
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [responsibleUserId, setResponsibleUserId] = useState("");
  const [mandateReference, setMandateReference] = useState("");

  const load = useCallback(async () => {
    try {
      const { data: next } = await api.get(`${base}/authority`);
      setData(next as Overview);
      setError("");
    } catch {
      setError("L’état de CORO Network n’a pas pu être chargé.");
    }
  }, [base]);

  useEffect(() => {
    void load();
  }, [load]);

  async function run(
    path: string,
    body: Record<string, unknown>,
    success: string,
  ) {
    setBusy(true);
    try {
      await api.post(`${base}/${path}`, body);
      toast(success);
      await load();
    } catch (err) {
      const message = (
        err as { response?: { data?: { message?: string | string[] } } }
      ).response?.data?.message;
      toast(
        Array.isArray(message)
          ? message.join(" · ")
          : (message ?? "L’opération n’a pas pu être effectuée."),
        "error",
      );
    } finally {
      setBusy(false);
    }
  }

  const authority = data?.authority ?? null;
  return (
    <section
      className="mb-6 rounded-lg p-4"
      style={{ border: "1px solid #E5E7EB", background: "#F8FAFC" }}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold" style={{ color: "#243447" }}>
            CORO Network
          </h3>
          <p className="text-sm" style={{ color: "#667085" }}>
            Supervision consolidée d’un parc de bâtiments, incluse dans CORO
            Professional. Le responsable désigné amorce ensuite le parc depuis
            le menu « CORO Network » de l’application.
          </p>
        </div>
        {authority && (
          <span
            className="rounded-full px-3 py-1 text-xs font-semibold"
            style={{
              background: authority.status === "ACTIVE" ? "#E8F5EE" : "#FFF4E5",
              color: authority.status === "ACTIVE" ? "#1E7A4C" : "#8A5300",
            }}
          >
            {STATUS[authority.status]}
          </span>
        )}
      </div>
      {error && (
        <p className="mt-3 text-sm" style={{ color: "#C0392B" }}>
          {error}
        </p>
      )}
      {data && !authority && (
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <label className="text-sm">
            Responsable dans l’organisation
            <select
              value={responsibleUserId}
              onChange={(event) => setResponsibleUserId(event.target.value)}
              className="mt-1 w-full rounded border p-2"
            >
              <option value="">Choisir…</option>
              {data.users.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.name ?? user.email} — {user.email}
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm">
            Référence du mandat ou du contrat
            <input
              value={mandateReference}
              onChange={(event) => setMandateReference(event.target.value)}
              placeholder="ex. CONTRAT-2026-014"
              className="mt-1 w-full rounded border p-2"
            />
          </label>
          <div className="flex items-end">
            <button
              type="button"
              disabled={
                busy ||
                !responsibleUserId ||
                mandateReference.trim().length < 6
              }
              onClick={() =>
                run(
                  "authority/draft",
                  {
                    responsibleUserId,
                    mandateReference: mandateReference.trim(),
                    reason: "Préparation de CORO Network pour l’organisation",
                  },
                  "CORO Network préparé. Il reste à l’activer.",
                )
              }
              className="w-full rounded px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
              style={{ background: "#C0392B" }}
            >
              Préparer CORO Network
            </button>
          </div>
        </div>
      )}
      {authority && (
        <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
          <span>
            Responsable : <strong>{authority.responsibleName ?? "—"}</strong>
          </span>
          <span>· Référence : {authority.mandateReference}</span>
          {authority.status === "DRAFT" && (
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                run(
                  "authority/activate",
                  {
                    lockVersion: authority.lockVersion,
                    reason: "Activation de CORO Network pour l’organisation",
                  },
                  "CORO Network est activé.",
                )
              }
              className="rounded px-3 py-2 font-semibold text-white"
              style={{ background: "#C0392B" }}
            >
              Activer
            </button>
          )}
          {authority.status === "ACTIVE" && (
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                const ok = await confirmAction({
                  title: "Révoquer CORO Network",
                  message:
                    "Les utilisateurs de cette organisation et de ses clients perdront l’accès à la vue consolidée du parc.",
                  confirmLabel: "Révoquer",
                  danger: true,
                });
                if (ok)
                  await run(
                    "authority/revoke",
                    {
                      lockVersion: authority.lockVersion,
                      reason: "Révocation de CORO Network par le super admin",
                    },
                    "CORO Network est révoqué.",
                  );
              }}
              className="rounded border px-3 py-2"
            >
              Révoquer
            </button>
          )}
        </div>
      )}
    </section>
  );
}
