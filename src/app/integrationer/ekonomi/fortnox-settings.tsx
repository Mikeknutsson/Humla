'use client';

import {useState} from 'react';

type Status = {
  ready: boolean;
  configured: boolean;
  stored?: boolean;
  connected: boolean;
  connectedAt?: string | null;
  lastSync?: string | null;
  problem?: string;
};
type Action = 'settings' | 'test' | 'sync' | 'disconnect';
type Notice = {text: string; error?: boolean};

const labels: Record<string, Notice> = {
  connected: {text:'Fortnox är anslutet. Humla har verifierat ett API-anrop.'},
  cancelled: {text:'Anslutningen avbröts i Fortnox.'},
  state: {text:'Anslutningsförsöket har gått ut eller hör till en annan session. Börja om från den här sidan.', error:true},
  session: {text:'Logga in i Humla som ägare och starta anslutningen igen.', error:true},
  credentials: {text:'Kontrollera att Client ID och Client Secret kommer från samma app i Fortnox Developer Portal.', error:true},
  oauth: {text:'Fortnox godkände inte anslutningen. Kontrollera Redirect URI och appens API-behörigheter i Developer Portal.', error:true},
  oauth_authorization: {text:'Fortnox avvisade begäran innan Humla kunde hämta en åtkomsttoken. Kontrollera appens OAuth-inställningar i Developer Portal.', error:true},
  oauth_redirect: {text:'Fortnox avvisade Redirect URI. Kopiera adressen från den här sidan och spara exakt samma adress för appen i Developer Portal.', error:true},
  oauth_scope: {text:'Fortnox avvisade en begärd API-behörighet. Kontrollera Företagsinformation, Kundfaktura och Leverantörsfaktura för appen i Developer Portal.', error:true},
  oauth_license: {text:'Fortnox avvisade anslutningen på grund av företagets licens eller hur appen distribueras. Kontrollera licens och publiceringssätt i Fortnox.', error:true},
  oauth_admin: {text:'En systemadministratör för företaget i Fortnox behöver godkänna anslutningen.', error:true},
  oauth_pkce: {text:'Fortnox avvisade PKCE-kontrollen. Starta ett nytt försök från Humla.', error:true},
  oauth_client: {text:'Fortnox avvisade klienten. Kontrollera att Client ID tillhör rätt app och att appen är aktiverad för OAuth2 i Developer Portal.', error:true},
  scope: {text:'Fortnox nekade åtkomst. Kontrollera appens API-behörigheter och företagslicens.', error:true},
  conflict: {text:'Inställningarna ändrades under anslutningen. Försök igen från den här sidan.', error:true},
  renew: {text:'Fortnox avvisade anslutningen. Försök ansluta igen.', error:true},
  rate: {text:'Fortnox begränsar anropen just nu. Försök igen om en stund.', error:true},
  provider: {text:'Fortnox svarade inte som väntat. Försök igen.', error:true},
  storage: {text:'Humla kunde inte spara Fortnox-anslutningen. Försök igen.', error:true},
  server: {text:'Humlas Fortnox-konfiguration kan inte läsas just nu.', error:true},
};
const displayDate = (date: string | null | undefined) => date ? new Date(date).toLocaleString('sv-SE', {timeZone:'Europe/Stockholm'}) : 'Ingen registrerad';
const endpoint = '/api/integrationer/fortnox/';

