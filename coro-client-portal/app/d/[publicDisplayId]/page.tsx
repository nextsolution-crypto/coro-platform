"use client";

import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import styles from "./player.module.css";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:3002/api";
const SESSION_PREFIX = "coro_display_web_";

type PublicStatus = {
  available: boolean;
  activationRequired: boolean;
  location?: { label: string; floor: string };
  capability?: string;
  emergencyEligible?: boolean;
};
type RotationItem = { id: string; sha256: string; mimeType: string; contentPath: string };
type Rotation = {
  planSeconds: number;
  communicationSeconds: number;
  safetySeconds: number;
  communication: RotationItem[];
  safety: RotationItem[];
};
type Slot = { kind: "PLAN" } | { kind: "COMMUNICATION" | "SAFETY"; item: RotationItem };
type Manifest = {
  capability: string;
  emergencyEligible: boolean;
  pollingSeconds: number;
  rotation?: Rotation | null;
  emergencyHold?: boolean;
  publication: null | {
    id: string;
    versionNumber: number;
    variantVersion: number;
    variantSha256: string;
    variantMimeType: string;
    contentPath: string;
  };
};

class HttpError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function json<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, cache: "no-store" });
  if (!response.ok) throw new HttpError(response.status === 401 ? "Activation ou session refusée." : "Service temporairement indisponible.", response.status);
  return response.json();
}

