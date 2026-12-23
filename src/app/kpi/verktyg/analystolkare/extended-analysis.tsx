'use client';

import { useRef, useState, type FormEvent } from 'react';
import { chronicCodes, evaluateHp14, type Substance } from './hp14';

const blank = (id: number): Substance => ({id, name:'', amount:'', h400:false, h420:false, chronic:''});
const number = new Intl.NumberFormat('sv-SE', {maximumSignificantDigits: 9});

export default function ExtendedAnalysis() {
  const nextId = useRef(2);
  const [rows, setRows] = useState<Substance[]>([blank(1)]);
  const [dry, setDry] = useState(false);
  const [solids, setSolids] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<ReturnType<typeof evaluateHp14>>();
  function edit(id: number, patch: Partial<Substance>) {
    setRows(current => current.map(row => row.id === id ? {...row, ...patch} : row));
    setResult(undefined);
  }
  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    try { setResult(evaluateHp14(rows,dry,solids)); }
    catch (failure) { setResult(undefined); setError(failure instanceof Error ? failure.message : 'Beräkningen kunde inte genomföras.'); }
  }

  return <details style={{margin: '1rem 0'}}>
    <summary style={{cursor:'pointer',fontWeight:700}}>Utökad analys</summary>
    <h3>Ekotoxicitet (HP14)</h3>
    <p>Räkna på ett prov i taget. Använd verifierade ämnen och farokoder. Lägg in varje ämne en gång och använd halten av föreningen. En total metallhalt behöver först kopplas till en verifierad förening eller dokumenterad referenssubstans.</p>
    <form onSubmit={calculate} style={{display:'grid',gap:'0.75rem'}}>
      <label>Halten är angiven i{' '}
        <select value={dry ? 'dry' : 'wet'} onChange={event => {setDry(event.target.value === 'dry');setResult(undefined);}}>
          <option value="wet">mg/kg avfall (våtvikt)</option><option value="dry">mg/kg TS (torrvikt)</option>
        </select>
      </label>
      {dry && <label>Torrsubstans (%) <input required inputMode="decimal" value={solids} onChange={event => {setSolids(event.target.value);setResult(undefined);}}/></label>}
      <div style={{overflowX:'auto'}}><table>
        <thead><tr><th>Ämne eller CAS-nummer</th><th>Halt (mg/kg)</th><th>H400</th><th>H420</th><th>Kronisk farokod</th><th/></tr></thead>
        <tbody>{rows.map((row,index) => <tr key={row.id}>
          <td><input required aria-label={'Ämne, rad '+(index+1)} value={row.name} onChange={e => edit(row.id,{name:e.target.value})}/></td>
          <td><input required inputMode="decimal" aria-label={'Halt, rad '+(index+1)} value={row.amount} onChange={e => edit(row.id,{amount:e.target.value})}/></td>
          <td><input type="checkbox" aria-label={'H400, rad '+(index+1)} checked={row.h400} onChange={e => edit(row.id,{h400:e.target.checked})}/></td>
          <td><input type="checkbox" aria-label={'H420, rad '+(index+1)} checked={row.h420} onChange={e => edit(row.id,{h420:e.target.checked})}/></td>
          <td><select aria-label={'Kronisk farokod, rad '+(index+1)} value={row.chronic} onChange={e => edit(row.id,{chronic:e.target.value as Substance['chronic']})}>
            <option value="">Ingen</option>{chronicCodes.map(code => <option key={code}>{code}</option>)}
          </select></td>
          <td><button type="button" className="secondary" disabled={rows.length===1} onClick={() => {setRows(current => current.filter(item => item.id!==row.id));setResult(undefined);}}>Ta bort</button></td>
        </tr>)}</tbody>
      </table></div>
      <div><button type="button" className="secondary" onClick={() => {const id=nextId.current++;setRows(current => [...current,blank(id)]);setResult(undefined);}}>Lägg till ämne</button>{' '}
      <button type="submit">Beräkna HP14</button></div>
    </form>
    {error && <p role="alert">{error}</p>}
    {result && <div role="status">
      <h4>{result.some(rule => rule.met) ? 'Minst ett HP14-kriterium uppfylls' : 'Inget HP14-kriterium uppfylls för inmatade ämnen'}</h4>
      <div style={{overflowX:'auto'}}><table>
        <thead><tr><th>Kriterium</th><th>Beräknat (%)</th><th>Gräns (%)</th><th>Bidragande ämnen</th></tr></thead>
        <tbody>{result.map(rule => <tr key={rule.label} style={rule.met ? {background:'#fee2e2',color:'#7f1d1d'} : undefined}>
          <th scope="row">{rule.label}</th><td>{number.format(rule.value)}</td><td>{number.format(rule.limit)}</td><td>{rule.names.join(', ') || '–'}</td>
        </tr>)}</tbody>
      </table></div>
      <p>Resultatet gäller HP14 för de halter som angetts. Slutlig avfallskod kräver bedömning av övriga relevanta faroegenskaper.</p>
    </div>}
    <p><a href="https://eur-lex.europa.eu/eli/reg/2017/997/oj" target="_blank" rel="noreferrer">EU-förordning 2017/997 · beräkningsregler för HP14</a></p>
  </details>;
}
