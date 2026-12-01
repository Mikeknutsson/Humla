import type {NextRequest} from 'next/server';
import {callbackUrl, credentials, encryptedTokens, exchange, FortnoxError, verifyFortnoxCompany, fortnoxStore, owner} from '@/lib/fortnox/server';
import {oauthCookie, oauthResult, settingsRedirect} from '@/lib/fortnox/oauth';

import {oauthRejection} from '@/lib/fortnox/oauth-rejection';

export const runtime = 'nodejs';

export async function GET(request: NextRequest) {
  const done = (result: string) => settingsRedirect(result, true);
  const member = await owner();
  if (!member) return done('session');
  const saved = request.cookies.get(oauthCookie)?.value;
  const query = request.nextUrl.searchParams;
  const state = query.get('state');
  const code = query.get('code');
  let flow;
  try {
    flow = saved && JSON.parse(Buffer.from(saved, 'base64url').toString('utf8'));
  } catch {
    return done('state');
  }
  if (!flow || !state || state !== flow.state || flow.tenant !== member.tenant_id ||
      flow.user !== member.userId || !/^[A-Za-z0-9_-]{43}$/.test(flow.verifier ?? '')) return done('state');
  if (query.has('error')) {
    const rejection = oauthRejection(query.get('error'), query.get('error_description'));
    console.info('Fortnox authorization result', rejection);
    return done(rejection);
  }
  if (!code) return done('state');
  try {
    const client = await credentials(member);
    if (!client || client.version !== flow.version) return done('conflict');
    const tokens = await exchange(client, new URLSearchParams({
      grant_type: 'authorization_code', code, redirect_uri: callbackUrl(), code_verifier: flow.verifier,
    }));
    await verifyFortnoxCompany(tokens.access_token);
    const result = await fortnoxStore<{saved?: boolean; conflict?: boolean}>(member, 'connect', {
      ...encryptedTokens(tokens), version: client.version,
    });
    if (result.conflict) throw new FortnoxError('conflict');
    if (!result.saved) throw new FortnoxError('storage');
    return done('connected');
  } catch (error) {
    const result = oauthResult(error);
    console.info('Fortnox callback result', result);
    return done(result);
  }
}
