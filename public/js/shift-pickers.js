import { formatMonthPeriod, formatMonthName } from './date-format.js?v=2';
// Mostra le date italiane; l'API continua a ricevere ISO AAAA-MM-GG.
const pad = number => String(number).padStart(2, '0');
export const toIsoDate = value => {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value || '');
  const isoValue = match ? `${match[3]}-${match[2]}-${match[1]}` : value;
  const candidate = new Date(`${isoValue}T12:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(isoValue || '') && !Number.isNaN(candidate.valueOf()) && candidate.toISOString().slice(0, 10) === isoValue ? isoValue : '';
};
export const formatDate = value => { const isoValue = toIsoDate(value); return isoValue ? `${isoValue.slice(8, 10)}/${isoValue.slice(5, 7)}/${isoValue.slice(0, 4)}` : ''; };
const dateFor = value => { const normalized = toIsoDate(value); return normalized ? new Date(`${normalized}T12:00:00Z`) : new Date(); };
const iso = date => date.toISOString().slice(0, 10);
function button(label, action, className = '') {
  const element = document.createElement('button'); element.type = 'button'; element.textContent = label;
  element.className = className; element.addEventListener('click', action); return element;
}
function icon(name, extraClass = '') {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', `ic sm ${extraClass}`.trim());
  svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
  use.setAttribute('href', `/icons/sprite.svg#i-${name}`);
  svg.append(use);
  return svg;
}
export function setupShiftPickers(fields = [['shift-date', 'date'], ['shift-until', 'date'], ['shift-start', 'time'], ['shift-end', 'time'], ['shift-paid', 'duration']]) {
  const all = [];
  const closeAll = () => { for (const item of all) { item.popup.hidden = true; item.trigger.setAttribute('aria-expanded', 'false'); } };
  for (const [id, kind] of fields) {
    const input = document.getElementById(id);
    if(!input||input.closest('.shift-picker-wrap'))continue;
    input.type = 'text'; input.autocomplete = 'off'; input.inputMode = 'numeric';
    input.removeAttribute('maxlength');
    input.addEventListener('input',event=>{
      if(event.isComposing)return;
      const previous=input.value;
      if(kind==='date'){
        if(/^\d{4}-\d{2}-\d{2}$/.test(previous)){input.value=formatDate(previous)||previous;return;}
        if(!/^\d{0,2}(?:\/\d{0,2}(?:\/\d{0,4})?)?$/.test(previous)&&/^\d{1,8}$/.test(previous)){
          input.value=[previous.slice(0,2),previous.slice(2,4),previous.slice(4)].filter(Boolean).join('/');
        }else if(/^\d{2}\/\d{3,6}$/.test(previous)){
          const d=previous.replace('/','');input.value=d.slice(0,2)+'/'+d.slice(2,4)+'/'+d.slice(4);
        }
      }else if(/^\d{3,4}$/.test(previous))input.value=previous.slice(0,2)+':'+previous.slice(2);
    });
    input.addEventListener('blur',()=>{if(kind!=='date'&&/^\d:[0-5]\d$/.test(input.value))input.value='0'+input.value;});
    input.pattern = kind === 'date' ? '(?:0[1-9]|[12][0-9]|3[01])/(?:0[1-9]|1[0-2])/\\d{4}' : '(?:[01]\\d|2[0-3]):[0-5]\\d';
    input.placeholder = kind === 'date' ? 'GG/MM/AAAA' : kind==='duration'&&id==='shift-paid'?'Automatiche':'HH:MM';
    if (kind === 'date' && input.value) input.value = formatDate(input.value);
    const wrapper = document.createElement('div'); wrapper.className = 'shift-picker-wrap';
    input.parentNode.insertBefore(wrapper, input); wrapper.append(input);
    const trigger = button('', () => {
      if(input.disabled||input.readOnly)return;
      const opening = popup.hidden; document.querySelectorAll('.shift-picker-popup:not([hidden])').forEach(p=>{p.hidden=true;p.parentElement.querySelector('.shift-picker-trigger')?.setAttribute('aria-expanded','false');}); closeAll(); popup.hidden = !opening;
      trigger.setAttribute('aria-expanded', String(opening));
      if (opening) {
        const match = /^(\d{2}):(\d{2})$/.exec(input.value);
        if (kind !== 'date') { hour = match&&Number(match[1])<24?Number(match[1]):0; minute=match&&Number(match[2])<60?Number(match[2]):0; }
        if (kind === 'date') shown = dateFor(input.value);
        render();
        popup.querySelector('[aria-current="date"], .shift-picker-time[aria-pressed="true"], .shift-picker-day')?.focus();
      }
    }, 'shift-picker-trigger');
    trigger.append(icon(kind === 'date' ? 'calendar' : 'clock'));
    trigger.setAttribute('aria-label', kind === 'date' ? 'Apri calendario' : kind==='duration'?'Apri scelta durata':'Apri scelta orario');
    trigger.title = kind === 'date' ? 'Apri calendario' : kind==='duration'?'Apri scelta durata':'Apri scelta orario';
    trigger.setAttribute('aria-expanded', 'false');
    trigger.setAttribute('aria-controls', `picker-${id}`);
    const popup = document.createElement('div'); popup.className = 'shift-picker-popup'; popup.hidden = true;
    popup.id = `picker-${id}`; popup.setAttribute('role', 'group');
    popup.setAttribute('aria-label', kind === 'date' ? 'Scelta data' : 'Scelta ora e minuti');
    popup.addEventListener('click', event => event.stopPropagation());
    wrapper.append(trigger, popup); all.push({ popup, trigger, wrapper });
    const sync=()=>{trigger.disabled=input.disabled||input.readOnly;if(trigger.disabled){popup.hidden=true;trigger.setAttribute('aria-expanded','false');}};
    new MutationObserver(sync).observe(input,{attributes:true,attributeFilter:['disabled','readonly']});sync();
    let shown = dateFor(input.value), hour = 0, minute = 0;
    const commit = value => { input.value = kind === 'date' ? formatDate(value) : value; if(kind==='duration')input.dispatchEvent(new Event('input', { bubbles: true })); input.dispatchEvent(new Event('change', { bubbles: true })); closeAll(); if(trigger.isConnected&&trigger.getClientRects().length&&!trigger.disabled)trigger.focus({preventScroll:true}); };
    const render = () => {
      popup.replaceChildren();
      if (kind === 'date') {
        const header = document.createElement('div'); header.className = 'shift-picker-head';
        const title = document.createElement('strong'); title.textContent = id.startsWith('swap-')?formatMonthName(iso(shown),{heading:true}):formatMonthPeriod(iso(shown));
        const move = delta => { shown.setUTCDate(1); shown.setUTCMonth(shown.getUTCMonth() + delta); render(); };
        const previous = button('', () => move(-1), 'shift-picker-arrow');
        const next = button('', () => move(1), 'shift-picker-arrow');
        previous.append(icon('back')); next.append(icon('back', 'shift-picker-next-icon'));
        previous.setAttribute('aria-label', 'Mese precedente'); next.setAttribute('aria-label', 'Mese successivo');
        header.append(previous, title, next);
        popup.append(header);
        const compact=(id.startsWith('swap-')&&matchMedia('(max-width: 390px)').matches)||matchMedia('(max-width: 340px)').matches;
        const grid = document.createElement('div'); grid.className = 'shift-picker-calendar'+(compact?' swap-picker-list':'');
        if(!compact)for (const name of ['L', 'M', 'M', 'G', 'V', 'S', 'D']) { const label = document.createElement('span'); label.textContent = name; grid.append(label); }
        const first = new Date(Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth(), 1, 12));
        const offset = (first.getUTCDay() + 6) % 7;
        if(!compact)for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
        const days = new Date(Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth() + 1, 0, 12)).getUTCDate();
        for (let day = 1; day <= days; day++) {
          const value = `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(day)}`;
          const label=compact?new Intl.DateTimeFormat('it-IT',{weekday:'long',day:'numeric',month:'long',timeZone:'UTC'}).format(new Date(value+'T12:00:00Z')).toLocaleLowerCase('it-IT'):String(day);
          const cell = button(label, () => commit(value), 'shift-picker-day');
          cell.setAttribute('aria-label', formatDate(value));
          if (toIsoDate(input.value) === value) cell.setAttribute('aria-current', 'date');
          grid.append(cell);
        }
        popup.append(grid);
      } else {
        const title = document.createElement('strong'); title.textContent = `${kind==='duration'?'Durata':'Ora'} ${pad(hour)}:${pad(minute)}`; popup.append(title);
        const columns = document.createElement('div'); columns.className = 'shift-picker-time-columns';
        const commitButton = button(`Imposta ${pad(hour)}:${pad(minute)}`, () => commit(`${pad(hour)}:${pad(minute)}`), 'shift-picker-commit');
        for (const [heading, values, selected, part] of [
          ['Ore', Array.from({ length: 24 }, (_, i) => i), hour, 'hour'],
          ['Minuti', Array.from({ length: 60 }, (_, i) => i), minute, 'minute']
        ]) {
          const column = document.createElement('div'); column.className = 'shift-picker-time-column';
          const label = document.createElement('strong'); label.className = 'shift-picker-label'; label.textContent = heading;
          const grid = document.createElement('div'); grid.className = 'shift-picker-times';
          grid.setAttribute('role', 'group'); grid.setAttribute('aria-label', heading);
          for (const value of values) {
            const cell = button(pad(value), () => {
              if (part === 'hour') hour = value; else minute = value;
              grid.querySelectorAll('button').forEach(option => option.setAttribute('aria-pressed', String(option === cell)));
              title.textContent = `${kind==='duration'?'Durata':'Ora'} ${pad(hour)}:${pad(minute)}`;
              commitButton.textContent = `Imposta ${pad(hour)}:${pad(minute)}`;
            }, 'shift-picker-time');
            cell.setAttribute('aria-pressed', String(value === selected)); grid.append(cell);
          }
          column.append(label, grid); columns.append(column);
          requestAnimationFrame(() => {
            const chosen = grid.querySelector('[aria-pressed="true"]');
            if (chosen) grid.scrollTop = Math.max(0, chosen.offsetTop - grid.offsetTop - grid.clientHeight / 2);
          });
        }
        popup.append(columns, commitButton);
      }
    };
  }
  document.addEventListener('click', event => { if (!all.some(item => item.wrapper.contains(event.target))) closeAll(); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const opened = all.find(item => !item.popup.hidden);
    if (opened) { event.preventDefault();event.stopPropagation();closeAll(); opened.trigger.focus(); }
  });
  return closeAll;
}
