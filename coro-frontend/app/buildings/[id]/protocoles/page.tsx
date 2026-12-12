"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { sessionMarker } from "@/lib/session";
import { useAuthStore } from "@/stores/auth.store";
import api from "@/lib/api";
import AppLayout from "@/components/layout/AppLayout";
import OpsProtocolsWorkspace, { type OpsIO } from "@/components/ops/OpsProtocolsWorkspace";

function message(cause: unknown, fallback: string) {
  const data = (cause as { response?: { data?: { message?: unknown } } })?.response?.data;
  const text = Array.isArray(data?.message) ? data?.message.join(" ") : data?.message;
  return typeof text === "string" && text ? text : fallback;
}

/** CORO Ops — protocoles d'intervention d'un bâtiment (côté firme). */
export default function BuildingProtocolsPage() {
  const params = useParams();
  const buildingId = String(params.id);
  const router = useRouter();
  const { isAuthenticated, initAuth } = useAuthStore();
  const [buildingName, setBuildingName] = useState("");
  const [initial] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("protocole")));

  useEffect(() => { initAuth(); }, [initAuth]);
  useEffect(() => {
    if (!isAuthenticated && !sessionMarker()) router.push("/login");
  }, [isAuthenticated, router]);
  useEffect(() => {
    if (!isAuthenticated) return;
    const timer = window.setTimeout(() => {
      void api.get(`/ops/buildings/${buildingId}/protocols`).then(({ data }) => setBuildingName(data?.building?.name ?? "")).catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [isAuthenticated, buildingId]);

  const io: OpsIO = useMemo(() => ({
    get: async (path) => { try { return (await api.get(path)).data; } catch (e) { throw new Error(message(e, "Chargement impossible.")); } },
    post: async (path, body) => { try { return (await api.post(path, body ?? {})).data; } catch (e) { throw new Error(message(e, "L’opération a échoué.")); } },
    put: async (path, body) => { try { return (await api.put(path, body)).data; } catch (e) { throw new Error(message(e, "L’enregistrement a échoué.")); } },
  }), []);

  const select = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("protocole", id); else url.searchParams.delete("protocole");
    window.history.replaceState(null, "", url.toString());
  };

  return (
    <AppLayout>
      <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16, background: "#F8F9FA", minHeight: "100%" }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <button type="button" onClick={() => router.push(`/buildings/${buildingId}`)} style={{ alignSelf: "flex-start", display: "inline-flex", alignItems: "center", gap: 6, background: "none", border: 0, padding: 0, color: "#6C757D", fontSize: 13, cursor: "pointer" }}>
            <ArrowLeft size={14} /> {buildingName || "Bâtiment"}
          </button>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#2C3E50" }}>Protocoles d’intervention — CORO Ops</h1>
          <p style={{ margin: 0, fontSize: 13, color: "#6C757D", maxWidth: 820 }}>
            Le déroulement de chaque intervention, rôle par rôle, tiré des procédures du plan approuvé : ordre des étapes, conditions, attentes, accusés de réception et escalades. Une version modifiée s’exécute seulement après son approbation par une autre personne.
          </p>
        </div>
        {isAuthenticated && (
          <OpsProtocolsWorkspace io={io} base={`/ops/buildings/${buildingId}/protocols`} side="firm" buildingName={buildingName} initialProtocolId={initial} onProtocolChange={select} />
        )}
      </div>
    </AppLayout>
  );
}
