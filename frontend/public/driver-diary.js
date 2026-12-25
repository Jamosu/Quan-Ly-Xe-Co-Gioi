import { apiMessage, locale, storedCountry, t, useCountry, workName } from './driver-diary-locale.js?phone';
import './fleet-date-picker.js';
import { phoneDevice,checkPhone,enablePhone,stopPhone } from './driver-push.js';

const $ = id => document.getElementById(id);
const TOKEN_KEY = 'thaco_agri_jwt_token';
const USER_KEY = 'thaco_auth_user';
const timeZone = 'Asia/Ho_Chi_Minh';
const today = () => new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 10);
const clock = date => new Date(date).toLocaleTimeString(locale(), { hour: '2-digit', minute: '2-digit', timeZone });
const node = (tag, value = '', className = '') =>
  Object.assign(document.createElement(tag), { textContent: value, className });
let token = '';
let session = 0;
let loadVersion = 0;
let tasks = [];
let activeTab = 'today';
let historyDate, upcomingDate;
const pending = new Set();

function message(id, value) {
  $(id).classList.toggle('empty', value === t('noTasks'));
  $(id).textContent = value;
  $(id).hidden = !value;
}

function setCountry() {
  useCountry($('country').querySelector(':checked').value);
  $('credentials').hidden = Boolean(token);
  $('sample-driver').hidden = Boolean(token) || !$('sample-username').textContent;
  $('credentials').disabled = Boolean(token);
  $('login-button').textContent = t(token ? 'continue' : 'signIn');
  $('login-button').disabled = false;
}

function showLogin() {
  session++;
  loadVersion++;
  pending.clear();
  token = '';
  tasks = [];
  sessionStorage.removeItem(TOKEN_KEY);
  sessionStorage.removeItem(USER_KEY);
  $('app').hidden = true;
  $('login').hidden = false;
  $('work-list').replaceChildren();
  $('profile-info').replaceChildren();
  for (const id of ['user-name', 'avatar', 'unit']) $(id).textContent = '';
  setCountry();
}

async function api(path, data) {
  let response;
  const currentSession = session;
  try {
    response = await fetch('/api' + path, {
      method: data ? 'POST' : 'GET',
      credentials: 'include',
      headers: {
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(data && { 'Content-Type': 'application/json', 'X-Fleet-Screen': '/nhat-ky-tai-xe.html' }),
      },
      body: data ? JSON.stringify(data) : undefined,
    });
  } catch {
    throw new Error(t('offline'));
  }
  if (response.status === 204) return;
  const body = await response.json().catch(() => null);
  if (!response.ok || !body) {
    const loggingIn = path === '/auth/login';
    const detail = Array.isArray(body?.message) ? body.message.join('. ') : body?.message;
    const error = new Error(apiMessage(response.status, detail, loggingIn));
    error.status = response.status;
    if (!loggingIn && response.status === 401 && currentSession === session) {
      showLogin();
      message('login-error', error.message);
    }
    throw error;
  }
  return body.data ?? body;
}

const pushPost = body => api('/fleet-work/push',body);
function pushState({enabled,minute=360}) {
  $('push-on').textContent=t(enabled?'phoneSave':'phoneEnable');
  $('push-test').hidden=$('push-off').hidden=!enabled;
  $('push-hour').value=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
}
async function changePhone(on) {
  if(on&&!$('push-hour').reportValidity())return;
  const [hour,minute]=$('push-hour').value.split(':').map(Number);
  $('push-on').disabled=$('push-off').disabled=true;
  try {
    if(on)pushState(await enablePhone(()=>api('/fleet-work/push'),pushPost,'/driver-sw.js',hour*60+minute));
    else {await stopPhone(pushPost);pushState({enabled:false});}
    message('push-result',t(on?'phoneOn':'phoneOff'));
  } catch(error) {message('push-result',error.message);}
  finally {$('push-on').disabled=$('push-off').disabled=false;}
}
$('push-test').onclick=async()=>{
  $('push-test').disabled=true;
  try {
    const sub=await phoneDevice();
    if (!sub) {pushState({enabled:false});message('push-result',t('phoneEnable'));return;}
    await pushPost({mode:'test',subscription:sub.toJSON()});
    message('push-result',t('phoneQueued'));
  }catch(error){message('push-result',error.message);}
  finally{$('push-test').disabled=false;}
};
$('push-on').onclick=()=>changePhone(true);
$('push-off').onclick=()=>changePhone(false);
async function showApp(user) {
  pushState({enabled:false});
  message('push-result','');
  void checkPhone(pushPost).then(pushState).catch(()=>{});
  $('restoring').hidden = true;
  $('login').hidden = true;
  $('app').hidden = false;
  renderProfile(user);
  historyDate = upcomingDate = '';
  void api('/audit/screen', { path: '/nhat-ky-tai-xe.html' }).catch(() => undefined);
  await openTab('today');
}

