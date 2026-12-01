import {createHash, randomBytes} from 'node:crypto';
import {NextResponse} from 'next/server';
import {callbackUrl, credentials, owner, privateHeaders, scopes} from '@/lib/fortnox/server';
import {oauthCookie, oauthCookieOptions, oauthResult, settingsRedirect} from '@/lib/fortnox/oauth';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  if (request.headers.get('sec-fetch-site') === 'cross-site') return settingsRedirect('session');
  const member = await owner();
  if (!member) return settingsRedirect('session');
  try {
    const client = await credentials(member);
    if (!client) return settingsRedirect('credentials');
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const url = new URL('https://apps.fortnox.se/oauth-v1/auth');
    url.search = new URLSearchParams({
      client_id: client.clientId, redirect_uri: callbackUrl(), scope: scopes, state, access_type: 'offline',
      response_type: 'code', code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    }).toString();
    const response = NextResponse.redirect(url, {status: 303, headers: privateHeaders});
    response.cookies.set(oauthCookie, Buffer.from(JSON.stringify({
      state, verifier, user: member.userId, tenant: member.tenant_id, version: client.version,
    })).toString('base64url'), oauthCookieOptions);
    return response;
  } catch (error) {
    return settingsRedirect(oauthResult(error));
  }
}
