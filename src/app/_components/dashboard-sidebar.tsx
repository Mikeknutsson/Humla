'use client';

import {X} from 'lucide-react';
import {logout} from '@/app/kpi/login/actions';
import {DashboardNavigation} from './dashboard-navigation';
import styles from './dashboard-navigation.module.css';
import {useKpiSidebar} from './kpi-workspace';

export function DashboardSidebar({userName,tenantName,...navigation}:{
  userName:string; tenantName?:string;
} & Omit<React.ComponentProps<typeof DashboardNavigation>,'onNavigate'>) {
  const sidebar = useKpiSidebar();
  return <aside id="kpi-sidebar" className={`sidebar ${styles.sidebar} ${sidebar.mobileOpen?'open':''}`}>
    <div className="brand-wrap">
      <div className="brand-mark">H</div><div><div className="brand">Humla</div><div className="brand-sub">DASHBOARD</div></div>
      <button type="button" className="icon-button close-nav" onClick={sidebar.closeMobile} aria-label="Stäng vänstermenyn"><X size={18}/></button>
    </div>
    {tenantName && <div className="workspace"><span>Arbetsyta</span><strong>{tenantName}</strong></div>}
    <DashboardNavigation {...navigation} onNavigate={sidebar.closeMobile}/>
    <div className="user-block">
      <div className="avatar">{userName.split(' ').map(part=>part[0]).join('').slice(0,2)}</div>
      <div><strong>{userName}</strong></div>
      <form action={logout}><button className="logout-button" type="submit">Logga ut</button></form>
    </div>
  </aside>;
}
