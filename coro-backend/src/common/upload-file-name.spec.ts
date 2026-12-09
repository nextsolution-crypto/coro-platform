import { decodeUploadName } from './upload-file-name';

describe('decodeUploadName', () => {
  it('répare un nom UTF-8 lu en latin-1', () => {
    const garbled = Buffer.from('Rapport de modélisation – Sobeys.pdf', 'utf8').toString('latin1');
    expect(decodeUploadName(garbled)).toBe('Rapport de modélisation – Sobeys.pdf');
  });
  it('laisse un nom simple ou déjà correct', () => {
    expect(decodeUploadName('plan.pdf')).toBe('plan.pdf');
    expect(decodeUploadName('café.pdf')).toBe('café.pdf');
  });
});
