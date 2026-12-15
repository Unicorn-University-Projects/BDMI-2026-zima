-- Více časových slotů v jedné rezervaci (bug #51 / US-03).
-- Přesune unikátní aktivní obsazenost z reservations na reservation_slots.
--
-- Run (example):
--   mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/migrations/004_reservation_slots.sql
-- Idempotent: safe to re-run; existing objects are skipped.
--
-- Sdílená DB: účet aplikace obvykle nemá ALTER TABLE – migraci spusťte jako správce.

SET @db := DATABASE();

CREATE TABLE IF NOT EXISTS reservation_slots (
  reservationId CHAR(36) NOT NULL,
  sportsGroundId CHAR(36) NOT NULL,
  date DATE NOT NULL,
  startTime CHAR(5) NOT NULL,
  price DECIMAL(8, 2) NOT NULL COMMENT 'Cena tohoto slotu podle ceníku v okamžiku rezervace',
  activeSlot TINYINT NULL COMMENT '1 = rezervace created/confirmed, jinak NULL',
  PRIMARY KEY (reservationId, startTime),
  UNIQUE KEY uq_reservation_slots_active (sportsGroundId, date, startTime, activeSlot),
  KEY idx_reservation_slots_ground_date (sportsGroundId, date),
  CONSTRAINT fk_reservation_slots_reservation FOREIGN KEY (reservationId) REFERENCES reservations (id) ON DELETE CASCADE,
  CONSTRAINT chk_reservation_slots_price CHECK (price > 0),
  CONSTRAINT chk_reservation_slots_start_time CHECK (REGEXP_LIKE(startTime, '^([01][0-9]|2[0-3]):00$'))
);

-- Existující jednohodinové rezervace → sloty (jen pokud ještě chybí).
INSERT INTO reservation_slots (reservationId, sportsGroundId, date, startTime, price, activeSlot)
SELECT r.id, r.sportsGroundId, r.date, r.startTime, r.price,
       IF(r.state IN ('created', 'confirmed'), 1, NULL)
FROM reservations r
WHERE NOT EXISTS (
  SELECT 1 FROM reservation_slots s WHERE s.reservationId = r.id AND s.startTime = r.startTime
);

-- Odstraní starý unikátní index aktivního slotu na reservations (pokud existuje).
SET @exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'uq_reservations_active_slot'
);
SET @sql := IF(
  @exists > 0,
  'ALTER TABLE reservations DROP INDEX uq_reservations_active_slot',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

-- Odstraní generovaný sloupec activeSlot na reservations (pokud existuje).
SET @exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'activeSlot'
);
SET @sql := IF(
  @exists > 0,
  'ALTER TABLE reservations DROP COLUMN activeSlot',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;

SET @exists := (
  SELECT COUNT(*) FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'reservations' AND INDEX_NAME = 'idx_reservations_sports_ground_date'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE reservations ADD KEY idx_reservations_sports_ground_date (sportsGroundId, date)',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
