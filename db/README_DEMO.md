# Demo data PlaySpot

Ukázková data pro prezentaci. Ostrých záznamů se seed nedotýká: demo účty mají e-mail `@demo.cz`, ostatní entity mají UUID s prefixem `de1`–`de5`.

Heslo všech demo účtů: **`Demo1234`**

Auth ověřuje heslo přes `bcryptjs.compare` proti `users.passwordHash` (cost 10, stejně jako registrace).

## Předpoklady

1. Běží MySQL se schématem z `services/*/db/init.sql`.
2. Na starší DB jsou spuštěné migrace `db/migrations/001`–`004` (zejména `cancelledBy` a `reservation_slots`).
3. V `services/auth` je nainstalované `npm install` (kvůli Node seedu).

Seed **nespouštějte** proti sdílené týmové DB, dokud to není domluvené. Tento úkol soubory jen připravil, do databáze nic nezapisoval.

## Nahrání

Doporučené (pražské datum + čerstvý bcrypt hash):

```bash
node db/seed_demo.mjs
```

Skript čte `DB_*` z prostředí, jinak z `services/auth/.env`. Pro lokální Docker výchozí hodnoty sedí na `127.0.0.1` / `rezervace_app` / `app_local`. Zápis na jiný host než localhost skript odmítne, dokud nenastavíte `SEED_DEMO_ALLOW_REMOTE=1`.

Čisté SQL (hash je v souboru, „dnes“ = `CURDATE()` serveru):

```bash
mysql -h 127.0.0.1 -P 3306 -u rezervace_app -p rezervace_sportovist < db/seed_demo.sql
```

Docker Compose:

```bash
docker compose exec -T mysql mysql -urezervace_app -papp_local rezervace_sportovist < db/seed_demo.sql
```

Na konci seed vypíše kontrolní počty: 4 účty, 3 areály, 7 sportovišť (1 neaktivní), 8 rezervací, 9 slotů, 1 hodnocení.

Opakované spuštění je bezpečné: demo řádky se přepíšou (`ON DUPLICATE KEY UPDATE`). Recenze a sloty demo rezervací se před zápisem smažou jen u prefixu `de400000-%`, aby šlo demo zopakovat.

## Co seed založí

| Role | E-mail | Účel |
|---|---|---|
| Sportovec | `jana.novakova@demo.cz` | hlavní tok dema |
| Sportovec | `petr.svoboda@demo.cz` | druhý sportovec, obsazenost Kurtu 2 |
| Provozovatel | `martin.dvorak@demo.cz` | Stromovka + Holešovice |
| Provozovatel | `eva.cerna@demo.cz` | Vinohrady |

Areály v Praze: TK Demo Stromovka, Badminton Demo Holešovice, Sportcentrum Demo Vinohrady. Ve Stromovce je **Kurt 3 – rekonstrukce** ve stavu `inactive` — provozovatel ho vidí, vyhledávání sportovce ne.

Rezervace Jany pokrývají stavy `created`, `confirmed`, víceslotovou rezervaci, `cancelled` + `operator_reject`, `cancelled` + `athlete` a dvě minulé `completed` (jedna s recenzí, jedna bez). Minulé rezervace jsou rovnou `completed`, protože hodnocení jde poslat jen k proběhlé rezervaci.

Živou víceslotovou rezervaci během dema zakládejte na **Kurtu 2**, termín zítra nebo pozítří, sloty **17:00** a **18:00** (špička). Seed tyhle sloty neobsazuje.

## Úklid po prezentaci

Jen pokud demo data nemají v DB zůstat:

```bash
mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/seed_demo_cleanup.sql
```

Smaže demo účty, jejich areály, sportoviště, rezervace (včetně těch vzniklých během dema) a navázaná hodnocení. Ostatní řádky nechá být.

Když stačí demo zopakovat, úklid není potřeba — znovu spusťte seed.
