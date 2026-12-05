// Dokumentace API (Swagger): je dostupná bez přihlášení a src/openapi.yaml
// odpovídá permissions.js i příkazům, které služby opravdu mají.
import { describe, test, after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { startGateway } from "./helpers.js";

const gw = await startGateway();
after(() => gw.close());
const { default: permissions } = await import("../src/permissions.js");

// ponytail: spec čteme regexem místo YAML parseru – stačí, dokud cesty a x-profiles
// zůstanou ve tvaru "  /sluzba/entita/prikaz:" a "x-profiles: [A, B]".
const spec = readFileSync(new URL("../src/openapi.yaml", import.meta.url), "utf8");
const specProfiles = {};
let currentPath = null;
for (const line of spec.split(/\r?\n/)) {
  const path = line.match(/^ {2}\/([\w/]+):$/);
  if (path) currentPath = path[1];
  const profiles = line.match(/^\s+x-profiles: \[(.*)\]$/);
  if (profiles && currentPath) specProfiles[currentPath] = profiles[1].split(",").map((p) => p.trim());
}

// Příkazy, které služby opravdu implementují: app.use("/entita", controller) + router.METHOD("/prikaz").
function implementedCommands() {
  const servicesDir = new URL("../../services/", import.meta.url);
  const commands = [];
  for (const service of readdirSync(servicesDir)) {
    const appFile = new URL(`${service}/src/app.js`, servicesDir);
    if (!existsSync(appFile)) continue;
    const appSource = readFileSync(appFile, "utf8");
    const imports = Object.fromEntries(
      [...appSource.matchAll(/import (\w+) from "\.\/(controllers\/[\w-]+\.js)"/g)].map((m) => [m[1], m[2]]),
    );
    for (const [, entity, controller] of appSource.matchAll(/app\.use\("\/(\w+)", (\w+)\)/g)) {
      if (!imports[controller]) continue;
      const source = readFileSync(new URL(`${service}/src/${imports[controller]}`, servicesDir), "utf8");
      for (const [, command] of source.matchAll(/router\.\w+\("\/(\w+)"/g)) {
        commands.push(`${service}/${entity}/${command}`);
      }
    }
  }
  return [...new Set(commands)];
}

describe("Swagger UI", () => {
  test("stránka je dostupná bez tokenu", async () => {
    const res = await fetch(`${gw.url}/swagger/`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /swagger-ui/);
  });

  test("openapi.yaml je dostupný bez tokenu", async () => {
    const res = await fetch(`${gw.url}/swagger/openapi.yaml`);
    assert.equal(res.status, 200);
    assert.match(await res.text(), /^openapi: 3\.1\.0/);
  });
});

describe("Spec odpovídá kódu", () => {
  test("každý příkaz ve specu má x-profiles shodné s permissions.js", () => {
    assert.ok(Object.keys(specProfiles).length > 0, "ve specu nejsou žádné cesty");
    for (const [command, profiles] of Object.entries(specProfiles)) {
      assert.deepEqual(profiles, permissions.getProfiles(command), command);
    }
  });

  test("každý implementovaný příkaz služeb je ve specu", () => {
    const missing = implementedCommands().filter((command) => !specProfiles[command]);
    assert.deepEqual(missing, [], "doplňte do gateway/src/openapi.yaml");
  });
});
