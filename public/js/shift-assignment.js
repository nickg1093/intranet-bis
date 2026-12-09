// Fixed operational code: a workday awaiting assignment, never a catalogue duty.
export const DA_ASS='DA ASS';
export const ASSIGNMENT_PENDING_LABEL='Orario da assegnare';
export const isUnassignedCode=code=>typeof code==='string'&&code.trim().toUpperCase()===DA_ASS;
export const pendingTimes=()=>({start_time:null,end_time:null,paid_minutes:null});
export const isPendingAssignment=row=>!!row&&row.kind==='work'&&isUnassignedCode(row.code)&&row.start_time===null&&row.end_time===null&&row.paid_minutes===null;
export const assignmentDescription=code=>isUnassignedCode(code)?DA_ASS+' (orario da assegnare)':code;
export const assignmentCalendarOption=Object.freeze({codice:DA_ASS,linea:'Da assegnare',inizio:null,fine:null,ore_retribuite:null,valido_dal:null,valido_al:null});
export const assignmentSwapOption=Object.freeze({code:DA_ASS,label:'Da assegnare',line:'',from:null,to:null,start:null,end:null,paid:null,pontile:'',cavana:''});
