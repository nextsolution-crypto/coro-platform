import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const presence = await readFile(new URL('./[kioskToken]/page.tsx', import.meta.url), 'utf8');
const kiosk = await readFile(new URL('../kiosk/[token]/page.tsx', import.meta.url), 'utf8');
const controller = await readFile(new URL('../../../coro-backend/src/occupancy/occupancy-employees.controller.ts', import.meta.url), 'utf8');
const migration = await readFile(new URL('../../../coro-backend/prisma/migrations/20261109010000_sentinelle_presence_sessions/migration.sql', import.meta.url), 'utf8');

test('kiosk uses a server-issued rotating QR instead of a static kiosk bearer', () => {
  assert.match(kiosk, /presence\/challenge/);
  assert.match(kiosk, /setInterval\(generateQr, 30000\)/);
  assert.match(kiosk, /challenge\.sessionId/);
  assert.doesNotMatch(kiosk, /presenceUrl = `\$\{window\.location\.origin\}\/presence\/\$\{kioskToken\}`/);
});

test('phone flow separates identification from an explicit action confirmation', () => {
  assert.match(presence, /presence\/session\/start/);
  assert.match(presence, /presence\/session\/identify/);
  assert.match(presence, /presence\/session\/confirm/);
  assert.match(presence, /Confirmer mon/);
  assert.match(presence, /idempotencyKey/);
  assert.doesNotMatch(presence, /localStorage/);
});

test('remembered phone uses an HttpOnly server cookie and offers revocation', () => {
  assert.match(controller, /httpOnly: true/);
  assert.match(controller, /sameSite: 'strict'/);
  assert.match(controller, /presence\/device\/forget/);
  assert.equal(
    presence.match(/onClick=\{\(\) => void forget\(\)\}/g)?.length,
    2,
    'both "not me" and explicit forget must revoke the remembered identity',
  );
  assert.match(presence, /Oublier ce téléphone/);
});

test('shared kiosk clears identity after confirmation and inactivity', () => {
  assert.match(kiosk, /setTimeout\(resetToHome, 30000\)/);
  assert.match(kiosk, /setTimeout\(resetToHome, 4000\)/);
  assert.match(kiosk, /firstName: ''/);
  assert.match(kiosk, /lastName: ''/);
  assert.doesNotMatch(kiosk, /text: `Bienvenue, \$\{/);
  assert.doesNotMatch(kiosk, /text: `Au revoir, \$\{/);
  assert.doesNotMatch(kiosk, /text: `\$\{name\} est déjà/);
});

test('legacy static PIN mutation is closed and PostgreSQL enforces one open presence', () => {
  assert.match(controller, /Ce parcours a été remplacé/);
  assert.match(migration, /OccupancyRecord_one_open_employee_idx/);
  assert.match(migration, /WHERE "employeeId" IS NOT NULL AND "status" = 'IN'/);
});

const offlineKiosk = await readFile(new URL('../kiosk/offline-kiosk.ts', import.meta.url), 'utf8');

test('offline mode: the kiosk signs its own QR without ever exposing its token', () => {
  assert.match(kiosk, /loadOfflineMaterial\(kioskToken\)/);
  assert.match(kiosk, /saveOfflineMaterial\(kioskToken, challenge\.offline/);
  // A kiosk refused by the server (regenerated, disabled) must not sign.
  assert.match(kiosk, /refused \? null : loadOfflineMaterial/);
  assert.match(offlineKiosk, /\/presence\/offline\?c=/);
  assert.doesNotMatch(offlineKiosk, /kioskToken\}\?c=|c=\$\{kioskToken/);
  assert.match(presence, /presence\/session\/start-offline/);
  assert.match(controller, /presence\/session\/start-offline/);
});

test('offline mode: queued check-ins keep their time and cannot be duplicated', () => {
  assert.match(offlineKiosk, /clientEventId: event\.clientEventId/);
  assert.match(offlineKiosk, /occurredAt: event\.occurredAt/);
  assert.match(offlineKiosk, /recordedOffline: true/);
  assert.match(kiosk, /enqueueEvent\(token, 'CHECKIN', payload\)/);
  assert.match(kiosk, /pointages? en attente|pointage\$\{pendingCount/);
});


const offlinePanel = await readFile(new URL('../kiosk/OfflineEmployeePanel.tsx', import.meta.url), 'utf8');

test('total outage: the kiosk keeps names only and never stores a clear PIN', () => {
  assert.match(offlineKiosk, /sealPin\(pin, clientEventId, roster\.sealKey\)/);
  assert.match(offlineKiosk, /additionalData: encoder\.encode\(boundTo\)/);
  assert.match(offlineKiosk, /enqueueEvent\(kioskToken, 'EMPLOYEE', \{ employeeRef, action, sealedPin \}, clientEventId\)/);
  assert.doesNotMatch(offlineKiosk, /\{ employeeRef, action, pin/);
  assert.doesNotMatch(offlinePanel, /localStorage/);
  assert.match(offlinePanel, /setPin\(''\)/);
  assert.match(controller, /kiosk\/:kioskToken\/offline-roster/);
  assert.match(controller, /kiosk\/offline-presence/);
  assert.match(kiosk, /kioskOffline \?/);
});
