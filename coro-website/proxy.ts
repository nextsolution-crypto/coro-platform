import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Langue du document : les pages anglaises sont servies avec ?lang=en. La mise en page racine ne voit pas
 * les paramètres d'adresse ; ce proxy lui transmet la langue (en-tête x-coro-locale) pour que <html lang>
 * soit juste en français comme en anglais.
 */
export function proxy(request: NextRequest) {
  const lang = request.nextUrl.searchParams.get('lang');
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-coro-locale', lang === 'en' ? 'en' : 'fr');
  return NextResponse.next({ request: { headers: requestHeaders } });
}

export const config = {
  matcher: ['/((?!_next/|api/|.*\\.[a-zA-Z0-9]+$).*)'],
};