export default function FortnoxSettings({redirectUri, result, initialStatus, initialError}: {
  redirectUri: string; result?: string; initialStatus: Status | null; initialError: string;
}) {
  const [status, setStatus] = useState(initialStatus);
  const [statusError, setStatusError] = useState(initialError);
  const [id, setId] = useState('');
  const [secret, setSecret] = useState('');
  const [busy, setBusy] = useState<Action | null>(null);
  const [notice, setNotice] = useState<Notice | null>(result && Object.hasOwn(labels, result) ? labels[result] : null);
  const [disconnecting, setDisconnecting] = useState(false);

  async function load() {
    try {
      const response = await fetch(endpoint + 'settings', {cache:'no-store'});
      const data = await response.json();
      if (!response.ok) throw Error(data.error);
      setStatus(data);
      setStatusError('');
    } catch (error) {
      setStatus(null);
      setStatusError(error instanceof Error && error.message && !(error instanceof SyntaxError)
        ? error.message : 'Kunde inte läsa Fortnox-inställningarna.');
    }
  }

  async function submit(action: Action, body: object) {
    setBusy(action);
    setNotice(null);
    try {
      const response = await fetch(endpoint + action, {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data) throw Error(data?.error ?? 'Åtgärden kunde inte genomföras.');
      if (action === 'settings') {
        setId('');
        setSecret('');
        setNotice({text:'API-uppgifterna sparades. Välj Anslut till Fortnox för att godkänna åtkomsten.'});
      } else if (action === 'test') {
        setNotice({text:data.refreshed ? 'Anslutningen förnyades och API-testet lyckades.' : 'Anslutningen fungerar. Fortnox svarade på API-testet.'});
      } else if (action === 'sync') {
        setNotice({text:`Hämtade ${data.counts.invoices ?? 0} kundfakturor och ${data.counts.supplierinvoices ?? 0} leverantörsfakturor till Hubben.${data.limited ? ' Gränsen 1 000 per fakturatyp nåddes.' : ''}`});
      } else {
        setDisconnecting(false);
        setNotice({text:'Fortnox kopplades från. Du kan ansluta igen med de sparade uppgifterna.'});
      }
      await load();
    } catch (error) {
      setNotice({text:error instanceof Error ? error.message : 'Åtgärden kunde inte genomföras.', error:true});
    } finally {
      setBusy(null);
    }
  }

  return <section id="fortnox" className="section">
    <span className="label">HUMLA HUB · FORTNOX API</span>
    <h2>Fortnox</h2>
    <p><strong>{status?.connected ? 'Ansluten' : status?.configured ? 'API-uppgifter sparade – väntar på anslutning'
      : status?.ready ? 'Ej konfigurerad' : statusError || status?.problem ? 'Inställningarna är inte tillgängliga' : 'Hämtar status…'}</strong></p>
    {statusError && <p role="alert">{statusError} <button type="button" className="secondary" onClick={()=>void load()}>Försök igen</button></p>}
    {status?.problem && <p role="alert">{status.problem}</p>}
    {!!status?.connectedAt && <p>Ansluten {displayDate(status.connectedAt)}</p>}
    {status?.ready && <p>Senaste lyckade fakturasynkning {displayDate(status.lastSync)}</p>}
    <div style={{display:'grid',gap:12,maxWidth:650}}>
      <label>Redirect URI<input readOnly value={redirectUri} style={{width:'100%'}}/></label>
      <button type="button" className="secondary" onClick={()=>void navigator.clipboard.writeText(redirectUri)
        .then(()=>setNotice({text:'Redirect URI kopierad.'}))
        .catch(()=>setNotice({text:'Markera adressen i fältet och kopiera den manuellt.',error:true}))}>Kopiera Redirect URI</button>
    </div>
    {status?.ready && !status.connected && <form onSubmit={e=>{e.preventDefault();void submit('settings',{clientId:id,clientSecret:secret});}}
      autoComplete="off" style={{display:'grid',gap:12,maxWidth:650,marginTop:16}}>
      <p>Hämta båda uppgifterna från din app i Fortnox Developer Portal. Registrera Redirect URI där och aktivera
        Företagsinformation, Kundfaktura och Leverantörsfaktura för appen.</p>
      <label>Client ID<input required value={id} onChange={e=>setId(e.target.value)} maxLength={512} autoComplete="off" style={{width:'100%'}}/></label>
      <label>Client Secret<input required type="password" value={secret} onChange={e=>setSecret(e.target.value)} maxLength={2048} autoComplete="new-password" style={{width:'100%'}}/></label>
      <button type="submit" disabled={!!busy||!id.trim()||!secret.trim()}>{busy==='settings'?'Sparar…':'Spara API-uppgifter'}</button>
    </form>}
    {status?.ready && status.configured && !busy && <p><a className="button" href={endpoint+'connect'}>
      {status.connected?'Återanslut till Fortnox':'Anslut till Fortnox'}</a></p>}
    {status?.ready && status.connected && <>
      <div style={{display:'flex',gap:12,flexWrap:'wrap'}}>
        <button type="button" disabled={!!busy} onClick={()=>void submit('test',{})}>Testa anslutning</button>
        <button type="button" disabled={!!busy} className="secondary" onClick={()=>void submit('test',{refresh:true})}>Förnya och testa</button>
        <button type="button" disabled={!!busy} onClick={()=>void submit('sync',{})}>{busy==='sync'?'Synkar…':'Synka fakturor'}</button>
        <button type="button" disabled={!!busy} className="secondary" onClick={()=>setDisconnecting(true)}>Koppla från Fortnox</button>
      </div>
      {disconnecting && <div>
        <p>Frånkoppling stoppar nya hämtningar. Sparade API-uppgifter och tidigare underlag finns kvar.</p>
        <button type="button" disabled={!!busy} onClick={()=>void submit('disconnect',{confirmed:true})}>Bekräfta frånkoppling</button>{' '}
        <button type="button" disabled={!!busy} className="secondary" onClick={()=>setDisconnecting(false)}>Avbryt</button>
      </div>}
    </>}
    {notice && <p role={notice.error?'alert':'status'}>{notice.text}</p>}
  </section>;
}
