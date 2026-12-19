import permissions from "./permissions.js";

const CACHE_MS = 10 * 1000;
const TIMEOUT_MS = 3000;
const MAX_CACHE_SIZE = 1000;
const cache = new Map();

function pruneCache(now) {
  if (cache.size < MAX_CACHE_SIZE) return;
  for (const [userId, entry] of cache) {
    if (entry.expiresAt <= now) cache.delete(userId);
  }
  if (cache.size >= MAX_CACHE_SIZE) cache.clear();
}

async function loadAccount(userId) {
  const response = await fetch(new URL("/user/getMe", permissions.services.auth), {
    headers: { "X-User-Id": userId },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (response.status === 404) return { exists: false, passwordChangedAt: null };
  if (!response.ok) throw new Error(`auth user/getMe failed (${response.status})`);
  const { passwordChangedAt } = await response.json();
  const changedAt = passwordChangedAt ? Date.parse(passwordChangedAt) : NaN;
  return { exists: true, passwordChangedAt: Number.isNaN(changedAt) ? null : changedAt };
}

async function getAccount(userId) {
  const now = Date.now();
  const cached = cache.get(userId);
  if (cached && cached.expiresAt > now) return cached.account;

  const account = await loadAccount(userId);
  pruneCache(now);
  cache.set(userId, { account, expiresAt: now + CACHE_MS });
  return account;
}

export default { getAccount };
