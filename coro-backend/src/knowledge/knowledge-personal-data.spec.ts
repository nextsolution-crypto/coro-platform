import { redactTrainingRegister, TRAINING_REGISTER_PLACEHOLDER } from './knowledge-personal-data';

describe('CORO Knowledge : registre de formation retiré', () => {
  it('retire les participants, y compris sur la page suivante, jusqu’à la section suivante', () => {
    const pages = redactTrainingRegister([
      { pageNumber: 155, text: 'TABLE DES MATIÈRES\n7.1 — REGISTRE DE FORMATION 156\n7.2 — EXEMPLES 158' },
      { pageNumber: 156, text: '7.1\nREGISTRE DE FORMATION\nAlex Tremblay Formation SST 2026-11-20 90 % réussi' },
      { pageNumber: 157, text: 'Béa Roy Formation SST 2026-11-20 40 % à revoir\nPlan de mesures d’urgence 157' },
      { pageNumber: 158, text: '7.2 EXEMPLES DE MESSAGES PHONIQUES\nCode rouge' },
    ]);
    const all = pages.map((p) => p.text).join('\n');
    expect(all).not.toContain('Alex Tremblay');
    expect(all).not.toContain('Béa Roy');
    expect(all).toContain(TRAINING_REGISTER_PLACEHOLDER);
    expect(all).toContain('7.1 — REGISTRE DE FORMATION 156'); // sommaire conservé
    expect(pages[3].text).toContain('Code rouge');
  });

  it('laisse intact un document sans registre', () => {
    const page = { pageNumber: 1, text: '4.1 · P002\nDÉCOUVERTE DE FUMÉE' };
    expect(redactTrainingRegister([page])[0]).toBe(page);
  });

  it('reconnaît le titre anglais', () => {
    const [page] = redactTrainingRegister([{ pageNumber: 1, text: '7.1 TRAINING REGISTER\nJane Doe 100 %\n7.2 MESSAGES' }]);
    expect(page.text).not.toContain('Jane Doe');
    expect(page.text).toContain('7.2 MESSAGES');
  });
});