function renderProfile(user) {
  const name = user.fullName || user.username;
  $('user-name').textContent = name;
  $('avatar').textContent = name.trim().split(/\s+/).slice(-2).map(word => word.charAt(0)).join('').toUpperCase();
  $('unit').textContent = user.unit || '';
  $('profile-info').replaceChildren(facts([
    ['fullName', name], ['code', user.code], ['username', user.username],
    ['phone', user.phone || '—'], ['managementUnit', user.unit || '—'],
  ]));
}

const shiftDay = (day, offset) => new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);

async function openTab(tab, day) {
  const now = today();
  const profile = tab === 'personal';
  if (tab === 'history') historyDate = day || (historyDate && historyDate < now ? historyDate : shiftDay(now, -1));
  if (tab === 'upcoming') upcomingDate = day || (upcomingDate > now ? upcomingDate : shiftDay(now, 1));
  activeTab = tab;
  for (const button of document.querySelectorAll('nav button')) {
    button.setAttribute('aria-current', button.id === tab ? 'page' : 'false');
  }
  $('profile').hidden = !profile;
  $('work').hidden = profile;
  $('refresh').style.visibility = profile ? 'hidden' : 'visible';
  message('page-error', '');
  window.scrollTo(0, 0);
  if (profile) {
    loadVersion++;
    return;
  }
  $('date').value = tab === 'history' ? historyDate : tab === 'upcoming' ? upcomingDate : now;
  $('heading').textContent = t({ today: 'todayWork', upcoming: 'nextWork', history: 'historyWork' }[tab]);
  document.querySelector('.date-control').hidden = tab === 'today';
  $('day-label').hidden = tab !== 'today';
  $('day-label').textContent = new Date(now).toLocaleDateString(locale(), {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone,
  });
  await load();
}

async function load() {
  if (!$('date').value) return;
  const version = ++loadVersion;
  message('page-error', '');
  message('message', t('loading'));
  tasks = [];
  $('stats').hidden = true;
  $('work-list').replaceChildren();
  try {
    const assigned = await api('/fleet-work/mine?' + new URLSearchParams({ date: $('date').value }));
    if (version !== loadVersion) return;
    tasks = assigned;
    render();
    message('message', assigned.length ? '' : t('noTasks'));
  } catch (error) {
    if (version !== loadVersion) return;
    message('message', '');
    message('page-error', error.message);
  }
}

function facts(entries) {
  const list = node('dl', '', 'facts');
  for (const [label, value] of entries) {
    if (value == null || value === '') continue;
    const fact = node('div');
    fact.append(node('dt', t(label)), node('dd', value));
    list.append(fact);
  }
  return list;
}

function render() {
  $('stats').hidden = false;
  $('total').textContent = tasks.length;
  $('received').textContent = tasks.filter(task => task.acknowledgedAt).length;
  $('waiting').textContent = tasks.filter(task => !task.acknowledgedAt && task.canAcknowledge).length;
  $('work-list').replaceChildren(...tasks.map(task => {
    const card = node('article', '', 'card work-card');
    const head = node('header', '', 'work-head');
    const title = node('div');
    title.append(node('p', task.displayCode, 'muted'), node('h2', workName(task.title, task.jobTranslations)));
    const state = task.acknowledgedAt ? 'acknowledged' : task.canAcknowledge ? 'awaitingAcknowledgement' : 'viewOnly';
    const badge = node('span', t(state), 'badge');
    badge.dataset.state = state;
    head.append(title, badge);
    card.append(head, facts([
      ['equipmentName', [task.assetCode, task.assetName].filter(Boolean).join(' · ')],
      ['workSchedule', [clock(task.startAt), clock(task.endAt)].join(' – ')],
      ['workLocation', task.workLocation],
      ['plannedQuantity', task.plannedQuantity == null ? null : [
        new Intl.NumberFormat(locale(), { maximumFractionDigits: 6 }).format(task.plannedQuantity), task.outputUnit,
      ].filter(Boolean).join(' ')],
    ]));
    const more = node('details');
    more.append(node('summary', t('details')), facts([
      ['managementUnit', task.unitName],
      ['jobName', [task.jobCode, workName(task.jobName, task.jobTranslations)].filter(Boolean).join(' · ')],
      ['notes', task.notes],
    ]));
    card.append(more);
    if (task.workStop) {
      card.append(node('strong', task.workStop.code + ' · ' + t('workStopped') + ' ' +
        new Date(task.workStop.at).toLocaleString(locale(), { timeZone }), 'error'));
    }
    if (task.acknowledgedAt) {
      const received = node('time', t('receivedAt') + ' ' + new Date(task.acknowledgedAt).toLocaleString(locale(), { timeZone }), 'muted received-time');
      received.dateTime = task.acknowledgedAt;
      card.append(received);
    } else if (task.canAcknowledge) {
      const button = node('button', t('acknowledge'), 'primary acknowledge');
      button.type = 'button';
      button.disabled = pending.has(task.id);
      button.onclick = () => void acknowledge(task, button);
      card.append(button);
    }
    return card;
  }));
}

