export function oauthRejection(error: string | null, description: string | null) {
  const detail = description ?? '';
  if (/redirect.?uri|redirect url|callback url/i.test(detail) || error === 'redirect_uri_mismatch') return 'oauth_redirect';
  if (/scope|api permission/i.test(detail) || error === 'invalid_scope') {
    if (/licen[cs]e/i.test(detail)) return 'oauth_license';
    return 'oauth_scope';
  }
  if (/licen[cs]e|purchasable/i.test(detail)) return 'oauth_license';
  if (/system administrator|systemadministratör/i.test(detail)) return 'oauth_admin';
  if (/pkce|code.challenge/i.test(detail)) return 'oauth_pkce';
  if (error === 'invalid_client' || error === 'unauthorized_client') return 'oauth_client';
  if (error === 'access_denied') return 'cancelled';
  return 'oauth_authorization';
}
