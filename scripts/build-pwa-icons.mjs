/** Renderer usato solo in manutenzione; nessuna dipendenza sul server. */
import { readFile, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const require=createRequire(import.meta.url);
const { Resvg }=require(process.env.ICON_RENDERER_MODULE || path.join(root,'work/icon-tools/node_modules/@resvg/resvg-js'));
for(const [source,target,size] of [
 ['app-icon.svg','app-icon-192.png',192],['app-icon.svg','app-icon-512.png',512],
 ['app-icon-maskable.svg','app-icon-maskable-512.png',512],
 ['app-icon-maskable.svg','apple-touch-icon.png',180],['app-icon.svg','favicon-32.png',32]
]) {
 const svg=await readFile(path.join(root,'public/icons',source));
 const png=new Resvg(svg,{fitTo:{mode:'width',value:size},font:{loadSystemFonts:false}}).render().asPng();
 await writeFile(path.join(root,'public/icons',target),png);
 console.log(target+': '+size+'×'+size+' · '+png.length+' byte');
}
