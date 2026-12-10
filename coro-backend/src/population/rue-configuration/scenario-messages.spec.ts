import { messageFields, messagesMissing, messagesReady, sendMessage, sendTitle } from './scenario-messages';

describe('messages prévalidés', () => {
  it('liste en clair ce qui manque', () => {
    expect(messagesMissing({})).toHaveLength(3);
    expect(messagesMissing({ alertTitleFR: 'A', alertMessageFR: 'B', publicInstructionFR: 'C', allClearTitleFR: 'D', allClearMessageFR: 'E' })).toEqual([]);
  });

  it('prêt seulement si complet et approuvé', () => {
    const full = { alertTitleFR: 'A', alertMessageFR: 'B', publicInstructionFR: 'C', allClearTitleFR: 'D', allClearMessageFR: 'E' };
    expect(messagesReady(full)).toBe(false);
    expect(messagesReady({ ...full, messagesApprovedAt: new Date() })).toBe(true);
  });

  it('ne garde que les champs transmis, bornés', () => {
    expect(messageFields({ alertTitleFR: '  Alerte  ' })).toEqual({ alertTitleFR: 'Alerte' });
    expect(() => messageFields({ alertMessageFR: 'x'.repeat(601) })).toThrow();
  });

  it('mode test : mention TEST ajoutée une seule fois', () => {
    expect(sendTitle('Fuite', true, 'FR')).toBe('TEST – Fuite');
    expect(sendTitle('TEST – Fuite', true, 'FR')).toBe('TEST – Fuite');
    expect(sendTitle('Fuite', false, 'FR')).toBe('Fuite');
    expect(sendMessage('Restez dedans.', true, 'FR')).toMatch(/^CECI EST UN TEST/);
    expect(sendMessage('Restez dedans.', false, 'FR')).toBe('Restez dedans.');
  });
});
