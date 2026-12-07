
import { apiMessage, locale, storedCountry, t, useCountry, workName } from './driver-diary-locale.js';
import './fleet-date-picker.js';

const API = location.origin + '/api';
const $ = id => document.getElementById(id);
const numeric = ['meterStart','meterEnd','actualOutput','actualHours','idleHours','fuelRate','receivedFuel'];
const reportFields = ['workBatchTitle','equipmentName','equipmentCode','operatorName','teamLeaderName','workLocation','jobCode','jobName','meterStart','meterEnd','operatingTotal','outputUnit','actualOutput','actualHours','idleHours','fuelRate','standardFuel','receivedFuel','notes'];
const dayAt = time => new Date(time + 7 * 3600000).toISOString().slice(0,10);
const today = () => dayAt(Date.now());
const oldestDay = () => dayAt(Date.now() - 3 * 86400000);
const dayLabel = date => new Date(date.slice(0,10) + 'T00:00:00Z').toLocaleDateString(locale(), {timeZone:'UTC'});
const when = date => new Date(date).toLocaleString(locale(), {timeZone:'Asia/Ho_Chi_Minh'});
const slot = task => [task.startAt,task.endAt].map(date => new Date(date).toLocaleTimeString(locale(), {
  hour:'2-digit', minute:'2-digit', timeZone:'Asia/Ho_Chi_Minh',
})).join(' – ');
const number = value => value == null ? '—' : new Intl.NumberFormat(locale(), {maximumFractionDigits:6}).format(value);
const amount = (value,unit) => value == null ? '—' : [number(value),unit].filter(Boolean).join(' ');
const assetKey = row => row?.vehicleId ? 'VEHICLE:' + row.vehicleId : row?.implementId ? 'IMPLEMENT:' + row.implementId : '';
const text = (tag,value,className='') => Object.assign(document.createElement(tag), {textContent:value ?? '—',className});
const message = (id,value) => { $(id).textContent=value; $(id).hidden=!value; };
let token='', user=null, cachedDriver=null, tasks=[], rows=[], reportWindows=[], page=1, total=0, loadVersion=0;
let allColumns=false, activeTab='work', busy=false, opening=false, resume=false, epochVersion=0, editable=false;
let editing=null, work=null, requestId='', workVersion=0, assetChoices=[];