async function acknowledge(task, button) {
  if (pending.has(task.id)) return;
  const currentSession = session;
  const date = $('date').value;
  pending.add(task.id);
  button.disabled = true;
  message('page-error', '');
  try {
    const result = await api('/fleet-work/' + task.id + '/acknowledge', { date, expectedVersion: task.version });
    if (currentSession === session && activeTab !== 'personal' && date === $('date').value) {
      const current = tasks.find(item => item.id === task.id && item.version === task.version);
      if (current) current.acknowledgedAt = result.acknowledgedAt;
      render();
      message('message', t('acknowledged'));
    }
  } catch (error) {
    if (currentSession === session && activeTab !== 'personal' && date === $('date').value) {
      if ([404, 409].includes(error.status)) await load();
      if (currentSession === session && activeTab !== 'personal' && date === $('date').value) message('page-error', error.message);
    }
  } finally {
    if (currentSession === session) {
      pending.delete(task.id);
      if (button.isConnected) button.disabled = false;
      else if (tasks.some(item => item.id === task.id && item.canAcknowledge && !item.acknowledgedAt)) render();
    }
  }
}

async function loadSampleDriver() {
  try {
    const response = await fetch('/login-accounts.json');
    if (!response.ok) return;
    const accounts = await response.json();
    const sample = accounts.find(account => account.icon === 'truck' && /\bDP1\b/.test(account.role));
    if (!sample?.username) return;
    $('sample-username').textContent = sample.username;
    $('sample-driver').hidden = Boolean(token);
  } catch {
    // Manual sign-in remains available when internal suggestions are unavailable.
  }
}

void loadSampleDriver();
$('sample-driver').onclick = () => {
  $('username').value = $('sample-username').textContent;
  $('password').value = '';
  message('login-error', '');
  $('password').focus();
};
$('country').onchange = setCountry;
$('login-form').onsubmit = async event => {
  event.preventDefault();
  $('login-button').disabled = true;
  $('country').disabled = true;
  $('sample-driver').disabled = true;
  message('login-error', '');
  try {
    if (token) {
      const user = await api('/auth/profile');
      if (user.role !== 'DRIVER') throw new Error(t('driverOnly'));
      await showApp(user);
      return;
    }
    const data = await api('/auth/login', { username: $('username').value.trim(), password: $('password').value });
    token = data.accessToken;
    if (data.user.role !== 'DRIVER') {
      await api('/auth/logout', {});
      throw new Error(t('driverOnly'));
    }
    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(USER_KEY, JSON.stringify(data.user));
    $('password').value = '';
    await showApp(data.user);
  } catch (error) {
    if ($('app').hidden) showLogin();
    message('login-error', error.message);
  } finally {
    $('country').disabled = false;
    $('sample-driver').disabled = false;
    setCountry();
  }
};
$('logout').onclick = async () => {
  try {
    await stopPhone(pushPost).catch(()=>{});
    await api('/auth/logout', {});
    showLogin();
  } catch (error) {
    if (!$('app').hidden) message('page-error', error.message);
  }
};

function selectDate(date) {
  const now = today();
  void openTab(date < now ? 'history' : date > now ? 'upcoming' : 'today', date);
}
for (const button of document.querySelectorAll('nav button')) {
  button.onclick = () => void openTab(button.id);
}
$('identity').onclick = () => void openTab('personal');
setInterval(async () => {
  if (document.hidden || $('app').hidden || activeTab === 'personal' || pending.size) return;
  const version = loadVersion, date = $('date').value;
  try {
    const next = await api('/fleet-work/mine?' + new URLSearchParams({ date }));
    if (version === loadVersion && !pending.size && activeTab !== 'personal' && date === $('date').value &&
        JSON.stringify(next) !== JSON.stringify(tasks)) {
      tasks = next;
      render();
      message('message', tasks.length ? '' : t('noTasks'));
    }
  } catch (error) {
    if (version === loadVersion) message('page-error', error.message);
  }
}, 60000);
$('refresh').onclick = () => void openTab(activeTab);
$('date').onchange = () => selectDate($('date').value || today());
$('day-before').onclick = () => selectDate(shiftDay($('date').value, -1));
$('day-after').onclick = () => selectDate(shiftDay($('date').value, 1));
navigator.serviceWorker?.addEventListener('message', event => {
  if (event.data?.type === 'show-driver-today' && !$('app').hidden) void openTab('today');
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && !$('app').hidden && activeTab === 'today' && $('date').value !== today()) {
    void openTab('today');
  }
});

(async () => {
  const saved = storedCountry();
  const option = [...$('country').elements].find(input => input.value === saved);
  if (option) option.checked = true;
  setCountry();
  try {
    if (location.protocol === 'file:') throw new Error(t('openOnServer'));
    const stored = JSON.parse(sessionStorage.getItem(USER_KEY) || 'null');
    if (stored?.role === 'DRIVER') token = sessionStorage.getItem(TOKEN_KEY) || '';
    if (!token) {
      $('login').hidden = false;
      return;
    }
    const user = await api('/auth/profile');
    if (user.role !== 'DRIVER') throw new Error(t('driverOnly'));
    await showApp(user);
  } catch (error) {
    showLogin();
    message('login-error', error.message);
  } finally {
    $('restoring').hidden = true;
  }
})();
