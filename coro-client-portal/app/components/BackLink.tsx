"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

/**
 * Lien de retour cohérent dans tout le portail.
 *
 * Il ramène là d'où l'utilisateur vient vraiment : une page ouverte depuis la
 * fiche d'un bâtiment (?from=building), la console du poste (?from=console)
 * ou l'historique des incidents (?from=incidents) y retourne ; sinon, retour
 * à la page parente logique (par défaut, le registre d'occupation du
 * bâtiment).
 */

export type BackOrigin =
  | "building"
  | "console"
  | "incidents"
  | "registry"
  | "dashboard"
  | "intelligence";

export function withOrigin(href: string, origin: BackOrigin) {
  return `${href}${href.includes("?") ? "&" : "?"}from=${origin}`;
}

export function resolveBackTarget(
  origin: string | null,
  buildingId: string | undefined,
  fallback: { href: string; label: string },
) {
  if (origin === "building" && buildingId) {
    return { href: `/buildings/${buildingId}`, label: "Retour à la fiche du bâtiment" };
  }
  if (origin === "console") {
    return { href: "/console", label: "Retour à la console du poste" };
  }
  if (origin === "incidents") {
    return { href: "/incidents", label: "Retour aux incidents" };
  }
  if (origin === "dashboard") {
    return { href: "/dashboard", label: "Retour au tableau de bord" };
  }
  if (origin === "intelligence") {
    return { href: "/intelligence", label: "Retour à Intelligence" };
  }
  if (origin === "registry" && buildingId) {
    return { href: `/sentinelle/${buildingId}`, label: "Retour au registre d’occupation" };
  }
  return fallback;
}

export default function BackLink({
  buildingId,
  href,
  label,
}: {
  buildingId?: string;
  href?: string;
  label?: string;
}) {
  const router = useRouter();
  const [origin, setOrigin] = useState<string | null>(null);
  useEffect(() => {
    setOrigin(new URLSearchParams(window.location.search).get("from"));
  }, []);
  const fallback = {
    href: href ?? (buildingId ? `/sentinelle/${buildingId}` : "/sentinelle"),
    label: label ?? "Retour au registre d’occupation",
  };
  const target = resolveBackTarget(origin, buildingId, fallback);
  return (
    <button
      type="button"
      onClick={() => router.push(target.href)}
      style={{
        background: "none",
        border: "none",
        cursor: "pointer",
        fontSize: 13,
        color: "#6C757D",
        padding: "10px 0",
        minHeight: 44,
        marginBottom: 4,
      }}
    >
      ← {target.label}
    </button>
  );
}
