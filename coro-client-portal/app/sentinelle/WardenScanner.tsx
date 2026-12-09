'use client';
import { useEffect, useRef, useState } from 'react';

// Le responsable scanne, à la suite, les QR personnels (badge, téléphone,
// invitation visiteur) de ceux qui ne peuvent pas confirmer eux-mêmes
// (Sentinelle, lot 2, déc. 2026). La caméra reste ouverte entre deux scans.

export type ScanOutcome = { ok: boolean; text: string };

/** Extrait le jeton d'un QR personnel : URL se terminant par le jeton, ou jeton brut. */
export function tokenFromQr(decoded: string): string | null {
  let token = decoded.trim();
  if (token.includes('/')) token = token.split('/').filter(Boolean).pop() ?? '';
  token = token.split('?')[0];
  return token.length >= 10 && token.length <= 200 ? token : null;
}

export default function WardenScanner({
  onScan,
  onClose,
}: {
  onScan: (token: string) => Promise<ScanOutcome>;
  onClose: () => void;
}) {
  const divId = 'coro-warden-reader';
  const [last, setLast] = useState<ScanOutcome | null>(null);
  const [cameraError, setCameraError] = useState('');
  const recent = useRef<Map<string, number>>(new Map());
  const busy = useRef(false);

  useEffect(() => {
    let scanner: { stop: () => Promise<void> } | null = null;
    let cancelled = false;
    void (async () => {
      try {
        const { Html5Qrcode } = await import('html5-qrcode');
        if (cancelled) return;
        const instance = new Html5Qrcode(divId);
        scanner = instance;
        await instance.start(
          { facingMode: 'environment' },
          { fps: 10, qrbox: { width: 240, height: 240 } },
          (decoded: string) => {
            const token = tokenFromQr(decoded);
            if (!token || busy.current) return;
            // Même code relu dans les 4 s : ignoré.
            const seen = recent.current.get(token);
            if (seen && Date.now() - seen < 4000) return;
            recent.current.set(token, Date.now());
            busy.current = true;
            void onScan(token)
              .then((outcome) => setLast(outcome))
              .catch(() => setLast({ ok: false, text: 'Réseau indisponible : confirmez cette personne dans la liste.' }))
              .finally(() => {
                busy.current = false;
              });
          },
          () => undefined,
        );
      } catch {
        if (!cancelled) setCameraError('Caméra indisponible. Autorisez la caméra ou confirmez dans la liste.');
      }
    })();
    return () => {
      cancelled = true;
      scanner?.stop().catch(() => undefined);
    };
  }, [onScan]);

  return (
    <div role="dialog" aria-label="Scanner un QR personnel" style={{ position: 'fixed', inset: 0, backgroundColor: 'rgba(44,62,80,0.92)', zIndex: 60, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}>
      <div style={{ backgroundColor: '#FFFFFF', borderRadius: 6, padding: 16, width: '100%', maxWidth: 420 }}>
        <p style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 800, color: '#2C3E50' }}>Scanner les QR personnels</p>
        <p style={{ margin: '0 0 10px', fontSize: 12, color: '#6C757D' }}>Badge, téléphone ou invitation visiteur. Enchaînez les scans.</p>
        <div id={divId} style={{ width: '100%', minHeight: 260, backgroundColor: '#000000', borderRadius: 4 }} />
        {cameraError ? <p role="alert" style={{ margin: '10px 0 0', fontSize: 13, color: '#C0392B', fontWeight: 700 }}>{cameraError}</p> : null}
        {last ? (
          <p
            role="status"
            style={{
              margin: '10px 0 0',
              padding: '10px 12px',
              borderRadius: 4,
              fontSize: 14,
              fontWeight: 700,
              backgroundColor: last.ok ? '#EAFAF1' : '#FEF5E7',
              color: last.ok ? '#1E8449' : '#B9770E',
            }}
          >
            {last.text}
          </p>
        ) : null}
        <button
          type="button"
          onClick={onClose}
          style={{ marginTop: 12, width: '100%', padding: '12px', borderRadius: 4, border: 'none', backgroundColor: '#2C3E50', color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
        >
          Terminer
        </button>
      </div>
    </div>
  );
}
