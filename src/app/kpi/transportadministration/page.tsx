import {redirect} from 'next/navigation';
import {settlementPath} from '@/lib/kpi/transport-paths';

export default function TransportAdministration() {
  redirect(settlementPath);
}
