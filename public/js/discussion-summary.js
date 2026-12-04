/** Riepilogo privato in sola RAM: richieste condivise e risposte 304. */
export function createDiscussionSummaryClient(fetcher) {
  let owner=null, tag='', data=null, pending=null, generation=0;
  const client={
    invalidate() { generation++;tag=''; },
    async get(id) {
      if(!Number.isSafeInteger(Number(id)) || Number(id)<1)return [];
      if(owner!==id){owner=id;tag='';data=null;generation++;}
      const version=generation;
      if(pending){await pending.catch(()=>{});if(owner!==id)throw Error('Account cambiato.');if(version===generation && data)return data;return client.get(id);}
      const request=(async()=>{
        const response=await fetcher('/api/chat/boats',{cache:'no-store',headers:tag?{'If-None-Match':tag}:{}});
        if(owner!==id)throw Error('Account cambiato.');
        if(response.status===304 && data)return data;
        if(!response.ok)throw Error('Riepilogo discussioni non disponibile.');
        const rows=await response.json();if(!Array.isArray(rows))throw Error('Riepilogo non valido.');
        if(owner!==id)throw Error('Account cambiato.');
        if(version===generation){data=rows;tag=response.headers.get('ETag')||'';}
        return rows;
      })();
      pending=request;
      try { const rows=await request;if(pending===request)pending=null;return version===generation?rows:client.get(id); }
      finally {if(pending===request)pending=null;}
    }
  };return client;
}
export const discussionSummaryClient=createDiscussionSummaryClient((...args)=>fetch(...args));
