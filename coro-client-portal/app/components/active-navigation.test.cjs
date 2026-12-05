require("../../design-system/test-loader.cjs");
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { resolveActivePortalNavigationPath } = require("./active-navigation.ts");

const { buildPortalNavigation, isManagementOnlyPath } = require("./portal-navigation.ts");
const layout = fs.readFileSync(
  path.join(__dirname, "PortalLayout.tsx"),
  "utf8",
);
const destinations = buildPortalNavigation({
  operationsEnabled: true,
  networkEnabled: true,
  displayAvailable: true,
}).map(({ path: destination }) => ({ path: destination }));

test("un compte sécurité ne voit que les opérations et l’aide", () => {
  const items = buildPortalNavigation({ securityRole: "SECURITY_AGENT", operationsEnabled: true });
  assert.ok(items.every((item) => item.group !== "management"));
  assert.ok(items.some((item) => item.path === "/console"));
  assert.ok(items.some((item) => item.path === "/sentinelle"));
  assert.ok(!items.some((item) => item.path === "/partner-mandates"));
});

test("un compte sécurité est ramené à la console hors des pages de gestion", () => {
  assert.equal(isManagementOnlyPath("/dashboard"), true);
  assert.equal(isManagementOnlyPath("/buildings/b1?x=1"), true);
  assert.equal(isManagementOnlyPath("/sentinelle/b1"), false);
  assert.equal(isManagementOnlyPath("/console"), false);
  assert.equal(isManagementOnlyPath("/documentsX"), false);
});

test("le registre d’occupation a sa propre entrée de menu", () => {
  const items = buildPortalNavigation({});
  assert.ok(items.some((item) => item.path === "/sentinelle" && item.group === "operations"));
});

test("le registre du portail ne contient aucune destination dupliquée", () => {
  assert.equal(
    new Set(destinations.map(({ path: destination }) => destination)).size,
    destinations.length,
  );
});

for (const [pathname, expected] of [
  ["/dashboard", "/dashboard"],
  ["/manual#knowledge", "/manual"],
  ["/documents", "/documents"],
  ["/documents/document-1", "/documents"],
  ["/buildings/building-1", "/buildings"],
  ["/activities/activity-1", "/activities"],
  ["/profile/", "/profile"],
  ["/sentinelle/building-1", "/sentinelle"],
  ["/sentinelle/building-1/resilience", "/sentinelle"],
  ["/console", "/console"],
  ["/unknown", null],
]) {
  test(`une seule destination Portail active pour ${pathname}`, () => {
    const active = resolveActivePortalNavigationPath(pathname, destinations);
    assert.equal(active, expected);
    assert.ok(
      active === null ||
        destinations.filter(({ path: destination }) => destination === active)
          .length === 1,
    );
  });
}

test("les rendus du Portail (menu mobile, sections déroulantes) exposent aria-current uniquement sur la destination active", () => {
  const groups = fs.readFileSync(path.join(__dirname, "PortalGroupNavigation.tsx"), "utf8");
  const pattern = /aria-current=\{\s*active \? ["']page["'] : undefined\s*\}/g;
  assert.equal((layout.match(pattern) || []).length, 1);
  assert.equal((groups.match(pattern) || []).length, 2);
  assert.match(layout, /<PortalGroupNavigation/);
  assert.doesNotMatch(layout, /pathname\.startsWith/);
});

test("les pages d'incident d'un bâtiment surlignent Incidents, pas le Registre d'occupation", () => {
  for (const pathname of ["/sentinelle/b-1/incident", "/sentinelle/b-1/incidents", "/sentinelle/b-1/incidents/i-9"]) {
    assert.equal(resolveActivePortalNavigationPath(pathname, destinations), "/incidents");
  }
  assert.equal(resolveActivePortalNavigationPath("/sentinelle/b-1/employes", destinations), "/sentinelle");
});
