"use client";

import { smsPreview } from "./rapidSend.mjs";

// Aperçu du SMS tel qu'il part (titre + consigne, caractères compatibles)
// et son nombre de segments : chaque segment de plus ralentit la livraison
// à toute la population.
export default function SmsPreview({
  title,
  instruction,
  message,
}: {
  title?: string | null;
  instruction?: string | null;
  message?: string | null;
}) {
  const sms = smsPreview({ title, instruction, message });
  if (!sms.text) return null;
  const ok = sms.segments === 1;
  return (
    <div
      style={{
        marginTop: 8,
        padding: "8px 10px",
        borderRadius: 4,
        border: `1px solid ${ok ? "#A9DFBF" : "#F5CBA7"}`,
        background: ok ? "#F4FBF7" : "#FEF5E7",
        fontSize: 12,
        color: "#2C3E50",
      }}
    >
      <strong style={{ color: ok ? "#1E7E4F" : "#8A5A00" }}>
        Par SMS : {sms.segments} segment{sms.segments > 1 ? "s" : ""} · {sms.length}/{ok ? 160 : sms.limit} caractères
      </strong>
      <div style={{ marginTop: 3, fontFamily: "monospace", whiteSpace: "pre-wrap" }}>{sms.text}</div>
      {!ok && (
        <div style={{ marginTop: 3, color: "#8A5A00" }}>
          Raccourcissez le titre ou la consigne pour tenir en 1 segment : la livraison à toute la population sera {sms.segments} fois plus rapide.
        </div>
      )}
    </div>
  );
}
