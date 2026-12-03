'use client';

import {useEffect, useRef, type ReactNode} from 'react';
import {Archive, ChevronDown, Trash2} from 'lucide-react';
import styles from './workspace.module.css';

export default function ArchiveDisclosure({children,initiallyOpen,trash}: {
  children: ReactNode; initiallyOpen: boolean; trash: boolean;
}) {
  const disclosure = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    function openFromLink() {
      if (window.location.hash === '#offertarkiv' && disclosure.current) disclosure.current.open = true;
    }

    openFromLink();
    window.addEventListener('hashchange',openFromLink);
    return () => window.removeEventListener('hashchange',openFromLink);
  },[]);

  const Icon = trash ? Trash2 : Archive;
  return <details className={`panel ${styles.archive}`} id="offertarkiv" open={initiallyOpen || undefined} ref={disclosure}>
    <summary className={styles.archiveSummary}>
      <Icon size={20} aria-hidden="true"/>
      {trash ? 'Papperskorg för offerter' : 'Offertarkiv'}
      <ChevronDown className={styles.archiveChevron} size={20} aria-hidden="true"/>
    </summary>
    <div className={styles.archiveBody}>{children}</div>
  </details>;
}
