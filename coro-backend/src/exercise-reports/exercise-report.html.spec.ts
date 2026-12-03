import { buildExerciseReportDocument, frTime, logoDataUri, splitTitle } from './exercise-report.html';

const base = {
  type: 'EVACUATION', activityLabel: 'Exercice', buildingName: 'Tour A', buildingAddress: '1 rue X',
  startedAt: '2026-12-03T15:02:00.000Z', participants: [], timelineEntries: [], recommendations: [],
  findings: [
    { id: 'g1', type: 'GAP', title: 'L7 · Portes : Porte <script>alert(1)</script>', description: 'd', priority: 'Élevée' },
    { id: 'p1', type: 'POSITIVE', title: 'Rôles : Dossards', description: 'rapide' },
  ],
  actionItems: [{ findingId: 'g1', title: 'Retirer la cale' }],
};

describe('Mise en page officielle du rapport d’exercice', () => {
  it('reprend les sections du gabarit, renumérote les lacunes et échappe le contenu', () => {
    const { html, headerTemplate, footerTemplate } = buildExerciseReportDocument(base, { organizationName: 'Firme X', logoDataUri: null, clientName: 'Client Y' }, { versionNumber: 2 });
    for (const title of ['1. Informations générales', "2. Participants à l'exercice", '3. Déroulement du scénario', '4. Points positifs observés', '5. Lacunes identifiées et recommandations', '6. Plan d’action correctif', '7. Conclusion et cote globale'])
      expect(html).toContain(title.replace(/'/g, '&#39;'));
    expect(html).toContain('L1 — Portes : Porte &lt;script&gt;');
    expect(html).not.toContain('<script>');
    expect(html).toContain('A1</td><td>Retirer la cale <span class="muted">(L1)</span>');
    expect(html).toContain('10 h 02');
    expect(html).toContain('Client Y');
    expect(headerTemplate).toContain('CONFIDENTIEL');
    expect(headerTemplate).toContain('Firme X');
    expect(footerTemplate).toContain('Version 2');
    expect(footerTemplate).toContain('totalPages');
  });

  it('marque l’aperçu comme non officiel', () => {
    const { html, headerTemplate } = buildExerciseReportDocument(base, { organizationName: 'Firme X', logoDataUri: null, clientName: null }, { preview: true });
    expect(html).toContain('APERÇU — NON OFFICIEL');
    expect(headerTemplate).toContain('APERÇU NON OFFICIEL');
  });

  it('n’accepte que des logos image en base64', () => {
    expect(logoDataUri('data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==')).toMatch(/^data:image\/png/);
    expect(logoDataUri('/9j/4AAQSkZJRgABAQAAAQ')).toMatch(/^data:image\/jpeg;base64,/);
    expect(logoDataUri('https://exemple.test/logo.png')).toBeNull();
    expect(logoDataUri('data:text/html;base64,PHNjcmlwdD4=')).toBeNull();
  });

  it('découpe thème et titre et formate l’heure de Montréal', () => {
    expect(splitTitle('L2 · Communication : Appel 911')).toEqual({ theme: 'Communication', title: 'Appel 911' });
    expect(splitTitle('Simple')).toEqual({ theme: null, title: 'Simple' });
    expect(frTime('2026-07-03T13:05:00.000Z')).toBe('09 h 05');
  });
});
