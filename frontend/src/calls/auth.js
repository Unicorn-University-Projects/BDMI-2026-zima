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
