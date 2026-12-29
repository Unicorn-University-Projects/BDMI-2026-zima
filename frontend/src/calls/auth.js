import { apiFetch } from './api';

// ==========================================
// PŘIHLÁŠENÝ UŽIVATEL
// ==========================================

// Backend vrací uživatele naplocho v dtoOut. Obal user je tu jen pro
// jistotu, stejně jako v CurrentUserProvideru a v Layoutu.
export async function getMe() {
  const data = await apiFetch('/auth/user/getMe');
  return data.user ?? data;
}

export async function updateMe({ firstName, surName, phoneNumber }) {
  const data = await apiFetch('/auth/user/update', {
    method: 'PUT',
    body: JSON.stringify({ firstName, surName, phoneNumber })
  });
  return data.user;
}

// ==========================================
// PŘIHLÁŠENÍ PŘES GOOGLE / MICROSOFT
// ==========================================

// Vrací { token, user }. Nový uživatel má role = null a musí ji doplnit přes setRole.
export function signInWithProvider({ provider, code, codeVerifier, nonce }) {
  return apiFetch('/auth/user/signInWithProvider', {
    method: 'POST',
    body: JSON.stringify({ provider, code, codeVerifier, nonce })
  });
}

// Vrací NOVÝ token (starý roli neobsahuje) a uživatele.
export function setRole(role) {
  return apiFetch('/auth/user/setRole', {
    method: 'POST',
    body: JSON.stringify({ role, termsAccepted: true })
  });
}
