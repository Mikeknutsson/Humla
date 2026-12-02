import 'server-only';
import type {transportDocumentAccess} from './access';
import type {HubChoice} from './fields';

type Access = Extract<Awaited<ReturnType<typeof transportDocumentAccess>>, {status:'ready'}>;
type Truck = {id: string; registration: string | null; name: string | null};

async function truckObjects({db,tenantId}: Access) {
  const result: Truck[] = [];
  const batch = 500;
  for (let offset = 0; ; offset += batch) {
    const response = await db.rpc('hub_transport_document_trucks',{p_tenant:tenantId})
      .order('id').range(offset,offset+batch-1);
    if (response.error) {
      console.error('Transportdokument could not read trucks',response.error.code);
      return {result,failed:true};
    }
    const page = (response.data ?? []) as Truck[];
    result.push(...page);
    if (page.length < batch) return {result,failed:false};
  }
}

async function customerNames({db,tenantId}: Access, source: 'workify' | 'register') {
  const names: string[] = [];
  const batch = 500;
  for (let offset = 0; ; offset += batch) {
    const request = source === 'workify'
      ? db.rpc('hub_ton_price_workify_customers',{p_tenant_id:tenantId})
      : db.rpc('hub_transport_document_customer',{p_tenant:tenantId,p_name:null});
    const {data,error} = await request.order('name').range(offset,offset+batch-1);
    if (error) {
      console.error('Transportdokument could not read customer choices',source,error.code);
      return {names,failed:true};
    }
    const page = (data ?? []) as {name: string}[];
    names.push(...page.map(({name}) => name));
    if (page.length < batch) return {names,failed:false};
  }
}

export async function readTransportDocumentChoices(access: Access) {
  const [vehicleData,workify,register] = await Promise.all([
    truckObjects(access),customerNames(access,'workify'),customerNames(access,'register'),
  ]);
  const names = new Map([...workify.names,...register.names].map(name => [name.toLocaleLowerCase('sv'),name]));
  const customers = [...names.values()].sort((a,b) => a.localeCompare(b,'sv'));
  const vehicles = vehicleData.result.flatMap(({id,registration,name}): HubChoice[] => {
    const value = (registration ?? '').replace(/[\s-]/g,'').toUpperCase();
    if (!/^[A-Z]{3}\d{2}[\dA-Z]$/.test(value)) return [];
    return [{id,value,label:[value,name && name !== value ? name : ''].filter(Boolean).join(' – ')}];
  }).sort((a,b) => a.label.localeCompare(b.label,'sv'));
  return {vehicles,customers,customersFailed:workify.failed || register.failed,vehiclesFailed:vehicleData.failed};
}
