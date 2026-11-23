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
  assert.match(html, /Condizioni in laguna<\/span>/);
  assert.match(html, /<strong>Meteo lagunare<\/strong>/);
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
  assert.ok(script.includes("choices(hourSelect, hoursAvailable.map(n => [String(n), String(n) + ' ore']), '3');"));
});


test('admin assignment panel provides preview-and-copy action', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const script = readFileSync(join(process.cwd(), 'public', 'js', 'machine-assignments-ui.js'), 'utf8');
  assert.match(html, /id="machine-copy-previous"[^>]+hidden/);
  assert.match(script, /\/api\/machine-boats\/copy-previous/);
  assert.match(script, /preview\.eligibleCount/);
  assert.match(script, /role !== 'admin'/);
  assert.match(script, /askConfirm\(explanation, 'Copia assegnazioni'\)/);
});

test('design system condiviso senza cambiare le viste e con SVG navigazione', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const css = readFileSync(join(process.cwd(), 'public', 'css', 'unified-ui.css'), 'utf8');
  const sprite = readFileSync(join(process.cwd(), 'public', 'icons', 'sprite.svg'), 'utf8');
  const sw = readFileSync(join(process.cwd(), 'public', 'sw.js'), 'utf8');
  assert.match(html, /\/css\/unified-ui\.css/);
  assert.match(html, /class="ic brand-mark"[^>]*><use href="\/icons\/sprite\.svg#i-brand"/);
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
  assert.equal((html.match(/class="meteo-sources-details"/g) || []).length, 3);
  // I controlli esistenti devono conservare tutti i loro identificativi.
  for (const id of ['meteo-tab-visibilita','meteo-tab-vento','meteo-tab-altri',
    'schedule-tab-map','fleet-tab-reports','machine-copy-previous','btn-back']) {
    assert.ok(html.includes('id="' + id + '"'));
  }
});

test('notification center is connected, private and clearly configurable', () => {
  const html=readFileSync(join(process.cwd(),'public','index.html'),'utf8');
  const app=readFileSync(join(process.cwd(),'public','js','app.js'),'utf8');
  const ui=readFileSync(join(process.cwd(),'public','js','notifications-ui.js'),'utf8');
  const sw=readFileSync(join(process.cwd(),'public','sw.js'),'utf8');
  for(const id of ['btn-notifications','notification-count','modal-notifications',
    'notifications-list','notify-chat-scope','notify-replies','notify-machine','notify-admin',
    'notifications-push-enable','notifications-push-disable','notifications-save-settings']){
    assert.ok(html.includes('id="'+id+'"'), 'missing notification control '+id);
  }
  assert.match(app,/initNotifications\(/);
  assert.match(app,/setNotificationUser\(u\)/);
  assert.match(app,/unregisterPushDeviceForLogout/);
  assert.match(ui,/Notification.requestPermission\(\)/);
  assert.match(ui,/userVisibleOnly:\s*true/);
  assert.match(ui,/\/api\/notifications/);
  assert.match(sw,/addEventListener\('push'/);
  assert.match(sw,/showNotification/);
  assert.match(sw,/addEventListener\('notificationclick'/);
});


test('orientamento: compiti principali accessibili senza attraversare più schede', () => {
  const html = readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const app = readFileSync(join(process.cwd(), 'public', 'js', 'app.js'), 'utf8');
  for(const action of ['boat','discussion','machine','notification-settings']){
    assert.match(html, new RegExp('data-quick-action="'+action+'"'));
    assert.ok(app.includes("action==='"+action+"'"), 'Azione non collegata: '+action);
  }
  assert.match(html, /<nav id="quick-actions"[^>]+aria-label="Azioni rapide"/);
  assert.match(html, /<strong>Turni personali<\/strong>/);
  assert.match(html, /<strong>Imbarcazioni<\/strong>/);
  assert.match(html, /id="schedule-tab-assignments"[^>]*>[\s\S]*?Turni macchina<\/button>/);
  const favorites=app.slice(app.indexOf('function renderFavorites()'),app.indexOf('function selectedBoat()'));
  assert.match(favorites, /openView\('flotta'\)/);
  assert.doesNotMatch(favorites, /openView\('marea'\)/);
  assert.match(app, /quick-actions'\)\.hidden=Boolean\(active\)/);
});

test('menu account: azioni secondarie non affollano la barra principale', () => {
  const html=readFileSync(join(process.cwd(), 'public', 'index.html'), 'utf8');
  const app=readFileSync(join(process.cwd(), 'public', 'js', 'app.js'), 'utf8');
  const style=readFileSync(join(process.cwd(), 'public', 'css', 'unified-ui.css'), 'utf8');
  const sprite=readFileSync(join(process.cwd(), 'public', 'icons', 'sprite.svg'), 'utf8');
  const top=html.slice(html.indexOf('<header class="top-nav surface">'),html.indexOf('</header>'));
  assert.match(top, /id="btn-home"/);
  assert.match(top, /id="btn-account-menu"[^>]+aria-expanded="false"/);
  assert.match(top, /id="account-menu"[^>]+hidden/);
  for(const id of ['btn-guide','btn-install','btn-theme','btn-profile','btn-logout']){
    assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
    const index=top.indexOf('id="'+id+'"');
    assert.ok(index>top.indexOf('id="account-menu"'),id+' deve essere nel menu');
  }
  assert.ok(sprite.includes('id="i-menu"'));
  assert.match(style,/\.account-menu\[hidden\]/);
  assert.match(style,/\.quick-action\s*\{/);
  assert.match(style,/\.quick-action:focus-visible/);
  assert.match(style,/min-height:44px/);
  assert.match(app,/event\.key==='Escape'&&!accountMenu\.hidden/);
  assert.match(app,/setAccountMenu\(false,true\)/);
});
