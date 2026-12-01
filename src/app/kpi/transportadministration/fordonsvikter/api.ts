const base='/api/kpi/fordonsvikter';

export async function callWeights<T>(body: object | FormData,signal?: AbortSignal): Promise<T> {
  const request=body instanceof FormData ? {body} : {body:JSON.stringify(body),headers:{'Content-Type':'application/json'}};
  const result=await fetch(base,{method:'POST',...request,signal});
  const data=await result.json();
  if (!result.ok) throw new Error(data.error||'Begäran kunde inte slutföras.');
  return data as T;
}