function uuid(){
  if(crypto.randomUUID)return crypto.randomUUID();
  const bytes=crypto.getRandomValues(new Uint8Array(16)); bytes[6]=(bytes[6]&15)|64; bytes[8]=(bytes[8]&63)|128;
  const hex=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
const writable = (date,row) => date<=today() && (date>=oldestDay() || reportWindows.some(window =>
  window.reportDate.slice(0,10)===date && !window.revokedAt && new Date(window.expiresAt)>new Date() &&
  window.managementUnitId===row?.managementUnitId && window.assetKey===assetKey(row)));
const tabs=['work','batch','diary'];
function setTab(tab,focus=false){
  activeTab=tab;
  for(const name of tabs){
    const selected=name===tab, button=$('tab-'+name);
    button.setAttribute('aria-selected',String(selected));
    button.tabIndex=selected?0:-1;
    $(name+'-panel').hidden=!selected;
    if(selected&&focus)button.focus();
  }
}
for(const tab of tabs)$('tab-'+tab).onclick=()=>setTab(tab);
$('driver-tabs').onkeydown=event=>{
  const index=tabs.indexOf(activeTab);
  const next={ArrowLeft:(index+2)%3,ArrowRight:(index+1)%3,Home:0,End:2}[event.key];
  if(next==null)return;
  event.preventDefault();setTab(tabs[next],true);
};
setTab('work');

async function api(path,data,method='GET'){
  let response;
  try{
    response=await fetch(API+path,{method,credentials:'include',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data?{'Content-Type':'application/json'}:{})},...(data?{body:JSON.stringify(data)}:{})});
  }catch{throw new Error(t('offline'));}
  const body=await response.json().catch(()=>null);
  if(!response.ok){
    if(response.status===401&&user&&path!=='/auth/login'){
      resume=$('report-dialog').open;
      $('report-dialog').close();
      showLogin();
    }
    const details=Array.isArray(body?.message)?body.message.join('. '):body?.message;
    const error=new Error(apiMessage(response.status,details,path==='/auth/login'));
    error.status=response.status;
    throw error;
  }
  if(!body)throw new Error(t('server'));
  return body.data??body;
}
function updateCountry(){
  const ready=useCountry($('country').value);
  $('credentials').hidden=!!cachedDriver;
  $('credentials').disabled=!!cachedDriver||!ready;
  $('login-button').disabled=!ready;
  $('login-button').textContent=t(cachedDriver?'continue':'signIn');
}
function showLogin(){
  ++loadVersion;token='';cachedDriver=null;
  sessionStorage.removeItem('thaco_agri_jwt_token');sessionStorage.removeItem('thaco_auth_user');
  $('app').hidden=true;$('login').hidden=false;updateCountry();
}
async function showApp(){
  $('login').hidden=true;$('app').hidden=false;$('user-name').textContent=user.fullName;
  if(!$('date').value)$('date').value=today();
  const id=Number(new URLSearchParams(location.search).get('reportId'));
  if(!Number.isSafeInteger(id)||id<=0){await load();return;}
  try{
    const row=await api('/daily-reports/'+id);
    $('date').value=row.reportDate.slice(0,10);setTab('diary');
    await load();await openReport(tasks.find(task=>task.id===row.assignmentId),row.id,row);
  }catch(error){message('page-error',error.message);}
}
$('country').onchange=()=>{updateCountry();message('login-error','');};
$('login-form').onsubmit=async event=>{
  event.preventDefault();
  if(!$('country').value)return;
  $('login-button').disabled=true;$('country').disabled=true;message('login-error','');
  const previousUser=user?.id;
  try{
    if(cachedDriver){
      user=await api('/auth/profile');
      if(user.role!=='DRIVER')throw new Error(t('driverOnly'));
    }else{
      const data=await api('/auth/login',{username:$('username').value.trim(),password:$('password').value},'POST');
      token=data.accessToken;
      if(data.user.role!=='DRIVER'){
        try{await api('/auth/logout',{},'POST');}finally{token='';}
        throw new Error(t('driverOnly'));
      }
      user=data.user;
      sessionStorage.setItem('thaco_agri_jwt_token',token);
      sessionStorage.setItem('thaco_auth_user',JSON.stringify(user));
    }
    if(previousUser!==user.id)resetActivity();
    $('password').value='';
    if(resume&&previousUser===user.id){$('app').hidden=false;$('login').hidden=true;$('report-dialog').showModal();}
    else{editing=null;work=null;await showApp();}
    resume=false;
  }catch(error){
    if(cachedDriver&&error.status===401)showLogin();
    message('login-error',error.message);
  }finally{$('country').disabled=false;updateCountry();}
};
$('logout').onclick=async()=>{
  if(busy)return;
  try{
    await api('/auth/logout',{},'POST');
    user=null;editing=null;work=null;resume=false;rows=[];tasks=[];page=1;
    $('report-dialog').close();$('status').value='';$('date').value=today();
    resetActivity();setTab('work');
    if(location.search)history.replaceState(null,'',location.pathname);
    showLogin();
  }catch(error){message('page-error',error.message);}
};
async function load(){
  const version=++loadVersion,date=$('date').value;
  message('page-error','');message('message',t('loading'));
  try{
    const query=new URLSearchParams({date,linkedOnly:'1',page:String(page),limit:'30'});
    if($('status').value)query.set('status',$('status').value);
    const [assigned,reports,windows]=await Promise.all([
      api('/daily-reports/assignments?'+new URLSearchParams({date})),api('/daily-reports?'+query),
      date<oldestDay()?api('/daily-reports/windows/list?'+new URLSearchParams({date})).catch(()=>[]):[],
    ]);
    if(version!==loadVersion)return;
    tasks=assigned;rows=reports.items;total=reports.total;reportWindows=windows;
    render();void loadActivity(version);void loadNotifications(version);
    message('message',date>today()?t('future'):date<oldestDay()&&!windows.length?t('tooOld'):'');
  }catch(error){
    if(version!==loadVersion)return;
    tasks=[];rows=[];total=0;render();message('message','');message('page-error',error.message);
  }
}
async function loadNotifications(version){
  try{
    const data=await api('/alerts?category=SYSTEM&limit=30');
    if(version!==loadVersion)return;
    const reminders=(data.items||[]).filter(item=>item.alertType==='FLEET_DIARY_REMINDER'&&!item.isRead);
    $('notifications-panel').hidden=!reminders.length;$('notifications').replaceChildren();
    for(const item of reminders){
      const card=text('article','','card'),button=text('button',t('openWork'));
      card.append(text('strong',item.title),text('p',item.message),button);
      button.onclick=async()=>{
        try{
          if(item.metadataJson?.date)$('date').value=item.metadataJson.date;
          setTab('work');await load();
          const task=tasks.find(task=>task.id===item.metadataJson?.assignmentId);
          if(task)await openReport(task,task.diaryForDay?.id);
          await api('/alerts/'+item.id+'/read',{},'PATCH');await loadNotifications(loadVersion);
        }catch(error){message('page-error',error.message);}
      };
      $('notifications').append(card);
    }
  }catch(error){if(version===loadVersion)message('page-error',error.message);}
}



