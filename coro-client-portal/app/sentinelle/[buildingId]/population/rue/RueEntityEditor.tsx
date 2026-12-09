'use client';
import { useState } from 'react';
import { changedValues, FieldDef, toFormValue } from './rue-fields';

// Formulaire générique du configurateur RUE (ajout ou modification).

export const inputStyle: React.CSSProperties = {
  width: '100%', padding: '8px 10px', borderRadius: 4, border: '1px solid #DEE2E6', fontSize: 13, boxSizing: 'border-box', background: '#FFFFFF',
};

export const button = (bg: string, color = '#FFFFFF'): React.CSSProperties => ({
  padding: '7px 12px', borderRadius: 4, border: bg === '#FFFFFF' ? '1px solid #DEE2E6' : 'none',
  backgroundColor: bg, color, fontSize: 12, fontWeight: 700, cursor: 'pointer', whiteSpace: 'nowrap',
});

export default function RueEntityEditor({
  fields,
  original,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  fields: FieldDef[];
  original?: Record<string, unknown>;
  submitLabel: string;
  onSubmit: (values: Record<string, unknown>) => Promise<void>;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<Record<string, string | boolean>>(() =>
    Object.fromEntries(fields.map((f) => [f.key, toFormValue(f, original?.[f.key])])),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const missing = fields.find((f) => f.required && (form[f.key] === '' || form[f.key] === undefined));
    if (missing) return setError(`${missing.label} : requis`);
    const values = changedValues(fields, form, original);
    if (original && !Object.keys(values).length) return onCancel();
    setBusy(true);
    setError(null);
    try {
      await onSubmit(values);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Enregistrement impossible');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} style={{ background: '#F8F9FA', border: '1px solid #E9ECEF', borderRadius: 6, padding: 12, marginTop: 8 }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 10 }}>
        {fields.map((f) => (
          <label key={f.key} style={{ gridColumn: f.wide || f.type === 'textarea' ? '1 / -1' : undefined, fontSize: 12, color: '#6C757D', fontWeight: 600 }}>
            {f.type === 'checkbox' ? (
              <span style={{ display: 'flex', gap: 8, alignItems: 'center', color: '#2C3E50', paddingTop: 18 }}>
                <input type="checkbox" checked={form[f.key] === true} onChange={(e) => setForm({ ...form, [f.key]: e.target.checked })} />
                {f.label}
              </span>
            ) : (
              <>
                {f.label}{f.required ? ' *' : ''}
                {f.type === 'select' ? (
                  <select style={{ ...inputStyle, marginTop: 4 }} value={String(form[f.key] ?? '')} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}>
                    <option value="">—</option>
                    {(f.options ?? []).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                  </select>
                ) : f.type === 'textarea' ? (
                  <textarea rows={3} style={{ ...inputStyle, marginTop: 4, resize: 'vertical' }} value={String(form[f.key] ?? '')} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
                ) : (
                  <input
                    style={{ ...inputStyle, marginTop: 4 }}
                    type={f.type === 'date' ? 'date' : 'text'}
                    inputMode={f.type === 'number' ? 'decimal' : undefined}
                    value={String(form[f.key] ?? '')}
                    onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
                  />
                )}
                {f.hint ? <span style={{ display: 'block', fontWeight: 400, fontSize: 11, color: '#ADB5BD', marginTop: 2 }}>{f.hint}</span> : null}
              </>
            )}
          </label>
        ))}
      </div>
      {error ? <div role="alert" style={{ color: '#C0392B', fontSize: 12, marginTop: 8 }}>{error}</div> : null}
      <div style={{ display: 'flex', gap: 8, marginTop: 10 }}>
        <button type="submit" disabled={busy} style={button('#C0392B')}>{busy ? 'Enregistrement…' : submitLabel}</button>
        <button type="button" onClick={onCancel} style={button('#FFFFFF', '#2C3E50')}>Annuler</button>
      </div>
      {original ? <div style={{ fontSize: 11, color: '#ADB5BD', marginTop: 6 }}>Une modification retire la validation de l’élément (et l’approbation d’une zone pour l’alerte).</div> : null}
    </form>
  );
}
