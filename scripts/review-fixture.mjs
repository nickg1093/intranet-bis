// Reproducible review server: disposable DB, synthetic users, no upstream or
// encrypted-store access. Bind to loopback only. Never import server.js here.
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const root=path.resolve(import.meta.dirname,'..');
process.env.NODE_ENV='test';process.env.CREW_CALENDAR_ENABLED='1';process.env.CREW_CALENDAR_APPROVED_VERSION='crew-calendar-v2';process.env.GITHUB_TOKEN='';process.env.GITHUB_DATA_REPO='';process.env.DATA_ENCRYPTION_KEY='';
process.env.JWT_SECRET='synthetic-local-review-fixture-only';
const tempDir=await mkdtemp(path.join(os.tmpdir(),'ali-review-'));process.env.DB_PATH=path.join(tempDir,'review.sqlite');
let instant=Date.parse('2026-11-24T09:00:00Z');const NativeDate=Date;
globalThis.Date=class extends NativeDate {constructor(...args){super(...(args.length?args:[instant]));}static now(){return NativeDate.now();}};
let qaDeliveredOtp=null;
if(process.env.QA_ASSISTED_OTP_FIXTURE==='1'){
 // Synthetic bridge, intercepted in-process. No email or external request is sent.
 process.env.GMAIL_BRIDGE_URL='https://mail-bridge.example.invalid/';
 process.env.GMAIL_BRIDGE_SECRET='synthetic-fixture-only';
}
globalThis.fetch=async(url,options)=>{
 if(process.env.QA_ASSISTED_OTP_FIXTURE==='1'&&String(url)==='https://mail-bridge.example.invalid/'&&options?.method==='POST'){
  const body=JSON.parse(options.body);
  if(body.secret==='synthetic-fixture-only'&&body.email==='mailokqa142@example.invalid'&&body.type==='REGISTER'){
   qaDeliveredOtp=body.code;
   return new Response(JSON.stringify({ok:true}),{status:200,headers:{'Content-Type':'application/json'}});
  }
 }
 throw Error('External sources disabled in review fixture');
};
const {default:db}=await import('../src/config/database.js');
const {default:bcrypt}=await import('bcryptjs');
const {policies,policyHash}=await import('../src/services/privacy.js');
const {reminderVersions}=await import('../src/services/reminder-preferences.js');
const {recordSwapConsent,swapPolicy,swapPolicyHash}=await import('../src/services/shift-swaps-privacy.service.js');
const {syncBoatsFromCsv}=await import('../src/services/boats-csv.js');
const {getDepartures}=await import('../src/services/gtfs.service.js');
const {transitAlerts}=await import('../src/services/schedule-transit.service.js');
const {machineContext}=await import('../src/services/machine-boat-bands.js');
// Baseline worktree may predate the band resolver; exercise the real new one on the candidate.
const machineResolver=await import('../src/services/machine-boat-plans.js').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&String(e.message).includes('machine-boat-plans.js'))return null;throw e;});
const {tideInternals}=await import('../src/services/tide.service.js');
const {default:express}=await import('express');
const {default:cookieParser}=await import('cookie-parser');
const {requireAuth}=await import('../src/middleware/auth.js');
const {default:app}=await import('../src/app.js');
// New collection is isolated from GitHub in browser review. Older baseline
// worktrees need not provide the new fixture.
const documentFixture=await import('./document-store-fixture.mjs').catch(e=>{if(e.code==='ERR_MODULE_NOT_FOUND'&&String(e.message).includes('document-store-fixture.mjs'))return null;throw e;});
if(documentFixture){const {setDocumentStoreForTest}=await import('../src/services/documents-store.js');const store=documentFixture.makeDocumentFixture().store;setDocumentStoreForTest(store);// Permission-only data must not change the order or counts in other browser audits.
if(process.env.QA_PERMISSION_FIXTURE==='1'){await store.upload(0,{title:'Bozza QA permessi',visible:false},documentFixture.PNG);await store.upload(1,{title:'Documento pubblico QA',visible:true},documentFixture.PNG);}}
await syncBoatsFromCsv(db,path.join(root,'resources/boats.csv'));
for(const [matricola,role,profession] of [['DEMO','admin','captain'],['DEMO2','member','sailor'],['DEMO3','member','captain'],['DEMO4','member','inspector'],['BOATQA','admin','captain'],['BOATREAD','member','sailor'],['FRESHQA','member','captain'],['QANOTIFY','admin','captain'],...Array.from({length:16},(_,i)=>['QA'+String(i+1).padStart(2,'0'),'admin','captain'])]){
  const user=db.prepare(`INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role)
    VALUES(?,'Utente','Dimostrazione',?,?,1,CURRENT_TIMESTAMP,?,?)`).run(matricola,matricola+'@example.invalid',bcrypt.hashSync('DemoPassword!8',4),profession,role).lastInsertRowid;
  if(matricola==='FRESHQA')continue;
  for(const [purpose,policy]of Object.entries(policies))db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)')
    .run(user,purpose,'accept',policy.version,policyHash(purpose),JSON.stringify(policy));
  if(['captain','sailor'].includes(profession))recordSwapConsent(Number(user),'accept',swapPolicy.version,swapPolicyHash);
  for(const [notice,version]of Object.entries(reminderVersions))db.prepare('INSERT INTO user_notice_preferences(user_id,notice_id,version) VALUES(?,?,?)').run(user,notice,version);
  if(matricola==='DEMO'||matricola.startsWith('QA')){
    for(const [date,code,kind,color]of [['2026-11-21','Ferie','vacation','#ffe580'],['2026-11-24','LAA1','work','#285fc1'],['2026-11-25','Riposo compensativo','comp_rest','#d9f2df']])
      db.prepare(`INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,color,series_id,note)
        VALUES(?,?,?,?,'06:00','12:30',?,?,?,'Nota privata dimostrativa')`).run(user,date,code,kind,kind==='work'?390:0,color,kind==='work'?'demo-series':null);
  }
}
for(const [matricola,nome,cognome,profession,code,start,end] of [
 ['CREWA','Mario','EsempioA','captain','LBA1','03:15','10:40'],
 ['CREWB','Andrea','EsempioB','sailor','LBA2','06:45','14:10'],
 ['CREWM','Luca','EsempioM','captain','LBA1','03:15','10:40'],
 ['CREWN','Paolo','EsempioN','sailor','LBA2','06:45','14:10']]){
 const id=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,'member')").run(matricola,nome,cognome,matricola+'@example.invalid',bcrypt.hashSync('DemoPassword!8',4),profession).lastInsertRowid;
 for(const [purpose,policy]of Object.entries(policies))db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,purpose,'accept',policy.version,policyHash(purpose),JSON.stringify(policy));
 for(const [notice,version]of Object.entries(reminderVersions))db.prepare('INSERT INTO user_notice_preferences(user_id,notice_id,version) VALUES(?,?,?)').run(id,notice,version);
 db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,'2026-11-24',?,'work',?,?,415,'Nota fixture privata')").run(id,code,start,end);
}
const user=db.prepare("SELECT id FROM users WHERE matricola='DEMO'").get().id;
if(process.env.QA_PERMISSION_FIXTURE==='1'){const reportUser=db.prepare("SELECT id FROM users WHERE matricola='DEMO4'").get().id;db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes) VALUES(?,'2026-11-25','QAMISSING','work','06:00','12:00',360)").run(reportUser);}
// I mandati sono espliciti nella fixture: l'approvazione ordinaria non li conferisce.

