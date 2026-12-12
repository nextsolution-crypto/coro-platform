import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { getRoute } from '../lib/site/routes.ts';
import { visibleNavigation } from '../lib/site/navigation.ts';

const page = readFileSync('app/coro-ops/page.tsx', 'utf8');

test('/coro-ops is published, bilingual and listed in the menu', () => {
  const route = getRoute('ops');
  assert.ok(route && route.implemented && route.publication === 'PUBLISH-NOW' && route.en);
  for (const l of ['fr', 'en'] as const) assert.ok(visibleNavigation(l).some((g) => g.items.some((i) => i.href?.startsWith('/coro-ops'))));
});

test('CORO Ops page uses real screenshots that exist, labelled as demonstration data', () => {
  for (const file of ['coro-ops-editeur.webp', 'coro-ops-qui-fait-quoi.webp', 'coro-ops-mon-etape.webp'])
    assert.ok(existsSync(`public/images/solutions/coro-ops/${file}`), file);
  assert.equal(page.match(/données de démonstration\)/g)?.length, 3);
  assert.equal(page.match(/demonstration data\)/g)?.length, 3);
  assert.match(page, /<V2Shell locale=\{l\} pathname="\/coro-ops">/);
  assert.match(page, /faqJsonLd/);
  assert.doesNotMatch(page, /en cours de déploiement|en service chez/i);
});
