import { buildFlipchartPages, FULL_HEIGHT_IN, phasesOf, TAB_HEIGHT_IN } from './flipchart.render';
import { tabForProcedure } from './flipchart.tabs';

const base = {
  lang: 'fr' as const,
  buildingName: 'Tour Essai',
  buildingAddress: '1 rue Principale, Montréal, QC',
  clientName: 'Client Essai',
  config: { pointRassemblement: 'Parc du coin', equipementsSoins: [{ type: 'Defibrillateur (DEA)', lieu: 'Hall' }] },
  phoneSections: [{ id: '2.1', title: 'Numéros d’urgence', entries: [{ role: 'Pompiers' }, { role: 'Info-Santé', phone: '8-1-1' }] }],
  versionLabel: 'PMU — version approuvée v3',
  approved: true,
};
const cu = (steps: any[]) => ({ roleCode: 'ROLE-CU', roleLabelFR: 'Coordonnateur d’urgence', steps });
const medical = {
  code: 'P013',
  titleFR: 'Urgence médicale',
  roleSections: [
    cu([
      { textFR: '**Alerte des services d’urgence**', isBold: true },
      { textFR: 'Appeler le 9-1-1 au [ADRESSE COMPLÈTE DU SITE]' },
      { textFR: 'Apporter le DEA ([LOCALISATION DEA])', subSteps: [{ textFR: 'Trousse' }, { textFR: 'DEA' }] },
      { textFR: '**2. Après la prise en charge**', isBold: true },
      { textFR: 'Rédiger un rapport' },
    ]),
  ],
};
const occupantsOnly = { code: 'P119', titleFR: 'Urgence médicale — occupants', roleSections: [{ roleCode: 'ROLE-OCC', steps: [{ textFR: 'Rester calme' }] }] };
const alwaysFits = async () => 1;

describe('Flipchart du coordonnateur', () => {
  it('range les procédures par onglet', () => {
    expect(tabForProcedure('P004')).toBe('fire');
    expect(tabForProcedure('P019')).toBe('bomb');
    expect(tabForProcedure('P011')).toBe('threat');
    expect(tabForProcedure('P999')).toBe('internal');
  });

  it('fait des étapes en gras les phases, sans numérotation d’origine, adresse et DEA remplacés', () => {
    const phases = phasesOf(medical, { ...base, procedures: [], clientLogo: null } as any);
    expect(phases.map((p) => p.title)).toEqual(['Alerte des services d’urgence', 'Après la prise en charge']);
    expect(phases[0].actions[0].html).toContain('1 rue Principale');
    expect(phases[0].actions[0].html).toContain('class="n911"');
    expect(phases[0].actions[1].html).toContain('Hall');
    expect(phases[0].actions[1].sub).toEqual(['Trousse', 'DEA']);
  });

  it('n’affiche que les onglets utiles, avec des pages en escalier', async () => {
    const pages = await buildFlipchartPages({ ...base, procedures: [medical, occupantsOnly] } as any, alwaysFits);
    expect(pages.map((p) => p.tab)).toEqual(['cover', 'medical', 'evacuation', 'phones', 'checklist']);
    expect(pages[0].heightIn).toBe(FULL_HEIGHT_IN);
    expect(pages[pages.length - 1].heightIn).toBe(FULL_HEIGHT_IN);
    expect(pages[1].heightIn).toBeCloseTo(FULL_HEIGHT_IN - 3 * TAB_HEIGHT_IN);
    expect(pages[2].heightIn - pages[1].heightIn).toBeCloseTo(TAB_HEIGHT_IN);
    expect(pages[0].html).toContain('Urgence médicale');
    expect(pages[0].html).not.toContain('Incendie');
  });

  it('marque l’aperçu quand le plan n’est pas approuvé', async () => {
    const pages = await buildFlipchartPages({ ...base, approved: false, procedures: [medical] } as any, alwaysFits);
    expect(pages[1].html).toContain('APERÇU');
    expect(pages[2].html).toContain('Parc du coin');
  });

  it('coupe une procédure trop longue en deux pages plutôt que de rapetisser le texte', async () => {
    const neverFits = async (html: string) => (html.includes('Après la prise') && html.includes('Alerte des services') ? 2 : 1);
    const pages = await buildFlipchartPages({ ...base, procedures: [medical] } as any, neverFits);
    const med = pages.filter((p) => p.tab === 'medical');
    expect(med).toHaveLength(2);
    expect(med[0].html).toContain('(1/2)');
  });

  it('produit le flipchart en anglais', async () => {
    const en = { ...medical, titleEN: 'Medical emergency', roleSections: [cu([{ textFR: '**Alerte**', textEN: '**Alert**', isBold: true }, { textFR: 'Appeler', textEN: 'Call 911' }])] };
    const pages = await buildFlipchartPages({ ...base, lang: 'en', procedures: [en] } as any, alwaysFits);
    expect(pages[1].html).toContain('Medical emergency');
    expect(pages[1].html).toContain('Alert');
    expect(pages[pages.length - 1].html).toContain('Phone threat checklist');
  });
});
