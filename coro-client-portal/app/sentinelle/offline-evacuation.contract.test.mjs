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
  assert.match(evacuation, /applyLocally\(current, checkin\.occupantRecordId, status, atPoint \?\? null\)/);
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

const kioskHealth = await readFile(new URL('../kiosk/kiosk-health.ts', import.meta.url), 'utf8');
const kioskPage = await readFile(new URL('../kiosk/[token]/page.tsx', import.meta.url), 'utf8');
const healthCard = await readFile(new URL('./KioskHealthCard.tsx', import.meta.url), 'utf8');

test('the kiosk keeps its own journal and reports it every minute', () => {
  for (const type of ['STARTED', 'NETWORK_LOST', 'NETWORK_RESTORED', 'POWER_UNPLUGGED', 'POWER_PLUGGED', 'BATTERY_LOW']) {
    assert.match(kioskHealth, new RegExp(`'${type}'`));
  }
  assert.match(kioskHealth, /occupancy\/kiosk\/heartbeat/);
  assert.match(kioskHealth, /HEARTBEAT_MS = 60_000/);
  // Only what was sent is removed from the journal.
  assert.match(kioskHealth, /!sentIds\.has\(event\.id\)/);
  assert.match(kioskPage, /startKioskHealth\(API_URL, token/);
  assert.match(kioskPage, /stopHealth\(\)/);
  assert.match(kioskPage, /recordKioskEvent\(token, 'QUEUE_FLUSHED'/);
});

test('the register shows the kiosk status and journal', () => {
  assert.match(register, /<KioskHealthCard buildingId=\{buildingId\} \/>/);
  assert.match(healthCard, /sentinelle\/kiosk-health/);
  assert.match(healthCard, /Débranchée depuis/);
});
