// Selettori accessibili disegnati dall'app; il valore resta un ISO date/HH:mm.
const pad = number => String(number).padStart(2, '0');
const dateFor = value => { const candidate = new Date(`${value}T12:00:00Z`); return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(candidate.valueOf()) && candidate.toISOString().slice(0, 10) === value ? candidate : new Date(); };
const iso = date => date.toISOString().slice(0, 10);
function button(label, action, className = '') {
  const element = document.createElement('button'); element.type = 'button'; element.textContent = label;
  element.className = className; element.addEventListener('click', action); return element;
}
export function setupShiftPickers() {
  const all = [];
  const closeAll = () => { for (const item of all) { item.popup.hidden = true; item.trigger.setAttribute('aria-expanded', 'false'); } };
  for (const [id, kind] of [['shift-date', 'date'], ['shift-until', 'date'], ['shift-start', 'time'], ['shift-end', 'time']]) {
    const input = document.getElementById(id);
    input.type = 'text'; input.autocomplete = 'off'; input.inputMode = 'numeric';
    input.pattern = kind === 'date' ? '\\d{4}-\\d{2}-\\d{2}' : '(?:[01]\\d|2[0-3]):[0-5]\\d';
    input.placeholder = kind === 'date' ? 'AAAA-MM-GG' : 'HH:MM';
    const wrapper = document.createElement('div'); wrapper.className = 'shift-picker-wrap';
    input.parentNode.insertBefore(wrapper, input); wrapper.append(input);
    const trigger = button(kind === 'date' ? 'Calendario' : 'Orario', () => {
      const opening = popup.hidden; closeAll(); popup.hidden = !opening;
      trigger.setAttribute('aria-expanded', String(opening));
      if (opening) {
        const match = /^(\d{2}):(\d{2})$/.exec(input.value);
        if (kind === 'time' && match) { hour = Number(match[1]); minute = Number(match[2]); }
        render();
      }
    }, 'shift-picker-trigger');
    trigger.setAttribute('aria-label', kind === 'date' ? 'Apri calendario' : 'Apri scelta orario');
    trigger.setAttribute('aria-expanded', 'false');
    const popup = document.createElement('div'); popup.className = 'shift-picker-popup'; popup.hidden = true;
    popup.addEventListener('click', event => event.stopPropagation());
    wrapper.append(trigger, popup); all.push({ popup, trigger, wrapper });
    let shown = dateFor(input.value), hour = 0, minute = 0;
    const commit = value => { input.value = value; input.dispatchEvent(new Event('change', { bubbles: true })); closeAll(); input.focus(); };
    const render = () => {
      popup.replaceChildren();
      if (kind === 'date') {
        shown = dateFor(input.value || iso(shown));
        const header = document.createElement('div'); header.className = 'shift-picker-head';
        const title = document.createElement('strong'); title.textContent = shown.toLocaleDateString('it-IT', { timeZone: 'UTC', month: 'long', year: 'numeric' });
        header.append(button('←', () => { shown.setUTCMonth(shown.getUTCMonth() - 1); input.value = ''; render(); }, 'shift-picker-arrow'), title,
          button('→', () => { shown.setUTCMonth(shown.getUTCMonth() + 1); input.value = ''; render(); }, 'shift-picker-arrow'));
        popup.append(header);
        const grid = document.createElement('div'); grid.className = 'shift-picker-calendar';
        for (const name of ['L', 'M', 'M', 'G', 'V', 'S', 'D']) { const label = document.createElement('span'); label.textContent = name; grid.append(label); }
        const first = new Date(Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth(), 1, 12));
        const offset = (first.getUTCDay() + 6) % 7;
        for (let i = 0; i < offset; i++) grid.append(document.createElement('span'));
        const days = new Date(Date.UTC(shown.getUTCFullYear(), shown.getUTCMonth() + 1, 0, 12)).getUTCDate();
        for (let day = 1; day <= days; day++) {
          const value = `${shown.getUTCFullYear()}-${pad(shown.getUTCMonth() + 1)}-${pad(day)}`;
          const cell = button(String(day), () => commit(value), 'shift-picker-day');
          cell.setAttribute('aria-label', new Date(`${value}T12:00:00Z`).toLocaleDateString('it-IT', { timeZone: 'UTC', day: 'numeric', month: 'long', year: 'numeric' }));
          if (input.value === value) cell.setAttribute('aria-current', 'date');
          grid.append(cell);
        }
        popup.append(grid);
      } else {
        const title = document.createElement('strong'); title.textContent = `Ora ${pad(hour)}:${pad(minute)}`; popup.append(title);
        for (const [heading, values, selected, set] of [
          ['Ore', Array.from({ length: 24 }, (_, i) => i), hour, value => { hour = value; render(); }],
          ['Minuti', Array.from({ length: 12 }, (_, i) => i * 5), minute, value => { minute = value; render(); }]
        ]) {
          const label = document.createElement('div'); label.className = 'shift-picker-label'; label.textContent = heading; popup.append(label);
          const grid = document.createElement('div'); grid.className = 'shift-picker-times';
          for (const value of values) {
            const cell = button(pad(value), () => set(value), 'shift-picker-time');
            if (value === selected) cell.setAttribute('aria-pressed', 'true'); grid.append(cell);
          }
          popup.append(grid);
        }
        popup.append(button(`Imposta ${pad(hour)}:${pad(minute)}`, () => commit(`${pad(hour)}:${pad(minute)}`), 'shift-picker-commit'));
      }
    };
  }
  document.addEventListener('click', event => { if (!all.some(item => item.wrapper.contains(event.target))) closeAll(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closeAll(); });
}
