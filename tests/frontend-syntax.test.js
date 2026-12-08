import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// Prevent one syntax error in an imported browser module from disabling
// the entire authenticated Intranet (navigation, panels and buttons).
test('all frontend JavaScript modules parse without syntax errors', () => {
  const directory = join(process.cwd(), 'public', 'js');
  const files = readdirSync(directory).filter(name => name.endsWith('.js'));
  assert.ok(files.length > 0, 'No frontend JS files found');
  for (const name of files) {
    const file = join(directory, name);
    const result = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
    assert.equal(result.status, 0, `Invalid syntax in ${name}: ${result.stderr || result.stdout}`);
  }
});

test('dashboard Meteo has two independent measurement rows and valid SVG references', () => {
  const root = process.cwd();
  const html = readFileSync(join(root, 'public', 'index.html'), 'utf8');
  const script = readFileSync(join(root, 'public', 'js', 'visibility.js'), 'utf8');
  const sprite = readFileSync(join(root, 'public', 'icons', 'sprite.svg'), 'utf8');
  assert.match(html, /Meteo lagunare<\/span>/);
  assert.doesNotMatch(html, /<strong>Visibilità · Vento<\/strong>/, 'One blue title, no duplicate black title');
  for (const kind of ['vis', 'wind']) {
    for (const suffix of ['station', 'value', 'time']) {
      assert.match(html, new RegExp('id="home-meteo-' + kind + '-' + suffix + '"'));
      assert.match(script, new RegExp('home-meteo-' + kind));
    }
  }
  for (const icon of ['i-meteo-visibility', 'i-meteo-wind']) {
    assert.ok(sprite.includes('id="' + icon + '"'));
    assert.ok(html.includes('/icons/sprite.svg#' + icon));
  }
  assert.ok(script.includes('5_000'), 'Preview must rotate every five seconds');
});

test('meteo updates on new samples or at least once every five minutes', () => {
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'visibility.js'), 'utf8');
  assert.match(script, /const FORCE_REFRESH_MS = 5 \* 60_000/);
  assert.match(script, /signature !== previous/);
  assert.match(script, /now - lastDrawnAt >= FORCE_REFRESH_MS/);
  assert.match(script, /refreshMeteoHistory\(true\)/);
});

test('le schede sensore aprono lo storico senza pulsanti annidati', () => {
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'visibility.js'), 'utf8');
  assert.match(script, /card\.setAttribute\('role', 'button'\)/);
  assert.match(script, /card\.tabIndex = 0/);
  assert.match(script, /card\.addEventListener\('click', open\)/);
  assert.match(script, /event\.key !== 'Enter' && event\.key !== ' '/);
  assert.doesNotMatch(script, /el\('button', 'meteo-history-open'/);
});

test('visibilità e vento METAR LIPZ presenti nelle scelte per storico', () => {
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'meteo-history-ui.js'), 'utf8');
  const config = script.slice(script.indexOf('const config = '), script.indexOf('const measures = '));
  assert.match(config, /visibilita:[^\n]+LIPZ · Marco Polo/);
  assert.match(config, /vento:[^\n]+LIPZ · Marco Polo/);
});

test('home order: Marea immediately followed by Meteo lagunare', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const home = html.slice(html.indexOf('<div id="dashboard"'), html.indexOf('<div id="view-toolbar"'));
  const order = [...home.matchAll(/data-open-view="([^"]+)"/g)].map(match => match[1]);
  assert.deepEqual(order.slice(0, 2), ['marea', 'visibilita']);
  assert.equal(order.filter(value => value === 'visibilita').length, 1);
});

test('historical meteo opens with 3 hour chart without reducing 48 hour retention', () => {
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'meteo-history-ui.js'), 'utf8');
  assert.ok(script.includes('const hoursAvailable = [3, 6, 12, 24, 48];'));
  assert.match(script, /hours: 3,\s*mode: 'chart'/);
  assert.ok(script.includes("choices(hourSelect,hoursAvailable.map(n=>[String(n),String(n)+' ore']),String(state[key].hours));"));
  assert.match(script,/setupChoicePicker\(select\.id\)/);
});


test('admin assignment panel provides preview-and-copy action', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'machine-assignments-ui.js'), 'utf8');
  assert.match(html, /id="machine-copy-previous"[^>]+hidden/);
  assert.match(script, /\/api\/machine-boats\/copy-previous/);
  assert.match(script, /preview\.eligibleCount/);
  assert.match(script, /if \(!may\('copy'\)\) return;/);
  assert.match(script, /current\?\.permissions\?\.\[a\]/);
  assert.match(script, /askConfirm\(explanation, 'Copia assegnazioni'\)/);
});

