"use client";

import { FormEvent, useState } from "react";
import Link from "next/link";
import { CircleAlert, Search, Send, ShieldCheck, Sparkles } from "lucide-react";
import PortalLayout from "../components/PortalLayout";
import { apiGet, apiPost } from "../store/auth";
import styles from "./knowledge.module.css";

type Citation = {
  citationId: string;
  sourceType?: "PROJECT_FILE" | "LIBRARY_PROCEDURE";
  scope?: "GLOBAL" | "ORGANIZATION" | "PROJECT";
  projectFileId?: string;
  version?: number;
  name: string;
  pageStart: number;
  pageEnd: number;
  sectionPath: string | null;
  sha256: string;
  href: string;
  clientApproved?: boolean;
  producedBy?: string;
};

type Answer = {
  status: "ANSWERED" | "INSUFFICIENT_EVIDENCE" | "BLOCKED" | "PROVIDER_FAILURE";
  provider: "DETERMINISTIC_SIMULATED" | "AWS_BEDROCK_CA_CENTRAL_1";
  answer: string | null;
  uncertainty: string | null;
  missingInformation: string[];
  conflicts: string[];
  citations: Citation[];
  manualSuggestions?: { id: string; title: string; href: string }[];
  clientProvidedSources?: boolean;
  correlationId: string;
};

type SearchHit = {
  citationId: string;
  sourceType?: "PROJECT_FILE" | "LIBRARY_PROCEDURE";
  sourceVersion?: string;
  sourceScope?: "GLOBAL" | "ORGANIZATION" | "PROJECT";
  projectFileId?: string;
  projectFileVersion?: number;
  documentName: string;
  pageStart: number;
  pageEnd: number;
  sectionPath: string | null;
  text: string;
  score: number;
};

const STATUS_LABELS: Record<Answer["status"], string> = {
  ANSWERED: "Réponse trouvée",
  INSUFFICIENT_EVIDENCE: "Information non trouvée",
  BLOCKED: "Question non traitée",
  PROVIDER_FAILURE: "Service momentanément indisponible",
};

// Messages techniques du moteur → formulation pour le client.
function clientMessage(answer: Answer) {
  if (answer.status === "INSUFFICIENT_EVIDENCE")
    return "Vos documents approuvés ne contiennent pas cette information. Reformulez la question ou communiquez avec votre conseiller.";
  if (answer.status === "PROVIDER_FAILURE")
    return "CORO AI ne peut pas répondre pour le moment. Réessayez dans quelques minutes.";
  return answer.uncertainty?.trim() || answer.missingInformation.map((item) => item.trim()).filter(Boolean).join(" ") || "Information insuffisante.";
}

// Nom affiché sans extension ; version du plan lue dans le nom (« — v11 »),
// sinon numéro de version du fichier.
const displayName = (name: string) => name.replace(/\.pdf$/i, "");
const versionLabel = (name: string, fileVersion?: number) => {
  const plan = /— v(\d+)(?:\.pdf)?$/i.exec(name);
  return plan ? `Version approuvée v${plan[1]}` : fileVersion ? `Version ${fileVersion}` : "";
};

const excerpt = (text: string) => (text.length > 420 ? `${text.slice(0, 420).replace(/\s+\S*$/, "")}…` : text);

