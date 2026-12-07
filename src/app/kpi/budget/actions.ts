'use server';

import {redirect} from 'next/navigation';
import {budgetContext} from '@/lib/budget/server';

export async function changeBudget(form: FormData) {
  const context = await budgetContext();
  if (!context) redirect('/kpi/login');

  const value = (key: string) => String(form.get(key) ?? '').trim();
  const decimal = (key: string) => value(key).replace(/\s/g, '').replace(',', '.');
  const action = value('action');
  const id = value('id');
  const query = new URLSearchParams();
  for (const key of ['id','tab','center','group','unit','month','direction','sort']) {
    if (value(key)) query.set(key,value(key));
  }
  let result;
  const edit = {id,revision:value('revision')};
  if (action === 'generate') {
    result = await context.run(action,{name:value('name'),history:form.getAll('history'),exclude:form.getAll('exclude')});
  } else if (action === 'copy' || action === 'forecast') {
    result = await context.run(action,{id,name:value('name'),kind:value('kind'),closed_through:value('closed_through'),note:value('note')});
  } else if (action === 'approve') {
    result = await context.run(action,edit);
  } else if (action === 'edit') {
    result = await context.run(action,{...edit,line:value('line'),amount:decimal('amount')});
  } else if (action === 'allocate') {
    result = await context.run(action,{...edit,center:value('target_center'),target:decimal('target'),locked:form.getAll('locked')});
  } else if (action === 'assumption') {
    result = await context.run(action,{...edit,scope:value('scope'),value:value('scope_value'),category:value('category'),percent:decimal('percent'),note:value('note')});
  } else if (action === 'investment' || action === 'manual') {
    result = await context.run(action,{...edit,object_id:value('object_id'),period:value('period'),kind:value('kind'),
      category:value('category'),direction:value('line_direction'),cost_center:value('line_center'),amount:decimal('amount'),note:value('note')});
  } else {
    redirect('/kpi/budget');
  }
  if (result.error) {
    const messages: Record<string,string> = {
      '42501':'Budgetbehörighet krävs.', '40001':'Budgeten har uppdaterats. Ladda om och försök igen.',
      '22P02':'Kontrollera de ifyllda beloppen och valen.',
    };
    query.set('error', result.error.code === '22023' ? result.error.message :
      messages[result.error.code] ?? 'Budgeten kunde inte uppdateras.');
  } else {
    query.set('id',result.data.id);
    query.set('saved','1');
    if (result.data.unallocated != null) query.set('unallocated',String(result.data.unallocated));
    if (result.data.result_effect != null) query.set('effect',String(result.data.result_effect));
  }
  redirect('/kpi/budget?'+query.toString());
}