function tableHead(target,columns){
  const row=document.createElement('tr');
  for(const [key,label,extra] of columns){
    const cell=text('th',t(label),extra?'extra':'');cell.scope='col';cell.dataset.key=key;row.append(cell);
  }
  target.replaceChildren(row);
}
function badge(status){
  const node=text('span',t(status||'emptyStatus'),'badge');
  node.dataset.status=status||'';return node;
}
function emptyTable(body,columns,key){
  const cell=text('td',t(key),'muted');cell.colSpan=columns.length;body.insertRow().append(cell);
}
function linkToDiary(row){
  const link=text('a',row.displayCode||t('viewDiary'),'driver-code');link.href='?reportId='+row.id;
  link.onclick=event=>{
    if(event.metaKey||event.ctrlKey||event.shiftKey||event.altKey)return;
    event.preventDefault();void openReport(tasks.find(task=>task.id===row.assignmentId),row.id);
  };
  return link;
}
function actionCell(tr,task,row){
  const canEdit=row&&task&&writable(row.reportDate?.slice(0,10)||$('date').value,row.reportDate?row:task)&&
    (row.driverMayEdit ?? ['DRAFT','SUBMITTED_ON_TIME','REVISION_REQUESTED'].includes(row.status));
  const cell=tr.insertCell();cell.dataset.key='_actions';
  const button=text('button',t(row?(canEdit?'editDiary':'viewDiary'):'createDiary'),row?'':'primary');
  button.type='button';
  button.disabled=!row&&(!writable($('date').value,task)||!!task.batch?.closedAt);
  button.onclick=()=>void openReport(task,row?.id);
  cell.append(button);
}
function renderWork(){
  const columns=[['_workCode','workId',true],['assignmentTitle','assignmentTitle'],['equipmentCode','asset',true],['schedule','schedule',true],['_status','status',true],['_actions','actions']];
  tableHead($('work-table-head'),columns);
  const body=$('tasks'); body.replaceChildren();
  if(!tasks.length)emptyTable(body,columns,'noTasks');
  for(const task of tasks){
    const row=rows.find(log=>log.assignmentId===task.id)||task.diaryForDay;
    const tr=body.insertRow(),code=tr.insertCell(),title=tr.insertCell();
    code.className='extra';code.textContent=task.displayCode||'—';
    title.className='identity-cell';
    const compact=text('div','','compact-only');
    compact.append(text('p',[task.snapshotJson.assetCode,slot(task)].filter(Boolean).join(' · '),'muted'),text('p',task.displayCode,'small'),badge(row?.status));
    title.append(text('strong',workName(task.title,task.jobTranslations)),text('p',task.workLocation,'muted'),compact);
    for(const value of [task.snapshotJson.assetCode,slot(task),badge(row?.status)]){
      const cell=tr.insertCell();cell.className='extra';cell.append(value??'—');
    }
    actionCell(tr,task,row);
  }
}
function facts(items){
  const list=text('dl','','facts');
  for(const [name,value] of items){
    const item=document.createElement('div');item.append(text('dt',t(name)),text('dd',value||'—'));list.append(item);
  }
  return list;
}
function renderBatches(){
  const batches=new Map(tasks.flatMap(task=>task.batchProgress?[[task.batchProgress.id,task.batchProgress]]:[]));
  $('batches').replaceChildren();
  if(!batches.size)$('batches').append(text('p',t('noBatches'),'card muted'));
  for(const batch of batches.values()){
    const card=text('article','','card batch-card'),header=text('div','','batch-title'),title=document.createElement('div');
    title.title=batch.title;
    title.append(text('h2',workName(batch.title,batch.jobTranslations)),text('p',[(batch.planCode?t('planId')+' '+batch.planCode:''),t('batchId')+' '+batch.displayCode].filter(Boolean).join(' · '),'muted'));
    header.append(title,text('span',t(batch.closedAt?'closedBatch':'openBatch'),'badge'));card.append(header);
    const percent = batch.progress == null ? '—' : new Intl.NumberFormat(locale(), {
      style: 'percent', maximumFractionDigits: 2,
    }).format(batch.progress / 100);
    const progressLabel = text('div', t('completionPercent') + ' · ' + percent, 'small');
    card.append(progressLabel);
    if (batch.progress != null) {
      const bar = document.createElement('progress');
      bar.max = 100;
      bar.value = Math.min(100, batch.progress);
      bar.setAttribute('aria-label', t('completionPercent'));
      bar.setAttribute('aria-valuetext', percent);
      card.append(bar);
    }
    card.append(facts([['target',amount(batch.targetQuantity,batch.outputUnit)],['approvedOutput',amount(batch.acceptedQuantity,batch.outputUnit)],
      ['pendingOutput',amount(batch.pendingQuantity,batch.outputUnit)],['remaining',amount(batch.remainingQuantity,batch.outputUnit)]]));
    $('batches').append(card);
  }
}
function renderDiary(){
  const fields=allColumns?reportFields:['equipmentCode','actualOutput','receivedFuel'];
  const columns=[['_workCode','workId',true],['_diaryCode','diaryId',true],['workDate','workDate',true],
    ['assignmentTitle','assignmentTitle'],...fields.map(key=>[key,key,true]),['_status','status',true],['_actions','actions']];
  $('diary-table').classList.toggle('full',allColumns);
  tableHead($('diary-table-head'),columns);
  const body=$('diary-table-body');body.replaceChildren();
  if(!rows.length)emptyTable(body,columns,'noDiaries');
  for(const row of rows){
    const task=tasks.find(task=>task.id===row.assignmentId),values=row.valuesJson,tr=body.insertRow();
    for(const [key,,extra] of columns){
      if(key==='_actions'){actionCell(tr,task,row);continue;}
      const cell=tr.insertCell();cell.dataset.key=key;if(extra)cell.className='extra';
      if(key==='_diaryCode')cell.append(linkToDiary(row));
      else if(key==='_status')cell.append(badge(row.status));
      else if(key==='assignmentTitle'){
        cell.className='identity-cell';cell.append(text('strong',workName(values.assignmentTitle||values.jobName,row.jobTranslations)));
        if(!allColumns){
          const details=text('div','','compact-only'),ids=text('p',row.workCode?row.workCode+' · ':'','small');
          ids.append(linkToDiary(row));
          details.append(ids,text('p',[values.equipmentCode,amount(values.actualOutput,values.outputUnit)].filter(Boolean).join(' · '),'muted'),badge(row.status));
          cell.append(details);
        }
      }else if(key==='_workCode')cell.textContent=row.workCode||'—';
      else if(key==='workDate')cell.textContent=dayLabel(row.reportDate);
      else if(key==='actualOutput'&&!allColumns)cell.textContent=amount(values.actualOutput,values.outputUnit);
      else if(key==='jobName'||key==='workBatchTitle')cell.textContent=values[key]?workName(values[key],row.jobTranslations):'—';
      else cell.textContent=typeof values[key]==='number'?number(values[key]):values[key]||'—';
    }
  }
  $('pagination').hidden=total<=30;$('previous').disabled=page<=1;$('next').disabled=page*30>=total;
  $('page-label').textContent=t('page')+' '+number(page)+'/'+number(Math.max(1,Math.ceil(total/30)));
}
function render(){renderWork();renderBatches();renderDiary();}
for(const id of ['columns-main','columns-all'])$(id).onclick=()=>{
  allColumns=id==='columns-all';
  $('columns-main').setAttribute('aria-pressed',String(!allColumns));
  $('columns-all').setAttribute('aria-pressed',String(allColumns));renderDiary();
};
function options(id,items,current,placeholder){
  const select=$(id);select.replaceChildren();
  for(const item of [{value:'',label:placeholder},...items]){
    const option=text('option',item.label);option.value=item.value;select.append(option);
  }
  select.value=current;
}
async function openReport(task,id,loaded){
  if(opening||busy)return;
  opening=true;
  try{
    const row=loaded||(id?await api('/daily-reports/'+id):null);
    if(!task&&!row)return;
    const date=row?.reportDate.slice(0,10)||$('date').value;
    editable=!!task&&(!row||(row.driverMayEdit??['DRAFT','REVISION_REQUESTED'].includes(row.status)))&&
      writable(date,row||task)&&(!!row||!task.batch?.closedAt);
    const refs=editable?await api('/daily-reports/assignments/'+task.id+'/inputs?'+new URLSearchParams({date})):
      {teamLeaders:[],supplementalAssets:[],assets:[]};
    if($('app').hidden)return;
    editing=row;work=task;requestId=row?.clientRequestId||uuid();
    workVersion=row?Number(row.valuesJson.assignmentVersion):task.version;
    const values=row?.valuesJson||{},assigned=task?.snapshotJson||{};
    const mainKey=assetKey(task),oldKey=assetKey(row);
    const returned=row?.status==='REVISION_REQUESTED',pending=row?.status==='SUBMITTED_ON_TIME';
    const restore=mainKey&&returned&&oldKey!==mainKey&&values.returnAssetKey===oldKey;
    const realLeader=name=>!/^\[mẫu\]/iu.test((name||'').normalize('NFC').trim());
    const savedLeader=values.teamLeaderEmployeeId&&realLeader(values.teamLeaderName);
    const assignedLeader=assigned.teamLeaderEmployeeId&&realLeader(assigned.teamLeaderName);
    const leaderId=savedLeader?values.teamLeaderEmployeeId:assignedLeader?assigned.teamLeaderEmployeeId:null;
    const leaderName=savedLeader?values.teamLeaderName:assigned.teamLeaderName;
    const equipmentCode=!restore&&values.equipmentCode||assigned.assetCode;
    const equipmentName=!restore&&values.equipmentName||assigned.assetName;
    $('dialog-title').textContent=t(row?'workDiary':'createDiary');
    $('report-form').reset();message('form-error','');$('history').replaceChildren();
    for(const key of ['extras','assignment-info','report-history'])$(key).open=false;
    const summary=document.createElement('div');
    const originalTitle=values.assignmentTitle||task?.title||values.jobName;
    const translations=row?.jobTranslations||task?.jobTranslations;
    const shownTitle=workName(originalTitle,translations);
    summary.append(text('h3',shownTitle),badge(row?.status));
    $('work-summary').replaceChildren(summary,text('p',[dayLabel(date),equipmentCode,values.workLocation||task?.workLocation].filter(Boolean).join(' · '),'muted'));
    const ids=[row?.workCode||task?.displayCode,row?.displayCode].filter(Boolean);
    if(ids.length)$('work-summary').append(text('p',ids.join(' · '),'small'));
    $('assigned-fields').replaceChildren(...facts([['equipmentName',equipmentName],['operatorName',values.operatorName||assigned.driverName],
      ['teamLeaderName',leaderName],['jobCode',values.jobCode||assigned.jobCode],['jobName',workName(values.jobName||assigned.jobName,translations)],
      ...(shownTitle!==originalTitle?[['sourceAssignment',originalTitle]]:[]),['schedule',task?slot(task):null]]).children);
    assetChoices=refs.assets;
    options('report-asset',assetChoices.map(asset=>({value:asset.type+':'+asset.id,label:asset.code+' · '+asset.name})),restore?mainKey:oldKey||mainKey,t('selectAsset'));
    $('report-asset').disabled=true;
    const leaders=refs.teamLeaders.map(leader=>({value:String(leader.id),label:leader.fullName+' · '+leader.empCode}));
    if(leaderId&&!leaders.some(item=>item.value===String(leaderId)))leaders.push({value:String(leaderId),label:leaderName||t('teamLeaderName')});
    options('team-leader',leaders,String(leaderId??''),t(leaders.length?'chooseLeader':'noLeader'));
    $('team-leader').disabled=!!leaderId;$('team-leader').parentElement.hidden=!!leaderId||!editable;
    const assignedOther=assigned.supplementalAssetKey===mainKey?'':assigned.supplementalAssetKey;
    const supplementalKey=row&&!restore?values.supplementalAssetKey:assignedOther;
    const supplemental=refs.supplementalAssets.map(asset=>({value:asset.type+':'+asset.id,label:asset.code+' · '+asset.name}));
    if(supplementalKey&&!supplemental.some(item=>item.value===supplementalKey))supplemental.push({value:supplementalKey,label:values.supplementalAssetName||assigned.supplementalAssetName||supplementalKey});
    options('supplemental-asset',supplemental,supplementalKey||'',t('noSupplement'));
    $('supplemental-asset').disabled=true;$('supplemental-asset').parentElement.hidden=!supplementalKey;
    const rates=selectedAsset()?.fuelRates;
    $('meter-type').value=!restore&&row?.meterType||(rates?.KM!=null&&rates?.HOURS==null?'KM':'HOURS');
    $('meter-type').disabled=(rates?.KM!=null)!==(rates?.HOURS!=null);
    $('output-unit').value=values.outputUnit||task?.outputUnit||'';$('output-unit').readOnly=!!task?.outputUnit;
    for(const key of numeric)$(key).value=restore?'':values[key]??'';
    if(!row||restore)$('fuelRate').value=rates?.[$('meter-type').value]??'';
    $('notes').value=values.notes||'';$('late-entry-reason').value=values.lateEntryReason||'';
    $('late-entry-field').hidden=date>=oldestDay()&&!values.lateEntryReason;
    $('revision-reason').value=values.revisionReason||'';$('revision-label').hidden=!returned||!editable;
    $('revision-reason').required=returned&&editable;
    message('return-reason',returned&&values.returnReason?t('returned')+' · '+values.returnReason:'');
    $('lock-notice').hidden=row?.status!=='ACCEPTED';
    $('report-fields').disabled=!editable;$('save-draft').hidden=!editable||pending;
    $('send-report').textContent=t(pending?'save':'send');$('dialog-foot').hidden=!editable;
    $('report-history').hidden=!row;
    options('meter-epoch',[],'',t('initialMeter'));$('meter-epoch-label').hidden=true;
    updateMeter();$('report-dialog').showModal();
    if(editable)void loadMeterEpochs();
  }catch(error){message('page-error',error.message);}
  finally{opening=false;}
}



