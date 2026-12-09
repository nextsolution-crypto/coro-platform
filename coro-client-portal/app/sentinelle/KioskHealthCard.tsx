'use client';
import { useEffect, useState } from 'react';
import { apiGet } from '../store/auth';

// État de la borne Sentinelle et son journal des 30 derniers jours
// (démarrages, réseau, alimentation, alertes envoyées).

type Health = {
  configured: boolean;
  status?: 'ONLINE' | 'LATE' | 'OFFLINE' | 'NEVER_SEEN' | 'DISABLED';
  lastSeenAt?: string | null;
  reportsStatus?: boolean;
  bootStartedAt?: string | null;
  batteryLevel?: number | null;
  charging?: boolean | null;
  unpluggedSince?: string | null;
  pendingCount?: number | null;
  offlineSince?: string | null;
  events?: { id: string; type: string; source: string; label: string; occurredAt: string; details?: Record<string, unknown> }[];
};

const STATUS: Record<string, { label: string; color: string; bg: string }> = {
  ONLINE: { label: 'En ligne', color: '#1E8449', bg: '#EAFAF1' },
  LATE: { label: 'Signal en retard', color: '#B9770E', bg: '#FEF5E7' },
  OFFLINE: { label: 'Hors ligne', color: '#C0392B', bg: '#FDEDEC' },
  NEVER_SEEN: { label: 'Jamais connectée', color: '#6C757D', bg: '#F1F3F5' },
  DISABLED: { label: 'Désactivée', color: '#6C757D', bg: '#F1F3F5' },
};

const ALERT_TYPES = new Set(['SILENT', 'UNPLUGGED_ALERT', 'BATTERY_ALERT', 'NETWORK_LOST', 'POWER_UNPLUGGED', 'BATTERY_LOW']);
const GOOD_TYPES = new Set(['RECOVERED', 'NETWORK_RESTORED', 'POWER_PLUGGED', 'QUEUE_FLUSHED']);

const when = (value?: string | null) =>
  value
    ? new Date(value).toLocaleString('fr-CA', { dateStyle: 'medium', timeStyle: 'short' })
    : '—';

/** « 12 min », « 3 h 05 », « 4 j 18 h ». */
export function formatDuration(minutes: number): string {
  const total = Math.max(1, Math.round(minutes));
  const days = Math.floor(total / 1440);
  const hours = Math.floor((total % 1440) / 60);
  const mins = total % 60;
  if (days > 0) return `${days} j ${hours} h`;
  if (hours > 0) return `${hours} h ${String(mins).padStart(2, '0')}`;
  return `${mins} min`;
}

function detailText(event: NonNullable<Health['events']>[number]) {
  const d = (event.details || {}) as Record<string, unknown>;
  const parts: string[] = [];
  if (typeof d.durationMs === 'number') parts.push(`durée ${formatDuration(d.durationMs / 60000)}`);
  if (typeof d.count === 'number') parts.push(`${d.count} pointage(s)`);
  if (typeof d.level === 'number') parts.push(`batterie ${d.level} %`);
  if (d.cause === 'RESTARTED') parts.push('cause : borne redémarrée');
  if (d.cause === 'NETWORK') parts.push('cause : réseau coupé');
  if (d.cause === 'UNKNOWN') parts.push('cause : rien noté par la borne');
  return parts.join(' · ');
}

