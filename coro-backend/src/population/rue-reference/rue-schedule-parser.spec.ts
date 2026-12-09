import { cellText, consolidationDate, mergeLanguages, parseConcentration, parseNumber, parseScheduleOne } from './rue-schedule-parser';
import { RueReferenceService } from './rue-reference.service';

const row = (item: number, cas: string, name: string, conc: string, qty: string, hazard: string) =>
  `<row rowsep="0"><entry colsep="0">${item}</entry><entry colname="1" colsep="0" rowheader="yes" rowsep="0" valign="top">${cas}</entry><entry colname="2" colsep="0" rowsep="0" valign="top">${name}</entry><entry colname="3" colsep="0" rowsep="0" valign="top">${conc}</entry><entry colname="5" colsep="0" rowsep="0" valign="top">${qty}</entry><entry colname="6" colsep="0" rowsep="0" valign="top">${hazard}</entry></row>`;

const doc = (label: string, partWord: string, rows1: string[], rows2: string[], date = '<YYYY>2021</YYYY><MM>10</MM><DD>21</DD>') => `<?xml version="1.0"?>
<Regulation><Identification><ConsolidationDate><Date>${date}</Date></ConsolidationDate></Identification>
<Schedule spanlanguages="yes"><ScheduleFormHeading><Label>${label} 2</Label></ScheduleFormHeading>
<TableGroup><Caption position="over">${partWord} 1</Caption><table><tgroup cols="6"><tbody>${row(1, '00-00-0', 'Leurre', '1', '1', 'E')}</tbody></tgroup></table></TableGroup></Schedule>
<Schedule spanlanguages="yes"><ScheduleFormHeading><Label>${label} 1</Label><TitleText>List</TitleText></ScheduleFormHeading>
<TableGroup pointsize="8"><Caption lims:id="1" position="over">${partWord} 1</Caption><table frame="topbot"><tgroup cols="6">
<thead><row topdouble="yes"><entry></entry><entry>Column 1</entry></row><row><entry>Item</entry><entry>CAS</entry><entry>Name</entry><entry>Conc<LineBreak />(%)</entry><entry>Qty</entry><entry>Hazard</entry></row></thead>
<tbody>${rows1.join('')}</tbody></tgroup></table></TableGroup>
<TableGroup><Caption position="over">${partWord} 2</Caption><table><tgroup cols="6"><tbody>${rows2.join('')}</tbody></tgroup></table></TableGroup>
</Schedule></Regulation>`;

const EN = doc('SCHEDULE', 'PART', [
  row(1, '71-43-2', 'Benzene', '1', '10', 'C'),
  row(2, '74-82-8', 'Methane', '1', '4.50', 'E'),
  row(3, '7664-41-7', 'Ammonia, anhydrous<FootnoteRef idref="x">*</FootnoteRef>', '1', '9.10', 'I'),
], [row(1, '1336-21-6', 'Ammonium hydroxide &amp; solution', '20', '9.10', 'I')]);
const FR = doc('ANNEXE', 'PARTIE', [
  row(1, '71-43-2', 'Benzène', '1', '10', 'C'),
  row(2, '74-82-8', 'Méthane', '1', '4,50', 'E'),
  row(3, '7664-41-7', 'Ammoniac anhydre', '1', '9,10', 'I'),
], [row(1, '1336-21-6', 'Hydroxyde d’ammonium', '20', '9,10', 'I')]);

