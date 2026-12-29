'use client';

import Link from 'next/link';
import {usePathname} from 'next/navigation';
import {
  BarChart3, BookOpen, ChevronRight, ClipboardCheck, Construction, Database, FileSpreadsheet, FileText,
  FolderKanban, Gauge, LayoutDashboard, PackageCheck, Recycle, Settings2, Truck, UploadCloud, Users, Wrench,
  type LucideIcon,
} from 'lucide-react';
import type {DashboardAccess} from '@/lib/hub/dashboard-navigation';
import {featureForRequest,featureVisible} from '@/lib/hub/dashboard-features';
import {toolsPath, transportPaths as paths} from '@/lib/kpi/transport-paths';
import styles from './dashboard-navigation.module.css';
import {settlementLinks,settlementsPath} from '@/lib/kpi/settlement-partners';
import {dashboardToolGroups} from './dashboard-tools';

type Entry = { href:string; label:string; icon:LucideIcon; visible:boolean; overview?:boolean; match?:string };
type Group = { label:string; icon:LucideIcon; links:Entry[]; subgroups?:Group[] };

export function DashboardNavigation({access,query='',view,costCenter,internalHref,onOverview,onNavigate}:{
  access:DashboardAccess;query?:string;view?:string;costCenter?:string;internalHref?:string;
  onOverview?:React.MouseEventHandler<HTMLAnchorElement>;onNavigate:()=>void;
}) {
  const pathname = usePathname();
  const selection = new URLSearchParams(query);
  for (const key of ['level','grain','page','view','auth_retry']) selection.delete(key);
  const period = new URLSearchParams();
  for (const key of ['fiscal_year','months','period_mode','from','to','date_from','date_to']) {
    const value = selection.get(key);
    if (value) period.set(key,value);
  }
  const link = (href:string,label:string,icon:LucideIcon,visible:boolean,match?:string):Entry =>
    {const [pathname,query='']=href.split('?');const feature=featureForRequest(pathname,new URLSearchParams(query));return {href,label,icon,visible:visible&&(!feature||featureVisible(access,feature)),match};};
  const withQuery = (path:string, params:URLSearchParams) => params.size ? path+'?'+params : path;
  const report = (path:string, params:Record<string,string>={}, keepMode=false) => {
    const search = new URLSearchParams(period);
    if (keepMode && search.has('months') && !search.has('period_mode')) search.set('period_mode','months');
    if (!keepMode && search.get('period_mode')!=='ytd') search.delete('period_mode');
    for (const [key,value] of Object.entries(params)) search.set(key,value);
    return withQuery(path,search);
  };
  const kpi = (target:string) => withQuery('/kpi',new URLSearchParams({...Object.fromEntries(selection),view:target}));

  const toolGroups:Group[] = dashboardToolGroups(access).map(g=>g.label==='Transportadministration'?{
    ...g,links:g.links.filter(entry=>entry.href!==settlementsPath),
    subgroups:[{label:'Avräkningskontroller',icon:ClipboardCheck,links:[
      link(settlementsPath,'Alla avräkningskontroller',ClipboardCheck,access.transport),
      ...settlementLinks.map(item=>link(item.href,item.name,ClipboardCheck,access.transport)),
    ]}],
  }:g);
  const shortcuts:Entry[] = [
    {...link(kpi('overview'),'Översikt',LayoutDashboard,access.read,'overview'),overview:true},
    link('/kpi/mina-enheter',access.owner?'Arbetsledarvyer':'Mitt område',Users,access.foreman),
  ];
  const groups:Group[] = [
    {label:'Uppföljning',icon:BarChart3,links:[
      link(report('/kpi',{view:'kpi'}),'Alla enheter',BarChart3,access.read,'kpi'),
      link(report('/kpi',{view:'kpi',cost_center:'20'}),'Sortergården',Recycle,access.read,'recycling'),
      link(report('/kpi/projekt',{center:'10'}),'Projekt',FolderKanban,access.read),
      link(report('/kpi/maskiner',{},true),'Maskiner',Construction,access.read),
    ],subgroups:[
      {label:'Transport',icon:Truck,links:[
        link(report('/kpi',{view:'kpi',cost_center:'30'}),'Transportekonomi',BarChart3,access.read,'transport'),
        link(report('/kpi/fordon'),'Fordon & TCO',Gauge,access.fleet),
      ]},
      {label:'Verkstad',icon:Wrench,links:[
        link(report('/kpi/verkstad',{},true),'Verkstadsekonomi',BarChart3,access.read),
        link('/kpi/verkstad/arbetsorder','Arbetsorder',ClipboardCheck,access.read),
        link('/kpi/verkstad/lager','Verkstadslager',Wrench,access.read),
      ]},
    ]},
    {label:'Styrning & Ekonomi',icon:Gauge,links:[
      link('/kpi/budget','Budget & prognos',Gauge,access.manage),
    ]},
    {label:'Rapporter',icon:FileSpreadsheet,links:[],subgroups:[
      {label:'Ekonomi',icon:BarChart3,links:[
        link(withQuery('/kpi/manadsrapport',selection),'Månadsrapport',FileSpreadsheet,access.read,'monthly'),
        link('/kpi/betalningsprognos','Betalningsprognos',FileSpreadsheet,access.manage),
      ]},
      {label:'Transport',icon:Truck,links:[
        link(internalHref??'/kpi?view=internal','Interna körningar',Truck,access.read,'internal'),
        link(paths.delivery,'Leveranskontroll Sortergården',PackageCheck,access.transport),
      ]},
      {label:'Miljö & återvinning',icon:Recycle,links:[
        link('/kpi/sortergarden/arsrapport','Miljörapport Sortergården',FileText,access.manage),
        link('/kpi/sortergarden/utfyllnad','Utfyllnad',Construction,access.manage),
        link('/kpi/sortergarden/utfyllnad/analysbibliotek','Analysbibliotek',BookOpen,access.manage),
      ]},
    ]},
    {label:'Administration',icon:Settings2,links:[
      link('/kpi/anvandare','Användare & behörigheter',Users,access.owner),
      link(withQuery('/kpi/kontrollpanel',selection),'Kontrollpanel',Settings2,access.manage),
      link(kpi('import'),'Dataimport',UploadCloud,access.manage,'import'),
      link('/kpi/import/flintab','Import av fordonsvåg',UploadCloud,access.manage),
      link(kpi('importhistorik'),'Importhistorik',FileSpreadsheet,access.manage,'importhistorik'),
      link(kpi('review'),'Granskning',ClipboardCheck,access.read,'review'),
      link(withQuery('/kpi/avstamning',selection),'Avstämning & regler',ClipboardCheck,access.read),
      link(kpi('transpa'),'TransPA-underlag',Database,access.manage,'transpa'),
      link(kpi('definitions'),'KPI-guide',BookOpen,access.manage,'definitions'),
    ], subgroups:[{label:'Under uppbyggnad',icon:Construction,links:[
      link('/chauffor','Chaufförsvyn',Truck,access.owner),
    ]}]},
  ];
  const activeView = view==='kpi' ? (costCenter==='30'?'transport':costCenter==='20'?'recycling':'kpi') : view;
  function active(entry:Entry) {
    if (pathname==='/kpi') return Boolean(entry.match && entry.match===activeView);
    return pathname===entry.href.split('?')[0];
  }
  function render(entry:Entry) {
    const Icon=entry.icon;
    const current=active(entry);
    return <Link key={entry.href} href={entry.href} prefetch={false} aria-current={current?'page':undefined}
      className={current?'active':undefined} onClick={event=>{
        if(entry.overview) onOverview?.(event);
        onNavigate();
      }}><Icon size={16}/>{entry.label}</Link>;
  }
  function includesActive(g:Group):boolean{return g.links.some(entry=>entry.visible&&active(entry))||(g.subgroups?.some(includesActive)??false);}
  function group({label,icon:Icon,links,subgroups=[]}:Group, expanded=false):React.ReactNode {
    const visible=links.filter(entry=>entry.visible);
    const nested=subgroups.map(subgroup=>group(subgroup)).filter(Boolean);
    if (!visible.length && !nested.length) return null;
    const open=expanded||visible.some(active)||subgroups.some(includesActive);
    return <details key={label} className={styles.followup} open={open}>
      <summary><Icon size={18}/>{label}<ChevronRight size={16} className={styles.chevron}/></summary>
      <div className={styles.links}>{visible.map(render)}{nested}</div>
    </details>;
  }
  return <nav className="nav" aria-label="Vänstermeny">
    {shortcuts.filter(entry=>entry.visible).map(render)}
    {group({label:'Verktyg',icon:Wrench,links:toolGroups.length
      ? [link(toolsPath,'Alla verktyg',LayoutDashboard,true)] : [],subgroups:toolGroups})}
    {groups.map(item=>group(item,item.label==='Uppföljning'&&view==='kpi'))}
  </nav>;
}
