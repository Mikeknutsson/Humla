import {GoogleMapsProvider} from '@/app/_components/google-maps-provider';
import {readGoogleMapsConfig} from '@/lib/hub/google-maps-config';
import {KpiDetailShell} from '@/app/_components/kpi-detail-shell';
import {priceBankAccess, readPriceBank} from '@/lib/hub/material-price-bank-server';
import {stockholmDate} from '@/lib/hub/material-price-bank';
import PriceBankWorkspace from './workspace';

export default async function Page() {
  const access = await priceBankAccess();
  const [bank, maps] = access ? await Promise.all([readPriceBank(access),
    readGoogleMapsConfig(access.db,access.tenantId)]) : [null, null];
  return <KpiDetailShell query="" title="Prisbank" breadcrumb="Humla Dashboard / Transportadministration" transportAdministration={access ? "price-bank" : false} personal={!access || access.transportOnly}>
    {bank ? <GoogleMapsProvider browserKey={maps?.browserKey ?? null}><PriceBankWorkspace bank={bank} today={stockholmDate()} canManage={access?.canManage === true}/></GoogleMapsProvider>
      : <div className="content"><section className="panel"><p>{access ? 'Prisbanken kunde inte hämtas.' : 'Behörighet saknas.'}</p></section></div>}
  </KpiDetailShell>;
}
