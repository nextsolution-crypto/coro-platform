import { quoteFound, applyItems, buildPrefillPrompt, coerceValue, matchOption, QuestionSection, sanitizeProposal } from './field-visit-prefill';

const sections: QuestionSection[] = [
  {
    id: 'description',
    title: 'Description générale',
    fields: [
      { key: 'floors', label: "Nombre d'étages", type: 'number' },
      { key: 'buildingType', label: 'Type de bâtiment', type: 'select', options: ['Tour à bureaux', 'Industriel', 'Hôtel'] },
      { key: 'pointRassemblement', label: 'Point de rassemblement principal', type: 'text' },
      { key: 'generatrice', label: 'Génératrice présente', type: 'boolean' },
      { key: 'dateReleve', label: 'Date du relevé', type: 'date' },
      { key: 'heureOuverture', label: 'Heure d’ouverture', type: 'time' },
      { key: 'acces', label: 'Accès', type: 'checkbox_group', options: ['Clé', 'Carte d’accès', 'Code'] },
      {
        key: 'extincteursList',
        label: 'Extincteurs',
        type: 'dynamic_list',
        schema: [
          { key: 'type', label: 'Type', type: 'select', options: ['ABC poudre', 'CO2'] },
          { key: 'localisation', label: 'Localisation', type: 'text' },
        ],
      },
    ],
  },
];

describe('relevé → configurateur : contrôle des propositions', () => {
  it('reconnaît un choix malgré accents et apostrophes, sinon refuse', () => {
    expect(matchOption('hotel', ['Tour à bureaux', 'Hôtel'])).toBe('Hôtel');
    expect(matchOption("Carte d'accès", ['Carte d’accès'])).toBe('Carte d’accès');
    expect(matchOption('Entrepôt', ['Industriel'])).toBeNull();
  });

  it('contrôle chaque type de champ', () => {
    const f = (key: string) => sections[0].fields.find((x) => x.key === key)!;
    expect(coerceValue(f('floors'), '12')).toBe(12);
    expect(coerceValue(f('floors'), 'douze')).toBeUndefined();
    expect(coerceValue(f('generatrice'), 'oui')).toBe(true);
    expect(coerceValue(f('dateReleve'), '2026-12-11')).toBe('2026-12-11');
    expect(coerceValue(f('dateReleve'), '11 décembre')).toBeUndefined();
    expect(coerceValue(f('heureOuverture'), '7h30')).toBe('07:30');
    expect(coerceValue(f('acces'), ['code', 'badge'])).toEqual(['Code']);
    expect(coerceValue(f('extincteursList'), [{ type: 'abc poudre', localisation: 'Hall', inconnu: 'x' }])).toEqual([{ type: 'ABC poudre', localisation: 'Hall' }]);
  });

  it('ne garde que les propositions valides, citées et utiles', () => {
    const proposal = sanitizeProposal(
      {
        items: [
          { fieldKey: 'floors', value: 12, sourceKind: 'NOTE', sourceIndex: 1, quote: 'douze étages', confidence: 0.9 },
          { fieldKey: 'buildingType', value: 'Entrepôt', sourceKind: 'NOTE', sourceIndex: 1, quote: 'entrepôt', confidence: 0.8 },
          { fieldKey: 'inventé', value: 'x', sourceKind: 'NOTE', sourceIndex: 1, quote: 'x', confidence: 1 },
          { fieldKey: 'pointRassemblement', value: 'Stationnement nord', sourceKind: 'NOTE', sourceIndex: 3, quote: 'stationnement nord', confidence: 0.9 },
          { fieldKey: 'generatrice', value: true, sourceKind: 'NOTE', sourceIndex: 2, quote: '', confidence: 0.9 },
          { fieldKey: 'pointRassemblement', value: 'Parc', sourceKind: 'NOTE', sourceIndex: 2, quote: 'le parc', confidence: 0.7 },
          { fieldKey: 'acces', value: ['Clé', 'Code'], sourceKind: 'PHOTO', sourceIndex: 1, quote: 'boîte à clés et code', confidence: 0.6 },
          { fieldKey: 'extincteursList', value: [{ type: 'CO2', localisation: 'Salle électrique' }], sourceKind: 'NOTE', sourceIndex: 1, quote: 'un CO2 dans la salle électrique', confidence: 0.8 },
        ],
        unused: ['La porte du toit ferme mal.'],
      },
      sections,
      { floors: 12, acces: ['Clé'] },
      { notes: 2, photos: 1 },
    );
    expect(proposal.items.map((i) => [i.fieldKey, i.value, i.mode])).toEqual([
      ['pointRassemblement', 'Parc', 'SET'],
      ['acces', ['Code'], 'ADD'],
      ['extincteursList', [{ type: 'CO2', localisation: 'Salle électrique' }], 'ADD'],
    ]);
    expect(proposal.items[1].source).toEqual({ kind: 'PHOTO', index: 1 });
    expect(proposal.unused).toEqual(['La porte du toit ferme mal.']);
  });

  it('remplace les valeurs simples et ajoute aux listes sans doublon', () => {
    const next = applyItems(
      { pointRassemblement: 'Ancien', acces: ['Clé'], extincteursList: [{ type: 'ABC poudre', localisation: 'Hall' }], autre: 1 },
      [
        { id: 'p1', section: '', fieldKey: 'pointRassemblement', label: '', type: 'text', mode: 'SET', value: 'Parc', current: 'Ancien', source: { kind: 'NOTE', index: 1 }, quote: 'q', confidence: 1 },
        { id: 'p2', section: '', fieldKey: 'acces', label: '', type: 'checkbox_group', mode: 'ADD', value: ['Clé', 'Code'], current: null, source: { kind: 'NOTE', index: 1 }, quote: 'q', confidence: 1 },
        { id: 'p3', section: '', fieldKey: 'extincteursList', label: '', type: 'dynamic_list', mode: 'ADD', value: [{ type: 'CO2', localisation: 'Toit' }], current: null, source: { kind: 'NOTE', index: 1 }, quote: 'q', confidence: 1 },
      ],
    );
    expect(next).toEqual({
      pointRassemblement: 'Parc',
      acces: ['Clé', 'Code'],
      extincteursList: [{ type: 'ABC poudre', localisation: 'Hall' }, { type: 'CO2', localisation: 'Toit' }],
      autre: 1,
    });
  });

  it('donne à l’IA le questionnaire, l’existant et les sources numérotées', () => {
    const prompt = buildPrefillPrompt({
      documentType: 'PMU',
      projectName: 'PMU 2027',
      buildingName: 'Tour Alpha',
      sections,
      config: { floors: 12, extincteursList: [{ type: 'CO2' }] },
      notes: [{ index: 1, recordedAt: null, transcript: 'Le point de rassemblement est le parc.' }],
      photos: [{ index: 1, title: 'Boîte à clés', note: null }],
    });
    expect(prompt).toContain('Tour Alpha');
    expect(prompt).toContain('- buildingType [select]');
    expect(prompt).toContain('« Hôtel »');
    expect(prompt).toContain('- floors = 12');
    expect(prompt).toContain('extincteursList : 1 ligne(s)');
    expect(prompt).toContain('### Note 1');
    expect(prompt).toContain('- Photo 1 : Boîte à clés');
    expect(prompt).toContain('N\'invente rien');
  });
});

