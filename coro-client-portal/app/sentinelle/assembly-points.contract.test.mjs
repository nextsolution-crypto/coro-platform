import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8');
const pointPage = await read('../rassemblement/[token]/page.tsx');
const selfPage = await read('../securite/[token]/page.tsx');
const card = await read('./AssemblyPointsCard.tsx');
const scanner = await read('./WardenScanner.tsx');
const evacuation = await read('./[buildingId]/evacuation/page.tsx');
const register = await read('./[buildingId]/page.tsx');
const report = await read('./[buildingId]/rapports/page.tsx');

test('the assembly point QR identifies the person by recognized phone or PIN', () => {
  assert.match(pointPage, /presence\/assembly\/\$\{encodeURIComponent\(token\)\}\/confirm/);
  assert.match(pointPage, /credentials: 'include'/);
  assert.match(pointPage, /info\?\.recognized \? \{ status \} : \{ status, pin \}/);
  assert.match(pointPage, /setPin\(''\)/);
  assert.doesNotMatch(pointPage, /localStorage/);
  assert.match(pointPage, /Je suis en sécurité/);
  assert.match(pointPage, /J’ai besoin d’aide/);
  assert.match(pointPage, /NOT_IN_REGISTER|pas sur la liste d’évacuation/);
});

test('the personal link lets the person say safe, safe elsewhere, or need help', () => {
  assert.match(selfPage, /occupancy\/evacuation-self\//);
  assert.match(selfPage, /elsewhere: status === 'SAFE' && !pointId/);
  assert.match(selfPage, /lang="en"/);
});

test('points are configured on the register page with a printable bilingual poster', () => {
  assert.match(register, /<AssemblyPointsCard buildingId=\{buildingId\} \/>/);
  assert.match(card, /\/rassemblement\/\$\{point\.publicToken\}/);
  assert.match(card, /POINT DE RASSEMBLEMENT · ASSEMBLY POINT/);
  assert.match(card, /escapeHtml\(point\.name\)/);
  assert.match(card, /confirmText\(/);
  assert.doesNotMatch(card, /window\.confirm/);
});

test('the warden works per point and scans personal QR codes in a row', () => {
  assert.match(evacuation, /coro_evac_point:\$\{buildingId\}/);
  assert.match(evacuation, /evacuations\/\$\{evacuation\.id\}\/scan/);
  assert.match(evacuation, /assemblyPointId: myPoint \|\| undefined/);
  assert.match(evacuation, /byAssemblyPoint\?\.\[p\.id\]/);
  assert.match(scanner, /Date\.now\(\) - seen < 4000/);
  assert.match(scanner, /export function tokenFromQr/);
});

test('the evacuation report shows people per assembly point', () => {
  assert.match(report, /Par point de rassemblement · By assembly point/);
  assert.match(report, /esc\(p\.name\)/);
});
