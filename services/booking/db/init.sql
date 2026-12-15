-- Rezervace (vlastník: booking service). Spouští se po auth a venue init.sql
-- (cizí klíče na users a sports_grounds), viz pořadí v docker-compose.yml.

CREATE TABLE IF NOT EXISTS reservations (
  id CHAR(36) PRIMARY KEY,
  sportsGroundId CHAR(36) NOT NULL,
  -- Stejná collation jako users.id (auth/db/init.sql), jinak cizí klíč nejde vytvořit.
  athleteId CHAR(36) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NOT NULL COMMENT 'Sportovec (users.role = athlete)',
  date DATE NOT NULL,
  startTime CHAR(5) NOT NULL COMMENT 'Začátek nejdřívějšího slotu',
  price DECIMAL(8, 2) NOT NULL COMMENT 'Součet cen slotů podle ceníku v okamžiku rezervace',
  state ENUM('created', 'confirmed', 'cancelled', 'completed') NOT NULL DEFAULT 'created',
  note VARCHAR(200) NULL,
  rejectionReason VARCHAR(200) NULL,
  cancelledBy VARCHAR(24) NULL COMMENT 'athlete | operator_reject | operator_cancel',
  cancelledAt DATETIME NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updatedAt DATETIME NULL DEFAULT NULL ON UPDATE CURRENT_TIMESTAMP,
  KEY idx_reservations_athlete_date (athleteId, date),
  KEY idx_reservations_date_state (date, state),
  KEY idx_reservations_sports_ground_date (sportsGroundId, date),
  CONSTRAINT fk_reservations_athlete FOREIGN KEY (athleteId) REFERENCES users (id),
  CONSTRAINT fk_reservations_sports_ground FOREIGN KEY (sportsGroundId) REFERENCES sports_grounds (id),
  CONSTRAINT chk_reservations_price CHECK (price > 0),
  CONSTRAINT chk_reservations_start_time CHECK (REGEXP_LIKE(startTime, '^([01][0-9]|2[0-3]):00$'))
);

-- Jednotlivé hodinové sloty rezervace. Unikátní aktivní obsazenost je tady
-- (ne na reservations), aby jedna rezervace mohla pokrýt více hodin.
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
