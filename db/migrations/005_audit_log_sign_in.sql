ALTER TABLE audit_log
  MODIFY entityId CHAR(36) NULL,
  MODIFY action ENUM('create', 'update', 'delete', 'status_change', 'sign_in', 'sign_in_failed') NOT NULL;
