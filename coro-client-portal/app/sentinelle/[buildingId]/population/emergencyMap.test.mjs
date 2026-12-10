import assert from "node:assert/strict";
import test from "node:test";
import { bearingDeg, classifyPoint, conePolygon, coneHalfAngle, countByHalo, destination, distanceKm, downwind } from "./emergencyMap.mjs";

const site = { latitude: 45.5952, longitude: -73.4357 };
const halos = [
  { level: "AWARENESS", distanceKm: 9 },
  { level: "IMPACT", distanceKm: 4.85 },
  { level: "SEVERE", distanceKm: 1.2 },
];
const windFromWest = { wind: { calm: false, towardDeg: 90, speedMs: 5 } };

test("destination et distance cohérentes", () => {
  const [lat, lon] = destination(site.latitude, site.longitude, 90, 3);
  assert.ok(Math.abs(distanceKm(site.latitude, site.longitude, lat, lon) - 3) < 0.001);
  assert.ok(Math.abs(bearingDeg(site.latitude, site.longitude, lat, lon) - 90) < 0.1);
});

test("classe un point dans le halo le plus grave qui le contient", () => {
  const [lat, lon] = destination(site.latitude, site.longitude, 90, 1);
  assert.equal(classifyPoint({ latitude: lat, longitude: lon }, site, halos, null).halo.level, "SEVERE");
  const [lat2, lon2] = destination(site.latitude, site.longitude, 90, 3);
  assert.equal(classifyPoint({ latitude: lat2, longitude: lon2 }, site, halos, null).halo.level, "IMPACT");
  const [lat3, lon3] = destination(site.latitude, site.longitude, 90, 20);
  assert.equal(classifyPoint({ latitude: lat3, longitude: lon3 }, site, halos, null).halo, null);
});

test("sous le panache : seulement dans le cône sous le vent", () => {
  const [eLat, eLon] = destination(site.latitude, site.longitude, 95, 2);
  const [wLat, wLon] = destination(site.latitude, site.longitude, 270, 2);
  assert.equal(classifyPoint({ latitude: eLat, longitude: eLon }, site, halos, windFromWest).underPlume, true);
  assert.equal(classifyPoint({ latitude: wLat, longitude: wLon }, site, halos, windFromWest).underPlume, false);
  assert.equal(classifyPoint({ latitude: wLat, longitude: wLon }, site, halos, null).underPlume, null);
});

test("cône plus large par vent faible ; vent calme = cercles", () => {
  assert.equal(coneHalfAngle(1), 45);
  assert.equal(coneHalfAngle(6), 22.5);
  assert.equal(downwind({ wind: { calm: true, towardDeg: null } }), false);
  assert.equal(downwind(windFromWest), true);
  const cone = conePolygon(site, 90, 4.85, 30, 12);
  assert.equal(cone.length, 15);
  assert.deepEqual(cone[0], cone[cone.length - 1]);
});

test("décompte par halo pour la légende", () => {
  const [a1, b1] = destination(site.latitude, site.longitude, 90, 1);
  const [a2, b2] = destination(site.latitude, site.longitude, 270, 1.5);
  const counts = countByHalo(
    [
      { latitude: a1, longitude: b1 },
      { latitude: a2, longitude: b2 },
      { latitude: null, longitude: null },
    ],
    site,
    halos,
    windFromWest,
  );
  assert.deepEqual(counts, { SEVERE: 1, IMPACT: 1, AWARENESS: 0, OUTSIDE: 0, UNDER_PLUME: 1 });
});
