"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { apiGet, apiPost, apiPut, getUser } from "../../../store/auth";
import PortalLayout from "../../../components/PortalLayout";
import OpsProtocolsWorkspace, { type OpsIO } from "../../../components/ops/OpsProtocolsWorkspace";

/** CORO Ops — protocoles d'intervention d'un bâtiment (comptes de gestion). */
export default function ClientBuildingProtocolsPage() {
  const params = useParams();
  const buildingId = String(params.id);
  const [buildingName, setBuildingName] = useState("");
  const [initial] = useState(() => (typeof window === "undefined" ? null : new URLSearchParams(window.location.search).get("protocole")));
  const security = Boolean(getUser()?.securityRole);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void apiGet("/client-portal/buildings").then((rows: Array<{ id: string; name: string }>) => {
        setBuildingName(rows?.find?.((b) => b.id === buildingId)?.name ?? "");
      }).catch(() => undefined);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [buildingId]);

  const io: OpsIO = useMemo(() => ({ get: apiGet, post: (path, body) => apiPost(path, body ?? {}), put: apiPut }), []);
  const select = (id: string | null) => {
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("protocole", id); else url.searchParams.delete("protocole");
    window.history.replaceState(null, "", url.toString());
  };

  return (
    <PortalLayout>
      <div style={{ padding: "20px 24px", display: "flex", flexDirection: "column", gap: 16 }}>
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <Link href={`/buildings/${buildingId}`} style={{ fontSize: 13, color: "#6C757D", textDecoration: "none" }}>← {buildingName || "Bâtiment"}</Link>
          <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, color: "#2C3E50" }}>Protocoles d’intervention</h1>
          <p style={{ margin: 0, fontSize: 13, color: "#6C757D", maxWidth: 820 }}>
            Le déroulement de chaque intervention, rôle par rôle, préparé avec votre firme à partir du plan approuvé. Vous pouvez ajouter des étapes, des conditions et des attentes, et régler les délais d’accusé et les escalades ; une version modifiée s’exécute après son approbation par une autre personne.
          </p>
        </div>
        {security ? (
          <p role="status" style={{ fontSize: 14, color: "#6C757D" }}>Les protocoles se consultent et se modifient depuis un compte de gestion. Pendant un incident, les étapes vous sont assignées dans la console.</p>
        ) : (
          <OpsProtocolsWorkspace io={io} base={`/client-portal/buildings/${buildingId}/ops/protocols`} side="client" buildingName={buildingName} initialProtocolId={initial} onProtocolChange={select} />
        )}
      </div>
    </PortalLayout>
  );
}