const boat=db.prepare("SELECT * FROM boats WHERE soglia_tronchetto BETWEEN 50 AND 89 LIMIT 1").get();
// A known test threshold for both lines. This modifies the disposable DB only.
db.prepare('UPDATE boats SET soglia_guglie=75 WHERE id=?').run(boat.id);
// Add a descriptive field only in the disposable DB, never to resources/boats.csv.
db.prepare('UPDATE boats SET attributes_json=? WHERE id=?').run(JSON.stringify([{key:'materiale',label:'Materiale',type:'text',unit:'',value:'Dato dimostrativo',visible:true}]),boat.id);
for(const machine of new Set(getDepartures('2026-11-24').trips.map(trip=>trip.machineShift).filter(Boolean)))
  db.prepare('INSERT INTO machine_boats(service_date,machine_code,boat_id,updated_by) VALUES(?,?,?,?)').run('2026-11-24',machine,boat.id,user);
let scenario={level:90,available:true},revision=1;
// Additional real-feed date is isolated from the older audit scenarios.
if(db.prepare("SELECT name FROM sqlite_master WHERE name='machine_operational_days'").get()){
 for(const machine of new Set(getDepartures('2026-12-06').trips.map(t=>t.machineShift).filter(Boolean)))db.prepare('INSERT INTO machine_boats(service_date,machine_code,boat_id,updated_by) VALUES(?,?,?,?)').run('2026-12-06',machine,boat.id,user);
 db.prepare('INSERT INTO boats(nome,portata_passeggeri,soglia_tronchetto,soglia_guglie) VALUES(?,100,100,100)').run('ZZ IMBARCAZIONE DIMOSTRATIVA CON DENOMINAZIONE MOLTO LUNGA');
}
function tide(){
  const now=scenario.transitNow??instant,value=scenario.level;
  const forecast=[2,8,14,20].map((hours,index)=>({time:new Date(now+hours*3600000),value:index%2?value-30:value+8,type:index%2?'min':'max'}));
  const anchors=[{time:new Date(now),value},...forecast];
  const observations=Array.from({length:24},(_,index)=>({time:new Date(now-(24-index)*15*60000).toISOString(),
    valore:Math.round(value-(24-index)*.625),tipo:'osservazione'}));
  observations.push({time:new Date(now-4*60000).toISOString(),valore:value,tipo:'osservazione'});
  const predictions=Array.from({length:72},(_,index)=>{const time=now+(index+1)*15*60000;
    return {time:new Date(time).toISOString(),valore:Math.round(tideInternals.interpolate(anchors,time)),tipo:'previsione'};});
  return {version:'review-'+revision,available:scenario.available,forecast_available:scenario.available,livello_attuale:scenario.available?value:null,
    updated_at:new Date(now-4*60000).toISOString(),checked_at:new Date(now).toISOString(),forecast_updated_at:new Date(now-3600000).toISOString(),
    forecast_covered_until:new Date(now+18*3600000).toISOString(),trend:{dir:'up',rate:2.5},source:'Dati simulati · fixture isolata',
    estremi:scenario.available?forecast.map(point=>({time:point.time.toISOString(),valore:point.value,tipo:point.type})):[],
    punti:scenario.available?[...observations,...predictions]:[]};
}
const fixture=express();fixture.use(express.json());fixture.use(cookieParser());
if(process.env.QA_GTFS_RECOVERY_FIXTURE==='1'){
 const {makeRecoveryFixture}=await import('../tests/fixtures/seasonal-recovery-fixture.js');const recovery=await makeRecoveryFixture();
 const {createSeasonalRecoveryRouter}=await import('../src/routes/seasonal-recovery.routes.js');
 fixture.use('/api/admin/seasonal-recovery',requireAuth,createSeasonalRecoveryRouter(recovery.service));
 fixture.get('/__qa/gtfs-recovery/state',requireAuth,(req,res)=>req.user.role==='admin'?res.json(recovery.state()):res.sendStatus(403));
}
if(process.env.QA_ASSISTED_OTP_FIXTURE==='1'){
 // Test-only loopback endpoint for the one synthetic successful-delivery case.
 fixture.get('/__qa/otp/delivered',(_req,res)=>qaDeliveredOtp?res.json({code:qaDeliveredOtp}):res.sendStatus(404));
}
fixture.get('/__qa/clock.js',(_req,res)=>res.type('js').send(`const NativeDate=Date;let instant=${instant};globalThis.__qaSetClock=value=>{instant=Number(value);};globalThis.Date=class extends NativeDate{constructor(...args){super(...(args.length?args:[instant]));}static now(){return instant;}};`));
fixture.put('/__qa/scenario',(req,res)=>{
  if(req.body.level!=null&&Number.isFinite(req.body.level))scenario.level=req.body.level;
  if(typeof req.body.available==='boolean')scenario.available=req.body.available;
  if(Number.isFinite(req.body.transitNow))scenario.transitNow=req.body.transitNow;
  revision++;res.json({scenario,revision});
});
fixture.put('/__qa/legacy-machine-change',requireAuth,(req,res)=>{
 if(req.user.role!=='admin')return res.sendStatus(403);
 const {service_date,machine_code,trip_id,stop_sequence,boat_id}=req.body;
 const anchor=machineContext(getDepartures(service_date),machine_code)?.options.find(o=>o.kind==='stop'&&o.trip_id===trip_id&&o.stop_sequence===stop_sequence);
 if(!anchor||!db.prepare('SELECT id FROM boats WHERE id=?').get(boat_id))return res.sendStatus(400);
 db.prepare('INSERT INTO machine_boat_changes(service_date,machine_code,from_second,boat_id,anchor_kind,trip_id,stop_sequence,stop_id,anchor_time,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)').run(service_date,machine_code,anchor.second,boat_id,'stop',anchor.trip_id,anchor.stop_sequence,anchor.stop_id,anchor.anchor_time,req.user.id);
 res.json({success:true,anchor});
});
if(process.env.QA_SEASONAL_FIXTURE==='1'){
 // Diagnostics only on the disposable localhost fixture, never in production.
 const errorLayer=app._router.stack.at(-1), originalErrorHandler=errorLayer.handle;
 errorLayer.handle=function(error,req,res,next){console.error('QA request error',req.method,req.path,error.stack);return originalErrorHandler(error,req,res,next);};
 const {planSeasonal}=await import('./publish-seasonal.mjs');
 const {summerZip,summerCsv}=await import('../tests/fixtures/seasonal-feed.js');
 const {bootstrapCsvPackage}=await import('../src/services/shift-catalog.service.js');
 const {createSeasonalReader}=await import('../src/services/seasonal-remote.js');
 const {digest}=await import('../src/services/seasonal-gtfs.js');
 const {machinePassageWindows}=await import('../src/services/schedule-transit.service.js');
 const summerDate='2027-05-01';
 for(const [matricola,nome,cognome,profession,code,start,end] of [
  ['CREWS1','Alice','EstateQA','captain','LRX2','09:45','10:15'],
  ['CREWS2','Bruno','EstateQA','sailor','LRX3','10:15','11:00'],
  ['CREWS3','Carlo','EstateQA','captain','LRX1','08:00','12:00']]){
  const id=db.prepare("INSERT INTO users(matricola,nome,cognome,email,password_hash,verified,approved_at,professional_role,role) VALUES(?,?,?,?,?,1,CURRENT_TIMESTAMP,?,'member')").run(matricola,nome,cognome,matricola+'@example.invalid',bcrypt.hashSync('DemoPassword!8',4),profession).lastInsertRowid;
  for(const [purpose,policy]of Object.entries(policies))db.prepare('INSERT INTO privacy_events(user_id,purpose,choice,version,policy_hash,policy_text) VALUES(?,?,?,?,?,?)').run(id,purpose,'accept',policy.version,policyHash(purpose),JSON.stringify(policy));
  for(const [notice,version]of Object.entries(reminderVersions))db.prepare('INSERT INTO user_notice_preferences(user_id,notice_id,version) VALUES(?,?,?)').run(id,notice,version);
  db.prepare("INSERT INTO personal_shifts(user_id,shift_date,code,kind,start_time,end_time,paid_minutes,note) VALUES(?,?,?,'work',?,?,?,'Nota fixture privata')").run(id,summerDate,code,start,end,({LRX2:30,LRX3:45,LRX1:240})[code]);
 }
 const firstBoat=db.prepare('INSERT INTO boats(nome,portata_passeggeri,soglia_tronchetto,soglia_guglie) VALUES(?,100,50,50)').run('QA Barca Prima').lastInsertRowid;
 const secondBoat=db.prepare('INSERT INTO boats(nome,portata_passeggeri,soglia_tronchetto,soglia_guglie) VALUES(?,100,55,55)').run('QA Barca Seconda').lastInsertRowid;
 db.prepare('INSERT INTO machine_boats(service_date,machine_code,boat_id,updated_by) VALUES(?,?,?,?)').run(summerDate,'LRX0',firstBoat,user);
 db.prepare('INSERT INTO machine_boat_changes(service_date,machine_code,from_second,boat_id,anchor_kind,trip_id,stop_sequence,stop_id,anchor_time,updated_by) VALUES(?,?,?,?,?,?,?,?,?,?)').run(summerDate,'LRX0',39600,secondBoat,'departure','R_NEXT',1,'S2','11:00:00',user);
 fixture.put('/__qa/seasonal/clock',requireAuth,(req,res)=>{
  if(req.user.role!=='admin')return res.sendStatus(403);
  const target={'winter':'2026-11-24T09:00:00Z','summer':'2027-05-01T05:30:00Z'}[req.body.season];
  if(!target)return res.sendStatus(400);
  instant=Date.parse(target);res.json({instant});
 });
 fixture.get('/__qa/seasonal/passages',requireAuth,(req,res)=>{
  if(req.user.role!=='admin')return res.sendStatus(403);
  const schedule=getDepartures(summerDate),state=machineResolver.machinePlans(summerDate,schedule);
  res.json(machinePassageWindows(schedule.trips,summerDate).map(w=>({...w,boat:machineResolver.passageBoat(state,w)})));
 });
 const dir=path.join(tempDir,'seasonal'),seed=bootstrapCsvPackage.files;
 await planSeasonal({root:dir,files:seed,download:false,zip:summerZip()});
 const reader=createSeasonalReader({fetchFn:async url=>new Response(await readFile(path.join(dir,new URL(url).pathname.split('/contents/')[1])))});
 if((await reader.refresh({force:true})).error)throw Error('Fixture stagionale non inizializzata');
 const state=()=>({shifts:digest(JSON.stringify(db.prepare('SELECT * FROM personal_shifts ORDER BY id').all())),boats:digest(JSON.stringify(db.prepare('SELECT * FROM machine_boats ORDER BY service_date,machine_code').all())),changes:digest(JSON.stringify(db.prepare('SELECT * FROM machine_boat_changes ORDER BY service_date,machine_code,from_second').all()))});
 fixture.get('/__qa/seasonal/state',requireAuth,(req,res)=>req.user.role==='admin'?res.json(state()):res.sendStatus(403));
 fixture.put('/__qa/seasonal',requireAuth,async(req,res)=>{
  if(req.user.role!=='admin')return res.sendStatus(403);
  const result=await planSeasonal({root:dir,files:summerCsv(seed),download:false});
  const read=await reader.refresh({force:true});
  res.json({status:result.manifest.csvReport.status,reader:read,state:state()});
 });
}
fixture.get('/api/tide/version',requireAuth,(_req,res)=>res.json({version:'review-'+revision,checked_at:new Date().toISOString()}));
fixture.get('/api/tide',requireAuth,(_req,res)=>res.json(tide()));
fixture.get('/api/machine-boats/alerts',requireAuth,(_req,res)=>{
  const schedule=getDepartures(process.env.QA_SEASONAL_FIXTURE==='1'?new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Rome',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()):scenario.transitNow?'2026-12-06':'2026-11-24'),assigned=new Map(db.prepare(`SELECT m.service_date,m.machine_code,b.* FROM machine_boats m JOIN boats b ON b.id=m.boat_id`).all()
    .map(row=>[row.service_date+':'+row.machine_code,row]));
  const plan=machineResolver?.machinePlans(schedule.serviceDate,schedule);
  const summary=transitAlerts([schedule],plan?window=>machineResolver.passageBoat(plan,window):assigned,tide(),scenario.transitNow??instant);
  res.json({...summary,updated_at:new Date().toISOString(),tide_updated_at:tide().updated_at,forecast_updated_at:tide().forecast_updated_at,
    tide_available:scenario.available,forecast_available:scenario.available,tripAlerts:summary.items.filter(item=>item.kind==='corsa').map(item=>({...item,serviceDate:item.serviceDate,tripId:item.tripId}))});
});
fixture.get('/api/mose',requireAuth,(_req,res)=>res.json({available:true,stale:false,stato:'recesso',colore:'verde',titolo:'MOSE non attivo: paratoie in recesso',letto:new Date().toISOString(),barriere:[],fonte:'Fixture isolata'}));
fixture.get('/api/visibility',requireAuth,(_req,res)=>{
  const reading=(nome,value,stale=false)=>({nome,...value,ultimoDato:new Date(instant-(stale?50:4)*60000).toISOString(),stale});
  const checked_at=new Date().toISOString();
  res.json({enabled:true,checked_at,stazioni:[reading('San Servolo',{visibilita:1200}),reading('Marittima',{visibilita:140}),reading("Sant'Andrea",{visibilita:800},true)],
    metar:{checked_at,stazioni:[reading('LIPZ · Marco Polo',{visibilita:10000,limiteInferiore:true,velocitaKmh:14,rafficaKmh:21,direzione:90})]},
    cpsm:{checked_at,categorie:{vento:['San Giorgio','Misericordia','Marittima',"Sant'Andrea"].map((name,i)=>reading(name,{velocitaKmh:18+i*12,rafficaKmh:25+i*12,direzione:45+i*30})),
      temparia:['Palazzo Cavalli','San Giorgio'].map(name=>reading(name,{valore:12.5})),umidita:['Palazzo Cavalli','San Giorgio'].map(name=>reading(name,{valore:82})),
      pressione:[reading('Palazzo Cavalli',{valore:1015})],tempacqua:[reading('Punta Salute',{valore:14.5})]}}});
});
fixture.get('/api/visibility/history',requireAuth,(req,res)=>res.json({metric:req.query.metric,station:req.query.station,hours:Number(req.query.hours),unit:req.query.metric==='vento'?'km/h':req.query.metric==='visibilita'?'m':'°C',points:Array.from({length:36},(_,i)=>({time:new Date(instant-(35-i)*5*60000).toISOString(),value:req.query.metric==='visibilita'?800+i*12:20+Math.sin(i/4)*7,gust:30+Math.sin(i/4)*7,direction:90}))}));
const publicRoot=process.env.REVIEW_PUBLIC_ROOT || path.join(root,'public');
fixture.get(['/', '/index.html'],requireAuth,async(_req,res)=>res.type('html').send((await readFile(path.join(publicRoot,'index.html'),'utf8')).replace('</head>','<script src="/__qa/clock.js"></script></head>')));
if(process.env.REVIEW_PUBLIC_ROOT)fixture.use(express.static(publicRoot));
fixture.use(app);
const server=fixture.listen(Number(process.env.REVIEW_PORT)||3135,'127.0.0.1',()=>console.log('Disposable review fixture ready on '+server.address().port));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{server.closeAllConnections();server.close(async()=>{db.close();await rm(tempDir,{recursive:true,force:true});process.exit(0);});});
