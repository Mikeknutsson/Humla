import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeDocumentNumber,readDocumentHeader,validDocumentDate,archiveSearchPattern} from '../src/lib/hub/transport-document/archive-utils.ts';
test('exact document number preserved, case insensitive',()=>{
 assert.equal(normalizeDocumentNumber('96b03e1627d7'),'96B03E1627D7');
 assert.equal(normalizeDocumentNumber('96B03E1627D'),null);
 assert.equal(normalizeDocumentNumber('96B03E1627DG'),null);
});
test('headers read from all pages without duplicates',()=>{
 assert.deepEqual(readDocumentHeader('TRANSPORTDATUM\n2026-12-18\nDokument 96B03E1627D7\nDokument 96B03E1627D7'),{numbers:['96B03E1627D7'],date:'2026-12-18'});
 assert.equal(readDocumentHeader('Dokument 96B03E1627D7\nDokument AABBCC112233').numbers.length,2);
});
test('date and search validation',()=>{
 assert.equal(validDocumentDate('2026-02-29'),false);
 assert.equal(validDocumentDate('2024-02-29'),true);
 assert.equal(archiveSearchPattern(' A_1% '),'%A\\_1\\%%');
});