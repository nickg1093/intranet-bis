// One warning per change of failure, plus a bounded reminder; never changes acquisition or data freshness.
export function createSourceLog(label,{now=Date.now,interval=30*60_000,warn=console.warn,info=console.info}={}){
 let state=null,last=0;
 return {
  failure(message){
   const value=String(message);
   const time=now();
   if(state!==value||time-last>=interval){warn(label+': '+value);last=time;}
   state=value;
  },
  success(){
   if(state!==null)info(label+': acquisizione ripristinata.');
   state=null;last=0;
  },
  reset(){state=null;last=0;}
 };
}