test('design system condiviso senza cambiare le viste e con SVG navigazione', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const css = readFileSync(join(process.cwd(), 'public', 'css', 'unified-ui.css'), 'utf8');
  const sprite = readFileSync(join(process.cwd(), 'public', 'icons', 'sprite.svg'), 'utf8');
  const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');
  assert.match(html, /\/css\/unified-ui\.css/);
  assert.match(html, /class="app-brand-icon"[^>]*src="\/icons\/app-icon\.svg\?v=\d+"/);
  for (const id of ['i-brand', 'i-chat', 'i-map', 'i-list', 'i-chart', 'i-edit', 'i-copy']) {
    assert.ok(sprite.includes('id="' + id + '"'), 'SVG simbolo mancante ' + id);
  }
  for (const marker of ['.top-nav .nav-brand', '.app-view.surface',
    '.app-view .schedule-tabs', '.app-view .fleet-tabs', '.app-view .shift-panes']) {
    assert.ok(css.includes(marker), 'Stile condiviso mancante ' + marker);
  }
  assert.match(css, /min-height:\s*44px/);
  assert.match(css, /focus-visible/);
  assert.match(sw, /unified-ui\.css/);
  // The three source groups are now in a single native consultation dialog.
  const sourceDialog=html.match(/<dialog id="meteo-sources-dialog"[\s\S]*?<\/dialog>/)?.[0];
  assert.ok(sourceDialog);
  assert.match(sourceDialog, /data-managed-detail/);
  assert.equal((sourceDialog.match(/class="meteo-source-foot"/g)||[]).length,3);
  assert.match(sourceDialog, /id="meteo-check-time"/);
  assert.equal((html.match(/data-detail-dialog="meteo-sources-dialog"/g)||[]).length,1);
  assert.doesNotMatch(html,/<details id="meteo-history-/);
  for(const id of ['meteo-history-visibilita','meteo-history-vento','meteo-history-altri'])
    assert.match(html,new RegExp('<section id="'+id+'"[^>]*hidden'));
  const ord=readFileSync(join(process.cwd(),'src/views/ordinanze.html'),'utf8');
  for(const [markup,id] of [[html,'meteo-sources-dialog'],[html,'tide-sources-dialog'],[ord,'ordinances-sources-dialog']]){
    const button=markup.match(new RegExp('<button[^>]*data-detail-dialog="'+id+'"[^>]*>[\\s\\S]*?<\\/button>'))?.[0];
    assert.ok(button,id);assert.match(button,/#i-external/);assert.match(button,/Fonti e aggiornamento/);
  }
  // I controlli esistenti devono conservare tutti i loro identificativi.
  for (const id of ['meteo-tab-visibilita','meteo-tab-vento','meteo-tab-altri',
    'schedule-tab-map','fleet-tab-reports','machine-copy-previous','btn-back']) {
    assert.ok(html.includes('id="' + id + '"'));
  }
});


test('icone PWA locali con PNG correttamente dimensionati e variante maskable distinta',()=>{
  const manifest=JSON.parse(readFileSync(join(process.cwd(),'public/manifest.webmanifest'),'utf8'));
  assert.equal(manifest.id,manifest.start_url);
  for(const icon of manifest.icons) {
    const bytes=readFileSync(join(process.cwd(),'public',icon.src.split('?')[0]));
    if(icon.type==='image/png')assert.equal(bytes.readUInt32BE(16)+'x'+bytes.readUInt32BE(20),icon.sizes);
    assert.doesNotMatch(icon.src,/^https?:/);
  }
  assert.ok(manifest.icons.some(icon=>icon.purpose==='maskable' && icon.type==='image/png' && icon.sizes==='512x512'));
});


test('Ferie restano selezionabili nel Calendario personale, non nei Cambi',()=>{
 const html=readFileSync(join(process.cwd(),'public','index.html'),'utf8');
 const personal=html.match(/<select id="shift-kind">([\s\S]*?)<\/select>/)?.[1];
 const swaps=html.match(/<select id="swap-kind"[^>]*>([\s\S]*?)<\/select>/)?.[1];
 assert.ok(personal&&swaps);assert.match(personal,/<option value="vacation">Ferie<\/option>/);assert.doesNotMatch(swaps,/value="vacation"/);
 const ui=readFileSync(join(process.cwd(),'public','js','shifts-ui.js'),'utf8');assert.match(ui,/\['vacation_days', 'Ferie'\]/);
});

test('navigazione senza doppioni, esportazione contestuale e simboli uniformi',()=>{
 const html=readFileSync(join(process.cwd(),'public/index.html'),'utf8'),sprite=readFileSync(join(process.cwd(),'public/icons/sprite.svg'),'utf8'),ui=readFileSync(join(process.cwd(),'public/js/shift-swaps-ui.js'),'utf8');
 for(const id of ['btn-discussions','btn-cambi','swap-settings','swap-settings-modal','menu-swap-actions'])assert.ok(!html.includes('id="'+id+'"'),id);
 for(const id of ['home-cambi','fleet-tab-reports','home-discussion-unread','home-swap-actions','swap-export','btn-admin','btn-notifications'])assert.ok(html.includes('id="'+id+'"'),id);
 assert.match(html,/<button id="home-cambi"[^\n]*#i-exchange/);
 assert.match(html,/<span><svg[^\n]*#i-repeat/);
 assert.match(ui,/\$\('export-wrap'\)\.hidden=tab!=='mine'/);
 const symbols=[...sprite.matchAll(/<symbol\b[^>]*>[\s\S]*?<\/symbol>/g)];assert.ok(symbols.length>=56);
 for(const [symbol] of symbols){assert.match(symbol,/viewBox="0 0 24 24"/);for(const [,width] of symbol.matchAll(/stroke-width="([^"]+)"/g))assert.equal(width,'1.8');}
 assert.equal(new Set(symbols.map(([s])=>s.match(/id="([^"]+)"/)[1])).size,symbols.length);
});

test('le assegnazioni condividono una sola istanza del modulo e dello stato dei permessi',()=>{
 const dir=join(process.cwd(),'public','js');
 const imports=['app.js','schedule-ui.js'].map(name=>readFileSync(join(dir,name),'utf8').match(/from ['"]\.\/machine-assignments-ui\.js(\?[^'"]*)?['"]/)?.[0]);
 assert.ok(imports.every(Boolean));assert.equal(imports[0],imports[1]);
});