export default function KnowledgePage() {
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [results, setResults] = useState<SearchHit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function ask(event: FormEvent) {
    event.preventDefault();
    const value = question.trim();
    if (value.length < 3) return;
    setLoading(true);
    setError("");
    try {
      const [response, search] = await Promise.all([
        apiPost("/client-portal/knowledge/ask", { question: value }),
        apiGet(`/client-portal/knowledge/search?q=${encodeURIComponent(value)}`),
      ]);
      setAnswer(response as Answer);
      setResults((search as SearchHit[]) ?? []);
    } catch (caught) {
      setAnswer(null);
      setResults([]);
      setError(caught instanceof Error ? caught.message : "La recherche est indisponible.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <PortalLayout>
      <main className={styles.page}>
        <header className={styles.hero}>
          <div className={styles.heroIcon} aria-hidden="true"><Sparkles /></div>
          <div>
            <p className={`${styles.eyebrow} coro-eyebrow`}>CORO AI</p>
            <h1 className="coro-title">Interroger vos documents approuvés</h1>
            <p>
              Les réponses s’appuient sur les documents approuvés et en vigueur auxquels vous avez accès. Pour ajouter des plans ou des fichiers de référence, ouvrez la documentation du bâtiment concerné.
            </p>
            <p><Link href="/manual">Comment utiliser CORO ? Interroger le manuel avec l’aide CORO AI.</Link></p>
          </div>
          <span className={styles.provider}><ShieldCheck size={16} /> {answer?.provider === "AWS_BEDROCK_CA_CENTRAL_1" ? "CORO AI · AWS Canada" : answer?.provider === "DETERMINISTIC_SIMULATED" ? "IA simulée locale" : "Réponses avec sources"}</span>
        </header>

        <section className={styles.askPanel} aria-labelledby="knowledge-question">
          <form onSubmit={ask} className={styles.form}>
            <label id="knowledge-question" htmlFor="knowledge-input">Votre question contextuelle</label>
            <div className={styles.inputRow}>
              <textarea
                id="knowledge-input"
                value={question}
                onChange={(event) => setQuestion(event.target.value)}
                placeholder="Ex. Où se trouve la vanne principale selon le plan approuvé?"
                maxLength={2000}
                rows={3}
              />
              <button type="submit" disabled={loading || question.trim().length < 3}>
                {loading ? <span className={styles.spinner} aria-hidden="true" /> : <Send size={18} />}
                {loading ? "Analyse…" : "Interroger"}
              </button>
            </div>
            <p className={styles.helper}>Aucune action opérationnelle ne peut être déclenchée depuis cet assistant.</p>
          </form>
        </section>

        {error && <div className={styles.error} role="alert"><CircleAlert size={18} />{error}</div>}

        {answer && (
          <section className={styles.answerGrid} aria-live="polite">
            <article className={styles.answerCard}>
              <div className={styles.cardHeader}><h2>Réponse fondée sur les sources</h2><span>{STATUS_LABELS[answer.status] ?? answer.status}</span></div>
              {answer.answer ? <p className={styles.answer}>{answer.answer}</p> : <div className={styles.empty}><CircleAlert /><p>{clientMessage(answer)}</p></div>}
              {answer.uncertainty && answer.answer && <p className={styles.uncertainty}>{answer.uncertainty}</p>}
              {answer.answer && answer.clientProvidedSources && <p className={styles.uncertainty}>Cette réponse s’appuie sur un document fourni par votre organisation, non revu par CORO.</p>}
              {answer.conflicts.length > 0 && <div className={styles.warning}><strong>Contradiction détectée</strong>{answer.conflicts.map((item) => <p key={item}>{item}</p>)}</div>}
              {!answer.answer && (answer.manualSuggestions?.length ?? 0) > 0 && (
                <div className={styles.warning} data-testid="manual-suggestions">
                  <strong>Question sur l’utilisation de CORO ? Voir le manuel :</strong>
                  {answer.manualSuggestions!.map((item) => (
                    <p key={item.id}><a href={item.href}>{item.title}</a></p>
                  ))}
                </div>
              )}
              <small>Référence de requête : {answer.correlationId}</small>
            </article>

            <aside className={styles.citations} aria-label="Sources de la réponse">
              <h2>Sources de la réponse</h2>
              {answer.citations.length ? answer.citations.map((citation) => (
                <Link key={citation.citationId} href={citation.href} className={styles.citation}>
                  <FileCitation citation={citation} />
                </Link>
              )) : <p className={styles.noCitation}>Aucune source pour cette question.</p>}
            </aside>
          </section>
        )}

        {results.length > 0 && (
          <section className={styles.results}>
            <div className={styles.sectionTitle}><Search size={20} /><h2>Extraits pouvant vous aider</h2></div>
            <div className={styles.resultList}>
              {results.map((result) => (
                <article key={result.citationId} className={styles.resultCard}>
                  <div><strong>{displayName(result.documentName)}</strong><span>{result.sourceType === "LIBRARY_PROCEDURE" ? result.sourceScope === "PROJECT" ? "Procédure de votre plan" : result.sourceScope === "ORGANIZATION" ? "Procédure de votre organisation" : "Procédure de la bibliothèque CORO" : `${versionLabel(result.documentName, result.projectFileVersion)} · page ${result.pageStart}${result.pageEnd !== result.pageStart ? `–${result.pageEnd}` : ""}`}</span></div>
                  <p>{excerpt(result.text)}</p>
                </article>
              ))}
            </div>
          </section>
        )}
      </main>
    </PortalLayout>
  );
}

function FileCitation({ citation }: { citation: Citation }) {
  if (citation.sourceType === "LIBRARY_PROCEDURE") return <><div><strong>{citation.name}</strong><span>{citation.scope === "PROJECT" ? "Procédure de votre plan" : citation.scope === "ORGANIZATION" ? "Procédure de votre organisation" : "Bibliothèque CORO"}</span></div><p>Version et provenance vérifiables</p></>;
  return <><div><strong>{displayName(citation.name)}</strong><span>{citation.clientApproved ? "Fourni par votre organisation — non revu par CORO" : `${versionLabel(citation.name, citation.version)}${citation.producedBy ? ` · produit par ${citation.producedBy}` : ""}`}</span></div><p>Page {citation.pageStart}{citation.pageEnd !== citation.pageStart ? `–${citation.pageEnd}` : ""}{citation.sectionPath ? ` · section ${citation.sectionPath}` : ""}</p></>;
}
