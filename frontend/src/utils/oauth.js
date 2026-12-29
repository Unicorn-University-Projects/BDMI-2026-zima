// Přihlášení přes Google a Microsoft (OpenID Connect, authorization code + PKCE).
// Frontend uživatele přesměruje k poskytovateli, ten ho vrátí na /prihlaseni/<provider>
// s kódem a backend (signInWithProvider) kód vymění za náš token.

export const PROVIDERS = {
  google: {
    name: 'Google',
    authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
  },
  microsoft: {
    name: 'Microsoft',
    authorizeUrl: 'https://login.microsoftonline.com/common/oauth2/v2.0/authorize',
  },
};

// Klíč v sessionStorage: hodnoty musí přežít přesměrování k poskytovateli a zpět
export const PENDING_KEY = 'playspot-oauth';

function base64url(bytes) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// 32 náhodných bajtů dá 43 znaků, což je minimální délka codeVerifier podle RFC 7636
export function randomString(byteLength = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function codeChallenge(codeVerifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(codeVerifier));
  return base64url(new Uint8Array(digest));
}

export function redirectUri(origin, provider) {
  return `${origin}/prihlaseni/${provider}`;
}

// Připraví adresu poskytovatele a hodnoty, které je potřeba si do návratu uložit
export async function prepareProviderSignIn(provider, clientId, origin) {
  const pending = {
    provider,
    state: randomString(),
    nonce: randomString(),
    codeVerifier: randomString(),
  };
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(origin, provider),
    response_type: 'code',
    scope: 'openid email profile',
    state: pending.state,
    nonce: pending.nonce,
    code_challenge: await codeChallenge(pending.codeVerifier),
    code_challenge_method: 'S256',
    // Uživatel si vždy vybere účet, jinak by „Použít jiný účet“ vrátilo ten samý
    prompt: 'select_account',
  });
  return { url: `${PROVIDERS[provider].authorizeUrl}?${params}`, pending };
}

// Zkontroluje návrat od poskytovatele. Vrací { code, codeVerifier, nonce } nebo { error }.
export function parseProviderCallback(provider, search, pending) {
  const params = new URLSearchParams(search);
  const name = PROVIDERS[provider]?.name ?? provider;

  if (params.get('error') === 'access_denied') {
    return { error: `Přihlášení přes ${name} bylo zrušeno.` };
  }
  const code = params.get('code');
  // state chrání před podvrženým návratem (CSRF): musí sedět s hodnotou z odeslání
  if (!code || !pending || pending.provider !== provider || pending.state !== params.get('state')) {
    return { error: `Přihlášení přes ${name} se nezdařilo. Zkus to znovu.` };
  }
  return { code, codeVerifier: pending.codeVerifier, nonce: pending.nonce };
}

// Chyba z signInWithProvider nebo setRole převedená na hlášku pro uživatele
export function providerErrorMessage(err) {
  if (err.code === 'user/signInWithProvider/emailAlreadyRegistered') {
    return 'Účet s tímto e-mailem už existuje. Přihlas se e-mailem a heslem.';
  }
  if (err.status) return err.message;
  return 'Nelze se spojit se serverem.';
}
