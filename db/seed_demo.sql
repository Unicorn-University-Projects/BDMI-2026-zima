-- Idempotentní demo data pro prezentaci PlaySpot (PBS S3W3 #103).
--
-- Oddělení od ostrých záznamů:
--   * e-maily končí na @demo.cz
--   * UUID začínají prefixem de1 / de2 / de3 / de4 / de5
--
-- Heslo všech demo účtů: Demo1234
-- Hash je bcryptjs, cost 10 — stejný algoritmus jako services/auth (register/signIn).
--
-- Spuštění (nespouštějte naslepo proti sdílené DB bez dohody týmu):
--   mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/seed_demo.sql
--
-- Před seedem musí existovat schéma včetně migrací 003 (cancelledBy)
-- a 004 (reservation_slots). Sporty bere z services/venue/db/init.sql.
--
-- Relativní data: výchozí „dnes“ je CURDATE() serveru.
-- Pražské datum spolehlivě nastaví db/seed_demo.mjs.
--
-- Opakované spuštění obnoví stavy demo rezervací a smaže jen recenze
-- navázané na demo rezervace (prefix de4), aby šlo demo zopakovat.

SET NAMES utf8mb4;
SET @demo_today := IFNULL(@demo_today, CURDATE());
SET @demo_password_hash := '$2b$10$5WKkFsYL4rZaHDmczczEC.bkd0m40eJepxoikAIfm90k.nc5ZyYc2';

-- Sporty (kdyby init ještě neproběhl)
INSERT INTO sports (id, code, name) VALUES
  ('b0000000-0000-4000-8000-000000000001', 'tennis', 'Tenis'),
  ('b0000000-0000-4000-8000-000000000002', 'badminton', 'Badminton'),
  ('b0000000-0000-4000-8000-000000000003', 'squash', 'Squash'),
  ('b0000000-0000-4000-8000-000000000004', 'volleyball', 'Volejbal'),
  ('b0000000-0000-4000-8000-000000000005', 'table_tennis', 'Stolní tenis')
ON DUPLICATE KEY UPDATE name = VALUES(name);

-- ---------------------------------------------------------------------------
-- Účty
-- ---------------------------------------------------------------------------
INSERT INTO users (
  id, email, firstName, surName, phoneNumber, role, termsAcceptedAt, passwordHash, passwordChangedAt
) VALUES
  ('de100000-0000-4000-8000-000000000001', 'jana.novakova@demo.cz', 'Jana', 'Nováková', '+420 777 100 001', 'athlete', NOW(), @demo_password_hash, NOW()),
  ('de100000-0000-4000-8000-000000000002', 'petr.svoboda@demo.cz', 'Petr', 'Svoboda', '+420 777 100 002', 'athlete', NOW(), @demo_password_hash, NOW()),
  ('de100000-0000-4000-8000-000000000003', 'martin.dvorak@demo.cz', 'Martin', 'Dvořák', '+420 777 100 003', 'operator', NOW(), @demo_password_hash, NOW()),
  ('de100000-0000-4000-8000-000000000004', 'eva.cerna@demo.cz', 'Eva', 'Černá', '+420 777 100 004', 'operator', NOW(), @demo_password_hash, NOW())
ON DUPLICATE KEY UPDATE
  email = VALUES(email),
  firstName = VALUES(firstName),
  surName = VALUES(surName),
  phoneNumber = VALUES(phoneNumber),
  role = VALUES(role),
  termsAcceptedAt = VALUES(termsAcceptedAt),
  passwordHash = VALUES(passwordHash),
  passwordChangedAt = VALUES(passwordChangedAt);

-- ---------------------------------------------------------------------------
-- Areály
-- ---------------------------------------------------------------------------
INSERT INTO venues (
  id, operatorId, name, street, streetNumber, city, noteForAthletes, email, phone
) VALUES
  (
    'de200000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000003',
    'TK Demo Stromovka',
    'Za Císařským mlýnem',
    '1063',
    'Praha',
    'Převlékarny jsou v hlavní budově vlevo od recepce. Rakety půjčujeme na místě.',
    'stromovka@demo.cz',
    '+420 222 100 001'
  ),
  (
    'de200000-0000-4000-8000-000000000002',
    'de100000-0000-4000-8000-000000000003',
    'Badminton Demo Holešovice',
    'Jankovcova',
    '53',
    'Praha',
    'Vstup přes recepci ve 2. patře. Sálovou obuv vyžadujeme.',
    'holesovice@demo.cz',
    '+420 222 100 002'
  ),
  (
    'de200000-0000-4000-8000-000000000003',
    'de100000-0000-4000-8000-000000000004',
    'Sportcentrum Demo Vinohrady',
    'Korunní',
    '98',
    'Praha',
    'Parkování v Korunní je omezené, doporučujeme MHD (zastávka Jiřího z Poděbrad).',
    'vinohrady@demo.cz',
    '+420 222 100 003'
  )
ON DUPLICATE KEY UPDATE
  operatorId = VALUES(operatorId),
  name = VALUES(name),
  street = VALUES(street),
  streetNumber = VALUES(streetNumber),
  city = VALUES(city),
  noteForAthletes = VALUES(noteForAthletes),
  email = VALUES(email),
  phone = VALUES(phone);

-- ---------------------------------------------------------------------------
-- Sportoviště (kurt 3 ve Stromovce je neaktivní — ve vyhledávání se neukáže)
-- ---------------------------------------------------------------------------
INSERT INTO sports_grounds (
  id, venueId, sportId, name, surface, coverType, status
) VALUES
  ('de300000-0000-4000-8000-000000000001', 'de200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Kurt 1 – antuka', 'Antuka', 'outdoor', 'active'),
  ('de300000-0000-4000-8000-000000000002', 'de200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Kurt 2 – umělá tráva', 'Umělá tráva', 'outdoor', 'active'),
  ('de300000-0000-4000-8000-000000000003', 'de200000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001', 'Kurt 3 – rekonstrukce', 'Antuka', 'outdoor', 'inactive'),
  ('de300000-0000-4000-8000-000000000004', 'de200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Hala A', 'Palubovka', 'indoor', 'active'),
  ('de300000-0000-4000-8000-000000000005', 'de200000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002', 'Hala B', 'Palubovka', 'indoor', 'active'),
  ('de300000-0000-4000-8000-000000000006', 'de200000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003', 'Squash 1', 'Palubovka', 'indoor', 'active'),
  ('de300000-0000-4000-8000-000000000007', 'de200000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000004', 'Volejbalová hala', 'Palubovka', 'indoor', 'active')
ON DUPLICATE KEY UPDATE
  venueId = VALUES(venueId),
  sportId = VALUES(sportId),
  name = VALUES(name),
  surface = VALUES(surface),
  coverType = VALUES(coverType),
  status = VALUES(status);

-- Otevírací doba 08:00–22:00 každý den, ať demo nezávisí na dni v týdnu.
INSERT INTO opening_hours (sportsGroundId, dayOfWeek, openFrom, openTo, isClosed)
SELECT g.id, d.dayOfWeek, '08:00', '22:00', FALSE
FROM sports_grounds g
JOIN (
  SELECT 1 AS dayOfWeek UNION ALL SELECT 2 UNION ALL SELECT 3 UNION ALL SELECT 4
  UNION ALL SELECT 5 UNION ALL SELECT 6 UNION ALL SELECT 7
) d
WHERE g.id LIKE 'de300000-%'
ON DUPLICATE KEY UPDATE
  openFrom = VALUES(openFrom),
  openTo = VALUES(openTo),
  isClosed = VALUES(isClosed);

-- Ceník: běžná cena vs. špička 17:00–21:00 každý den.
INSERT INTO price_lists (
  sportsGroundId, regularPrice, peakPrice, hasPeak, peakDays, peakFrom, peakTo
) VALUES
  ('de300000-0000-4000-8000-000000000001', 280.00, 380.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000002', 250.00, 350.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000003', 280.00, 380.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000004', 180.00, 240.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000005', 180.00, 240.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000006', 220.00, 300.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00'),
  ('de300000-0000-4000-8000-000000000007', 450.00, 590.00, TRUE, '[1,2,3,4,5,6,7]', '17:00', '21:00')
ON DUPLICATE KEY UPDATE
  regularPrice = VALUES(regularPrice),
  peakPrice = VALUES(peakPrice),
  hasPeak = VALUES(hasPeak),
  peakDays = VALUES(peakDays),
  peakFrom = VALUES(peakFrom),
  peakTo = VALUES(peakTo);

-- ---------------------------------------------------------------------------
-- Rezervace
-- Relativní data vůči @demo_today:
--   +2 d  created          ke schválení / zamítnutí
--   +3 d  confirmed        storno sportovcem (> 24 h)
--   +4 d  confirmed        víceslotová 18:00–20:00 (špička)
--   +5 d  cancelled        operator_reject
--   +6 d  cancelled        athlete
--   -7 d  completed        s hodnocením
--   -5 d  completed        bez hodnocení (během dema Ohodnotit)
--   +2 d  confirmed        Petr na Kurtu 2 (obsazenost v přehledu)
--
-- Minulé „potvrzené“ rezervace seed ukládá jako completed: hodnocení API
-- pustí jen stav completed. Booking job by confirmed po konci slotu stejně
-- převedl na completed.
-- ---------------------------------------------------------------------------

-- Recenze a sloty demo rezervací nejdřív sundat, ať jde seed pustit znovu
-- i po přesunu relativních dat a po hodnocení během předchozího dema.
DELETE FROM ratings WHERE reservationId LIKE 'de400000-%';
DELETE FROM reservation_slots WHERE reservationId LIKE 'de400000-%';

INSERT INTO reservations (
  id, sportsGroundId, athleteId, date, startTime, price, state, note, rejectionReason, cancelledBy, cancelledAt
) VALUES
  (
    'de400000-0000-4000-8000-000000000001',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_ADD(@demo_today, INTERVAL 2 DAY),
    '09:00', 280.00, 'created',
    'Prosím kurt blíž k šatnám, pokud to půjde.',
    NULL, NULL, NULL
  ),
  (
    'de400000-0000-4000-8000-000000000002',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_ADD(@demo_today, INTERVAL 4 DAY),
    '18:00', 760.00, 'confirmed',
    'Trénink ve dvou, dvě hodiny po sobě.',
    NULL, NULL, NULL
  ),
  (
    'de400000-0000-4000-8000-000000000003',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_ADD(@demo_today, INTERVAL 3 DAY),
    '11:00', 280.00, 'confirmed',
    NULL, NULL, NULL, NULL
  ),
  (
    'de400000-0000-4000-8000-000000000004',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_ADD(@demo_today, INTERVAL 5 DAY),
    '10:00', 280.00, 'cancelled',
    NULL,
    'Kurt je v tomto termínu vyhrazený pro klubový trénink.',
    'operator_reject',
    NOW()
  ),
  (
    'de400000-0000-4000-8000-000000000005',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_ADD(@demo_today, INTERVAL 6 DAY),
    '14:00', 280.00, 'cancelled',
    NULL, NULL, 'athlete', NOW()
  ),
  (
    'de400000-0000-4000-8000-000000000006',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_SUB(@demo_today, INTERVAL 7 DAY),
    '10:00', 280.00, 'completed',
    NULL, NULL, NULL, NULL
  ),
  (
    'de400000-0000-4000-8000-000000000007',
    'de300000-0000-4000-8000-000000000001',
    'de100000-0000-4000-8000-000000000001',
    DATE_SUB(@demo_today, INTERVAL 5 DAY),
    '16:00', 280.00, 'completed',
    NULL, NULL, NULL, NULL
  ),
  (
    'de400000-0000-4000-8000-000000000008',
    'de300000-0000-4000-8000-000000000002',
    'de100000-0000-4000-8000-000000000002',
    DATE_ADD(@demo_today, INTERVAL 2 DAY),
    '15:00', 250.00, 'confirmed',
    NULL, NULL, NULL, NULL
  )
ON DUPLICATE KEY UPDATE
  sportsGroundId = VALUES(sportsGroundId),
  athleteId = VALUES(athleteId),
  date = VALUES(date),
  startTime = VALUES(startTime),
  price = VALUES(price),
  state = VALUES(state),
  note = VALUES(note),
  rejectionReason = VALUES(rejectionReason),
  cancelledBy = VALUES(cancelledBy),
  cancelledAt = VALUES(cancelledAt);

INSERT INTO reservation_slots (reservationId, sportsGroundId, date, startTime, price, activeSlot) VALUES
  ('de400000-0000-4000-8000-000000000001', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 2 DAY), '09:00', 280.00, 1),
  ('de400000-0000-4000-8000-000000000002', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 4 DAY), '18:00', 380.00, 1),
  ('de400000-0000-4000-8000-000000000002', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 4 DAY), '19:00', 380.00, 1),
  ('de400000-0000-4000-8000-000000000003', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 3 DAY), '11:00', 280.00, 1),
  ('de400000-0000-4000-8000-000000000004', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 5 DAY), '10:00', 280.00, NULL),
  ('de400000-0000-4000-8000-000000000005', 'de300000-0000-4000-8000-000000000001', DATE_ADD(@demo_today, INTERVAL 6 DAY), '14:00', 280.00, NULL),
  ('de400000-0000-4000-8000-000000000006', 'de300000-0000-4000-8000-000000000001', DATE_SUB(@demo_today, INTERVAL 7 DAY), '10:00', 280.00, NULL),
  ('de400000-0000-4000-8000-000000000007', 'de300000-0000-4000-8000-000000000001', DATE_SUB(@demo_today, INTERVAL 5 DAY), '16:00', 280.00, NULL),
  ('de400000-0000-4000-8000-000000000008', 'de300000-0000-4000-8000-000000000002', DATE_ADD(@demo_today, INTERVAL 2 DAY), '15:00', 250.00, 1);

