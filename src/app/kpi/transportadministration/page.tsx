import {redirect} from 'next/navigation';
import {settlementsPath} from '@/lib/kpi/settlement-partners';

export default function TransportAdministration() {
  redirect(settlementsPath);
}
