import assert from "node:assert/strict";
import { test } from "node:test";
import { build } from "esbuild";
import { fileURLToPath } from "node:url";

async function loadUtility(path) {
  const entryPoint = fileURLToPath(new URL(path, import.meta.url));
  const result = await build({
    entryPoints: [entryPoint],
    bundle: true,
    format: "esm",
    platform: "browser",
    write: false,
  });
  const code = Buffer.from(result.outputFiles[0].contents).toString("base64");
  return import(`data:text/javascript;base64,${code}`);
}

test("souhrn rezervace spojí souvislé sloty a oddělí nesouvislé rozsahy", async () => {
  const { formatTimeRanges } = await loadUtility("../src/utils/reservation.js");

  assert.equal(
    formatTimeRanges(["14:00", "12:00"], "12:00"),
    "12:00–13:00, 14:00–15:00",
  );
  assert.equal(
    formatTimeRanges(["14:00", "13:00", "12:00"], "12:00"),
    "12:00–15:00",
  );
  assert.equal(formatTimeRanges([], "12:00"), "12:00–13:00");
});

test("kritéria hledání se zachovají v URL včetně diakritiky a řazení", async () => {
  const { buildSearchUrl, parseSearchParams, DEFAULT_SORT } = await loadUtility(
    "../src/utils/searchParams.js",
  );
  const url = buildSearchUrl({
    sport: "tennis",
    lokalita: "České Budějovice",
    datum: "2026-12-31",
    sort: "rating",
  });
  const parsed = parseSearchParams(new URL(url, "http://localhost").searchParams);

  assert.equal(parsed.sport, "tennis");
  assert.equal(parsed.lokalita, "České Budějovice");
  assert.equal(parsed.datum, "2026-12-31");
  assert.equal(parsed.sort, "rating");

  const defaultUrl = buildSearchUrl({ sport: "tennis" });
  const defaultParams = parseSearchParams(new URL(defaultUrl, "http://localhost").searchParams);
  assert.equal(defaultParams.sort, DEFAULT_SORT);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(defaultParams.datum));
});

test("datum rezervace správně přechází přes konec měsíce a roku", async () => {
  const { addDays, longDateLabel, shortDayName } = await loadUtility("../src/utils/slotDates.js");

  assert.equal(addDays("2026-12-31", 1), "2027-01-01");
  assert.equal(addDays("2027-01-01", -1), "2026-12-31");
  assert.equal(longDateLabel("2026-11-24"), "Úterý 24. 11. 2026");
  assert.equal(shortDayName("2026-11-29"), "Ne");
});

test("uživatelské hodnocení používá české popisky a bezpečný náhradní název", async () => {
  const { shortAthleteName, ratingCountLabel } = await loadUtility("../src/utils/rating.js");

  assert.equal(shortAthleteName({ firstName: "Petra", surName: "Nováková" }), "Petra N.");
  assert.equal(shortAthleteName({ firstName: "Petra" }), "Petra");
  assert.equal(shortAthleteName(null), "Sportovec");
  assert.equal(ratingCountLabel(1), "1 hodnocení");
  assert.equal(ratingCountLabel(3), "3 hodnocení");
});
