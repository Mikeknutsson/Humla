export const invoiceResources = [
  ['invoices', 'Invoices', 'DocumentNumber', 'kundfakturor'],
  ['supplierinvoices', 'SupplierInvoices', 'GivenNumber', 'leverantörsfakturor'],
] as const;

export type InvoiceResource = typeof invoiceResources[number];

export function invoiceIdentifier(item: Record<string, unknown>, [resource, , id]: InvoiceResource) {
  const value = item?.[id];
  if ((typeof value === 'string' && value.trim()) || (typeof value === 'number' && Number.isSafeInteger(value))) {
    return String(value).trim();
  }
  const link = item?.['@url'];
  if (typeof link !== 'string') return null;
  try {
    const url = new URL(link);
    if (!['api.fortnox.se', 'apps.fortnox.se'].includes(url.hostname) || url.protocol !== 'https:') return null;
    const prefix = '/3/' + resource + '/';
    if (!url.pathname.startsWith(prefix)) return null;
    const identifier = url.pathname.slice(prefix.length);
    return /^\d+$/.test(identifier) ? identifier : null;
  } catch {
    return null;
  }
}
