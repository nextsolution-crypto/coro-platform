import { buildPrefillPrompt, cleanText, sanitizeProposal } from './exercise-prefill';
import { torontoTimeToUtc } from './exercise-voice-notes.service';

describe('Pré-remplissage des rapports d’exercice', () => {
  it('ne garde que des caractères compatibles avec le PDF officiel', () => {
    expect(cleanText('Alarme → évacuation ≥ 3 min 🚨', 100)).toBe('Alarme -> évacuation >= 3 min');
    expect(cleanText('   ', 100)).toBeNull();
    expect(cleanText(42, 100)).toBeNull();
    expect(cleanText('abcdef', 3)).toBe('abc');
  });

  it('renumérote les lacunes et relie les actions à la nouvelle numérotation', () => {
    const result = sanitizeProposal(
      {
        globalRating: 'Parfait',
        durationMinutes: 25,
        gaps: [
          { ref: 'L7', title: 'Porte coupe-feu', description: 'Maintenue ouverte', priority: 'Élevée', sourceNotes: [1, 9, 1] },
          { ref: 'L8', title: '', description: 'sans titre' },
          { ref: 'L9', title: 'Appel 911', description: 'Tardif', priority: 'Urgente' },
        ],
        actions: [
          { title: 'Former les responsables', gapRef: 'L9' },
          { title: 'Action orpheline', gapRef: 'L42' },
          { title: '' },
        ],
        timeline: [{ time: '9:05', type: 'INPUT', event: 'Alarme' }, { time: '25:00', type: 'X', event: 'Sortie' }],
        participants: [{ name: '' }, { name: 'Responsable d’étage 3' }],
      },
      2,
    );
    expect(result.globalRating).toBeNull();
    expect(result.durationMinutes).toBe(25);
    expect(result.gaps.map((g) => [g.ref, g.title, g.priority])).toEqual([
      ['L1', 'Porte coupe-feu', 'Élevée'],
      ['L2', 'Appel 911', null],
    ]);
    expect(result.gaps[0].sourceNotes).toEqual([1]);
    expect(result.actions.map((a) => [a.title, a.gapRef])).toEqual([
      ['Former les responsables', 'L2'],
      ['Action orpheline', null],
    ]);
    expect(result.timeline).toEqual([
      expect.objectContaining({ time: '09:05', type: 'INPUT', event: 'Alarme' }),
      expect.objectContaining({ time: null, type: 'RESPONSE', event: 'Sortie' }),
    ]);
    expect(result.participants.map((p) => p.name)).toEqual(['Responsable d’étage 3']);
  });

  it('numérote les notes et rappelle de ne rien inventer', () => {
    const prompt = buildPrefillPrompt(
      { type: 'EVACUATION', activityLabel: 'Exercice annuel', buildingName: 'Tour A', clientName: null, scheduledAt: null, existingParticipants: [], existingFindings: 0 },
      [{ index: 1, kind: 'AUDIO', tag: 'GAP', recordedAt: new Date('2026-12-03T14:05:00Z'), fileName: null, transcript: 'La porte du 3e était bloquée.' }],
    );
    expect(prompt).toContain("[1] note vocale · 14:05 UTC · étiquette : Lacune");
    expect(prompt).toContain('N’invente'.replace('’', "'"));
  });

  it('convertit une heure dite à Montréal en instant UTC, été comme hiver', () => {
    expect(torontoTimeToUtc(new Date('2026-12-03T15:00:00Z'), '09:05').toISOString()).toBe('2026-12-03T14:05:00.000Z');
    expect(torontoTimeToUtc(new Date('2026-07-03T15:00:00Z'), '09:05').toISOString()).toBe('2026-07-03T13:05:00.000Z');
  });
});