INSERT INTO ratings (id, reservationId, rating, comment, createdAt) VALUES
  (
    'de500000-0000-4000-8000-000000000001',
    'de400000-0000-4000-8000-000000000006',
    5,
    'Antuka byla po dešti v dobrém stavu, recepce půjčila rakety bez čekání.',
    NOW()
  );

-- Kontrola po nahrání (očekávané počty: 4 účty, 3 areály, 7 sportovišť, 8 rezervací, 9 slotů, 1 hodnocení)
SELECT 'demo_users' AS kontrola, COUNT(*) AS pocet FROM users WHERE email LIKE '%@demo.cz'
UNION ALL
SELECT 'demo_venues', COUNT(*) FROM venues WHERE id LIKE 'de200000-%'
UNION ALL
SELECT 'demo_grounds', COUNT(*) FROM sports_grounds WHERE id LIKE 'de300000-%'
UNION ALL
SELECT 'demo_inactive_grounds', COUNT(*) FROM sports_grounds WHERE id LIKE 'de300000-%' AND status = 'inactive'
UNION ALL
SELECT 'demo_reservations', COUNT(*) FROM reservations WHERE id LIKE 'de400000-%'
UNION ALL
SELECT 'demo_slots', COUNT(*) FROM reservation_slots WHERE reservationId LIKE 'de400000-%'
UNION ALL
SELECT 'demo_ratings', COUNT(*) FROM ratings WHERE reservationId LIKE 'de400000-%';
