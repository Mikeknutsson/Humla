export function normalizeDocumentNumber(value:string) {
 const cleaned=value.trim().toUpperCase();
 return /^[0-9A-F]{12}$/.test(cleaned)?cleaned:null;
}

export function readDocumentHeader(text:string) {
 const numbers=[...new Set([...text.matchAll(/\bDokument\s+([0-9a-f]{12})\b/gi)].map(match=>match[1].toUpperCase()))];
 const dates=[...new Set([...text.matchAll(/TRANSPORTDATUM\s+(\d{4}-\d{2}-\d{2})/gi)].map(match=>match[1]))].filter(validDocumentDate);
 return {numbers,date:dates.length===1?dates[0]:null};
}
export function validDocumentDate(value:string) {
 return /^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
}
export function archiveSearchPattern(value:string) {
 return '%'+value.trim().replace(/[\\%_]/g,'\\$&')+'%';
}
export const transportArchivePath='/kpi/transportadministration/transportdokument/bibliotek';
export const archiveSourceLabels={generated:'Skapat i Humla',imported:'Importerad PDF',imported_manual:'Import – manuellt kontrollerat nr'} as const;
