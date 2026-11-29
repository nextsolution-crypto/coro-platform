"use client";

import { FormEvent, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import PortalLayout from "../components/PortalLayout";
import { apiGet, apiPost } from "../store/auth";
import styles from "./manual.module.css";

type Article = {
  id: string;
  title: string;
  category: string;
  summary: string;
  prerequisites: string[];
  steps: string[];
  expectedResult: string;
  limits: string[];
  route: string;
  href: string;
  version: string;
  sha256: string;
};
type Answer = {
  status: string;
  provider?: string;
  answer?: string | null;
  uncertainty?: string | null;
  explanation: string;
  articles: Article[];
};

export default function ManualPage() {
  const [articles, setArticles] = useState<Article[]>([]);
  const [version, setVersion] = useState("");
  const [filter, setFilter] = useState("");
  const [category, setCategory] = useState("");
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [loading, setLoading] = useState(true);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState("");
  const loadManual = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await (apiGet("/client-portal/user-manual") as Promise<{
        articles: Article[];
        version: string;
      }>);
      setArticles(data.articles);
      setVersion(data.version);
    } catch {
      setError(
        "Le manuel est indisponible. Réessayez après avoir vérifié votre connexion.",
      );
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void loadManual();
  }, [loadManual]);
  useEffect(() => {
    if (loading || !articles.length) return;
    let frame = 0;
    const retryTimers: ReturnType<typeof setTimeout>[] = [];
    const scrollToCurrentArticle = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        let id = window.location.hash.slice(1);
        if (!id) return;
        try {
          id = decodeURIComponent(id);
        } catch {
          return;
        }
        document.getElementById(id)?.scrollIntoView({ block: "start" });
      });
    };
    scrollToCurrentArticle();
    // PortalLayout finishes restoring its responsive shell after the manual
    // data is rendered. Re-apply the same hash without moving focus so a
    // direct link and an F5 cannot be reset to the top of the page.
    for (const delay of [100, 300, 700, 1200]) {
      retryTimers.push(setTimeout(scrollToCurrentArticle, delay));
    }
    window.addEventListener("hashchange", scrollToCurrentArticle);
    window.addEventListener("popstate", scrollToCurrentArticle);
    return () => {
      cancelAnimationFrame(frame);
      retryTimers.forEach(clearTimeout);
      window.removeEventListener("hashchange", scrollToCurrentArticle);
      window.removeEventListener("popstate", scrollToCurrentArticle);
    };
  }, [articles.length, loading]);
  async function ask(event: FormEvent) {
    event.preventDefault();
    if (asking) return;
    setAsking(true);
    setError("");
    setAnswer(null);
    try {
      setAnswer(
        (await apiPost("/client-portal/user-manual/ask", {
          question,
        })) as Answer,
      );
    } catch {
      setError(
        "L’aide est indisponible. Vous pouvez consulter les articles ci-dessous.",
      );
    } finally {
      setAsking(false);
    }
  }
  const normalize = (s: string) =>
    s
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
  const visible = articles.filter(
    (a) =>
      (!category || a.category === category) &&
      normalize([a.title, a.summary, ...a.steps].join(" ")).includes(
        normalize(filter),
      ),
  );
  function renderArticle(a: Article, compact = false) {
    return (
      <article
        key={a.id}
        id={compact ? undefined : a.id}
        className={styles.card}
      >
        <p className={styles.category}>{a.category}</p>
        <h3>{a.title}</h3>
        <p>{a.summary}</p>
        <details open={compact}>
          <summary>Voir les étapes et les conditions</summary>
          <h4>Avant de commencer</h4>
          <ul>
            {a.prerequisites.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <h4>Étapes</h4>
          <ol>
            {a.steps.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ol>
          <h4>Résultat attendu</h4>
          <p>{a.expectedResult}</p>
          <h4>À savoir</h4>
          <ul>
            {a.limits.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
          <Link href={a.route}>Ouvrir l’espace concerné</Link>
          <p className={styles.meta}>
            Manuel {a.version} · article {a.id} · SHA-256{" "}
            {a.sha256.slice(0, 12)}…
          </p>
        </details>
      </article>
    );
  }
  return (
    <PortalLayout>
      <main className={styles.page}>
        <header>
          <p className={`${styles.category} coro-eyebrow`}>Centre d’aide CORO</p>
          <h1 className="coro-title">Manuel d’utilisation</h1>
          <p>
            Retrouvez une fonction, ses étapes et le résultat attendu. Les
            actions disponibles dépendent de votre rôle et des capacités
            activées.
          </p>
        </header>
        {!loading && articles.length > 0 && (
          <nav className={styles.panel} aria-labelledby="manual-contents">
            <h2 id="manual-contents">Dans ce manuel</h2>
            <ul className={styles.contents}>
              {articles.map((article) => (
                <li key={article.id}>
                  <Link href={`#${article.id}`}>{article.title}</Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
        <section className={styles.panel} aria-labelledby="manual-ai">
          <h2 id="manual-ai">Demander à CORO AI</h2>
          <p>
            CORO AI répond à partir des articles de ce manuel et cite ceux
            qu’il a utilisés. Il ne consulte aucun document client et ne
            déclenche aucune action. Urgence réelle : composez le 911.
          </p>
          <form onSubmit={ask}>
            <label htmlFor="manual-question">
              Comment puis-je vous aider ?
            </label>
            <div className={styles.row}>
              <input
                id="manual-question"
                value={question}
                maxLength={1000}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="Ex. Comment interroger mes plans avec CORO AI ?"
                minLength={3}
                required
              />
              <button
                disabled={asking || loading || question.trim().length < 3}
              >
                {asking ? "CORO AI réfléchit…" : "Demander"}
              </button>
            </div>
          </form>
          <div role="status" aria-live="polite">
            {answer?.answer ? (
              <div className={styles.card} data-testid="manual-ai-answer">
                <p className={styles.category}>Réponse de CORO AI</p>
                <p style={{ whiteSpace: "pre-line" }}>{answer.answer}</p>
                {answer.uncertainty && <p className={styles.meta}>{answer.uncertainty}</p>}
                <p className={styles.meta}>
                  Vérifiez les étapes dans les articles cités ci-dessous.
                </p>
              </div>
            ) : (
              answer && <p>{answer.explanation}</p>
            )}
          </div>
          {answer?.articles.map((a) => renderArticle(a, true))}
          <p>
            Pour une question sur vos plans et procédures :{" "}
            <Link href="/knowledge">interroger les documents approuvés</Link>.
          </p>
        </section>
        {error && (
          <div role="alert" className={styles.error}>
            <p>{error}</p>
            {!loading && !articles.length && (
              <button type="button" onClick={() => void loadManual()}>
                Réessayer
              </button>
            )}
          </div>
        )}
        <section aria-labelledby="manual-articles">
          <h2 id="manual-articles">Parcourir le manuel</h2>
          <div className={styles.filters}>
            <label>
              Rechercher dans les articles
              <input
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                type="search"
              />
            </label>
            <label>
              Catégorie
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Toutes les catégories</option>
                {Array.from(new Set(articles.map((a) => a.category))).map(
                  (c) => (
                    <option key={c}>{c}</option>
                  ),
                )}
              </select>
            </label>
          </div>
          {loading ? (
            <p role="status">Chargement du manuel…</p>
          ) : (
            <>
              <p>
                {visible.length} article(s) · version {version}
              </p>
              {!visible.length && (
                <p>Aucun article ne correspond à ces filtres.</p>
              )}
              <div className={styles.grid}>
                {visible.map((a) => renderArticle(a))}
              </div>
            </>
          )}
        </section>
        <footer>
          Ce manuel décrit l’utilisation de CORO. Les plans et procédures
          approuvés du site restent les références opérationnelles. Une fonction
          absente du manuel n’est pas nécessairement indisponible : contactez
          votre administrateur.
        </footer>
      </main>
    </PortalLayout>
  );
}
