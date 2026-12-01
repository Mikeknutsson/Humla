import assert from 'node:assert/strict';
import {test} from 'node:test';
import {invoiceIdentifier, invoiceResources} from '../src/lib/fortnox/invoice-page.ts';

test('invoice identifiers prefer documented fields and only fall back to the matching Fortnox resource', () => {
  const [customers, suppliers] = invoiceResources;
  assert.equal(invoiceIdentifier({DocumentNumber: '100'}, customers), '100');
  assert.equal(invoiceIdentifier({GivenNumber: 75, InvoiceNumber: 'ABC'}, suppliers), '75');
  assert.equal(invoiceIdentifier({'@url': 'https://api.fortnox.se/3/supplierinvoices/9'}, suppliers), '9');
  assert.equal(invoiceIdentifier({'@url': 'https://api.fortnox.se/3/invoices/9'}, suppliers), null);
  assert.equal(invoiceIdentifier({'@url': 'https://example.com/3/supplierinvoices/9'}, suppliers), null);
  assert.equal(invoiceIdentifier({InvoiceNumber: 'ABC'}, suppliers), null);
});
