"use client";

// Refonte de la page Sentinelle Population (déc. 2026) : trois vues au lieu
// d'une longue page — Accueil (prêt à alerter), Préparer (mise en service
// guidée) et Historique et preuves — plus un mode « Alerte en cours » qui
// prend le dessus dès qu'un événement est ouvert.
//
// Technologies : React 19.2 (<Activity> côté page pour garder l'état des vues
// masquées, useEffectEvent pour l'horloge), API View Transitions du
// navigateur pour le changement de vue (désactivée si « réduire les
// animations »), requêtes de conteneur CSS et @starting-style.

import {
  useEffect,
  useEffectEvent,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import {
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  History,
  Home,
  Lock,
  Megaphone,
  Siren,
  UsersRound,
} from "lucide-react";
import type { SetupStep, SetupSummary } from "./PopulationSetupCard";
import css from "./population-modes.module.css";

export type PopulationView = "accueil" | "preparer" | "historique";

export const POPULATION_VIEWS: PopulationView[] = [
  "accueil",
  "preparer",
  "historique",
];

export function isPopulationView(value: unknown): value is PopulationView {
  return (
    typeof value === "string" &&
    (POPULATION_VIEWS as string[]).includes(value)
  );
}

/** Change de vue avec une transition native du navigateur quand elle existe. */
export function withViewTransition(update: () => void) {
  if (typeof document === "undefined") return update();
  const reduce = window.matchMedia?.(
    "(prefers-reduced-motion: reduce)",
  ).matches;
  const doc = document as Document & {
    startViewTransition?: (cb: () => void) => unknown;
  };
  if (reduce || typeof doc.startViewTransition !== "function") return update();
  doc.startViewTransition(update);
}

const VIEW_META: Record<
  PopulationView,
  { label: string; icon: typeof Home }
> = {
  accueil: { label: "Accueil", icon: Home },
  preparer: { label: "Préparer", icon: ClipboardCheck },
  historique: { label: "Historique et preuves", icon: History },
};

/* ------------------------------------------------------------------ */
/* Navigation entre les vues                                           */
/* ------------------------------------------------------------------ */

export function PopulationViewNav({
  view,
  onChange,
  setup,
  alertActive,
}: {
  view: PopulationView;
  onChange: (view: PopulationView) => void;
  setup: SetupSummary | null;
  alertActive: boolean;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const remaining = setup
    ? setup.steps.filter((s) => s.required && s.status !== "DONE").length
    : 0;

  // Flèches gauche/droite, Début/Fin : navigation au clavier (motif ARIA).
  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    const last = POPULATION_VIEWS.length - 1;
    const next =
      event.key === "ArrowRight"
        ? index === last ? 0 : index + 1
        : event.key === "ArrowLeft"
          ? index === 0 ? last : index - 1
          : event.key === "Home"
            ? 0
            : event.key === "End"
              ? last
              : null;
    if (next === null) return;
    event.preventDefault();
    refs.current[next]?.focus();
    onChange(POPULATION_VIEWS[next]);
  };

  return (
    <div className={css.navWrap}>
      <div role="tablist" aria-label="Vues Sentinelle Population" className={css.nav}>
        {POPULATION_VIEWS.map((key, index) => {
          const { label, icon: Icon } = VIEW_META[key];
          const selected = view === key;
          return (
            <button
              key={key}
              ref={(el) => {
                refs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`population-tab-${key}`}
              aria-selected={selected}
              aria-controls={`population-view-${key}`}
              tabIndex={selected ? 0 : -1}
              className={css.tab}
              data-selected={selected}
              onClick={() => onChange(key)}
              onKeyDown={(e) => onKeyDown(e, index)}
            >
              <Icon size={16} aria-hidden="true" />
              <span>{label}</span>
              {key === "accueil" && alertActive ? (
                <span className={css.tabBadgeAlert}>Alerte en cours</span>
              ) : null}
              {key === "preparer" && remaining > 0 ? (
                <span className={css.tabBadge} aria-label={`${remaining} étape(s) à faire`}>
                  {remaining}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Accueil : prêt à alerter                                            */
/* ------------------------------------------------------------------ */

export function PopulationHomeHero({
  setup,
  isActive,
  deliveryMode,
  canSend,
  activeSubscriberCount,
  onAlert,
  onPrepare,
}: {
  setup: SetupSummary | null;
  isActive: boolean;
  deliveryMode: "SANDBOX" | "LIVE" | null;
  canSend: boolean;
  activeSubscriberCount: number | null;
  onAlert: () => void;
  onPrepare: () => void;
}) {
  const readyLive = setup?.state === "READY_LIVE";
  const readyTest = setup?.state === "READY_TEST";
  const ready = isActive && (readyLive || readyTest);
  const live = deliveryMode === "LIVE";
  const remaining = setup
    ? setup.steps.filter((s) => s.required && s.status !== "DONE").length
    : null;

  const tone = ready ? (live ? "live" : "test") : "todo";
  const headline = ready
    ? live
      ? "Prêt à alerter la population"
      : "Prêt — en mode test"
    : setup?.state === "SUSPENDED"
      ? "Programme suspendu"
      : "Mise en service à terminer";
  const detail = ready
    ? "Choisissez le scénario, vérifiez la zone et le message déjà approuvés, puis confirmez. Les personnes les plus proches du site reçoivent l’alerte en premier."
    : remaining
      ? `Il reste ${remaining} étape${remaining > 1 ? "s" : ""} obligatoire${remaining > 1 ? "s" : ""} avant de pouvoir alerter.`
      : "Terminez la préparation pour activer l’envoi.";

  return (
    <section className={css.hero} data-tone={tone} aria-labelledby="population-home-title">
      <div className={css.heroText}>
        <p className={css.heroState}>
          <span className={css.heroDot} aria-hidden="true" />
          {ready ? (live ? "Envoi réel" : "Mode test") : "Préparation"}
        </p>
        <h2 id="population-home-title" className={css.heroTitle}>
          {headline}
        </h2>
        <p className={css.heroDetail}>{detail}</p>
        {activeSubscriberCount !== null ? (
          <p className={css.heroMeta}>
            <UsersRound size={16} aria-hidden="true" />
            {activeSubscriberCount.toLocaleString("fr-CA")} citoyen
            {activeSubscriberCount > 1 ? "s" : ""} inscrit
            {activeSubscriberCount > 1 ? "s" : ""}
          </p>
        ) : null}
      </div>
      {ready ? (
        <button
          type="button"
          className={css.alertButton}
          onClick={onAlert}
          disabled={!canSend}
          aria-describedby={canSend ? undefined : "population-alert-permission"}
        >
          <Megaphone size={34} aria-hidden="true" />
          <span className={css.alertButtonLabel}>Alerter la population</span>
          <span className={css.alertButtonSub}>
            {live ? "Envoi réel · une confirmation" : "Mode test · aucun citoyen joint"}
          </span>
        </button>
      ) : (
        <button type="button" className={css.prepareButton} onClick={onPrepare}>
          <ClipboardCheck size={28} aria-hidden="true" />
          <span className={css.alertButtonLabel}>Continuer la préparation</span>
          {setup ? (
            <span className={css.alertButtonSub}>
              {setup.done} étape{setup.done > 1 ? "s" : ""} sur {setup.total}
            </span>
          ) : null}
        </button>
      )}
      {ready && !canSend ? (
        <p id="population-alert-permission" className={css.heroNotice}>
          Votre compte n’a pas les trois autorisations Population (préparer,
          approuver, envoyer) : l’envoi rapide n’est pas disponible.
        </p>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Mode « Alerte en cours »                                            */
/* ------------------------------------------------------------------ */

function elapsedLabel(fromIso: string, nowMs: number) {
  const minutes = Math.max(0, Math.floor((nowMs - Date.parse(fromIso)) / 60000));
  if (minutes < 1) return "à l’instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  return `il y a ${hours} h ${String(minutes % 60).padStart(2, "0")}`;
}

export function PopulationAlertBanner({
  scenarioName,
  startedAt,
  allClearSent,
  live,
  onNextStep,
}: {
  scenarioName: string;
  startedAt: string;
  allClearSent: boolean;
  live: boolean;
  onNextStep: () => void;
}) {
  const [now, setNow] = useState(() => Date.now());
  // useEffectEvent : l'horloge lit toujours la dernière valeur sans relancer
  // l'intervalle à chaque rendu.
  const tick = useEffectEvent(() => setNow(Date.now()));
  useEffect(() => {
    const id = window.setInterval(() => tick(), 15000);
    return () => window.clearInterval(id);
  }, []);
  const titleId = useId();

  return (
    <section
      className={css.alertBanner}
      data-done={allClearSent}
      aria-labelledby={titleId}
      role="status"
    >
      <div className={css.alertBannerText}>
        <p className={css.alertBannerKicker}>
          <Siren size={16} aria-hidden="true" />
          {allClearSent ? "Fin d’alerte envoyée" : "Alerte en cours"}
          {" · "}
          {live ? "envoi réel" : "mode test"}
        </p>
        <h2 id={titleId} className={css.alertBannerTitle}>
          {scenarioName}
        </h2>
        <p className={css.alertBannerMeta}>
          Déclenchée {elapsedLabel(startedAt, now)} ·{" "}
          {new Date(startedAt).toLocaleTimeString("fr-CA", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </p>
      </div>
      <div className={css.alertBannerNext}>
        <p className={css.alertBannerNextLabel}>Prochaine étape</p>
        <p className={css.alertBannerNextText}>
          {allClearSent
            ? "Clore l’événement pour produire le rapport de preuve."
            : "Quand le danger est écarté, envoyez la fin d’alerte. Elle part à toutes les personnes déjà alertées."}
        </p>
        <button type="button" className={css.alertBannerButton} onClick={onNextStep}>
          {allClearSent ? "Aller à la clôture" : "Aller à la fin d’alerte"}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ */
/* Préparer : mise en service guidée                                   */
/* ------------------------------------------------------------------ */

export function PopulationSetupWizard({
  setup,
  dualControl,
  onAction,
}: {
  setup: SetupSummary;
  dualControl: boolean;
  onAction: (step: SetupStep) => void;
}) {
  const firstOpen =
    setup.steps.find((s) => s.key === setup.nextStepKey) ??
    setup.steps.find((s) => s.status !== "DONE") ??
    setup.steps[0];
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const current =
    setup.steps.find((s) => s.key === selectedKey) ?? firstOpen ?? null;
  const percent = setup.total
    ? Math.round((setup.done / setup.total) * 100)
    : 0;
  const index = current ? setup.steps.indexOf(current) : -1;

  return (
    <section className={css.wizard} aria-labelledby="population-wizard-title">
      <nav className={css.wizardSteps} aria-label="Étapes de mise en service">
        <p className={css.wizardKicker}>
          Obligatoires : {setup.done} / {setup.total}
          {setup.steps.length > setup.total
            ? ` · ${setup.steps.length - setup.total} recommandée${setup.steps.length - setup.total > 1 ? "s" : ""}`
            : ""}
        </p>
        <div
          className={css.progress}
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label="Avancement de la mise en service"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
        <ol className={css.stepList}>
          {setup.steps.map((step, i) => {
            const active = current?.key === step.key;
            return (
              <li key={step.key}>
                <button
                  type="button"
                  className={css.stepButton}
                  data-status={step.status}
                  data-active={active}
                  aria-current={active ? "step" : undefined}
                  onClick={() => setSelectedKey(step.key)}
                >
                  <span className={css.stepMark} aria-hidden="true">
                    {step.status === "DONE" ? (
                      <CheckCircle2 size={22} />
                    ) : step.status === "BLOCKED" ? (
                      <Lock size={16} />
                    ) : (
                      i + 1
                    )}
                  </span>
                  <span className={css.stepLabel}>
                    {step.title}
                    {!step.required ? (
                      <span className={css.stepOptional}> · recommandé</span>
                    ) : null}
                  </span>
                  <span className={css.srOnly}>
                    {step.status === "DONE"
                      ? "fait"
                      : step.status === "BLOCKED"
                        ? "en attente"
                        : "à faire"}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
        {dualControl ? (
          <p className={css.dualNotice}>
            Prévoyez deux personnes : l’une prépare, l’autre approuve. C’est
            exigé avant tout envoi réel.
          </p>
        ) : null}
      </nav>

      {current ? (
        <article className={css.stepPanel} aria-labelledby="population-wizard-title">
          <p className={css.stepPanelKicker}>
            Étape {index + 1} sur {setup.steps.length}
            {current.status === "DONE" ? " · faite" : ""}
          </p>
          <h2 id="population-wizard-title" className={css.stepPanelTitle}>
            {current.title}
          </h2>
          <p className={css.stepPanelWhy}>{current.why}</p>
          {current.todo.length > 0 && current.status !== "DONE" ? (
            <div className={css.todoBox}>
              <p className={css.todoTitle}>
                {current.status === "BLOCKED" ? "En attente de :" : "Ce qui manque :"}
              </p>
              <ul className={css.todoList}>
                {current.todo.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={css.stepPanelActions}>
            <button
              type="button"
              className={css.primaryButton}
              onClick={() => onAction(current)}
              disabled={current.status === "BLOCKED"}
            >
              {current.actionLabel}
              <ChevronRight size={16} aria-hidden="true" />
            </button>
            {index < setup.steps.length - 1 ? (
              <button
                type="button"
                className={css.ghostButton}
                onClick={() => setSelectedKey(setup.steps[index + 1].key)}
              >
                Étape suivante
              </button>
            ) : null}
          </div>
        </article>
      ) : null}
    </section>
  );
}
