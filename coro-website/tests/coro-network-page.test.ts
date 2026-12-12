import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';
import { getRoute } from '../lib/site/routes.ts';
import { visibleNavigation } from '../lib/site/navigation.ts';

const page = readFileSync('app/coro-network/page.tsx', 'utf8');

test('/coro-network is published, bilingual and listed in the menu', () => {
  const route = getRoute('network');
  assert.ok(route && route.implemented && route.publication === 'PUBLISH-NOW' && route.en);
  for (const l of ['fr', 'en'] as const) assert.ok(visibleNavigation(l).some((g) => g.items.some((i) => i.href?.startsWith('/coro-network'))));
});

test('CORO Network page uses real screenshots that exist, labelled as demonstration data', () => {
  for (const file of ['coro-portail-network-carte.webp', 'coro-network-carte-documents.webp', 'coro-network-analyse-risques-hd.webp'])
    assert.ok(existsSync(`public/images/solutions/portail-client/${file}`), file);
  assert.equal(page.match(/\(interface en français, données de démonstration\)/g)?.length, 3);
  assert.equal(page.match(/\(French interface shown, demonstration data\)/g)?.length, 3);
  assert.match(page, /<V2Shell locale=\{l\} pathname="\/coro-network">/);
  assert.match(page, /faqJsonLd/);
});
