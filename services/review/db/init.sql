CREATE TABLE IF NOT EXISTS ratings (
  id CHAR(36) PRIMARY KEY,
  reservationId CHAR(36) NOT NULL,
  rating TINYINT UNSIGNED NOT NULL,
  comment VARCHAR(1000) NULL,
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE KEY uq_ratings_reservation (reservationId),
  CONSTRAINT fk_ratings_reservation FOREIGN KEY (reservationId) REFERENCES reservations (id),
  CONSTRAINT chk_ratings_rating CHECK (rating BETWEEN 1 AND 5)
);
