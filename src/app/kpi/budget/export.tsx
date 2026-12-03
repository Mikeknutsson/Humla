'use client';

import {useState} from 'react';
import {categories,centers,finance,totals,type BudgetLine} from '@/lib/budget/model';
import styles from './budget.module.css';

export function BudgetExport({lines,title}:{lines:BudgetLine[];title:string}) {
  const [error,setError]=useState(false);
  async function excel() {
    setError(false);
    try {
      const XLSX=await import('xlsx');
      const book=XLSX.utils.book_new();
      const sheet=XLSX.utils.json_to_sheet(lines.map(line=>({
        Månad:line.period.slice(0,7),Kostnadsställe:centers[line.cost_center],Verksamhetsgrupp:line.business_group,
        Enhet:line.unit_name,Kategori:categories[line.category]??line.category,
        Typ:line.kind==='revenue'?'Intäkt':'Kostnad',Uppdrag:line.direction==='internal'?'Internt':'Externt',Belopp:line.amount,
      })));
      XLSX.utils.book_append_sheet(book,sheet,'Budgetposter');
      XLSX.writeFile(book,'humla-budget.xlsx');
    } catch {setError(true);}
  }
  async function pdf() {
    setError(false);
    try {
      const {PDFDocument,StandardFonts}=await import('pdf-lib');
      const doc=await PDFDocument.create();
      const font=await doc.embedFont(StandardFonts.Helvetica);
      const safe=(input:string)=>Array.from(input.replace(/\s/g,' ')).map(c=>font.getCharacterSet().includes(c.codePointAt(0)!)?c:'?').join('');
      let page=doc.addPage([595,842]);
      let y=802;
      const write=(label:string,size=10)=>{
        if(y<55){page=doc.addPage([595,842]);y=802;}
        page.drawText(safe(label).slice(0,108),{x:42,y,size,font});
        y-=size+8;
      };
      write('Humla · Budget & prognos',18);
      write(title,13);
      const t=totals(lines);
      write('Intäkter '+finance.format(t.revenue)+'   Kostnader '+finance.format(t.cost)+'   Resultat '+finance.format(t.result));
      y-=16;
      for(const [group,rows] of Map.groupBy(lines,line=>line.cost_center+' · '+line.business_group)) {
        const sum=totals(rows);
        write(group,12);
        write('Intäkter '+finance.format(sum.revenue)+'   Kostnader '+finance.format(sum.cost)+'   Resultat '+finance.format(sum.result));
      }
      const blob=new Blob([new Uint8Array(await doc.save())],{type:'application/pdf'});
      const url=URL.createObjectURL(blob);
      const link=document.createElement('a');
      link.href=url;
      link.download='humla-budget.pdf';
      link.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    } catch {setError(true);}
  }
  return <div className={styles.controls}>
    <button className="secondary" type="button" onClick={excel} disabled={!lines.length}>Excel</button>
    <button className="secondary" type="button" onClick={pdf} disabled={!lines.length}>PDF</button>
    {error&&<span role="alert">Exporten misslyckades.</span>}
  </div>;
}