const selectedAsset=()=>assetChoices.find(asset=>asset.type+':'+asset.id===$('report-asset').value);
function updateMeter(){
  const oldAsset=editing&&assetKey(editing)===$('report-asset').value;
  const norm=oldAsset?(editing.valuesJson.technicalStandardId?{
    fuelBasis:editing.valuesJson.technicalStandardFuelBasis,fuelRate:editing.valuesJson.technicalStandardFuelRate,
  }:null):selectedAsset()?.technicalStandard;
  if(norm){
    $('fuelRate').value=norm.fuelRate;
    if(norm.fuelBasis!=='OUTPUT')$('meter-type').value=norm.fuelBasis;
  }
  const type=$('meter-type').value,configured=selectedAsset()?.fuelRates[type];
  const priorRate=oldAsset&&editing.meterType===type&&editing.valuesJson.fuelRate!=null;
  if(!norm&&configured!=null&&!priorRate)$('fuelRate').value=configured;
  $('fuelRate').readOnly=!!norm||configured!=null||!!priorRate;
  if(norm&&norm.fuelBasis!=='OUTPUT')$('meter-type').disabled=true;
  $('actualHours').required=type==='KM';$('actualHours').closest('tr').hidden=type!=='KM';
  $('fuelRate').parentElement.hidden=$('fuelRate').readOnly||!editable;
  const start=$('meterStart').value,end=$('meterEnd').value,rate=$('fuelRate').value;
  const total=start!==''&&end!==''?Math.round((Number(end)-Number(start))*1e6)/1e6:null;
  const basis=norm?.fuelBasis==='OUTPUT'?($('actualOutput').value===''?null:Number($('actualOutput').value)):total;
  const unit=$('output-unit').value;
  $('display-unit').textContent=unit?'('+unit+')':'';
  $('meter-total').textContent=total==null?'':t('operatingTotal')+' · '+number(total)+' '+(type==='HOURS'?t('hour'):'km');
  $('fuel-unit').textContent=norm?.fuelBasis==='OUTPUT'?'(L/'+unit+')':type==='HOURS'?'(L/h)':'(L/km)';
  $('standard-fuel').value=basis!=null&&basis>=0&&rate!==''?Math.round(basis*Number(rate)*1e6)/1e6:'';
}
for(const id of ['actualOutput','meterStart','meterEnd','fuelRate','output-unit'])$(id).oninput=updateMeter;
$('meter-type').onchange=()=>{
  $('meterStart').value='';$('meterEnd').value='';$('fuelRate').value=selectedAsset()?.fuelRates[$('meter-type').value]??'';
  updateMeter();void loadMeterEpochs();
};
async function loadMeterEpochs(){
  const asset=selectedAsset();
  if(!work||!asset)return;
  const version=++epochVersion;
  $('send-report').disabled=true;$('save-draft').disabled=true;
  try{
    const data=await api('/daily-reports/meters/list?'+new URLSearchParams({
      date:editing?.reportDate.slice(0,10)||$('date').value,managementUnitId:String(work.managementUnitId),assetKey:asset.type+':'+asset.id,
    }));
    if(version!==epochVersion||!$('report-dialog').open)return;
    const meters=data.filter(item=>item.meterType===$('meter-type').value);
    const current=editing?.meterType===$('meter-type').value?editing.meterChangeId:null;
    options('meter-epoch',meters.map(meter=>({value:String(meter.id),label:'#'+meter.id+' · '+t('newReading')+' '+number(meter.newReading)+' · '+when(meter.effectiveAt)})),
      String(current??meters[0]?.id??''),t('initialMeter'));
    $('meter-epoch-label').hidden=!meters.length;
  }catch(error){if(version===epochVersion&&$('report-dialog').open)message('form-error',error.message);}
  finally{if(version===epochVersion){$('send-report').disabled=false;$('save-draft').disabled=false;}}
}
async function save(submit){
  if(busy||!editable||!work||$(submit?'send-report':'save-draft').disabled)return;
  message('form-error','');
  const invalid=[...$('report-fields').querySelectorAll('input, select, textarea')].find(field=>
    field.willValidate&&!field.validity.valid&&(submit||!field.validity.valueMissing));
  if(invalid){
    const section=invalid.closest('details');if(section)section.open=true;
    message('form-error',t(submit?'missingInputs':'invalid'));invalid.focus();return;
  }
  const asset=selectedAsset();
  if(!asset){message('form-error',t('unavailableAsset'));return;}
  const payload={
    clientRequestId:requestId,assignmentId:work.id,assignmentVersion:workVersion,
    reportDate:editing?.reportDate.slice(0,10)||$('date').value,managementUnitId:work.managementUnitId,
    ...(asset.type==='VEHICLE'?{vehicleId:asset.id}:{implementId:asset.id}),jobId:work.jobId,
    operatorName:editing?.valuesJson.operatorName||work.snapshotJson.driverName,workLocation:work.workLocation,
    meterType:$('meter-type').value,outputUnit:$('output-unit').value.trim(),notes:$('notes').value,
    lateEntryReason:$('late-entry-reason').value.trim(),revisionReason:$('revision-reason').value.trim(),
    teamLeaderEmployeeId:$('team-leader').value?Number($('team-leader').value):null,supplementalAssetKey:$('supplemental-asset').value||null,
    meterChangeId:$('meter-epoch').value?Number($('meter-epoch').value):null,expectedVersion:editing?.version,submit,
  };
  for(const key of numeric)payload[key]=$(key).value===''?null:Number($(key).value);
  const pending=editing?.status==='SUBMITTED_ON_TIME', controls=['report-fields','send-report','save-draft','close-dialog'];
  busy=true;for(const id of controls)$(id).disabled=true;
  try{
    const saved=await api('/daily-reports'+(editing?'/'+editing.id:''),payload,editing?'PUT':'POST');
    $('report-dialog').close();await load();
    message('message',pending?t('savedEdit'):[t(submit?'sent':'savedDraft'),saved.displayCode].filter(Boolean).join(' · '));
  }catch(error){message('form-error',error.message);}
  finally{busy=false;for(const id of controls)$(id).disabled=false;}
}
$('report-form').onsubmit=event=>{event.preventDefault();void save(true);};
$('save-draft').onclick=()=>void save(false);
$('close-dialog').onclick=()=>{if(!busy)$('report-dialog').close();};
$('report-dialog').addEventListener('cancel',event=>{if(busy)event.preventDefault();});
$('report-dialog').addEventListener('close',()=>{++epochVersion;});
$('report-history').ontoggle=async()=>{
  if(!editing||!$('report-history').open||$('history').childElementCount)return;
  const rowId=editing.id;
  try{
    const entries=await api('/daily-reports/'+rowId+'/history');
    if(editing?.id!==rowId||!$('report-dialog').open)return;
    for(const entry of entries){
      const card=text('div','','card');
      card.append(text('p',entry.actor.fullName+' · '+when(entry.createdAt)),text('p',t(entry.newValue.status)+(entry.reason?' · '+entry.reason:'')));
      if(entry.oldValue)card.append(text('p',t('actualOutput')+' · '+amount(entry.oldValue.valuesJson.actualOutput,entry.oldValue.valuesJson.outputUnit)+' → '+amount(entry.newValue.valuesJson.actualOutput,entry.newValue.valuesJson.outputUnit),'muted'));
      $('history').append(card);
    }
  }catch(error){message('form-error',error.message);}
};

