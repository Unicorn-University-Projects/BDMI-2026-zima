-- Přidá cancelledAt k rezervacím (US-05 / BUC-05).
--
-- Run (example):
--   mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/migrations/002_reservations_cancelled_at.sql
-- Idempotent: safe to re-run; existing column is skipped.
--
-- Sdílená DB: účet aplikace obvykle nemá ALTER TABLE – migraci spusťte jako správce.
-- Booking service při startu sloupec zkontroluje a bez něj běží dál (cancelledAt jen v odpovědi).

SET @db := DATABASE();

SET @exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'cancelledAt'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE reservations ADD COLUMN cancelledAt DATETIME NULL',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
