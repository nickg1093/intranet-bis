// Explicitly synthetic fixture. Never publish to the official data branch.
import {zipSync,strToU8} from 'fflate';
export function summerZip(){
 const tables={
 'agency.txt':'agency_id,agency_name,agency_url,agency_timezone\nQA,Fixture,https://example.invalid,Europe/Rome',
 'routes.txt':'route_id,agency_id,route_short_name,route_long_name,route_type,route_color\nR,QA,R,Rossa,4,CC3322',
 'trips.txt':'route_id,service_id,trip_id,trip_headsign,direction_id\nR,WD,R_NEW,Tronchetto,0\nR,WD,A_SMAR_AERO_1,Ferrovia,1\nR,WD,R_TAIL,Tronchetto,0\nR,WD,B_AERO_FERR_1,Ferrovia,1\nR,WD,R_NEXT,Ferrovia,1\nR,HOL,R_HOL,Tronchetto,0',
 'stops.txt':'stop_id,stop_name,stop_lat,stop_lon\nS1,Ferrovia compartimentale,45.440,12.320\nS2,Tronchetto nuovo pontile,45.438,12.305\nS3,Pontile QA avvicendamento,45.439,12.312',
 'stop_times.txt':'trip_id,arrival_time,departure_time,stop_id,stop_sequence\nR_NEW,08:00:00,08:00:00,S1,1\nR_NEW,08:30:00,08:30:00,S2,2\nA_SMAR_AERO_1,09:00:00,09:00:00,S2,1\nA_SMAR_AERO_1,09:30:00,09:30:00,S1,2\nR_TAIL,24:30:00,24:30:00,S1,1\nR_TAIL,25:00:00,25:00:00,S2,2\nB_AERO_FERR_1,10:00:00,10:00:00,S2,1\nB_AERO_FERR_1,10:15:00,10:15:00,S3,2\nB_AERO_FERR_1,10:30:00,10:30:00,S1,3\nR_NEXT,11:00:00,11:00:00,S2,1\nR_NEXT,11:30:00,11:30:00,S1,2\nR_HOL,10:00:00,10:00:00,S1,1\nR_HOL,10:30:00,10:30:00,S2,2',
 'calendar.txt':'service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\nWD,1,1,1,1,1,1,1,20270501,20271031',
 'calendar_dates.txt':'service_id,date,exception_type\nWD,20270502,2\nHOL,20270502,1\nWD,20270503,2',
 'feed_info.txt':'feed_publisher_name,feed_publisher_url,feed_lang,feed_start_date,feed_end_date,feed_version\nFixture,https://example.invalid,it,20270501,20271031,QA-summer'
 };
 return zipSync(Object.fromEntries(Object.entries(tables).map(([k,v])=>[k,strToU8(v+'\n')])),{mtime:new Date(2027,3,20,5,0,0)});
}
export function summerCsv(seed,{bad=false}={}){
 const files={...seed};
 files['shift-catalog.csv']=files['shift-catalog.csv'].trimEnd()+'\n'+['Rossa','LRX1','08:00','12:00','04:00','LRX0','','','','01/05/2027','31/10/2027','QA sintetico'].join(';')+'\n';
 files['shift-trips.csv']=files['shift-trips.csv'].trimEnd()+'\n'+['Rossa','LRX1',bad?'MISSING':'R_NEW','','','intera','','01/05/2027','31/10/2027','QA sintetico'].join(';')+'\n';
 for(const code of ['LRX2','LRX3'])files['shift-catalog.csv']+=['Rossa',code,'09:45','11:00','01:15','LRX0','','','','01/05/2027','31/10/2027','QA sintetico'].join(';')+'\n';
 for(const [code,id,from,through,status] of [['LRX2','B_AERO_FERR_1','','10:15','tratto'],['LRX3','B_AERO_FERR_1','10:15','','tratto'],['LRX1','R_NEXT','','','intera']])files['shift-trips.csv']+=['Rossa',code,id,from,through,status,'','01/05/2027','31/10/2027','QA sintetico'].join(';')+'\n';
 return files;
}
