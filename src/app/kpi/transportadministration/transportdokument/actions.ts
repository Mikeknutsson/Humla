'use server';

import {formatPartyRegistration} from '@/lib/hub/transport-document/party-registration';
import {transportDocumentAccess} from '@/lib/hub/transport-document/access';

export async function loadConsignorDetails(name: string) {
  const access = await transportDocumentAccess();
  if (access.status !== 'ready') return {status:'unavailable'} as const;
  if (typeof name !== 'string' || !name.trim() || name.length > 110) return {status:'missing'} as const;

  const key = name.trim();
  const {data,error} = await access.db.rpc('hub_transport_document_customer',{
    p_tenant:access.tenantId,p_name:key,
  });
  if (error) return {status:'unavailable'} as const;
  if (data?.length !== 1 || data[0].name?.toLocaleLowerCase('sv') !== key.toLocaleLowerCase('sv')) {
    return {status:'missing'} as const;
  }
  const organisation = formatPartyRegistration(data[0].organisation ?? '');
  const address = data[0].address?.trim() ?? '';
  const {source} = data[0];
  if (!organisation || !address || address.length > 220) return {status:'missing'} as const;
  return {
    status:'found',
    organisation,address,
    source:typeof source === 'string' && source.startsWith('https://') ? source : '',
  } as const;
}
