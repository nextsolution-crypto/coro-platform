import { composeAlertSms, isGsm7, smsSegments, toGsm7 } from './sms-text';

describe('texte SMS d’urgence', () => {
  it('garde les accents GSM, remplace les autres', () => {
    expect(toGsm7('Restez à l’intérieur, fermez fenêtres — arrêtez la ventilation…')).toBe(
      "Restez à l'intérieur, fermez fenetres - arretez la ventilation...",
    );
    expect(isGsm7(toGsm7('Façade ôtée « mise à l’abri » œuvre'))).toBe(true);
  });

  it('un caractère typographique fait tripler les segments ; la conversion l’évite', () => {
    const raw = 'ALERTE – Fuite de produit chimique près de chez vous. Restez à l’intérieur, fermez portes et fenêtres et arrêtez la ventilation. Attendez les consignes.';
    expect(smsSegments(raw)).toBe(3); // UCS-2 : 67 caractères par segment
    expect(smsSegments(toGsm7(raw))).toBe(1);
  });

  it('compose titre + consigne', () => {
    expect(
      composeAlertSms({ title: 'ALERTE – Fuite près de chez vous', instruction: 'Restez à l’intérieur.', message: 'Long texte…' }),
    ).toBe("ALERTE - Fuite près de chez vous. Restez à l'intérieur.");
    expect(composeAlertSms({ title: 'FIN D’ALERTE', message: 'Le danger est écarté.' })).toBe(
      "FIN D'ALERTE. Le danger est écarté.",
    );
  });
});
