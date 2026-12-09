'use client';
import { useCallback, useEffect, useState } from 'react';
import { apiDelete, apiGet, apiPost, apiPut } from '../store/auth';
import { confirmText } from '../store/confirm-dialog';

// Points de rassemblement d'un bâtiment (Sentinelle, lot 2, déc. 2026) :
// nom, emplacement, étages rattachés, et l'affiche avec le QR du point,
// scanné par chacun pendant une évacuation pour se déclarer en sécurité.

export type AssemblyPoint = {
  id: string;
  name: string;
  location: string | null;
  floors: string[];
  publicToken: string;
};

const input: React.CSSProperties = {
  width: '100%',
  padding: '9px 12px',
  borderRadius: 4,
  border: '1px solid #DEE2E6',
  fontSize: 14,
  boxSizing: 'border-box',
};
const smallButton = (bg: string, color = '#FFFFFF'): React.CSSProperties => ({
  padding: '7px 12px',
  borderRadius: 4,
  border: bg === '#FFFFFF' ? '1px solid #E9ECEF' : 'none',
  backgroundColor: bg,
  color,
  fontSize: 12,
  fontWeight: 700,
  cursor: 'pointer',
  whiteSpace: 'nowrap',
});

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Affiche à imprimer : QR du point, consignes FR/EN. */
async function printPoster(point: AssemblyPoint, buildingName: string) {
  const QRCode = (await import('qrcode')).default;
  const url = `${window.location.origin}/rassemblement/${point.publicToken}`;
  const qr = await QRCode.toDataURL(url, { width: 520, margin: 1, color: { dark: '#2C3E50', light: '#FFFFFF' } });
  const win = window.open('', '_blank', 'width=900,height=1100');
  if (!win) return;
  win.document.open();
  win.document.write(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>${escapeHtml(point.name)}</title>
<style>
body{font-family:Arial,Helvetica,sans-serif;color:#2C3E50;margin:0;padding:36px;text-align:center}
.tag{display:inline-block;background:#1E8449;color:#fff;font-weight:900;letter-spacing:.06em;padding:10px 22px;border-radius:6px;font-size:22px}
h1{font-size:44px;margin:18px 0 4px}h2{font-size:20px;margin:0 0 18px;color:#6C757D;font-weight:600}
img{width:360px;height:360px;margin:8px auto}
.steps{font-size:20px;line-height:1.5;margin:14px auto;max-width:640px}
.en{color:#6C757D;font-size:17px}
.foot{margin-top:18px;font-size:12px;color:#ADB5BD}
</style></head><body>
<div class="tag">POINT DE RASSEMBLEMENT · ASSEMBLY POINT</div>
<h1>${escapeHtml(point.name)}</h1>
<h2>${escapeHtml(buildingName)}${point.location ? ` — ${escapeHtml(point.location)}` : ''}</h2>
<img src="${qr}" alt="QR du point de rassemblement">
<p class="steps"><strong>Évacuation : en arrivant ici, scannez ce code</strong> et touchez « Je suis en sécurité » ou « J’ai besoin d’aide ».<br><span class="en">During an evacuation, scan this code when you arrive and tap “I am safe” or “I need help”.</span></p>
${point.floors.length ? `<p class="steps">Étages · Floors : <strong>${escapeHtml(point.floors.join(', '))}</strong></p>` : ''}
<p class="steps">Visiteurs et entrepreneurs : présentez-vous au responsable du point.<br><span class="en">Visitors and contractors: report to the assembly point warden.</span></p>
<p class="foot">CORO Sentinelle</p>
</body></html>`);
  win.document.close();
  win.focus();
  setTimeout(() => win.print(), 400);
}

export default function AssemblyPointsCard({ buildingId }: { buildingId: string }) {
  const [buildingName, setBuildingName] = useState('');
  const [points, setPoints] = useState<AssemblyPoint[]>([]);
  const [knownFloors, setKnownFloors] = useState<string[]>([]);
  const [editing, setEditing] = useState<AssemblyPoint | 'new' | null>(null);
  const [form, setForm] = useState({ name: '', location: '', floors: '' });
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    try {
      setPoints((await apiGet(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points`)) ?? []);
    } catch {
      setPoints([]);
    }
  }, [buildingId]);

  useEffect(() => {
    apiGet(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points`)
      .then((list: AssemblyPoint[]) => setPoints(list ?? []))
      .catch(() => setPoints([]));
    apiGet('/client-portal/buildings')
      .then((list: { id: string; name: string }[]) => setBuildingName(list?.find?.((b) => b.id === buildingId)?.name ?? ''))
      .catch(() => undefined);
    apiGet(`/client-portal/buildings/${buildingId}/fire-alarm`)
      .then((config: { floors?: string[] }) => setKnownFloors(Array.isArray(config?.floors) ? config.floors : []))
      .catch(() => undefined);
  }, [buildingId]);

  const startEdit = (point: AssemblyPoint | 'new') => {
    setEditing(point);
    setMessage('');
    setForm(
      point === 'new'
        ? { name: '', location: '', floors: '' }
        : { name: point.name, location: point.location ?? '', floors: point.floors.join(', ') },
    );
  };

  const save = async () => {
    const body = { name: form.name, location: form.location, floors: form.floors };
    try {
      if (editing === 'new') await apiPost(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points`, body);
      else if (editing) await apiPut(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points/${editing.id}`, body);
      setEditing(null);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Point non enregistré.');
    }
  };

  const remove = async (point: AssemblyPoint) => {
    if (!(await confirmText(`Retirer le point « ${point.name} » ? Son affiche cessera de fonctionner.`))) return;
    try {
      await apiDelete(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points/${point.id}`);
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Point non retiré.');
    }
  };

  const regenerate = async (point: AssemblyPoint) => {
    if (!(await confirmText(`Nouveau QR pour « ${point.name} » ? L’ancienne affiche cessera de fonctionner : il faudra imprimer la nouvelle.`))) return;
    try {
      await apiPost(`/client-portal/buildings/${buildingId}/sentinelle/assembly-points/${point.id}/regenerate`, {});
      await load();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'QR non régénéré.');
    }
  };

  const toggleFloor = (floor: string) => {
    const current = form.floors.split(',').map((f) => f.trim()).filter(Boolean);
    const next = current.includes(floor) ? current.filter((f) => f !== floor) : [...current, floor];
    setForm({ ...form, floors: next.join(', ') });
  };
  const selectedFloors = form.floors.split(',').map((f) => f.trim()).filter(Boolean);

  return (
    <section aria-label="Points de rassemblement" style={{ backgroundColor: '#FFFFFF', borderRadius: 6, border: '1px solid #E9ECEF', marginBottom: 16, overflow: 'hidden' }}>
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #E9ECEF', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>Points de rassemblement</h2>
        <span style={{ fontSize: 12, color: '#ADB5BD' }}>
          Chacun scanne le QR du point pendant une évacuation pour se déclarer en sécurité.
        </span>
        <button type="button" onClick={() => startEdit('new')} style={{ ...smallButton('#2C3E50'), marginLeft: 'auto' }}>
          + Ajouter un point
        </button>
      </div>

      {message ? <p role="alert" style={{ margin: '10px 20px 0', fontSize: 13, color: '#C0392B', fontWeight: 600 }}>{message}</p> : null}

      {editing ? (
        <div style={{ padding: '14px 20px', borderBottom: '1px solid #F1F3F5', display: 'grid', gap: 10 }}>
          <label style={{ fontSize: 12, fontWeight: 700, color: '#6C757D' }}>
            Nom du point
            <input style={input} value={form.name} maxLength={80} placeholder="Ex. : Stationnement Est" onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </label>
          <label style={{ fontSize: 12, fontWeight: 700, color: '#6C757D' }}>
            Emplacement (facultatif)
            <input style={input} value={form.location} maxLength={200} placeholder="Ex. : coin nord-est, près du lampadaire" onChange={(e) => setForm({ ...form, location: e.target.value })} />
          </label>
          <div style={{ fontSize: 12, fontWeight: 700, color: '#6C757D' }}>
            Étages rattachés
            {knownFloors.length ? (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
                {knownFloors.map((floor) => (
                  <button
                    key={floor}
                    type="button"
                    onClick={() => toggleFloor(floor)}
                    style={smallButton(selectedFloors.includes(floor) ? '#1E8449' : '#FFFFFF', selectedFloors.includes(floor) ? '#FFFFFF' : '#2C3E50')}
                  >
                    {floor}
                  </button>
                ))}
              </div>
            ) : null}
            <input style={{ ...input, marginTop: 6 }} value={form.floors} placeholder="Ex. : RC, 1, 2" onChange={(e) => setForm({ ...form, floors: e.target.value })} />
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" onClick={() => void save()} style={smallButton('#C0392B')}>Enregistrer</button>
            <button type="button" onClick={() => setEditing(null)} style={smallButton('#FFFFFF', '#2C3E50')}>Annuler</button>
          </div>
        </div>
      ) : null}

      {points.length === 0 && !editing ? (
        <p style={{ margin: 0, padding: '14px 20px', fontSize: 13, color: '#ADB5BD' }}>
          Aucun point défini. Ajoutez-en un, imprimez son affiche et fixez-la au point de rassemblement.
        </p>
      ) : (
        points.map((point) => (
          <div key={point.id} style={{ padding: '10px 20px', borderBottom: '1px solid #F8F9FA', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <div style={{ flex: 1, minWidth: 200 }}>
              <p style={{ margin: 0, fontSize: 14, fontWeight: 700, color: '#2C3E50' }}>{point.name}</p>
              <p style={{ margin: '2px 0 0', fontSize: 12, color: '#6C757D' }}>
                {point.location || 'Emplacement non précisé'}
                {point.floors.length ? ` · Étages : ${point.floors.join(', ')}` : ''}
              </p>
            </div>
            <button type="button" onClick={() => void printPoster(point, buildingName)} style={smallButton('#1E8449')}>Imprimer l’affiche</button>
            <button type="button" onClick={() => startEdit(point)} style={smallButton('#FFFFFF', '#2C3E50')}>Modifier</button>
            <button type="button" onClick={() => void regenerate(point)} style={smallButton('#FFFFFF', '#2C3E50')}>Nouveau QR</button>
            <button type="button" onClick={() => void remove(point)} style={smallButton('#FFFFFF', '#C0392B')}>Retirer</button>
          </div>
        ))
      )}
    </section>
  );
}
