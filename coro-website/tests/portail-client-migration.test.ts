import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isLegacyFooterVisible, migratedV2Routes } from '../lib/site/v2-migration.ts';
import { publicRoutes } from '../lib/site/routes.ts';
import { buildPageMetadata, titleContainsBrand } from '../lib/site/seo.ts';
import { productContent } from '../lib/site/product-content.ts';

/**
 * Page Portail client, mise à jour du 5 déc. 2026 : un portail par profil
 * (responsable corporatif, gestionnaire, équipe de sécurité), avec de vraies
 * captures du portail en production (compte de démonstration).
 */
const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');
const page = read('app/portail-client/page.tsx');
const code = page.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
const SHOTS = 'public/images/solutions/portail-client';

test('la page reste dans le gabarit V2 et le registre des pages migrées', () => {
  assert.ok(migratedV2Routes.includes('/portail-client'));
  assert.equal(isLegacyFooterVisible('/portail-client'), false);
  assert.match(page, /<V2Shell locale=\{l\} pathname="\/portail-client">/);
  assert.doesNotMatch(code, /<SiteHeader|<SiteFooter|<main\b|<footer\b|lucide-react/);
  const css = read('app/portail-client/page.module.css');
  assert.doesNotMatch(css, /#[0-9a-fA-F]{3,8}\b|box-shadow|gradient/);
});

test('héro : la photo approuvée, décorative, et les deux actions (démo, connexion client)', () => {
  const src = '/website-v2/client/client-portal-building-portfolio.webp';
  assert.ok(existsSync(join(process.cwd(), 'public', src)));
  assert.match(page, /<EditorialHero id="client-title"/);
  assert.doesNotMatch(page.match(/photo=\{\{[^}]*\}\}/)?.[0] ?? '', /alt:/);
  assert.match(page, /const LOGIN = 'https:\/\/client\.getcoro\.io\/login';/);
  assert.match(page, /<Button href=\{LOGIN\} variant="ghost" surface="dark" external>\{t\.access\}<\/Button>/);
  assert.match(page, /primary=\{\{ label: t\.demo, href: demo \}\} secondary=\{\{ label: t\.access, href: LOGIN \}\}/);
  assert.doesNotMatch(code, /signup|inscription|register|créer un compte/i);
});

test('trois profils présentés, dans les deux langues', () => {
  for (const s of ['Responsable corporatif', 'Gestionnaire immobilier', 'Équipe de sécurité', 'Corporate lead', 'Property manager', 'Security team']) assert.ok(page.includes(`title: '${s}'`), s);
  assert.match(page, /<ol className=\{styles\.objects\} aria-label=\{t\.profilesTitle\}>/);
});

test('vraies captures : fichiers présents, cadres techniques, cartouches factuels, texte de remplacement et résumé', () => {
  for (const file of ['coro-portail-network-carte.webp', 'coro-portail-console-poste-hd.webp', 'coro-portail-intelligence-hd.webp', 'coro-portail-document-signature-hd.webp']) {
    assert.ok(existsSync(join(process.cwd(), SHOTS, file)), file);
    assert.ok(page.includes(file), file);
  }
  assert.ok((page.match(/<MediaFrame kind="technical"/g) ?? []).length >= 2);
  for (const s of ["'CORO Client · Network', 'Carte du parc et fiche du bâtiment', 'Capture d’écran'", "'CORO Client · Opérations', 'Console du poste', 'Capture d’écran'", "'CORO Client · Intelligence', 'Recommandations prioritaires', 'Capture d’écran'"]) assert.ok(page.includes(s), s);
  assert.equal((page.match(/\(interface en français, données de démonstration\)/g) ?? []).length, 4);
  assert.equal((page.match(/\(French interface shown, demonstration data\)/g) ?? []).length, 4);
  assert.match(read('app/portail-client/page.module.css'), /\.pan \{ overflow-x: auto/);
  assert.match(page, /className=\{styles\.legend\}/);
});

test('aucun jargon interne ni promesse retirée : pas de « Client V1 », « périmètre commercial » ni « sources admissibles »', () => {
  assert.doesNotMatch(code, /Client V1|périmètre commercial|commercial scope|admissible|eligible|promesse de disponibilité|promise of availability/i);
  assert.match(page, /Signer un document ou demander une correction/);
  assert.match(page, /Sign a document or request a correction/);
});

test('métadonnées : titres sans la marque, canonique sans suivi', () => {
  assert.match(page, /title: copy\[l\]\.metaTitle/);
  for (const locale of ['fr', 'en'] as const) {
    const title = page.match(new RegExp(`${locale}: \\{\\s*metaTitle: '([^']+)'`))?.[1] ?? '';
    assert.ok(title.length > 10, locale);
    assert.equal(titleContainsBrand(title), false, title);
    const m = buildPageMetadata({ path: '/portail-client?ref=CR-ABCDEF', locale, title, description: 'd' });
    assert.equal(m.alternates?.canonical, locale === 'fr' ? 'https://getcoro.io/portail-client' : 'https://getcoro.io/portail-client?lang=en');
  }
});

test('FAQ : la FAQ visible et les données structurées viennent de la même source', () => {
  assert.ok(page.includes('faqJsonLd(t.faq.map((item) => ({ question: item.q, answer: item.a })))'));
  assert.ok(page.includes('items={t.faq.map((item, i) => ({ id: `faq-${i}`, question: item.q, answer: item.a }))}'));
  assert.doesNotMatch(code, /API|Prisma|endpoint|backend|base de données|database|MVP/);
});

test('accessibilité : un seul h1 (héro), sections nommées, FAQ en accordéon natif', () => {
  assert.equal((code.match(/<h1\b/g) ?? []).length, 0);
  for (const id of ['client-profiles-title', 'client-network-title', 'client-console-title', 'client-intelligence-title', 'client-docs-title', 'client-rights-title', 'client-platform-title', 'client-faq-title']) assert.ok(page.includes(`"${id}"`), id);
  assert.match(page, /<Accordion\b/);
  assert.match(page, /aria-labelledby="client-see-label"/);
  assert.match(page, /aria-labelledby="client-act-label"/);
});

test('liens vers les autres pages : seulement des pages publiées', () => {
  assert.match(page, /c\.href !== '\/portail-client'/);
  for (const c of [...productContent.client.fr.connections, ...productContent.client.en.connections]) if (c.href) assert.ok(publicRoutes.some((r) => r.path === c.href && r.implemented), c.href);
  for (const href of ['/coro-knowledge', '/coro-ai', '/coro-network', '/qr-intervention', '/coro-ops']) assert.ok(publicRoutes.some((r) => r.path === href && r.implemented), href);
});
