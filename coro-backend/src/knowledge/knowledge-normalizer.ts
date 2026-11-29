import { Injectable } from '@nestjs/common';

@Injectable()
export class KnowledgeNormalizer {
  normalize(value: string): string {
    return value
      .normalize('NFC')
      .replace(/\r\n?/g, '\n')
      // PostgreSQL refuse le caractère NUL ; les autres contrôles et les
      // demi-paires UTF-16 isolées viennent de glyphes PDF sans équivalent.
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ')
      .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
      .replace(/[\t ]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .trim();
  }
}
