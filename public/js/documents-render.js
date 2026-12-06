// Client-only previews; the authenticated API is the only source of file bytes.
// No document bytes or generated images are persisted in browser storage.
let engine;
async function pdfEngine(){
 engine??=import('/vendor/pdfjs/pdf.mjs').then(pdf=>{
  pdf.GlobalWorkerOptions.workerSrc='/vendor/pdfjs/pdf.worker.mjs';
  return pdf;
 }).catch(error=>{engine=null;throw error;});
 return engine;
}
export async function fetchDocument(url,signal){
 const response=await fetch(url,{cache:'no-store',credentials:'same-origin',signal});
 if(!response.ok)throw Object.assign(Error('File non disponibile.'),{status:response.status});
 return response;
}
export async function openPdf(url,signal){
 const pdf=await pdfEngine();signal.throwIfAborted();
 const response=await fetchDocument(url,signal);
 const data=new Uint8Array(await response.arrayBuffer());signal.throwIfAborted();
 const asset=name=>new URL('/vendor/pdfjs/'+name+'/',location.origin).href;
 const task=pdf.getDocument({data,isEvalSupported:false,useWasm:false,enableXfa:false,
  cMapUrl:asset('cmaps'),cMapPacked:true,standardFontDataUrl:asset('standard_fonts'),
  maxImageSize:24000000,useSystemFonts:true,stopAtErrors:true});
 let destroyed=false;
 const destroy=()=>{if(!destroyed){destroyed=true;void task.destroy().catch(()=>{});}};
 signal.addEventListener('abort',destroy,{once:true});
 try{
  const doc=await task.promise;signal.throwIfAborted();
  if(!doc.numPages)throw Error('PDF senza pagine.');
  return {doc,close:()=>{signal.removeEventListener('abort',destroy);destroy();}};
 }catch(error){signal.removeEventListener('abort',destroy);destroy();throw error;}
}
export async function paintPdfPage(doc,number,canvas,maxWidth,maxHeight,signal){
 signal.throwIfAborted();const page=await doc.getPage(number);signal.throwIfAborted();
 const base=page.getViewport({scale:1});
 if(!(base.width>0&&base.height>0))throw Error('Pagina PDF non valida.');
 const scale=Math.min(maxWidth/base.width,maxHeight/base.height,3);
 const viewport=page.getViewport({scale});
 canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
 const context=canvas.getContext('2d',{alpha:false});
 if(!context)throw Error('Canvas non disponibile.');
 const task=page.render({canvas,canvasContext:context,viewport,background:'rgb(255,255,255)'});
 const cancel=()=>task.cancel();signal.addEventListener('abort',cancel,{once:true});
 try{await task.promise;signal.throwIfAborted();}
 finally{signal.removeEventListener('abort',cancel);page.cleanup();}
}
async function decodeImage(blob,signal){
 if(typeof createImageBitmap==='function'){
  try{return await createImageBitmap(blob);}catch(error){signal.throwIfAborted();}
 }
 const data=await new Promise((resolve,reject)=>{
  const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=()=>reject(reader.error);reader.readAsDataURL(blob);
 });
 signal.throwIfAborted();const img=new Image();img.src=data;await img.decode();return img;
}
export async function paintThumbnail(document,canvas,url,signal){
 if(document.mime==='application/pdf'){
  const pdf=await openPdf(url,signal);
  try{await paintPdfPage(pdf.doc,1,canvas,320,240,signal);}
  finally{pdf.close();}
 }else{
  const response=await fetchDocument(url,signal);
  const bitmap=await decodeImage(await response.blob(),signal);
  try{
   signal.throwIfAborted();
   const w=bitmap.naturalWidth||bitmap.width,h=bitmap.naturalHeight||bitmap.height;
   if(!w||!h)throw Error('Immagine non valida.');
   const scale=Math.min(320/w,240/h,1);
   canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas non disponibile.');
   ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
  }finally{bitmap.close?.();}
 }
}
