// Zápis do auditního logu (NP-04). Služba volá audit napřímo se systémovým klíčem.
// Selhání auditu akci nezastaví: chyba se jen zapíše do logu služby.
// Bez AUDIT_URL se audit přeskočí (lokální vývoj a testy bez služby audit).
const TIMEOUT_MS = 2000;

// Tvar záznamu odpovídá tabulce audit_log: entityType, entityId, action
// (create | update | delete | status_change), userId a changes.
async function record({ entityType, entityId, action, userId = null, changes = null }) {
  const auditUrl = process.env.AUDIT_URL;
  if (!auditUrl) return;

  try {
    const response = await fetch(new URL("/audit/create", auditUrl), {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-System-Key": process.env.SYSTEM_KEY ?? "",
      },
      body: JSON.stringify({ entityType, entityId, action, userId, changes }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) {
      console.error(`Audit ${entityType}/${action} ${entityId} se nezapsal (HTTP ${response.status}).`);
    }
  } catch (error) {
    console.error(`Audit ${entityType}/${action} ${entityId} se nezapsal:`, error.message);
  }
}

// Pro úpravu: jen pole, která se změnila, s hodnotou před a po.
function changedFields(before, after, fields) {
  const changes = {};
  for (const field of fields) {
    const from = before?.[field] ?? null;
    const to = after?.[field] ?? null;
    if (from !== to) changes[field] = { from, to };
  }
  return changes;
}

export default { record, changedFields };
