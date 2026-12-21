#!/usr/bin/env node
// Nahraje db/seed_demo.sql. Heslo hashuje stejně jako Auth (bcryptjs, cost 10)
// a „dnes“ bere z Europe/Prague, ne z CURDATE() MySQL serveru.
//
//   node db/seed_demo.mjs
//
// Připojení: DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME
// (výchozí hodnoty z services/auth/.env, pokud soubor existuje).
// Vzdálený host vyžaduje SEED_DEMO_ALLOW_REMOTE=1.

import { readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(join(root, "services/auth/package.json"));
const mysql = require("mysql2/promise");
const bcrypt = require("bcryptjs");

const DEMO_PASSWORD = "Demo1234";

function loadEnvFile(path) {
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    const value = trimmed.slice(eq + 1).trim();
    if (process.env[key] == null) process.env[key] = value;
  }
}

function pragueToday() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date());
}

loadEnvFile(join(root, "services/auth/.env"));

const config = {
  host: process.env.DB_HOST ?? "127.0.0.1",
  port: Number(process.env.DB_PORT ?? 3306),
  user: process.env.DB_USER ?? "rezervace_app",
  password: process.env.DB_PASSWORD ?? "app_local",
  database: process.env.DB_NAME ?? "rezervace_sportovist",
  multipleStatements: true,
};

const localHosts = new Set(["127.0.0.1", "localhost", "mysql"]);
if (!localHosts.has(config.host) && process.env.SEED_DEMO_ALLOW_REMOTE !== "1") {
  console.error(
    `Odmítám zápis na ${config.host}. Seed na vzdálenou/sdílenou DB spusť jen s SEED_DEMO_ALLOW_REMOTE=1.`,
  );
  process.exit(1);
}

const today = pragueToday();
const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 10);
const sql = readFileSync(join(root, "db/seed_demo.sql"), "utf8")
  .replace(
    "SET @demo_today := IFNULL(@demo_today, CURDATE());",
    `SET @demo_today := '${today}';`,
  )
  .replace(
    /SET @demo_password_hash := '[^']+';/,
    `SET @demo_password_hash := '${passwordHash}';`,
  );

console.log(`Seed demo dat → ${config.user}@${config.host}:${config.port}/${config.database}`);
console.log(`Pražské datum: ${today}, heslo účtů: ${DEMO_PASSWORD}`);

const connection = await mysql.createConnection(config);
try {
  const [results] = await connection.query(sql);
  const last = Array.isArray(results) ? results[results.length - 1] : results;
  if (Array.isArray(last)) console.table(last);
  console.log("Hotovo.");
} finally {
  await connection.end();
}
