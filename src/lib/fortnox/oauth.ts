import 'server-only';

import {NextResponse} from 'next/server';
import {callbackPath, callbackUrl, FortnoxError, privateHeaders, settingsPath} from './server';

export const oauthCookie = 'fortnox_oauth';
export const oauthCookieOptions = {httpOnly: true, secure: true, sameSite: 'lax' as const, path: callbackPath, maxAge: 600};

export function settingsRedirect(result: string, clear = false) {
  const url = new URL(settingsPath, callbackUrl());
  url.searchParams.set('fortnox', result);
  url.hash = 'fortnox';
  const response = NextResponse.redirect(url, {status: 303, headers: privateHeaders});
  if (clear) response.cookies.set(oauthCookie, '', {...oauthCookieOptions, maxAge: 0});
  return response;
}
export function oauthResult(error: unknown) {
  return error instanceof FortnoxError ? error.code : 'storage';
}
