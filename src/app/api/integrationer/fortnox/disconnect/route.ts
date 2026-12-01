import {disconnect, errorResponse, FortnoxError, owner, privateHeaders, sameOrigin} from '@/lib/fortnox/server';

export const runtime = 'nodejs';
export const maxDuration = 60;

export async function POST(request: Request) {
  if (!sameOrigin(request)) return Response.json({error: 'Begäran måste komma från Humlas Fortnox-sida.'},
    {status: 403, headers: privateHeaders});
  const member = await owner();
  if (!member) return errorResponse(new FortnoxError('session'));
  const body = await request.json().catch(() => null);
  if (body?.confirmed !== true) return Response.json({error: 'Bekräfta att Fortnox ska kopplas från.'},
    {status: 400, headers: privateHeaders});
  try {
    await disconnect(member);
    return Response.json({disconnected: true}, {headers: privateHeaders});
  } catch (error) {
    return errorResponse(error);
  }
}
