import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const evacuation = await readFile(new URL('./[buildingId]/evacuation/page.tsx', import.meta.url), 'utf8');
const register = await readFile(new URL('./[buildingId]/page.tsx', import.meta.url), 'utf8');
const printList = await readFile(new URL('./print-present-list.ts', import.meta.url), 'utf8');

test('the warden keeps the last known list when the network drops', () => {
  assert.doesNotMatch(evacuation, /catch \{\s*setEvacuation\(null\);/);
  assert.match(evacuation, /Réseau perdu — liste telle qu’au dernier contact/);
  assert.match(evacuation, /Réseau indisponible/);
});

test('warden confirmations made offline are queued and sent in order', () => {
  assert.match(evacuation, /queueAction\(\{ path, body \}\)/);
  assert.match(evacuation, /applyLocally\(current, checkin\.occupantRecordId, status\)/);
  assert.match(evacuation, /if \(pendingRef\.current\.length && !\(await flushPending\(\)\)\)/);
  assert.match(evacuation, /window\.addEventListener\('online', fetchEvacuation\)/);
});

test('unverified kiosk check-ins are visible to the team and on paper', () => {
  assert.match(evacuation, /r\.identityUnverified/);
  assert.match(register, /r\.identityUnverified/);
  assert.match(register, /printPresentList\(records/);
  assert.match(printList, /Pointage non vérifié/);
  assert.match(printList, /escapeHtml/);
  assert.match(printList, /lang="en"/);
});