describe('relevé → configurateur : citations vérifiées', () => {
  it('accepte une citation présente (accents, ponctuation, morceaux) et refuse le reste', () => {
    const note = "Le panneau d'alarme incendie est dans le hall principal, à droite de l'entrée.";
    expect(quoteFound("panneau d’alarme incendie est dans le hall principal", note)).toBe(true);
    expect(quoteFound('Le panneau… à droite de l entree', note)).toBe(true);
    expect(quoteFound('Note 1 (2026-12-11 22:01 UTC)', note)).toBe(false);
  });

  it('écarte une proposition dont la citation ne vient pas de la note', () => {
    const proposal = sanitizeProposal(
      {
        items: [
          { fieldKey: 'dateReleve', value: '2026-12-11', sourceKind: 'NOTE', sourceIndex: 1, quote: 'Note 1 (2026-12-11 22:01 UTC)', confidence: 0.9 },
          { fieldKey: 'floors', value: 12, sourceKind: 'NOTE', sourceIndex: 1, quote: 'tour à bureaux de 12 étages', confidence: 0.9 },
        ],
      },
      sections,
      {},
      { notes: 1, photos: 0 },
      { notes: ['Le bâtiment est une tour à bureaux de 12 étages.'], photos: [] },
    );
    expect(proposal.items.map((i) => i.fieldKey)).toEqual(['floors']);
  });
});
