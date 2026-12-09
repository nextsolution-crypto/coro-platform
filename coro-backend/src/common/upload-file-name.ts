// Multer lit le nom d'un fichier déposé en latin-1 : « modélisation » arrive
// en « modÃ©lisation ». On le relit en UTF-8 quand c'est le cas.
export function decodeUploadName(name: string): string {
  if (!name || !/[\u0080-ÿ]/.test(name)) return name;
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  // Un nom déjà correct (latin-1 réel) donnerait des caractères de remplacement.
  return decoded.includes('�') ? name : decoded.normalize('NFC');
}