let activityEditing=null,activityAssets=[];
async function loadActivity(version=loadVersion){
  try{
    const data=await api('/daily-reports/activity/context?'+new URLSearchParams({date:$('date').value}));
    if(version!==loadVersion)return;
    activityAssets=data.assets;
    options('activity-asset',data.assets.map(asset=>({value:asset.assetKey,label:asset.code+' · '+asset.name})),activityEditing?.assetKey||$('activity-asset').value,t('selectAsset'));
    $('activity-reports').replaceChildren();
    for(const row of data.reports){
      const card=text('div','','card');
      card.append(text('b',row.snapshotJson.equipmentCode+' · '+t(row.status)),text('p',row.reason));
      if(row.snapshotJson.returnReason)card.append(text('p',t('returned')+' · '+row.snapshotJson.returnReason,'muted'));
      if(['DRAFT','REVISION_REQUESTED'].includes(row.status)){
        const button=text('button',t('editActivity'));button.type='button';
        button.onclick=()=>{
          activityEditing=row;$('activity-asset').value=row.assetKey;$('activity-asset').disabled=true;$('activity-kind').value=row.activity;
          $('activity-fuel').value=row.snapshotJson.receivedFuel??'';$('activity-reason').value=row.reason;
          $('activity-late-reason').value=row.snapshotJson.lateEntryReason||'';$('activity-cancel').hidden=false;
        };
        card.append(button);
      }
      $('activity-reports').append(card);
    }
  }catch(error){if(version===loadVersion)message('activity-message',error.message);}
}
function resetActivity(){
  activityEditing=null;$('activity-form').reset();$('activity-asset').disabled=false;$('activity-cancel').hidden=true;message('activity-message','');
}
$('activity-cancel').onclick=resetActivity;
$('activity-form').onsubmit=async event=>{
  event.preventDefault();const asset=activityAssets.find(item=>item.assetKey===$('activity-asset').value);
  if(!asset)return;
  const row=activityEditing;$('activity-send').disabled=true;
  try{
    await api('/daily-reports/activity'+(row?'/'+row.id:''),{
      clientRequestId:row?.clientRequestId||uuid(),managementUnitId:asset.managementUnitId,assetKey:asset.assetKey,reportDate:$('date').value,
      activity:$('activity-kind').value,receivedFuel:Number($('activity-fuel').value),lateEntryReason:$('activity-late-reason').value.trim(),
      reason:$('activity-reason').value,submit:true,expectedVersion:row?.version,
    },row?'PUT':'POST');
    resetActivity();await loadActivity();message('activity-message',t('sentActivity'));
  }catch(error){message('activity-message',error.message);}
  finally{$('activity-send').disabled=false;}
};

