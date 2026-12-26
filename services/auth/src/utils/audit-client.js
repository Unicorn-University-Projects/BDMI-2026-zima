const TIMEOUT_MS = 2000;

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

export default { record };
