"use client";

import { useEffect, useMemo, useState } from "react";
import { BellRing } from "lucide-react";
import api from "@/lib/api";
import { toast } from "@/lib/toast";

/**
 * Configuration de l'alarme incendie du bâtiment (conseiller seulement) :
 * une ou deux étapes, zone d'alerte, étages, dénombrement par étage. Elle doit
 * correspondre au PMU ou à la programmation du panneau d'alarme (PAI).
 */
interface Config {
  stages: "SINGLE" | "TWO_STAGE";
  alertZoneRule: "ORIGIN_ADJACENT" | "ORIGIN_ONLY" | "WHOLE_BUILDING" | "CUSTOM";
  floors: string[];
  customZones: Record<string, string[]>;
  floorReporting: Record<string, "FLOOR" | "TENANT">;
  generalAlarmDelayMinutes: number | null;
  source: "PMU" | "PANEL_PROGRAMMING" | null;
  validatedByName: string | null;
  validatedAt: string | null;
  notes: string | null;
}

const EMPTY: Config = {
  stages: "SINGLE",
  alertZoneRule: "ORIGIN_ADJACENT",
  floors: [],
  customZones: {},
  floorReporting: {},
  generalAlarmDelayMinutes: null,
  source: null,
  validatedByName: null,
  validatedAt: null,
  notes: null,
};

const RULES: Array<[Config["alertZoneRule"], string]> = [
  ["ORIGIN_ADJACENT", "Étage d’origine + étage au-dessus + étage en dessous"],
  ["ORIGIN_ONLY", "Étage d’origine seulement"],
  ["WHOLE_BUILDING", "Tout le bâtiment"],
  ["CUSTOM", "Zones sur mesure (programmation du panneau)"],
];

const field = { border: "1px solid #CED4DA", borderRadius: 4, padding: "8px 10px", fontSize: 14, color: "#2C3E50", width: "100%" } as const;
const label = { display: "block", fontSize: 12, fontWeight: 600, color: "#6C757D", marginBottom: 6 } as const;

