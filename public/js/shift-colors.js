// Palette persistita per codice: cambiare tema non riscrive i turni salvati.
// Foreground scelto mediante luminanza WCAG, non in base al nome del colore.
export const SHIFT_COLORS = [
  {id:'blue',label:'Blu',hex:'#c9e2ff'},
  {id:'green',label:'Verde',hex:'#bcebd6'},
  {id:'amber',label:'Ambra',hex:'#ffe1a8'},
  {id:'violet',label:'Viola',hex:'#dfd2ff'},
  {id:'rose',label:'Rosa',hex:'#ffd1e1'},
  {id:'slate',label:'Grigio',hex:'#dce3ed'}
];
export function colorPreferenceKey(kind,code) {
  return kind==='work' ? 'work:'+(String(code||'').trim().toUpperCase()||'TURNO LIBERO') : 'kind:'+kind;
}
export function validShiftColor(value) {
  return typeof value==='string' && (SHIFT_COLORS.some(color=>color.id===value) || /^#[a-f\d]{6}$/i.test(value));
}
export function setShiftColorValue(select,value) {
  const safe=validShiftColor(value)?value:'blue';
  if(safe.startsWith('#')){
    let option=select.querySelector('[data-custom-color]');
    if(!option){option=new Option();option.dataset.customColor='true';select.append(option);}
    option.value=safe;option.textContent='Personalizzato '+safe.toUpperCase();
  }
  select.value=safe;
}
export function luminance(hex) {
  const channels=hex.slice(1).match(/.{2}/g).map(c=>parseInt(c,16)/255)
    .map(c=>c<=.04045?c/12.92:((c+.055)/1.055)**2.4);
  return channels[0]*.2126+channels[1]*.7152+channels[2]*.0722;
}
export function contrast(a,b) {
  const values=[luminance(a),luminance(b)].sort((x,y)=>y-x);
  return (values[0]+.05)/(values[1]+.05);
}
export function shiftColor(id) {
  const color=typeof id==='string' && /^#[a-f\d]{6}$/i.test(id)
    ? {id,label:'Personalizzato',hex:id.toLowerCase()} : SHIFT_COLORS.find(item=>item.id===id)||SHIFT_COLORS[0];
  const ink='#10243a',foreground=contrast(color.hex,ink)>=4.5?ink:contrast(color.hex,'#ffffff')>=4.5?'#ffffff':'#000000';
  return {...color,foreground};
}
export function applyShiftColor(node,id) {
  const color=shiftColor(id);
  node.style.setProperty('--shift-fill',color.hex);
  node.style.setProperty('--shift-ink',color.foreground);
}
export function initShiftPalette(select,host,preferences=()=>[]) {
  host.setAttribute('role','group');host.setAttribute('aria-label','Colore del turno');
  let quickSignature='';
  const refresh=()=>{
    const saved=preferences(),recent=saved.slice(0,3),frequent=[...saved].sort((a,b)=>b.uses-a.uses);
    const quick=[...new Set([...recent,...frequent].map(item=>item.color))].slice(0,6);
    // Keep the selected color visible even if it is not among the six
    // recent/frequent colors. The palette retains the same maximum size.
    if(quick.length&&validShiftColor(select.value)&&!quick.includes(select.value)){
      if(quick.length===6)quick.pop();quick.push(select.value);
    }
    const colors=quick.length?quick.map(id=>({...shiftColor(id),id})):
      validShiftColor(select.value)&&!SHIFT_COLORS.some(c=>c.id===select.value)?
        [...SHIFT_COLORS.slice(0,5),shiftColor(select.value)]:SHIFT_COLORS;
    const signature=colors.map(item=>item.id).join(',');
    if(signature!==quickSignature){
      quickSignature=signature;host.querySelectorAll('[data-color]').forEach(button=>button.remove());
      for(const color of colors){
        const button=document.createElement('button');button.type='button';button.className='shift-color-swatch';button.dataset.color=color.id;
        button.setAttribute('aria-label',color.label+' '+color.hex.toUpperCase());button.title=color.label+' '+color.hex.toUpperCase();
        button.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-check"/></svg>';applyShiftColor(button,color.id);
        button.addEventListener('click',()=>{setShiftColorValue(select,color.id);select.dispatchEvent(new Event('change',{bubbles:true}));});
        host.insertBefore(button,host.querySelector('[data-custom-trigger]'));
      }
    }
    host.querySelectorAll('button[data-color]').forEach(button=>{
    const checked=button.dataset.color===select.value;
    button.setAttribute('aria-pressed',String(checked));
    const svg=button.querySelector('svg');if(svg)svg.toggleAttribute('hidden',!checked);
  });const label=host.querySelector('[data-custom-trigger] span');if(label)label.textContent=select.value.startsWith('#')?'Personalizzato '+select.value.toUpperCase():'Altro colore';};
  const custom=document.createElement('button');custom.type='button';custom.className='btn btn-secondary';
  custom.dataset.customTrigger='true';
  custom.innerHTML='<svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-palette"/></svg><span>Altro colore</span>';
  custom.setAttribute('aria-haspopup','dialog');custom.addEventListener('click',()=>openColorDialog(select,refresh));host.append(custom);
  select.addEventListener('change',refresh);
  refresh();return refresh;
}

// An owned, keyboard-accessible palette: no OS-dependent color dialog, no
// external library. Only opaque #RRGGBB values cross the server boundary.
export const STANDARD_HEX=[
 '#ffffff','#dce3ed','#9aa6b5','#485465','#101820',
 '#ffe0df','#ffada8','#ee655f','#b42318','#701c20',
 '#ffe8d6','#ffc394','#f08a35','#bb5810','#793811',
 '#fff6cc','#ffe580','#ffd024','#a47a00','#665000',
 '#f0f5cc','#d8e889','#b4cb35','#718915','#424f0e',
 '#d9f2df','#a1dbb1','#50b777','#167347','#10492e',
 '#d4f4eb','#92dfcb','#36b7a2','#147e70','#0c514a',
 '#d7f4fa','#9cdce9','#35b8d4','#177d99','#105269',
 '#dceaff','#a8caff','#6599ef','#285fc1','#1a3675',
 '#ece1ff','#cfb1f1','#a77ad9','#7543a8','#482b69',
 '#ffe1ef','#f5afd1','#df70ad','#ad357c','#6e2755',
 '#f3e7dd','#d9b99b','#b48a68','#815c3e','#503c2c'
];
let colorDialog;
export function openColorDialog(select,onApplied){
  colorDialog?.remove();
  colorDialog=document.createElement('div');colorDialog.className='modal-overlay';colorDialog.hidden=true;
  colorDialog.innerHTML='<section class="modal-body surface color-dialog" role="dialog" aria-modal="true" aria-labelledby="color-dialog-title"><div class="modal-header"><h2 id="color-dialog-title">Colore del turno</h2><button type="button" class="ibtn" aria-label="Chiudi scelta colore"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-close"/></svg></button></div><p class="muted">Scegli un colore o inserisci il codice esadecimale. Il testo si adatta automaticamente.</p><div class="standard-color-grid" role="group" aria-label="Colori standard"></div><div class="field"><label for="shift-custom-hex">Esadecimale</label><input id="shift-custom-hex" type="text" maxlength="7" spellcheck="false" autocomplete="off" placeholder="#2D6CDF" aria-describedby="color-format-help"></div><p id="color-format-help" class="muted">Formato #RRGGBB · sei cifre da 0 a 9 e da A a F</p><div class="color-preview"><svg class="ic" aria-hidden="true"><use href="/icons/sprite.svg#i-repeat"/></svg><strong>Anteprima turno</strong></div><p class="color-contrast-note muted" role="status"></p><div class="shift-form-actions"><button class="btn btn-primary" type="button" data-apply-color>Applica colore</button><button class="btn btn-secondary" type="button" data-cancel-color>Annulla</button></div></section>';
  const field=colorDialog.querySelector('input'),preview=colorDialog.querySelector('.color-preview');
  const apply=colorDialog.querySelector('[data-apply-color]'),note=colorDialog.querySelector('.color-contrast-note');
  const refresh=()=>{
    const valid=/^#[a-f\d]{6}$/i.test(field.value);
    apply.disabled=!valid;field.setAttribute('aria-invalid',String(!valid));
    if(valid){const color=shiftColor(field.value);applyShiftColor(preview,field.value);note.textContent='Contrasto testo/sfondo '+contrast(color.hex,color.foreground).toFixed(1)+':1 · WCAG AA';}
    else note.textContent='Completa un codice esadecimale valido.';
    colorDialog.querySelectorAll('[data-hex]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.hex===field.value.toLowerCase())));
  };
  const grid=colorDialog.querySelector('.standard-color-grid');
  for(const hex of STANDARD_HEX){
    const button=document.createElement('button');button.type='button';button.className='standard-color';button.dataset.hex=hex;
    button.setAttribute('aria-label',hex.toUpperCase());button.title=hex.toUpperCase();applyShiftColor(button,hex);
    button.addEventListener('click',()=>{field.value=hex.toUpperCase();refresh();});grid.append(button);
  }
  const returnFocus=document.activeElement;
  const close=()=>{colorDialog.hidden=true;returnFocus?.focus();};
  colorDialog.querySelector('.ibtn').addEventListener('click',close);colorDialog.querySelector('[data-cancel-color]').addEventListener('click',close);
  colorDialog.addEventListener('keydown',event=>{if(event.key==='Escape'){event.preventDefault();close();}if(event.key==='Enter' && event.target===field && !apply.disabled){event.preventDefault();apply.click();}});
  apply.addEventListener('click',()=>{
    if(apply.disabled)return;setShiftColorValue(select,field.value.toLowerCase());select.dispatchEvent(new Event('change',{bubbles:true}));onApplied();close();
  });
  field.addEventListener('input',refresh);field.value=shiftColor(select.value).hex.toUpperCase();refresh();
  document.body.append(colorDialog);colorDialog.hidden=false;
}
