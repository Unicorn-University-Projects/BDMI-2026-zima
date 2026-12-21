-- Úklid POUZE demo dat (e-maily @demo.cz a UUID s prefixem de1–de5).
-- Nesahejte na ostatní záznamy. Před spuštěním na sdílené DB se domluvte s týmem.
--
--   mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/seed_demo_cleanup.sql
--
-- Pořadí kvůli cizím klíčům: hodnocení → sloty → rezervace → ceník/doba → sportoviště → areály → uživatelé.
-- Smaže i rezervace, které demo účty vytvořily během prezentace (athleteId / sportsGroundId).

DELETE FROM ratings
WHERE reservationId LIKE 'de400000-%'
   OR reservationId IN (
     SELECT id FROM reservations
     WHERE athleteId LIKE 'de100000-%' OR sportsGroundId LIKE 'de300000-%'
   );

DELETE FROM reservation_slots
WHERE reservationId LIKE 'de400000-%'
   OR sportsGroundId LIKE 'de300000-%'
   OR reservationId IN (
     SELECT id FROM reservations
     WHERE athleteId LIKE 'de100000-%' OR sportsGroundId LIKE 'de300000-%'
   );

DELETE FROM reservations
WHERE id LIKE 'de400000-%'
   OR athleteId LIKE 'de100000-%'
   OR sportsGroundId LIKE 'de300000-%';

DELETE FROM opening_hours WHERE sportsGroundId LIKE 'de300000-%';
DELETE FROM price_lists WHERE sportsGroundId LIKE 'de300000-%';
DELETE FROM sports_grounds WHERE id LIKE 'de300000-%';
DELETE FROM venues WHERE id LIKE 'de200000-%';
DELETE FROM user_auth_providers WHERE userId LIKE 'de100000-%';
DELETE FROM users WHERE id LIKE 'de100000-%' OR email LIKE '%@demo.cz';
