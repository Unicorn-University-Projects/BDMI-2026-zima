import pool, { useMemory } from "../db.js";
import memoryStore from "./memory-store.js";

// Tabulka audit_log ve sdílené DB; createdAt vyplní databáze (DEFAULT CURRENT_TIMESTAMP).
async function create(auditLog) {
  if (useMemory) {
    const stored = { ...structuredClone(auditLog), createdAt: new Date().toISOString() };
    memoryStore.state.auditLogs.push(stored);
    return structuredClone(stored);
  }

  await pool.execute(
    `INSERT INTO audit_log (id, userId, entityType, entityId, action, changes)
     VALUES (?, ?, ?, ?, ?, ?)`,
    [
      auditLog.id,
      auditLog.userId,
      auditLog.entityType,
      auditLog.entityId,
      auditLog.action,
      auditLog.changes === null ? null : JSON.stringify(auditLog.changes),
    ],
  );
  const [rows] = await pool.execute("SELECT createdAt FROM audit_log WHERE id = ?", [auditLog.id]);
  return { ...auditLog, createdAt: rows[0]?.createdAt ?? null };
}

export default { create };
