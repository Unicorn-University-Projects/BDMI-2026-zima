-- Přidá cancelledBy k rezervacím (rozlišení zamítnutí vs. zrušení, bug #41).
--
-- Run (example):
--   mysql -h HOST -P 3306 -u USER -p rezervace_sportovist < db/migrations/003_reservations_cancelled_by.sql
-- Idempotent: safe to re-run; existing column is skipped.
--
-- Sdílená DB: účet aplikace obvykle nemá ALTER TABLE – migraci spusťte jako správce.

SET @db := DATABASE();

SET @exists := (
  SELECT COUNT(*) FROM information_schema.COLUMNS
  WHERE TABLE_SCHEMA = @db AND TABLE_NAME = 'reservations' AND COLUMN_NAME = 'cancelledBy'
);
SET @sql := IF(
  @exists = 0,
  'ALTER TABLE reservations ADD COLUMN cancelledBy VARCHAR(24) NULL COMMENT ''athlete | operator_reject | operator_cancel'' AFTER rejectionReason',
  'SELECT 1'
);
PREPARE stmt FROM @sql; EXECUTE stmt; DEALLOCATE PREPARE stmt;