export default function KioskHealthCard({ buildingId }: { buildingId: string }) {
  const [health, setHealth] = useState<Health | null>(null);
  const [showAll, setShowAll] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      apiGet(`/client-portal/buildings/${buildingId}/sentinelle/kiosk-health`)
        .then((data: Health) => {
          if (!cancelled) setHealth(data);
        })
        .catch(() => undefined);
    void load();
    const interval = setInterval(load, 60_000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [buildingId]);

  if (!health?.configured) return null;
  const st = STATUS[health.status ?? 'NEVER_SEEN'] ?? STATUS.NEVER_SEEN;
  const events = health.events ?? [];
  const visible = showAll ? events : events.slice(0, 8);

  return (
    <section
      aria-label="État de la borne"
      style={{ backgroundColor: '#FFFFFF', borderRadius: 6, border: '1px solid #E9ECEF', marginBottom: 16, overflow: 'hidden' }}
    >
      <div style={{ padding: '14px 20px', borderBottom: '1px solid #E9ECEF', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <h2 style={{ margin: 0, fontSize: 15, fontWeight: 700, color: '#2C3E50' }}>État de la borne</h2>
        <span style={{ padding: '2px 10px', borderRadius: 10, fontSize: 12, fontWeight: 800, color: st.color, backgroundColor: st.bg }}>
          {st.label}
          {health.status === 'OFFLINE' && health.offlineSince ? ` depuis ${when(health.offlineSince)}` : ''}
        </span>
        <span style={{ marginLeft: 'auto', fontSize: 12, color: '#ADB5BD' }}>Dernier signal : {when(health.lastSeenAt)}</span>
      </div>

      <div style={{ padding: '12px 20px', display: 'flex', gap: 24, flexWrap: 'wrap', fontSize: 13, color: '#2C3E50' }}>
        <span>
          <strong>Batterie :</strong>{' '}
          {typeof health.batteryLevel === 'number' ? `${health.batteryLevel} %` : 'non communiquée'}
          {health.charging === true ? ' · branchée' : health.charging === false ? ' · sur batterie' : ''}
        </span>
        {health.charging === false && health.unpluggedSince ? (
          <span style={{ color: '#C0392B', fontWeight: 700 }}>Débranchée depuis {when(health.unpluggedSince)}</span>
        ) : null}
        <span>
          <strong>Dernier démarrage :</strong> {when(health.bootStartedAt)}
        </span>
        <span>
          <strong>Pointages en attente :</strong> {health.pendingCount ?? 0}
        </span>
      </div>
      {!health.reportsStatus ? (
        <p style={{ margin: '0 20px 12px', fontSize: 12, color: '#6C757D' }}>
          Cette borne n’envoie pas encore son état détaillé : rechargez sa page pour activer le journal.
        </p>
      ) : null}

      <div style={{ borderTop: '1px solid #F1F3F5' }}>
        {visible.length === 0 ? (
          <p style={{ margin: 0, padding: '14px 20px', fontSize: 13, color: '#ADB5BD' }}>Aucun événement dans les 30 derniers jours.</p>
        ) : (
          visible.map((event) => {
            const color = ALERT_TYPES.has(event.type) ? '#C0392B' : GOOD_TYPES.has(event.type) ? '#1E8449' : '#2C3E50';
            const detail = detailText(event);
            return (
              <div key={event.id} style={{ padding: '8px 20px', borderBottom: '1px solid #F8F9FA', display: 'flex', gap: 12, fontSize: 13 }}>
                <span style={{ color: '#6C757D', minWidth: 150 }}>{when(event.occurredAt)}</span>
                <span style={{ color, fontWeight: 700 }}>{event.label}</span>
                {detail ? <span style={{ color: '#6C757D' }}>{detail}</span> : null}
                {event.source === 'SERVEUR' ? <span style={{ marginLeft: 'auto', fontSize: 11, color: '#ADB5BD' }}>CORO</span> : null}
              </div>
            );
          })
        )}
        {events.length > 8 ? (
          <button
            type="button"
            onClick={() => setShowAll((v) => !v)}
            style={{ margin: '8px 20px 12px', padding: '6px 12px', borderRadius: 4, border: '1px solid #E9ECEF', backgroundColor: '#FFFFFF', fontSize: 12, fontWeight: 700, color: '#2C3E50', cursor: 'pointer' }}
          >
            {showAll ? 'Afficher moins' : `Afficher les ${events.length} événements`}
          </button>
        ) : null}
      </div>
    </section>
  );
}
