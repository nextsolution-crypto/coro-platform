"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import {
  PORTAL_NAVIGATION_GROUP_LABELS,
  type PortalNavigationGroup,
} from "./portal-navigation";

type Item = {
  label: string;
  path: string;
  group: PortalNavigationGroup;
  icon: React.ComponentType<{ size?: number }>;
  secondary?: boolean;
  badge?: number;
};

/**
 * Barre du portail sur grand écran : une section par menu déroulant
 * (Opérations, Gestion) plus les entrées directes de « Plus » (Notifications).
 * Remplace l'ancienne rangée d'une douzaine de boutons qui se chevauchaient.
 * La section qui contient la page courante est surlignée et affiche son nom.
 */
export function PortalGroupNavigation({
  items,
  activePath,
  onNavigate,
}: {
  items: Item[];
  activePath: string | null;
  onNavigate: (path: string) => void;
}) {
  const [open, setOpen] = useState<PortalNavigationGroup | null>(null);
  const rootRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(null);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(null);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  useEffect(() => setOpen(null), [activePath]);

  const visible = items.filter((item) => !item.secondary);
  const groups = (["operations", "management"] as const).filter((group) =>
    visible.some((item) => item.group === group),
  );
  const direct = visible.filter((item) => item.group === "more");

  const go = (path: string) => {
    setOpen(null);
    onNavigate(path);
  };

  return (
    <nav
      ref={rootRef}
      className="hidden md:flex"
      style={{ alignItems: "center", gap: 6, flex: 1, justifyContent: "center", minWidth: 0 }}
      aria-label="Navigation principale"
    >
      {groups.map((group) => {
        const entries = visible.filter((item) => item.group === group);
        const current = entries.find((item) => item.path === activePath);
        const expanded = open === group;
        return (
          <div key={group} style={{ position: "relative" }}>
            <button
              type="button"
              aria-haspopup="true"
              aria-expanded={expanded}
              onClick={() => setOpen(expanded ? null : group)}
              style={{
                display: "flex",
                alignItems: "center",
                gap: 6,
                minHeight: 40,
                padding: "8px 14px",
                borderRadius: 6,
                border: "none",
                cursor: "pointer",
                fontSize: 14,
                fontWeight: 600,
                whiteSpace: "nowrap",
                backgroundColor: current || expanded ? "#FDEDEC" : "transparent",
                color: current ? "#C0392B" : "#2C3E50",
              }}
            >
              {PORTAL_NAVIGATION_GROUP_LABELS[group]}
              {current && (
                <span style={{ fontWeight: 500, color: "#6C757D" }}>· {current.label}</span>
              )}
              <ChevronDown size={15} aria-hidden="true" />
            </button>
            {expanded && (
              <div
                role="menu"
                aria-label={PORTAL_NAVIGATION_GROUP_LABELS[group]}
                style={{
                  position: "absolute",
                  top: "calc(100% + 6px)",
                  left: 0,
                  minWidth: 260,
                  padding: 6,
                  borderRadius: 6,
                  background: "#FFFFFF",
                  border: "1px solid #E9ECEF",
                  boxShadow: "0 12px 32px rgba(44, 62, 80, 0.14)",
                  zIndex: 60,
                  display: "grid",
                  gap: 2,
                }}
              >
                {entries.map((item) => {
                  const Icon = item.icon;
                  const active = item.path === activePath;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      role="menuitem"
                      aria-current={active ? "page" : undefined}
                      onClick={() => go(item.path)}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        gap: 10,
                        width: "100%",
                        textAlign: "left",
                        padding: "10px 12px",
                        borderRadius: 4,
                        border: "none",
                        cursor: "pointer",
                        fontSize: 14,
                        fontWeight: active ? 600 : 500,
                        backgroundColor: active ? "#FDEDEC" : "transparent",
                        color: active ? "#C0392B" : "#2C3E50",
                      }}
                    >
                      <Icon size={17} />
                      {item.label}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
      {direct.map((item) => {
        const Icon = item.icon;
        const active = item.path === activePath;
        return (
          <button
            key={item.path}
            type="button"
            aria-current={active ? "page" : undefined}
            onClick={() => go(item.path)}
            style={{
              position: "relative",
              display: "flex",
              alignItems: "center",
              gap: 6,
              minHeight: 40,
              padding: "8px 14px",
              borderRadius: 6,
              border: "none",
              cursor: "pointer",
              fontSize: 14,
              fontWeight: 600,
              whiteSpace: "nowrap",
              backgroundColor: active ? "#FDEDEC" : "transparent",
              color: active ? "#C0392B" : "#2C3E50",
            }}
          >
            <Icon size={17} />
            {item.label}
            {(item.badge ?? 0) > 0 && (
              <span
                style={{
                  minWidth: 18,
                  height: 18,
                  padding: "0 5px",
                  borderRadius: 9,
                  backgroundColor: "#C0392B",
                  color: "#FFFFFF",
                  fontSize: 11,
                  fontWeight: 700,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                {item.badge}
              </span>
            )}
          </button>
        );
      })}
    </nav>
  );
}
