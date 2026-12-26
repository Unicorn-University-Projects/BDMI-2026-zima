-- Auditní log (NP-04): kdo, co a kdy změnil. Definice odpovídá tabulce ve sdílené DB.
-- Spouští se po 1-auth.sql (cizí klíč userId → users).
CREATE TABLE IF NOT EXISTS audit_log (
  id CHAR(36) NOT NULL,
  userId CHAR(36) NULL COMMENT 'Kdo změnu provedl, NULL = systém (cron)',
  entityType ENUM('user', 'venue', 'sports_ground', 'price_list', 'opening_hours', 'reservation', 'rating') NOT NULL,
  entityId CHAR(36) NULL,
  action ENUM('create', 'update', 'delete', 'status_change', 'sign_in', 'sign_in_failed') NOT NULL,
  changes JSON NULL COMMENT 'Např. {"status":{"from":"created","to":"confirmed"}}',
  createdAt DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  KEY idx_audit_entity (entityType, entityId),
  KEY idx_audit_user (userId),
  KEY idx_audit_created (createdAt),
  CONSTRAINT fk_audit_user FOREIGN KEY (userId) REFERENCES users (id) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
