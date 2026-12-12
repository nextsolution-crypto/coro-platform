import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';
import { isLegacyFooterVisible, isV2MigratedRoute, migratedV2Routes } from '../lib/site/v2-migration.ts';

const read = (path: string) => readFileSync(join(process.cwd(), path), 'utf8');

test('the V2 migration registry holds ONLY the approved migrated routes; every other current route stays legacy', () => {
  assert.deepEqual([...migratedV2Routes], ['/about', '/contact', '/partners', '/programme-recommandation', '/gestion-documentaire', '/gestion-de-projets', '/performance-objectifs', '/portail-client', '/resilience-operationnelle', '/sentinelle', '/sentinelle-population', '/coro-incident', '/security', '/pricing', '/guides', '/documents/plan-mesures-urgence-pmu', '/documents/plan-securite-incendie-psi', '/documents/plan-continuite-activites-pca', '/documents/plan-gestion-crise-pgc', '/documents/plan-reprise-activites-pra', '/documents/plan-urgence-environnementale-pue', '/privacy', '/terms', '/sms-terms', '/blog', '/', '/coro-knowledge', '/coro-ai', '/coro-network', '/qr-intervention', '/coro-ops']);
  assert.equal(isV2MigratedRoute('/about'), true); assert.equal(isV2MigratedRoute('/contact'), true);
  assert.equal(isV2MigratedRoute('/'), true); // MIG-08A: Homepage is now V2
  const partial = ['/design-lab'];
  for (const path of partial) assert.equal(isV2MigratedRoute(path), false, path);
  // MIG-07B: dynamic article route registered via migratedV2DynamicRoutes, not the exact-match array.
  assert.equal(isV2MigratedRoute('/blog/some-slug'), true);
  assert.equal(isV2MigratedRoute('/unknown-route'), false);
  assert.equal(isV2MigratedRoute(null), false);
});

test('the registry matches exact paths only and ignores query, hash and trailing slash', () => {
  const routes = ['/about'];
  assert.equal(isV2MigratedRoute('/about', routes), true);
  assert.equal(isV2MigratedRoute('/about/', routes), true);
  assert.equal(isV2MigratedRoute('/about?lang=en', routes), true);
  assert.equal(isV2MigratedRoute('/about/team', routes), false);
  assert.equal(isV2MigratedRoute('/', routes), false);
});

test('the legacy footer is kept for legacy routes and suppressed only for migrated ones', () => {
  assert.equal(isLegacyFooterVisible('/about'), false, '/about is migrated: no legacy footer');
  assert.equal(isLegacyFooterVisible('/'), false); // MIG-08A: Homepage is now V2
  assert.equal(isLegacyFooterVisible('/performance-objectifs'), false); // migrated in MIG-02C
  assert.equal(isLegacyFooterVisible('/about', ['/about']), false);
  assert.equal(isLegacyFooterVisible('/contact', ['/about']), true);
});

test('V2Shell owns the V1 scope, language, skip link, header, one main landmark and the V2 footer', () => {
  const shell = read('components/site/V2Shell.tsx').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(shell, /data-coro-system="v1"/);
  assert.match(shell, /lang=\{locale\}/);
  assert.match(shell, /<SkipLink\b/);
  assert.match(shell, /<SiteHeader\b/);
  assert.match(shell, /<SiteFooterV2\b/);
  assert.equal((shell.match(/<main\b/g) ?? []).length, 1);
  assert.match(shell, /<main id="main-content" tabIndex=\{-1\}/);
  assert.ok(shell.indexOf('<SkipLink') < shell.indexOf('<SiteHeader'), 'skip link comes first');
  assert.ok(shell.indexOf('<SiteHeader') < shell.indexOf('<main'));
  assert.ok(shell.indexOf('</main>') < shell.indexOf('<SiteFooterV2'));
});

test('the shared SkipLink targets #main-content by default and is one implementation', () => {
  const skip = read('components/site/SkipLink.tsx');
  assert.match(skip, /targetId = 'main-content'/);
  assert.match(skip, /href=\{`#\$\{targetId\}`\}/);
  const css = read('components/site/SkipLink.module.css');
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /:focus-visible/);
  assert.match(read('app/design-lab/SkipLink.tsx'), /from '@\/components\/site\/SkipLink'/);
});

test('the root layout delegates chrome to LegacyChrome and keeps html lang, without V1 on html or body', () => {
  const layout = read('app/layout.tsx');
  assert.match(layout, /<LegacyChrome \/>/);
  // Déc. 2026 : la langue suit ?lang=en (transmise par proxy.ts), français par défaut.
  assert.match(layout, /<html lang=\{lang\}/);
  assert.match(layout, /get\('x-coro-locale'\) === 'en' \? 'en' : 'fr'/);
  assert.match(read('proxy.ts'), /x-coro-locale', lang === 'en' \? 'en' : 'fr'/);
  assert.doesNotMatch(layout, /data-coro-system/);
  assert.doesNotMatch(layout, /<Footer\b|<CookieBanner\b|<ScrollToTop\b|<ChatWidget\b/);
});

test('LegacyChrome guards only the footer; cookie notice, scroll-to-top and chat stay global', () => {
  const chrome = read('app/components/LegacyChrome.tsx');
  assert.match(chrome, /usePathname\(\)/);
  assert.match(chrome, /isLegacyFooterVisible\(pathname\) && <Footer \/>/);
  for (const name of ['CookieBanner', 'ScrollToTop', 'ChatWidget']) {
    assert.match(chrome, new RegExp(String.raw`^\s*<${name} />`, 'm'), name);
    assert.doesNotMatch(chrome, new RegExp(`&& <${name}`), name);
  }
});

test('only migrated pages use V2Shell; every other production page stays outside it', () => {
  for (const file of ['app/about/page.tsx', 'app/contact/page.tsx', 'app/partners/page.tsx', 'app/programme-recommandation/page.tsx']) assert.match(read(file), /<V2Shell\b/, file);
  for (const file of ['app/about/AboutV2.tsx', 'app/page.tsx', 'components/ProductPage.tsx']) {
    assert.doesNotMatch(read(file), /V2Shell/, file);
  }
});
