// ============================================================
// Version anglaise des sections personnalisées
// Le texte de chaque paragraphe, cellule ou élément de liste est traduit
// séparément : les balises (titres, gras, tableaux…) restent intactes.
// Même moteur et même mémoire que l'export anglais (ExportTranslator).
// ============================================================

import { CustomSection, hasText } from '../generator/custom-sections';
import { sanitizeDocumentString } from '../generator/document-content-security';
import { isTranslatable } from './export-translator';

export interface EnglishTranslator {
  translate(texts: Iterable<string>, protectedTerms?: string[]): Promise<Map<string, string>>;
}

const decode = (value: string) =>
  value
    .replace(/&nbsp;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');

const encode = (value: string) =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export async function translateHtmlToEnglish(
  translator: EnglishTranslator,
  html: string,
  protectedTerms: string[] = [],
): Promise<string> {
  if (!html) return '';
  const parts = html.split(/(<[^>]*>)/);
  const texts = new Set<string>();
  for (const part of parts) {
    if (part.startsWith('<')) continue;
    const core = decode(part).trim();
    if (isTranslatable(core)) texts.add(core);
  }
  const translations = texts.size ? await translator.translate(texts, protectedTerms) : new Map<string, string>();
  const rebuilt = parts
    .map((part) => {
      if (part.startsWith('<')) return part;
      const match = /^(\s*)([\s\S]*?)(\s*)$/.exec(part);
      if (!match) return part;
      const core = decode(match[2]).trim();
      const translated = translations.get(core);
      return translated ? `${match[1]}${encode(translated)}${match[3]}` : part;
    })
    .join('');
  return sanitizeDocumentString(rebuilt);
}

export async function proposeEnglish(
  translator: EnglishTranslator,
  section: Pick<CustomSection, 'titleFr' | 'htmlFr'>,
  protectedTerms: string[] = [],
): Promise<{ titleEn: string; htmlEn: string }> {
  const [titleMap, htmlEn] = await Promise.all([
    isTranslatable(section.titleFr)
      ? translator.translate([section.titleFr], protectedTerms)
      : Promise.resolve(new Map<string, string>()),
    translateHtmlToEnglish(translator, section.htmlFr || '', protectedTerms),
  ]);
  return { titleEn: titleMap.get(section.titleFr) ?? section.titleFr, htmlEn };
}

/** Pour l'export anglais : complète les versions anglaises manquantes (sans rien enregistrer). */
export async function withEnglishCustomSections(
  translator: EnglishTranslator,
  sections: CustomSection[],
  protectedTerms: string[] = [],
): Promise<CustomSection[]> {
  return Promise.all(
    sections.map(async (section) => {
      if (section.titleEn && hasText(section.htmlEn || '')) return section;
      if (!section.titleEn && hasText(section.htmlEn || '')) {
        const { titleEn } = await proposeEnglish(translator, { titleFr: section.titleFr, htmlFr: '' }, protectedTerms);
        return { ...section, titleEn };
      }
      const proposal = await proposeEnglish(translator, section, protectedTerms);
      return {
        ...section,
        titleEn: section.titleEn || proposal.titleEn,
        htmlEn: hasText(section.htmlEn || '') ? section.htmlEn : proposal.htmlEn,
      };
    }),
  );
}
