"use client";

// Éléments d'affichage de la page Sentinelle Population (configuration,
// boutons d'action), sortis de page.tsx pour alléger le fichier (déc. 2026).

import { ChevronRight } from "lucide-react";
import styles from "./population.module.css";

export function ConfigurationSection({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div
      style={{
        marginBottom: 20,
        paddingBottom: 20,
        borderBottom: "1px solid #F1F3F5",
      }}
    >
      <h3
        style={{
          margin: "0 0 13px",
          color: "#2C3E50",
          fontSize: 12,
          fontWeight: 900,
        }}
      >
        {title}
      </h3>

      <div
        style={{
          display: "grid",
          gridTemplateColumns:
            "repeat(auto-fit, minmax(min(280px, 100%), 1fr))",
          gap: 12,
        }}
      >
        {children}
      </div>
    </div>
  );
}

export function ConfigurationField({
  label,
  value,
  onChange,
  placeholder = "",
  required = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  required?: boolean;
}) {
  return (
    <label
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <span
        style={{
          color: "#6C757D",
          fontSize: 10,
          fontWeight: 800,
        }}
      >
        {label}
        {required && <span style={{ color: "#C0392B" }}> *</span>}
      </span>

      <input
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
        style={{
          width: "100%",
          padding: "10px 11px",
          border: "1px solid #DEE2E6",
          borderRadius: 8,
          outline: "none",
          color: "#2C3E50",
          backgroundColor: "#FFFFFF",
          fontSize: 12,
          boxSizing: "border-box",
        }}
      />
    </label>
  );
}

export function ConfigurationTextarea({
  label,
  value,
  onChange,
  required = false,
  rows = 3,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  rows?: number;
}) {
  return (
    <label
      style={{
        display: "flex",
        flexDirection: "column",
        gap: 5,
      }}
    >
      <span
        style={{
          color: "#6C757D",
          fontSize: 10,
          fontWeight: 800,
        }}
      >
        {label}
        {required && <span style={{ color: "#C0392B" }}> *</span>}
      </span>

      <textarea
        value={value}
        rows={rows}
        onChange={(event) => onChange(event.target.value)}
        style={{
          width: "100%",
          padding: "10px 11px",
          resize: "vertical",
          border: "1px solid #DEE2E6",
          borderRadius: 8,
          outline: "none",
          color: "#2C3E50",
          backgroundColor: "#FFFFFF",
          fontFamily: "inherit",
          fontSize: 12,
          lineHeight: 1.5,
          boxSizing: "border-box",
        }}
      />
    </label>
  );
}

export function ConfigurationToggle({
  label,
  detail,
  checked,
  onChange,
}: {
  label: string;
  detail: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 14,
        padding: 13,
        border: "1px solid #E9ECEF",
        borderRadius: 9,
        cursor: "pointer",
      }}
    >
      <span>
        <span
          style={{
            display: "block",
            marginBottom: 3,
            color: "#2C3E50",
            fontSize: 11,
            fontWeight: 800,
          }}
        >
          {label}
        </span>

        <span
          style={{
            display: "block",
            color: "#ADB5BD",
            fontSize: 9,
            lineHeight: 1.45,
          }}
        >
          {detail}
        </span>
      </span>

      <input
        type="checkbox"
        checked={checked}
        onChange={(event) => onChange(event.target.checked)}
        style={{
          width: 17,
          height: 17,
          flexShrink: 0,
          accentColor: "#167D6A",
          cursor: "pointer",
        }}
      />
    </label>
  );
}

export function LifecycleButton({
  title,
  detail,
  loading,
  disabled,
  onClick,
  primary = false,
  warning = false,
}: {
  title: string;
  detail: string;
  loading: boolean;
  disabled: boolean;
  onClick: () => void;
  primary?: boolean;
  warning?: boolean;
}) {
  const backgroundColor = primary ? "#167D6A" : warning ? "#FEF5E7" : "#F8F9FA";

  const borderColor = primary ? "#167D6A" : warning ? "#F5CBA7" : "#E9ECEF";

  const textColor = primary ? "#FFFFFF" : warning ? "#B9770E" : "#2C3E50";

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        width: "100%",
        marginBottom: 9,
        padding: "11px 13px",
        borderRadius: 9,
        border: `1px solid ${borderColor}`,
        backgroundColor,
        color: textColor,
        cursor: disabled ? "not-allowed" : "pointer",
        textAlign: "left",
        opacity: disabled ? 0.6 : 1,
      }}
    >
      <span
        style={{
          display: "block",
          marginBottom: 2,
          fontSize: 11,
          fontWeight: 800,
        }}
      >
        {loading ? "Traitement…" : title}
      </span>

      <span
        style={{
          display: "block",
          color: primary ? "#CDE5DF" : warning ? "#CA8F3D" : "#ADB5BD",
          fontSize: 9,
          lineHeight: 1.45,
        }}
      >
        {detail}
      </span>
    </button>
  );
}

export function ActionButton({
  icon,
  title,
  detail,
  primary = false,
  disabled = false,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  detail: string;
  primary?: boolean;
  disabled?: boolean;
  onClick?: () => void;
}) {
  return (
    <button
      className={styles.actionButton}
      type="button"
      disabled={disabled}
      onClick={onClick}
      style={{
        width: "100%",
        display: "flex",
        alignItems: "center",
        gap: 11,
        marginBottom: 9,
        padding: "12px 13px",
        borderRadius: 9,
        border: primary ? "none" : "1px solid #E9ECEF",
        backgroundColor: disabled ? "#E9ECEF" : primary ? "#167D6A" : "#FFFFFF",
        color: disabled ? "#6C757D" : primary ? "#FFFFFF" : "#2C3E50",
        cursor: disabled ? "not-allowed" : "pointer",
        textAlign: "left",
        opacity: disabled ? 0.45 : 1,
      }}
    >
      <span
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexShrink: 0,
        }}
      >
        {icon}
      </span>

      <span style={{ flex: 1 }}>
        <span
          style={{
            display: "block",
            marginBottom: 2,
            fontSize: 12,
            fontWeight: 800,
          }}
        >
          {title}
        </span>

        <span
          style={{
            display: "block",
            color: disabled ? "#6C757D" : primary ? "#CDE5DF" : "#ADB5BD",
            fontSize: 10,
            lineHeight: 1.4,
          }}
        >
          {detail}
        </span>
      </span>

      <ChevronRight
        size={14}
        color={disabled ? "#6C757D" : primary ? "#FFFFFF" : "#ADB5BD"}
      />
    </button>
  );
}
