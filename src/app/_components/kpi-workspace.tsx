'use client';

import {createContext,useContext,useState} from 'react';
import {Menu,PanelLeftClose,PanelLeftOpen} from 'lucide-react';
import styles from './kpi-workspace.module.css';

const SidebarContext=createContext<{
 collapsed:boolean;toggle:()=>void;mobileOpen:boolean;openMobile:()=>void;closeMobile:()=>void;
}|null>(null);

export function KpiWorkspace({children,hasSidebar=true}:{children:React.ReactNode;hasSidebar?:boolean}) {
 const [collapsed,setCollapsed]=useState(false);
 const [mobileOpen,setMobileOpen]=useState(false);
 return <SidebarContext.Provider value={{
  collapsed,toggle:()=>setCollapsed(value=>!value),
  mobileOpen,openMobile:()=>setMobileOpen(true),closeMobile:()=>setMobileOpen(false),
 }}>
  <div className={`app-shell ${styles.workspace} ${collapsed||!hasSidebar?styles.collapsed:''}`}>{children}</div>
 </SidebarContext.Provider>;
}

export function useKpiSidebar() {
 const sidebar=useContext(SidebarContext);
 if(!sidebar) throw new Error('Sidebar requires KpiWorkspace');
 return sidebar;
}

export function KpiSidebarToggle() {
 const sidebar=useKpiSidebar();
 const label=sidebar.collapsed?'Visa vänstermenyn':'Dölj vänstermenyn';
 return <>
  <button type="button" className={`icon-button ${styles.desktopToggle}`} aria-label={label} title={label} aria-expanded={!sidebar.collapsed} aria-controls="kpi-sidebar" onClick={sidebar.toggle}>
   {sidebar.collapsed?<PanelLeftOpen size={20}/>:<PanelLeftClose size={20}/>}
  </button>
  <button type="button" className="icon-button mobile-nav" aria-label="Öppna vänstermenyn" aria-expanded={sidebar.mobileOpen} aria-controls="kpi-sidebar" onClick={sidebar.openMobile}>
   <Menu size={20}/>
  </button>
 </>;
}
