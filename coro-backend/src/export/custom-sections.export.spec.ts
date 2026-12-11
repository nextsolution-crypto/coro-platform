import {
  applyCustomSectionInput,
  CustomSection,
  placeInModule,
  renumberHtml,
  updateCrossReferences,
} from '../generator/custom-sections';
import { applyCustomSections } from './custom-sections.export';
import { translateHtmlToEnglish, withEnglishCustomSections } from './custom-sections.translate';

const section = (id: string, module: number, after: string | null, extra: Partial<CustomSection> = {}): CustomSection => ({
  id,
  module,
  after,
  titleFr: `Titre ${id}`,
  titleEn: '',
  htmlFr: `<p>Contenu ${id}</p>`,
  htmlEn: '',
  enStatus: 'MISSING',
  createdAt: '',
  createdBy: null,
  updatedAt: '',
  updatedBy: null,
  ...extra,
});

const ID_A = 'cs_aaaaaaaa-0000-0000-0000-000000000001';
const ID_B = 'cs_bbbbbbbb-0000-0000-0000-000000000002';
const ID_C = 'cs_cccccccc-0000-0000-0000-000000000003';

describe('Sections personnalisées — placement', () => {
  const base = [
    { id: 's1', item: 'S1' },
    { id: 's2', item: 'S2' },
    { id: 's3', item: 'S3' },
  ];

  it('insère après son ancre, au début, et en chaîne', () => {
    const placed = placeInModule(base, [
      section(ID_A, 1, 's1'),
      section(ID_B, 1, null),
      section(ID_C, 1, ID_A),
    ]);
    expect(placed.map((p: any) => (p.kind === 'custom' ? p.section.id : p.id))).toEqual([
      ID_B,
      's1',
      ID_A,
      ID_C,
      's2',
      's3',
    ]);
  });

  it('renvoie en fin de module une section dont l’ancre a disparu', () => {
    const placed = placeInModule(base, [section(ID_A, 1, 'retiree')]);
    expect(placed.map((p: any) => (p.kind === 'custom' ? p.section.id : p.id))).toEqual(['s1', 's2', 's3', ID_A]);
  });

  it('ne boucle jamais (A après B, B après A)', () => {
    const placed = placeInModule(base, [section(ID_A, 1, ID_B), section(ID_B, 1, ID_A)]);
    expect(placed).toHaveLength(5);
  });
});

describe('Sections personnalisées — numéros et renvois', () => {
  it('renumérote le texte, jamais les styles ni les attributs', () => {
    const html = '<style>p{line-height:1.8}</style><span class="section-id" data-x="1.8">1.8</span> 1.8.2 voir 1.80';
    expect(renumberHtml(html, '1.8', '1.9')).toBe(
      '<style>p{line-height:1.8}</style><span class="section-id" data-x="1.8">1.9</span> 1.9.2 voir 1.80',
    );
  });

  it('met à jour les renvois « voir section » sans toucher les mesures', () => {
    const map = new Map([['3.4', '3.5']]);
    expect(updateCrossReferences('Voir la section 3.4 ; see section 3.4 ; 3.4 m ; sections 3.4', map)).toBe(
      'Voir la section 3.5 ; see section 3.5 ; 3.4 m ; sections 3.5',
    );
  });
});

