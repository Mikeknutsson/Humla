import {redirect} from 'next/navigation';
export default async function LegacyWorkshopPage({searchParams}:{searchParams:Promise<{case?:string;saved?:string}>}){
 const params=await searchParams;
 const query=new URLSearchParams();
 if(typeof params.case==='string')query.set('case',params.case);
 if(params.saved==='1')query.set('saved','1');
 redirect('/verkstad'+(query.size?'?'+query.toString():''));
}
