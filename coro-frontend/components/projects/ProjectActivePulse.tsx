'use client';

import { useEffect } from 'react';
import { useParams } from 'next/navigation';
import api from '@/lib/api';

/**
 * Mesure du pilote : envoie au plus un signal par minute pendant que le conseiller
 * travaille réellement sur le projet (onglet visible et clavier ou souris utilisés
 * depuis moins de 2 minutes). Sert à contre-vérifier les heures déclarées.
 * Seuls les projets désignés pour une mesure en cours sont notés : sur tout autre
 * projet, le serveur répond « measured: false » et le signal s'arrête.
 */
const IDLE_LIMIT_MS = 2 * 60 * 1000;
const INTERVAL_MS = 60 * 1000;

export default function ProjectActivePulse({ param, surface }: { param: string; surface: string }) {
  const params = useParams();
  const raw = params?.[param];
  const projectId = Array.isArray(raw) ? raw[0] : raw;

  useEffect(() => {
    if (!projectId) return;
    let lastInput = Date.now();
    const mark = () => {
      lastInput = Date.now();
    };
    const events = ['keydown', 'pointerdown', 'pointermove', 'wheel', 'input'] as const;
    for (const name of events) window.addEventListener(name, mark, { passive: true });
    let timer = 0;
    const stop = () => {
      window.clearInterval(timer);
      for (const name of events) window.removeEventListener(name, mark);
    };
    timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      if (Date.now() - lastInput > IDLE_LIMIT_MS) return;
      api
        .post(`/projects/${encodeURIComponent(projectId)}/active-pulse`, { surface })
        .then((res) => {
          if (res.data?.measured === false) stop();
        })
        .catch(() => {
          /* la mesure ne doit jamais gêner le travail */
        });
    }, INTERVAL_MS);
    return stop;
  }, [projectId, surface]);

  return null;
}
