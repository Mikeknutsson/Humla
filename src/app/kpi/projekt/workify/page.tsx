import {Suspense} from 'react';
import {redirect} from 'next/navigation';
import {createClient} from '@/lib/supabase/server';
import {ProjectWorkifyPrint} from './workspace';
export const dynamic='force-dynamic';
export default async function Page(){
 const db=await createClient(),{data:{user}}=await db.auth.getUser();
 if(!user)redirect('/kpi/login');
 return <Suspense fallback={<main className="panel">Hämtar Workify-underlag…</main>}><ProjectWorkifyPrint/></Suspense>;
}