describe('Sections personnalisées — dans le PDF', () => {
  const segments = () => [
    { type: 'separator' as const, html: '<sep/>', sequentialNumber: 1 },
    { type: 'html' as const, content: '<span class="section-id">1.1</span> Objet', sequentialNumber: 1, subsectionId: '1.1' },
    { type: 'html' as const, content: '<span class="section-id">1.2</span> Rôles, voir section 1.3', sequentialNumber: 1, subsectionId: '1.2' },
    { type: 'html' as const, content: '<span class="section-id">1.3</span> Contexte', sequentialNumber: 1, subsectionId: '1.3' },
    { type: 'separator' as const, html: '<sep/>', sequentialNumber: 2 },
    { type: 'html' as const, content: '<span class="section-id">2.1</span> Annuaire', sequentialNumber: 2, subsectionId: 'site_general' },
  ];
  const titles = () => ({
    '1:1.1': '1.1 — Objet',
    '1:1.2': '1.2 — Rôles',
    '1:1.3': '1.3 — Contexte',
    '2:site_general': '2.1 — Annuaire',
  });

  it('insère, renumérote la suite, reconstruit le sommaire et les renvois', () => {
    const result = applyCustomSections({
      segments: segments(),
      titles: titles(),
      customs: [section(ID_A, 7, '1.2', { titleFr: 'Particularités du site', htmlFr: '<h3>Accès</h3><table><tr><td>A</td></tr></table>' })],
      lang: 'fr',
      moduleBySeq: { 1: 7, 2: 4 },
    });
    expect(Object.entries(result.titles)).toEqual([
      ['1:1.1', '1.1 — Objet'],
      ['1:1.2', '1.2 — Rôles'],
      [`1:${ID_A}`, '1.3 — Particularités du site'],
      ['1:1.3', '1.4 — Contexte'],
      ['2:site_general', '2.1 — Annuaire'],
    ]);
    const html = result.segments.filter((s) => s.type === 'html').map((s: any) => s.content);
    expect(html[1]).toContain('voir section 1.4');
    expect(html[2]).toContain('<span class="section-id">1.3</span>');
    expect(html[2]).toContain('<table>');
    expect(html[3]).toContain('<span class="section-id">1.4</span>');
    expect(html.join('')).not.toMatch(/[]/);
    expect(result.outline[0].items.map((i) => `${i.number} ${i.kind}`)).toEqual([
      '1.1 base',
      '1.2 base',
      '1.3 custom',
      '1.4 base',
    ]);
  });

  it('rend la version anglaise quand elle existe, sinon le français', () => {
    const custom = section(ID_A, 7, null, { titleEn: 'Site features', htmlEn: '<p>Access</p>' });
    const result = applyCustomSections({ segments: segments(), titles: titles(), customs: [custom], lang: 'en', moduleBySeq: { 1: 7 } });
    const first = result.segments.find((s: any) => s.subsectionId === ID_A) as any;
    expect(first.content).toContain('Site features');
    expect(first.content).toContain('<p>Access</p>');
    expect(result.titles[`1:${ID_A}`]).toBe('1.1 — Site features');
  });

  it('écrit le texte des en-têtes de tableau en blanc (lisible sur le rouge)', () => {
    const custom = section(ID_A, 7, null, { htmlFr: '<table><tbody><tr><th><p>Colonne 1</p></th></tr></tbody></table>' });
    const result = applyCustomSections({ segments: segments(), titles: titles(), customs: [custom], lang: 'fr', moduleBySeq: { 1: 7 } });
    const rendered = (result.segments.find((s: any) => s.subsectionId === ID_A) as any).content;
    expect(rendered).toMatch(/\.cs-body th p[^{]*\{ color: #FFFFFF; \}/);
  });

  it('assainit le contenu au rendu', () => {
    const custom = section(ID_A, 7, null, { htmlFr: '<p onclick="x()">Ok</p><script>alert(1)</script>' });
    const result = applyCustomSections({ segments: segments(), titles: titles(), customs: [custom], lang: 'fr', moduleBySeq: { 1: 7 } });
    const rendered = (result.segments.find((s: any) => s.subsectionId === ID_A) as any).content;
    expect(rendered).not.toContain('script');
    expect(rendered).not.toContain('onclick');
  });
});

describe('Sections personnalisées — saisie', () => {
  it('exige un titre, retire les balises du titre et vide un éditeur vide', () => {
    expect(() => applyCustomSectionInput({ module: 1 }, { titleFr: '  ' }, 'u')).toThrow();
    const s = applyCustomSectionInput({ module: 1 }, { titleFr: '<b>Titre</b>', htmlFr: '<p></p>' }, 'u');
    expect(s.titleFr).toBe('Titre');
    expect(s.htmlFr).toBe('');
    expect(s.enStatus).toBe('MISSING');
  });

  it('remet l’anglais « à relire » quand le français change', () => {
    const reviewed = applyCustomSectionInput(
      { module: 1, titleFr: 'A', htmlFr: '<p>a</p>', titleEn: 'A', htmlEn: '<p>a</p>', enStatus: 'REVIEWED' },
      { htmlFr: '<p>b</p>' },
      'u',
    );
    expect(reviewed.enStatus).toBe('TO_REVIEW');
  });
});

describe('Sections personnalisées — traduction', () => {
  const translator = {
    translate: jest.fn(async (texts: Iterable<string>) => new Map([...texts].map((t) => [t, `EN:${t}`]))),
  };

  it('traduit le texte sans toucher les balises', async () => {
    const out = await translateHtmlToEnglish(translator, '<h3>Accès</h3><table><tr><td> Garderie &amp; CPE </td></tr></table>');
    // Le « & » seul est rétabli par l'assainissement, comme partout dans les documents.
    expect(out).toBe('<h3>EN:Accès</h3><table><tr><td> EN:Garderie & CPE </td></tr></table>');
  });

  it('complète seulement les versions anglaises manquantes', async () => {
    const done = section(ID_A, 1, null, { titleEn: 'Done', htmlEn: '<p>Done</p>' });
    const missing = section(ID_B, 1, null, { htmlFr: '<p>Texte</p>' });
    const [a, b] = await withEnglishCustomSections(translator, [done, missing]);
    expect(a).toBe(done);
    expect(b.titleEn).toBe(`EN:Titre ${ID_B}`);
    expect(b.htmlEn).toBe('<p>EN:Texte</p>');
  });
});