export default function FireAlarmConfigPanel({ buildingId }: { buildingId: string }) {
  const [config, setConfig] = useState<Config>(EMPTY);
  const [floorsText, setFloorsText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .get(`/buildings/${buildingId}/fire-alarm-config`)
      .then(({ data }) => {
        const next: Config = data ? { ...EMPTY, ...data, customZones: data.customZones ?? {}, floorReporting: data.floorReporting ?? {} } : EMPTY;
        setConfig(next);
        setFloorsText(next.floors.join(", "));
      })
      .catch(() => toast("Impossible de charger la configuration de l’alarme.", "error"))
      .finally(() => setLoaded(true));
  }, [buildingId]);

  const floors = useMemo(
    () => Array.from(new Set(floorsText.split(",").map((floor) => floor.trim()).filter(Boolean))),
    [floorsText],
  );

  const twoStage = config.stages === "TWO_STAGE";

  const save = async () => {
    setSaving(true);
    try {
      const { data } = await api.put(`/buildings/${buildingId}/fire-alarm-config`, {
        stages: config.stages,
        alertZoneRule: config.alertZoneRule,
        floors,
        customZones: Object.fromEntries(Object.entries(config.customZones).filter(([origin]) => floors.includes(origin))),
        floorReporting: Object.fromEntries(Object.entries(config.floorReporting).filter(([floor]) => floors.includes(floor))),
        generalAlarmDelayMinutes: config.generalAlarmDelayMinutes,
        source: config.source,
        validatedByName: config.validatedByName,
        validatedAt: config.validatedAt ? new Date(config.validatedAt).toISOString() : null,
        notes: config.notes,
      });
      setConfig({ ...EMPTY, ...data, customZones: data.customZones ?? {}, floorReporting: data.floorReporting ?? {} });
      toast("Configuration de l’alarme enregistrée.", "success");
    } catch (error: unknown) {
      const message = (error as { response?: { data?: { message?: string } } })?.response?.data?.message;
      toast(typeof message === "string" ? message : "La configuration n’a pas pu être enregistrée.", "error");
    } finally {
      setSaving(false);
    }
  };

  if (!loaded) return null;

  return (
    <section className="rounded-md mb-6" style={{ background: "#FFFFFF", border: "1px solid #E9ECEF", padding: 20 }}>
      <h3 className="font-semibold" style={{ color: "#2C3E50", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
        <BellRing size={18} color="#C0392B" /> Alarme incendie
      </h3>
      <p style={{ margin: "6px 0 16px", fontSize: 13, color: "#6C757D" }}>
        Réservé au conseiller. Doit correspondre au PMU ou à la programmation du panneau d’alarme incendie. Sert aux
        incidents Sentinelle : zone avisée en phase d’alerte et dénombrement par étage.
      </p>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(240px, 1fr))", gap: 14 }}>
        <label>
          <span style={label}>Type de système</span>
          <select style={field} value={config.stages} onChange={(e) => setConfig({ ...config, stages: e.target.value as Config["stages"] })}>
            <option value="SINGLE">Une étape — tout le monde évacue</option>
            <option value="TWO_STAGE">Double étape — alerte, puis alarme générale</option>
          </select>
        </label>
        <label>
          <span style={label}>Zone d’alerte (double étape)</span>
          <select style={field} disabled={!twoStage} value={config.alertZoneRule} onChange={(e) => setConfig({ ...config, alertZoneRule: e.target.value as Config["alertZoneRule"] })}>
            {RULES.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
          </select>
        </label>
        <label>
          <span style={label}>Délai avant l’alarme générale (min)</span>
          <input style={field} type="number" min={0} max={60} disabled={!twoStage} value={config.generalAlarmDelayMinutes ?? ""} onChange={(e) => setConfig({ ...config, generalAlarmDelayMinutes: e.target.value === "" ? null : Number(e.target.value) })} />
        </label>
      </div>

      <label style={{ display: "block", marginTop: 14 }}>
        <span style={label}>Étages, du plus bas au plus haut, séparés par des virgules</span>
        <input style={field} value={floorsText} placeholder="SS1, RC, 2, 3, 4, 5" onChange={(e) => setFloorsText(e.target.value)} />
      </label>

      {floors.length > 0 && (
        <div style={{ marginTop: 14, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ color: "#6C757D", textAlign: "left" }}>
                <th style={{ padding: "6px 8px" }}>Étage</th>
                <th style={{ padding: "6px 8px" }}>Dénombrement</th>
                {twoStage && config.alertZoneRule === "CUSTOM" && <th style={{ padding: "6px 8px" }}>Étages en alerte si l’alarme part de cet étage</th>}
              </tr>
            </thead>
            <tbody>
              {floors.map((floor) => (
                <tr key={floor} style={{ borderTop: "1px solid #F1F3F5" }}>
                  <td style={{ padding: "6px 8px", fontWeight: 600, color: "#2C3E50" }}>{floor}</td>
                  <td style={{ padding: "6px 8px" }}>
                    <select style={{ ...field, width: "auto" }} value={config.floorReporting[floor] ?? "FLOOR"} onChange={(e) => setConfig({ ...config, floorReporting: { ...config.floorReporting, [floor]: e.target.value as "FLOOR" | "TENANT" } })}>
                      <option value="FLOOR">Étage entier (« étage évacué »)</option>
                      <option value="TENANT">Par locataire (« locataire évacué »)</option>
                    </select>
                  </td>
                  {twoStage && config.alertZoneRule === "CUSTOM" && (
                    <td style={{ padding: "6px 8px" }}>
                      <input style={field} placeholder="ex. 4, 5, 6" value={(config.customZones[floor] ?? []).join(", ")} onChange={(e) => setConfig({ ...config, customZones: { ...config.customZones, [floor]: e.target.value.split(",").map((f) => f.trim()).filter(Boolean) } })} />
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 14, marginTop: 14 }}>
        <label>
          <span style={label}>Source</span>
          <select style={field} value={config.source ?? ""} onChange={(e) => setConfig({ ...config, source: (e.target.value || null) as Config["source"] })}>
            <option value="">—</option>
            <option value="PMU">PMU</option>
            <option value="PANEL_PROGRAMMING">Programmation du panneau</option>
          </select>
        </label>
        <label>
          <span style={label}>Validée par</span>
          <input style={field} value={config.validatedByName ?? ""} onChange={(e) => setConfig({ ...config, validatedByName: e.target.value })} />
        </label>
        <label>
          <span style={label}>Date de validation</span>
          <input style={field} type="date" value={config.validatedAt ? config.validatedAt.slice(0, 10) : ""} onChange={(e) => setConfig({ ...config, validatedAt: e.target.value || null })} />
        </label>
      </div>
      <label style={{ display: "block", marginTop: 14 }}>
        <span style={label}>Notes</span>
        <textarea style={{ ...field, resize: "vertical" }} rows={2} value={config.notes ?? ""} onChange={(e) => setConfig({ ...config, notes: e.target.value })} />
      </label>

      <button type="button" onClick={() => void save()} disabled={saving} className="rounded" style={{ marginTop: 16, padding: "9px 16px", border: "none", background: "#C0392B", color: "#FFFFFF", fontWeight: 600, fontSize: 14, opacity: saving ? 0.7 : 1 }}>
        {saving ? "Enregistrement…" : "Enregistrer la configuration"}
      </button>
    </section>
  );
}
