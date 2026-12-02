import {tonPricePath} from '@/lib/kpi/transport-paths';

export const offerPdfUrl = (id: string, document: 'offert' | 'leveransplan') =>
  `${tonPricePath}/offertarkiv/${id}/${document}`;
