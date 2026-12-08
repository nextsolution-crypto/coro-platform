import {
  parseBaselineCsv,
  parseHours,
  parseWorkDate,
  splitCsv,
} from './zoho-csv';

describe('Import des feuilles de temps Zoho', () => {
  it('lit les heures sous toutes leurs formes', () => {
    expect(parseHours('2:30')).toBe(2.5);
    expect(parseHours('02:15:00')).toBe(2.25);
    expect(parseHours('1,5')).toBe(1.5);
    expect(parseHours('3.25')).toBe(3.25);
    expect(parseHours('2h30')).toBe(2.5);
    expect(parseHours('4 h')).toBe(4);
    expect(parseHours('abc')).toBeNull();
  });

  it('lit les dates (ISO, jour d’abord, mois en lettres)', () => {
    expect(parseWorkDate('2027-01-12')?.toISOString().slice(0, 10)).toBe(
      '2027-01-12',
    );
    expect(parseWorkDate('12/01/2027')?.toISOString().slice(0, 10)).toBe(
      '2027-01-12',
    );
    expect(parseWorkDate('01/31/2027')?.toISOString().slice(0, 10)).toBe(
      '2027-01-31',
    );
    expect(parseWorkDate('Jan 12, 2027')?.toISOString().slice(0, 10)).toBe(
      '2027-01-12',
    );
    expect(parseWorkDate('12 janv. 2027')?.toISOString().slice(0, 10)).toBe(
      '2027-01-12',
    );
    expect(parseWorkDate('pas une date')).toBeNull();
  });

  it('découpe un CSV avec guillemets et point-virgule', () => {
    expect(splitCsv('﻿a;b\n"x;1";"dit ""oui"""\n')).toEqual([
      ['a', 'b'],
      ['x;1', 'dit "oui"'],
    ]);
  });

  it('reconnaît un export Zoho anglais et signale les lignes illisibles', () => {
    const csv = [
      'Project Name,Task List,Task Name,Date,User,Hours,Notes',
      'PMU,PRÉPARATION,Prise de contact avec le client,2027-01-12,Jérôme,1:30,appel',
      'PMU,OPÉRATION,Écriture et/ou mise à jour du document,2027-01-13,Jérôme,6:00,',
      'PMU,OPÉRATION,Visite,???,Jérôme,2:00,',
    ].join('\n');
    const parsed = parseBaselineCsv(csv);
    expect(parsed.columns).toMatchObject({
      date: 'Date',
      hours: 'Hours',
      task: 'Task Name',
      taskList: 'Task List',
      person: 'User',
    });
    expect(parsed.rows).toHaveLength(2);
    expect(parsed.rows[0]).toMatchObject({
      hours: 1.5,
      taskList: 'PRÉPARATION',
      personName: 'Jérôme',
    });
    expect(parsed.errors).toEqual([
      expect.stringContaining('Ligne 4 : date illisible'),
    ]);
  });

  it('refuse un fichier sans colonne d’heures', () => {
    expect(parseBaselineCsv('Date,Tâche\n2027-01-12,X').errors[0]).toContain(
      'Colonne introuvable : heures',
    );
  });
});