function selectDate(date){
  if(!date)return;
  $('date').value=date;resetActivity();page=1;tasks=[];rows=[];total=0;render();void load();
}
$('refresh').onclick=()=>void load();
$('date').onchange=()=>selectDate($('date').value);
$('today').onclick=()=>selectDate(today());
$('day-before').onclick=()=>selectDate(new Date(Date.parse($('date').value||today())-86400000).toISOString().slice(0,10));
$('day-after').onclick=()=>selectDate(new Date(Date.parse($('date').value||today())+86400000).toISOString().slice(0,10));
$('status').onchange=()=>{page=1;void load();};
$('previous').onclick=()=>{page--;void load();};
$('next').onclick=()=>{page++;void load();};

(async()=>{
  $('country').value=storedCountry();
  try{
    if(location.protocol==='file:')throw new Error(t('openOnServer'));
    const stored=JSON.parse(sessionStorage.getItem('thaco_auth_user')||'null');
    token=stored?.role==='DRIVER'?sessionStorage.getItem('thaco_agri_jwt_token')||'':'';
    cachedDriver=token?stored:null;updateCountry();
    if(!cachedDriver||!$('country').value)return;
    user=await api('/auth/profile');if(user.role!=='DRIVER')throw new Error(t('driverOnly'));
    await showApp();
  }catch(error){showLogin();message('login-error',error.message);}
})();