describe('Annexe 1 du RUE — lecture du fichier officiel', () => {
  it('lit les deux parties de l’annexe 1 et ignore les autres annexes', () => {
    const rows = parseScheduleOne(EN);
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({ part: 1, item: 1, cas: '71-43-2', name: 'Benzene', concentrationPercent: 1, minimumQuantityTonnes: 10, hazardCategory: 'C' });
    expect(rows[2].name).toBe('Ammonia, anhydrous');
    expect(rows[3]).toEqual(expect.objectContaining({ part: 2, item: 1, name: 'Ammonium hydroxide & solution', concentrationPercent: 20 }));
  });

  it('« s.o. » : critère de concentration sans objet, gardé à 0 (mercure, phosphore…)', () => {
    expect(parseConcentration('s.o.')).toBe(0);
    expect(parseConcentration('n/a')).toBe(0);
    expect(parseConcentration('S.O.')).toBe(0);
    expect(parseConcentration('10')).toBe(10);
    const xml = doc('ANNEXE', 'PARTIE', [row(1, '7439-97-6', 'Mercure', 's.o.', '1,00', 'I')], []);
    expect(parseScheduleOne(xml)[0]).toEqual(expect.objectContaining({ name: 'Mercure', concentrationPercent: 0, minimumQuantityTonnes: 1 }));
  });

  it('refuse la liste plutôt que d’omettre une ligne illisible', () => {
    const xml = doc('SCHEDULE', 'PART', [row(1, '71-43-2', 'Benzene', '1', '10', 'C'), row(2, '74-82-8', 'Methane', '???', '4.50', 'E')], []);
    expect(() => parseScheduleOne(xml)).toThrow(/ANNEXE_1_LIGNE_ILLISIBLE: partie 1 article 2/);
  });

  it('refuse une partie avec un article manquant', () => {
    const xml = doc('SCHEDULE', 'PART', [row(1, '71-43-2', 'Benzene', '1', '10', 'C'), row(3, '74-82-8', 'Methane', '1', '4.50', 'E')], []);
    expect(() => parseScheduleOne(xml)).toThrow(/ANNEXE_1_INCOMPLETE: partie 1, article 2/);
  });

  it('lit les nombres français', () => {
    expect(parseNumber('4,50')).toBe(4.5);
    expect(parseNumber('9.10')).toBe(9.1);
    expect(parseNumber('n/a')).toBeNull();
    expect(cellText('Conc<LineBreak />(%)')).toBe('Conc (%)');
  });

  it('associe le français et l’anglais', () => {
    const merged = mergeLanguages(parseScheduleOne(EN), parseScheduleOne(FR));
    expect(merged.find((s) => s.item === 2 && s.part === 1)).toEqual(
      expect.objectContaining({ nameFR: 'Méthane', nameEN: 'Methane', minimumQuantityTonnes: 4.5 }),
    );
  });

  it('refuse des versions qui ne concordent pas', () => {
    const badFr = FR.replace('<entry colname="5" colsep="0" rowsep="0" valign="top">10</entry>', '<entry colname="5" colsep="0" rowsep="0" valign="top">11</entry>');
    expect(() => mergeLanguages(parseScheduleOne(EN), parseScheduleOne(badFr))).toThrow(/ANNEXE_1_INCOHERENTE/);
  });

  it('refuse un fichier sans annexe 1', () => {
    expect(() => parseScheduleOne('<Regulation></Regulation>')).toThrow('ANNEXE_1_INTROUVABLE');
  });

  it('donne la date de consolidation', () => {
    expect(consolidationDate(EN)).toBe('2021-10-21');
  });
});

describe('Annexe 1 du RUE — aperçu et application', () => {
  const realFetch = global.fetch;
  let prisma: any;
  let service: RueReferenceService;

  beforeEach(() => {
    global.fetch = jest.fn(async (url: any) => ({ ok: true, status: 200, text: async () => (String(url).includes('/fra/') ? FR : EN) })) as any;
    prisma = {
      rueRegulatedSubstance: {
        findMany: jest.fn().mockResolvedValue([
          { schedulePart: 1, scheduleItem: 1, casNumber: '71-43-2', nameFR: 'Benzène', nameEN: 'Benzene', minimumConcentrationPercent: 1, minimumQuantityTonnes: 10, hazardCategory: 'C', isActive: true },
          { schedulePart: 1, scheduleItem: 2, casNumber: '74-82-8', nameFR: 'Méthane', nameEN: 'Methane', minimumConcentrationPercent: 1, minimumQuantityTonnes: 5, hazardCategory: 'E', isActive: true },
          { schedulePart: 1, scheduleItem: 99, casNumber: '1-11-1', nameFR: 'Ancienne', nameEN: 'Old', minimumConcentrationPercent: 1, minimumQuantityTonnes: 1, hazardCategory: 'E', isActive: true },
        ]),
        upsert: jest.fn(),
        updateMany: jest.fn(),
      },
      $transaction: jest.fn(async (fn: any) => fn(prisma)),
    };
    service = new RueReferenceService(prisma);
  });
  afterEach(() => {
    global.fetch = realFetch;
  });

  it('montre ce qui change avant d’appliquer', async () => {
    const preview = await service.preview();
    expect(preview.total).toBe(4);
    expect(preview.byPart).toEqual({ 'Partie 1': 3, 'Partie 2': 1 });
    expect(preview.added).toBe(2);
    expect(preview.changed).toBe(1);
    expect(preview.changes[0].what).toMatch(/seuil 5 → 4.5 t/);
    expect(preview.removed).toBe(1);
    expect(preview.version).toBe('2021-10-21');
  });

  it('applique seulement la liste vérifiée et désactive ce qui a disparu', async () => {
    const { fingerprint } = await service.preview();
    await expect(service.apply('0'.repeat(64))).rejects.toThrow(/changé depuis l’aperçu/);
    const result = await service.apply(fingerprint);
    expect(result.applied).toBe(4);
    expect(prisma.rueRegulatedSubstance.upsert).toHaveBeenCalledTimes(4);
    expect(prisma.rueRegulatedSubstance.upsert.mock.calls[0][0].create).toEqual(
      expect.objectContaining({ source: 'GOVERNMENT_REFERENCE', regulatoryVersion: 'Consolidé au 2021-10-21' }),
    );
    expect(prisma.rueRegulatedSubstance.updateMany.mock.calls[0][0].data).toEqual({ isActive: false });
  });
});