export default function DisplayWebPlayer({ params }: { params: Promise<{ publicDisplayId: string }> }) {
  const [publicDisplayId, setPublicDisplayId] = useState("");
  const [status, setStatus] = useState<PublicStatus | null>(null);
  const [code, setCode] = useState("");
  const [token, setToken] = useState("");
  const [manifest, setManifest] = useState<Manifest | null>(null);
  const [content, setContent] = useState("");
  const [error, setError] = useState("");
  const [statusLoading, setStatusLoading] = useState(true);
  const [offline, setOffline] = useState(false);
  const contentRef = useRef("");
  const publicationRef = useRef("");
  const syncInFlight = useRef(false);
  // Rotation : images approuvées par CORO, en mémoire seulement (jamais hors ligne).
  const rotationBlobs = useRef(new Map<string, string>());
  const playCounts = useRef(new Map<string, { plays: number; seconds: number }>());
  const [slot, setSlot] = useState<Slot>({ kind: "PLAN" });

  const loadStatus = useCallback(async (id: string) => {
    setStatusLoading(true);
    setError("");
    try {
      setStatus(await json<PublicStatus>(`${API}/display-public/d/${id}`));
    } catch (cause) {
      setStatus(null);
      setError(cause instanceof Error ? cause.message : "Connexion au service Display impossible.");
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void params.then(({ publicDisplayId: id }) => {
      setPublicDisplayId(id);
      setToken(localStorage.getItem(`${SESSION_PREFIX}${id}`) ?? "");
      void loadStatus(id);
    }).catch(() => {
      setError("Adresse CORO Display invalide.");
      setStatusLoading(false);
    });
  }, [loadStatus, params]);

  const loadRotation = useCallback(async (rotation: Rotation | null) => {
    const wanted = new Map<string, RotationItem>();
    for (const item of [...(rotation?.communication ?? []), ...(rotation?.safety ?? [])])
      wanted.set(`${item.id}:${item.sha256}`, item);
    for (const [key, url] of rotationBlobs.current) {
      if (!wanted.has(key)) {
        URL.revokeObjectURL(url);
        rotationBlobs.current.delete(key);
      }
    }
    for (const [key, item] of wanted) {
      if (rotationBlobs.current.has(key)) continue;
      try {
        const response = await fetch(`${API}${item.contentPath}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
        });
        if (!response.ok) continue;
        rotationBlobs.current.set(key, URL.createObjectURL(await response.blob()));
      } catch {
        // Un contenu secondaire indisponible est simplement sauté : le plan reste affiché.
      }
    }
  }, [token]);

  const flushPlays = useCallback(async () => {
    if (!playCounts.current.size) return;
    const items = [...playCounts.current.entries()].map(([contentId, v]) => ({ contentId, ...v }));
    playCounts.current = new Map();
    try {
      await json(`${API}/display-public/d/${publicDisplayId}/plays`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ items }),
      });
    } catch {
      for (const item of items) {
        const prev = playCounts.current.get(item.contentId) ?? { plays: 0, seconds: 0 };
        playCounts.current.set(item.contentId, { plays: prev.plays + item.plays, seconds: prev.seconds + item.seconds });
      }
    }
  }, [publicDisplayId, token]);

  const sync = useCallback(async () => {
    if (!publicDisplayId || !token || syncInFlight.current) return;
    syncInFlight.current = true;
    try {
      const next = await json<Manifest>(`${API}/display-public/d/${publicDisplayId}/manifest`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      setManifest(next);
      setOffline(false);
      setError("");
      await loadRotation(next.rotation ?? null);
      await flushPlays();
      if (!next.publication) {
        publicationRef.current = "";
        if (contentRef.current) URL.revokeObjectURL(contentRef.current);
        contentRef.current = "";
        setContent("");
        return;
      }
      const publicationKey = `${next.publication.id}:${next.publication.versionNumber}:${next.publication.variantVersion}:${next.publication.variantSha256}`;
      if (publicationRef.current === publicationKey && contentRef.current) return;
      const response = await fetch(`${API}${next.publication.contentPath}`, {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      if (!response.ok) throw new HttpError(response.status === 401 ? "Activation ou session refusée." : "Plan indisponible.", response.status);
      const blob = await response.blob();
      const nextUrl = URL.createObjectURL(blob);
      if (contentRef.current) URL.revokeObjectURL(contentRef.current);
      contentRef.current = nextUrl;
      publicationRef.current = publicationKey;
      setContent(nextUrl);
      await json(`${API}/display-public/d/${publicDisplayId}/confirm`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ publicationId: next.publication.id, version: next.publication.versionNumber }),
      });
    } catch (cause) {
      if (cause instanceof HttpError && cause.status === 401) {
        localStorage.removeItem(`${SESSION_PREFIX}${publicDisplayId}`);
        if (contentRef.current) URL.revokeObjectURL(contentRef.current);
        contentRef.current = "";
        publicationRef.current = "";
        setContent("");
        setManifest(null);
        setToken("");
        setOffline(false);
        setError(cause.message);
        return;
      }
      setOffline(true);
      if (!contentRef.current) setError(cause instanceof Error ? cause.message : "Synchronisation impossible.");
    } finally {
      syncInFlight.current = false;
    }
  }, [publicDisplayId, token, loadRotation, flushPlays]);

  // Cycle plan → communication → sensibilisation. Plan seul hors ligne, en urgence ou sans rotation.
  const activeRotation = !offline && !manifest?.emergencyHold ? manifest?.rotation ?? null : null;
  // Clé stable : la synchronisation toutes les 30 s ne doit pas redémarrer le cycle.
  const rotationKey = activeRotation ? JSON.stringify(activeRotation) : "";
  useEffect(() => {
    const rotation: Rotation | null = rotationKey ? JSON.parse(rotationKey) : null;
    if (!rotation || !content) {
      setSlot({ kind: "PLAN" });
      return;
    }
    let cancelled = false;
    let timer = 0;
    let cycle = 0;
    const ready = (items: RotationItem[]) => items.filter((i) => rotationBlobs.current.has(`${i.id}:${i.sha256}`));
    const sequence = () => {
      const steps: Array<{ slot: Slot; seconds: number }> = [{ slot: { kind: "PLAN" }, seconds: rotation.planSeconds }];
      const comm = ready(rotation.communication);
      const safety = ready(rotation.safety);
      if (comm.length) steps.push({ slot: { kind: "COMMUNICATION", item: comm[cycle % comm.length] }, seconds: rotation.communicationSeconds });
      if (safety.length) steps.push({ slot: { kind: "SAFETY", item: safety[cycle % safety.length] }, seconds: rotation.safetySeconds });
      return steps;
    };
    const run = (steps: Array<{ slot: Slot; seconds: number }>, index: number) => {
      if (cancelled) return;
      if (index >= steps.length) {
        cycle += 1;
        run(sequence(), 0);
        return;
      }
      const step = steps[index];
      setSlot(step.slot);
      timer = window.setTimeout(() => {
        if (step.slot.kind !== "PLAN") {
          const id = step.slot.item.id;
          const prev = playCounts.current.get(id) ?? { plays: 0, seconds: 0 };
          playCounts.current.set(id, { plays: prev.plays + 1, seconds: prev.seconds + step.seconds });
        }
        run(steps, index + 1);
      }, step.seconds * 1000);
    };
    run(sequence(), 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setSlot({ kind: "PLAN" });
    };
  }, [rotationKey, content]);

  useEffect(() => {
    void sync();
    if (!manifest?.pollingSeconds) return;
    const timer = window.setInterval(() => void sync(), Math.max(15, manifest.pollingSeconds) * 1000);
    return () => window.clearInterval(timer);
  }, [manifest?.pollingSeconds, sync]);

  useEffect(() => () => {
    if (contentRef.current) URL.revokeObjectURL(contentRef.current);
    for (const url of rotationBlobs.current.values()) URL.revokeObjectURL(url);
  }, []);

  async function activate(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
      const publicKeyJwk = await crypto.subtle.exportKey("jwk", keys.publicKey);
      const result = await json<{ token: string }>(`${API}/display-public/d/${publicDisplayId}/activate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, keyId: crypto.randomUUID(), publicKeyJwk }),
      });
      localStorage.setItem(`${SESSION_PREFIX}${publicDisplayId}`, result.token);
      setToken(result.token);
      setCode("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Activation impossible.");
    }
  }

  if (statusLoading) return <main className={styles.shell}><p>Connexion sécurisée à CORO Display…</p></main>;
  if (!status)
    return (
      <main className={styles.shell}>
        <section className={styles.activation}>
          <p className={styles.brand}>CORO Display</p>
          <h1>Connexion impossible</h1>
          <p role="alert" className={styles.error}>{error || "Le service Display ne répond pas."}</p>
          <button type="button" disabled={!publicDisplayId} onClick={() => void loadStatus(publicDisplayId)}>Réessayer</button>
        </section>
      </main>
    );
  if (!status.available) return <main className={styles.shell}><h1>CORO Display</h1><p role="alert">Cet affichage n’est pas disponible.</p></main>;
  if (!token)
    return (
      <main className={styles.shell}>
        <section className={styles.activation}>
          <p className={styles.brand}>CORO Display</p>
          <h1>Activer cet affichage</h1>
          <p>{status.location?.floor} — {status.location?.label}</p>
          <p>Cet appareil n’est pas encore activé. Entrez le code temporaire fourni par le responsable autorisé.</p>
          <form onSubmit={activate}>
            <label>Code d’activation<input inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={(event) => setCode(event.target.value.replace(/\D/g, ""))} required /></label>
            <button type="submit">Activer l’appareil</button>
          </form>
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </section>
      </main>
    );
  return (
    <main className={styles.player}>
      <header><span>CORO Display</span><span>{offline ? "Hors ligne — dernière version conservée" : manifest?.emergencyHold ? "Plan seul — situation d’urgence en cours" : slot.kind === "PLAN" ? "Synchronisé" : slot.kind === "SAFETY" ? "Sensibilisation" : "Communication"}</span></header>
      {content && slot.kind !== "PLAN" && rotationBlobs.current.get(`${slot.item.id}:${slot.item.sha256}`) ? (
        <img
          src={rotationBlobs.current.get(`${slot.item.id}:${slot.item.sha256}`)}
          alt={slot.kind === "SAFETY" ? "Message de sensibilisation approuvé" : "Communication approuvée"}
        />
      ) : content ? (
        <img src={content} alt="Plan d’évacuation approuvé" />
      ) : (
        <p>{error || "Aucun plan approuvé publié pour cet emplacement."}</p>
      )}
      <footer>Profil {manifest?.capability ?? "WEB_VIEW_ONLY"} · urgence réelle non admissible</footer>
    </main>
  );
}
