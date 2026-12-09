// Journal et signe de vie de la borne Sentinelle (décision du 8 déc. 2026).
//
// La borne note elle-même, avec l'heure : son démarrage (elle a été rallumée
// ou sa page relancée), la perte et le retour du réseau, le débranchement de
// la tablette et la batterie faible. Chaque minute, elle envoie son état et
// ce journal au serveur ; sans réseau, le journal attend sur la borne. C'est
// ce qui permet à CORO de dire pourquoi une borne s'est tue.

const EVENTS_PREFIX = 'coro_kiosk_events_v1:';
const DOWN_PREFIX = 'coro_kiosk_down_v1:';
const MAX_EVENTS = 300;
const HEARTBEAT_MS = 60_000;
export const KIOSK_APP_VERSION = 'kiosk-2026.12';

export type KioskEventType =
  | 'STARTED'
  | 'NETWORK_LOST'
  | 'NETWORK_RESTORED'
  | 'POWER_UNPLUGGED'
  | 'POWER_PLUGGED'
  | 'BATTERY_LOW'
  | 'QUEUE_FLUSHED'
  | 'PAGE_HIDDEN';

type KioskEvent = { id: string; type: KioskEventType; at: string; details?: Record<string, unknown> };

const randomId = () => {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
};

const read = <T,>(key: string, fallback: T): T => {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
};

const write = (key: string, value: unknown) => {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Stockage plein : le journal reste partiel.
  }
};

export function recordKioskEvent(kioskToken: string, type: KioskEventType, details?: Record<string, unknown>) {
  const events = read<KioskEvent[]>(EVENTS_PREFIX + kioskToken, []);
  events.push({ id: randomId(), type, at: new Date().toISOString(), ...(details ? { details } : {}) });
  write(EVENTS_PREFIX + kioskToken, events.slice(-MAX_EVENTS));
}

type BatteryManagerLike = EventTarget & { level: number; charging: boolean };

/**
 * Démarre le suivi de la borne. Renvoie une fonction d'arrêt.
 * `pendingCount` donne le nombre de pointages en attente d'envoi.
 */
export function startKioskHealth(apiUrl: string, kioskToken: string, pendingCount: () => number) {
  const bootId = randomId();
  const bootStartedAt = new Date().toISOString();
  let battery: BatteryManagerLike | null = null;
  let lowRecorded = false;
  let stopped = false;
  let sending = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  recordKioskEvent(kioskToken, 'STARTED');

  const markDown = () => {
    if (read<string | null>(DOWN_PREFIX + kioskToken, null)) return;
    write(DOWN_PREFIX + kioskToken, new Date().toISOString());
    recordKioskEvent(kioskToken, 'NETWORK_LOST');
  };

  const markUp = () => {
    const since = read<string | null>(DOWN_PREFIX + kioskToken, null);
    if (!since) return false;
    write(DOWN_PREFIX + kioskToken, null);
    recordKioskEvent(kioskToken, 'NETWORK_RESTORED', {
      since,
      durationMs: Math.max(0, Date.now() - new Date(since).getTime()),
    });
    return true;
  };

  const beat = async () => {
    if (stopped || sending) return;
    sending = true;
    const events = read<KioskEvent[]>(EVENTS_PREFIX + kioskToken, []);
    try {
      const response = await fetch(`${apiUrl}/occupancy/kiosk/heartbeat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kioskToken,
          bootId,
          bootStartedAt,
          appVersion: KIOSK_APP_VERSION,
          online: true,
          battery: battery ? { level: battery.level, charging: battery.charging } : null,
          pendingCount: pendingCount(),
          events,
        }),
      });
      if (response.ok) {
        // Retire seulement ce qui a été envoyé (d'autres événements ont pu arriver).
        const sentIds = new Set(events.map((event) => event.id));
        write(
          EVENTS_PREFIX + kioskToken,
          read<KioskEvent[]>(EVENTS_PREFIX + kioskToken, []).filter((event) => !sentIds.has(event.id)),
        );
        if (markUp()) {
          sending = false;
          void beat();
          return;
        }
      } else if (response.status >= 500 || response.status === 429) {
        markDown();
      }
    } catch {
      markDown();
    } finally {
      sending = false;
    }
  };

  const schedule = () => {
    if (stopped) return;
    timer = setTimeout(async () => {
      await beat();
      schedule();
    }, HEARTBEAT_MS);
  };

  const onOnline = () => void beat();
  const onOffline = () => markDown();
  const onHide = () => recordKioskEvent(kioskToken, 'PAGE_HIDDEN');
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  window.addEventListener('pagehide', onHide);

  // Batterie et alimentation (tablettes Android avec Chrome ; absent sur iPad).
  const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryManagerLike> };
  const onCharging = () => {
    if (!battery) return;
    recordKioskEvent(kioskToken, battery.charging ? 'POWER_PLUGGED' : 'POWER_UNPLUGGED', {
      level: Math.round(battery.level * 100),
    });
    if (battery.charging) lowRecorded = false;
    void beat();
  };
  const onLevel = () => {
    if (!battery) return;
    if (!battery.charging && battery.level < 0.2 && !lowRecorded) {
      lowRecorded = true;
      recordKioskEvent(kioskToken, 'BATTERY_LOW', { level: Math.round(battery.level * 100) });
      void beat();
    }
  };
  nav
    .getBattery?.()
    .then((manager) => {
      if (stopped) return;
      battery = manager;
      manager.addEventListener('chargingchange', onCharging);
      manager.addEventListener('levelchange', onLevel);
      onLevel();
      void beat();
    })
    .catch(() => undefined);

  void beat();
  schedule();

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    window.removeEventListener('pagehide', onHide);
    battery?.removeEventListener('chargingchange', onCharging);
    battery?.removeEventListener('levelchange', onLevel);
  };
}
