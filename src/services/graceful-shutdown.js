// Ferma l'acquisizione, attende le letture in corso e poi consolida lo snapshot.
// La chiusura HTTP inizia subito; il budget complessivo è applicato dal server.
export async function drainAndPersist(server, stopCollectors, persist) {
  const closed=new Promise((resolve,reject)=>server.close(error=>error ? reject(error) : resolve()));
  closed.catch(()=>{});
  server.closeIdleConnections?.();
  await Promise.allSettled(stopCollectors.map(stop=>stop()));
  await persist();
  await closed;
}
