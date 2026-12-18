const selector = 'input:is([type="date"], [type="datetime-local"], [type="month"], [type="time"], [data-fleet-date], [data-gps-time]):not([readonly])';
const DAY = 86400000;
const labels = {
  vi: { previous: 'Trước', next: 'Sau', month: 'Tháng', year: 'Năm', today: 'Hôm nay', tomorrow: 'Ngày mai', thisMonth: 'Tháng này', choose: 'Chọn', time: 'Giờ', apply: 'Áp dụng', invalidTime: 'Chọn giờ trong khoảng cho phép.', weekdays: ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'] },
  en: { previous: 'Previous', next: 'Next', month: 'Month', year: 'Year', today: 'Today', tomorrow: 'Tomorrow', thisMonth: 'This month', choose: 'Choose', time: 'Time', apply: 'Apply', invalidTime: 'Choose a time within the allowed range.', weekdays: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] },
  km: { previous: 'មុន', next: 'បន្ទាប់', month: 'ខែ', year: 'ឆ្នាំ', today: 'ថ្ងៃនេះ', tomorrow: 'ថ្ងៃស្អែក', thisMonth: 'ខែនេះ', choose: 'ជ្រើសរើស', time: 'ម៉ោង', apply: 'អនុវត្ត', invalidTime: 'ជ្រើសរើសម៉ោងក្នុងចន្លោះដែលអនុញ្ញាត។', weekdays: ['ចន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហ.', 'សុក្រ', 'សៅរ៍', 'អាទិ.'] },
};
const iso = date => date.toISOString().slice(0, 10);
const dateFrom = day => new Date(day + 'T00:00:00Z');
const addDays = (day, offset) => iso(new Date(+dateFrom(day) + offset * DAY));
const dayLabel = day => day.split('-').reverse().join('/');
const today = () => iso(new Date(Date.now() + 7 * 3600000));
const timeLabels = {
  vi: { title: 'Chọn giờ (24h)', minute: 'Phút', second: 'Giây', done: 'Xong' },
  en: { title: 'Choose time (24h)', minute: 'Minute', second: 'Second', done: 'Done' },
  km: { title: 'ជ្រើសរើសម៉ោង (24h)', minute: 'នាទី', second: 'វិនាទី', done: 'រួចរាល់' },
};

function parseDay(value) {
  const local = /^(\d{1,2})[/.](\d{1,2})[/.](\d{4})$/.exec(value.trim());
  const day = local ? [local[3], local[2].padStart(2, '0'), local[1].padStart(2, '0')].join('-') : value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return '';
  const date = dateFrom(day);
  return Number.isFinite(+date) && iso(date) === day ? day : '';
}

function monthShift(day, offset) {
  const date = dateFrom(day.slice(0, 7) + '-01');
  date.setUTCMonth(date.getUTCMonth() + offset);
  return iso(date);
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function button(text, click, className) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', click);
  return node;
}

let current;
const editable = input => input instanceof HTMLInputElement && input.matches(selector) && !input.matches(':disabled');

function position() {
  if (!current) return;
  const { input, panel } = current;
  if (!editable(input) || !input.isConnected || !input.getClientRects().length) { close(false); return; }
  const rect = input.getBoundingClientRect();
  const viewport = window.visualViewport;
  const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
  const right = left + (viewport?.width ?? document.documentElement.clientWidth);
  const bottom = top + (viewport?.height ?? window.innerHeight);
  if (rect.bottom < top || rect.top > bottom) { close(false); return; }
  panel.style.maxWidth = Math.max(0, right - left - 16) + 'px';
  panel.style.maxHeight = Math.max(0, bottom - top - 16) + 'px';
  const height = panel.offsetHeight;
  const preferredTop = rect.bottom + 6 + height <= bottom - 8 ? rect.bottom + 6 : rect.top - height - 6;
  panel.style.left = Math.max(left + 8, Math.min(rect.left, right - panel.offsetWidth - 8)) + 'px';
  panel.style.top = Math.max(top + 8, Math.min(preferredTop, bottom - height - 8)) + 'px';
}

function close(restoreFocus = true) {
  if (!current) return;
  const { input, panel } = current;
  current = undefined;
  panel.remove();
  input.removeAttribute('aria-expanded');
  input.removeAttribute('aria-controls');
  if (restoreFocus && input.isConnected) input.focus({ preventScroll: true });
}

function timeEditor({ value, step, lang, expanded, canApply, onChange, onApply, standalone, endOfDay = false }) {
  const copy = labels[lang];
  const words = timeLabels[lang];
  const withSeconds = step === 'any' || step && Number(step) % 60 !== 0 || value.length > 5;
  const editor = el('div', 'fleet-time-editor');
  const entry = el('input');
  entry.type = 'text';
  entry.autocomplete = 'off';
  entry.placeholder = withSeconds ? 'HH:MM:SS' : 'HH:MM';
  entry.value = value;
  const field = el('label', '', copy.time);
  field.append(entry);
  const apply = button(standalone ? words.done : copy.apply, () => onApply(entry.value.trim()));
  const footer = el('div', 'fleet-calendar-time');
  footer.append(field, apply);
  const columns = el('div', 'fleet-time-columns');
  columns.hidden = !expanded;
  const controls = [];
  const update = () => {
    const time = entry.value.trim();
    apply.disabled = !canApply(time);
    entry.title = time && apply.disabled ? copy.invalidTime : '';
    onChange(time);
    const values = time.split(':');
    controls.forEach((items, index) => {
      const active = items.find(item => item.dataset.value === values[index]);
      items.forEach((item, i) => {
        item.setAttribute('aria-pressed', String(item === active));
        if (endOfDay && index === 1) item.disabled = values[0] === '24' && i !== 0;
        item.tabIndex = item === (active || items[0]) ? 0 : -1;
      });
    });
  };
  for (const [index, title] of [copy.time, words.minute, ...(withSeconds ? [words.second] : [])].entries()) {
    const column = el('div', 'fleet-time-column');
    column.append(el('strong', '', title));
    const list = el('div', 'fleet-time-options');
    list.setAttribute('role', 'group');
    list.setAttribute('aria-label', title);
    const items = Array.from({ length: index === 0 ? (endOfDay ? 25 : 24) : 60 }, (_, number) => {
      const text = String(number).padStart(2, '0');
      const option = button(text, () => {
        const parts = /^\d{2}:\d{2}/.test(entry.value) ? entry.value.split(':') : ['08', '00'];
        if (withSeconds && parts.length === 2) parts.push('00');
        parts[index] = text;
        if (endOfDay && parts[0] === '24') parts[1] = '00';
        entry.value = parts.join(':');
        update();
      });
      option.dataset.value = text;
      option.setAttribute('aria-label', title + ' ' + text);
      return option;
    });
    list.append(...items);
    list.addEventListener('keydown', event => {
      const i = items.indexOf(event.target);
      if (i < 0) return;
      const option = { ArrowUp: items[i - 1], ArrowDown: items[i + 1], Home: items[0], End: items.at(-1) }[event.key];
      if (option) {
        event.preventDefault();
        event.target.tabIndex = -1;
        option.tabIndex = 0;
        option.focus();
      }
    });
    controls.push(items);
    column.append(list);
    columns.append(column);
  }
  if (standalone) editor.append(el('strong', 'fleet-time-heading', words.title));
  editor.append(columns, footer);
  const scrollToSelection = () => controls.forEach(items => {
    const selected = items.find(item => item.getAttribute('aria-pressed') === 'true');
    if (selected) {
      const list = selected.parentElement;
      list.scrollTop += selected.getBoundingClientRect().top - list.getBoundingClientRect().top - (list.clientHeight - selected.clientHeight) / 2;
    }
  });
  entry.addEventListener('click', () => {
    columns.hidden = false;
    position();
    scrollToSelection();
  });
  entry.addEventListener('input', update);
  entry.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); if (!apply.disabled) apply.click(); }
  });
  update();
  return { editor, entry, scrollToSelection };
}

function open(input, keepInputFocus = false) {
  if (current?.input === input) {
    if (!keepInputFocus) current.panel.querySelector('[data-day]:not(:disabled), .fleet-time-editor input')?.focus();
    return;
  }
  close(false);
  const gpsTime = input.dataset.gpsTime;
  const mode = gpsTime ? 'time' : input.dataset.fleetDate != null ? 'text' : input.type;
  const lang = labels[document.documentElement.lang] ? document.documentElement.lang : 'vi';
  const copy = labels[lang];
  const label = input.getAttribute('aria-label') || input.labels?.[0]?.textContent?.trim() || (mode === 'time' ? copy.time : copy.month);
  const panel = el('div', 'fleet-calendar');
  panel.id = 'fleet-date-picker';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', copy.choose + ' ' + label);
  const dayNow = today();
  const min = mode === 'text' ? input.dataset.fleetMinDate || '' : input.min;
  const max = mode === 'text' ? input.dataset.fleetMaxDate || '' : input.max;
  const initial = parseDay(mode === 'month' ? input.value + '-01' : input.value);
  const lower = min.slice(0, 10), upper = max.slice(0, 10);
  const playback = mode === 'date' && input.hasAttribute('data-gps-calendar');
  const calendar = playback && input.dataset.gpsCalendar ? JSON.parse(input.dataset.gpsCalendar) : null;
  if (playback) panel.classList.add('fleet-calendar-gps');
  const gpsLabels = lang === 'vi' ? ['Có dữ liệu', 'Chờ đồng bộ', 'Không có điểm']
    : lang === 'km' ? ['មានទិន្នន័យ', 'រង់ចាំសមកាលកម្ម', 'គ្មានចំណុច'] : ['Has data', 'Sync pending', 'No points'];
  let selected = initial;
  let view = initial || (lower && dayNow < lower ? lower.padEnd(10, '-01') : upper && dayNow > upper ? upper.padEnd(10, '-01') : dayNow);
  view = view.slice(0, 7) + '-01';
  let time = input.value.split('T')[1] || '';
  const probe = input.cloneNode();
  if (gpsTime) probe.type = 'time';
  const allows = value => {
    if (gpsTime === 'to' && value === '24:00') return true;
    if (gpsTime && !/^[0-9]{2}:[0-9]{2}$/.test(value)) return false;
    if (calendar && !calendar.available.includes(value)) return false;
    if (mode === 'text') return (!min || value >= min) && (!max || value <= max);
    probe.value = value;
    return probe.value !== '' && probe.validity.valid;
  };
  const allowedDay = day => mode === 'datetime-local'
    ? (!lower || day >= lower) && (!upper || day <= upper)
    : allows(day);
  const commit = value => {
    if (!editable(input) || !input.isConnected || !allows(value)) return;
    if (mode === 'text') value = dayLabel(value);
    close();
    if (input.value === value) return;
    // Use the native setter so React also observes the change on controlled fields.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  };

  current = { input, panel };
  input.setAttribute('aria-controls', panel.id);
  input.setAttribute('aria-expanded', 'true');
  input.setAttribute('aria-haspopup', 'dialog');
  const host = input.closest('dialog, [role="dialog"]') || document.body;
  if (typeof panel.showPopover === 'function') panel.setAttribute('popover', 'manual');
  host.append(panel);
  if (panel.hasAttribute('popover')) panel.showPopover();

  if (mode === 'time') {
    panel.classList.add('fleet-time-popup');
    const { editor, entry, scrollToSelection } = timeEditor({
      value: input.value || (gpsTime ? input.placeholder : ''), step: input.step, lang, expanded: true, standalone: true, endOfDay: gpsTime === 'to',
      canApply: allows, onChange: () => {}, onApply: commit,
    });
    panel.append(editor);
    position();
    scrollToSelection();
    if (!keepInputFocus) (panel.querySelector('.fleet-time-options button[tabindex="0"]') || entry).focus({ preventScroll: true });
    return;
  }

  function render(focus) {
    const monthly = mode === 'month';
    const prev = button('‹', () => { view = monthShift(view, monthly ? -12 : -1); render('previous'); }, 'fleet-calendar-arrow');
    const next = button('›', () => { view = monthShift(view, monthly ? 12 : 1); render('next'); }, 'fleet-calendar-arrow');
    prev.setAttribute('aria-label', lang === 'vi' ? (monthly ? 'Năm trước' : 'Tháng trước') : copy.previous + ' ' + (monthly ? copy.year : copy.month));
    next.setAttribute('aria-label', lang === 'vi' ? (monthly ? 'Năm sau' : 'Tháng sau') : copy.next + ' ' + (monthly ? copy.year : copy.month));
    const heading = el('strong', '', monthly ? view.slice(0, 4) : lang === 'vi'
      ? 'Tháng ' + Number(view.slice(5, 7)) + ' / ' + view.slice(0, 4)
      : new Intl.DateTimeFormat(lang, { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(dateFrom(view)));
    heading.setAttribute('aria-live', 'polite');
    const header = el('div', 'fleet-calendar-header');
    if (playback) {
      prev.disabled = !!lower && view.slice(0, 7) <= lower.slice(0, 7);
      next.disabled = !!upper && view.slice(0, 7) >= upper.slice(0, 7);
    }
    header.append(prev, heading, next);
    const shortcuts = el('div', 'fleet-calendar-shortcuts');
    const choose = day => {
      if (mode !== 'datetime-local') { commit(monthly ? day.slice(0, 7) : day); return; }
      selected = day;
      view = day.slice(0, 7) + '-01';
      render('time');
    };
    for (const [day, text] of monthly ? [[dayNow, copy.thisMonth]] : [[dayNow, copy.today], [addDays(dayNow, 1), copy.tomorrow]]) {
      if (playback && (day !== dayNow || !allowedDay(day))) continue;
      const quick = button(text, () => choose(day));
      quick.disabled = monthly ? !allows(day.slice(0, 7)) : !allowedDay(day);
      quick.setAttribute('aria-pressed', String(monthly ? initial.slice(0, 7) === day.slice(0, 7) : selected === day));
      shortcuts.append(quick);
    }
    if (calendar) {
      const legend = el('div', 'fleet-gps-legend');
      gpsLabels.forEach((text, index) => {
        const key = el('span', '', text);
        key.dataset.gpsState = ['available', 'pending', 'empty'][index];
        legend.append(key);
      });
      const range = dayLabel(calendar.from) + ' – ' + dayLabel(calendar.through);
      const hint = lang === 'vi' ? 'Tối đa 31 ngày/lượt' : lang === 'km' ? 'អតិបរមា ៣១ ថ្ងៃ' : 'Up to 31 days';
      const limits = el('div', 'fleet-gps-limits', range + ' · ' + hint + ' (UTC+7)');
      shortcuts.append(limits, legend);
    }
    const grid = el('div', monthly ? 'fleet-calendar-grid fleet-calendar-months' : 'fleet-calendar-grid');
    if (!monthly) {
      for (const name of copy.weekdays) grid.append(el('span', 'fleet-calendar-weekday', name));
      for (let i = 0; i < (dateFrom(view).getUTCDay() + 6) % 7; i++) grid.append(el('span'));
    }
    const values = monthly
      ? Array.from({ length: 12 }, (_, i) => monthShift(view.slice(0, 4) + '-01-01', i))
      : Array.from({ length: (dateFrom(monthShift(view, 1)) - dateFrom(view)) / DAY }, (_, i) => addDays(view, i));
    for (const day of values) {
      const caption = monthly ? new Intl.DateTimeFormat(lang, { month: 'short', timeZone: 'UTC' }).format(dateFrom(day)) : String(Number(day.slice(8)));
      const item = button(caption, () => choose(day));
      item.dataset.day = day;
      item.disabled = monthly ? !allows(day.slice(0, 7)) : !allowedDay(day);
      item.setAttribute('aria-label', monthly ? caption + ' ' + day.slice(0, 4) : dayLabel(day));
      item.setAttribute('aria-pressed', String(monthly ? initial.slice(0, 7) === day.slice(0, 7) : selected === day));
      if (calendar && (!lower || day >= lower) && (!upper || day <= upper) && day >= calendar.from && day <= calendar.through) {
        const index = calendar.available.includes(day) ? 0 : calendar.pending.includes(day) ? 1 : 2;
        item.dataset.gpsState = ['available', 'pending', 'empty'][index];
        item.title = dayLabel(day) + ' · ' + gpsLabels[index];
        item.setAttribute('aria-label', item.title);
      }
      if (!monthly && day === dayNow) item.setAttribute('aria-current', 'date');
      grid.append(item);
    }
    grid.addEventListener('keydown', event => {
      const day = event.target.dataset.day;
      const offset = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: monthly ? -3 : -7, ArrowDown: monthly ? 3 : 7 }[event.key];
      if (!day || !offset) return;
      event.preventDefault();
      let target = monthly ? monthShift(day, offset) : addDays(day, offset);
      if (calendar) {
        while (target >= calendar.from && target <= calendar.through && !allowedDay(target)) target = addDays(target, Math.sign(offset));
      }
      if (!(monthly ? allows(target.slice(0, 7)) : allowedDay(target))) return;
      view = monthly ? target.slice(0, 4) + '-01-01' : target.slice(0, 7) + '-01';
      render(target);
    });
    panel.replaceChildren(header, shortcuts, grid);
    let timeInput;
    let scrollToSelection;
    if (mode === 'datetime-local') {
      const picker = timeEditor({
        value: time, step: input.step, lang, expanded: focus === 'time',
        canApply: value => !!selected && allows(selected + 'T' + value),
        onChange: value => { time = value; },
        onApply: value => commit(selected + 'T' + value),
      });
      timeInput = picker.entry;
      scrollToSelection = picker.scrollToSelection;
      panel.append(picker.editor);
    }
    position();
    if (focus === 'time') scrollToSelection?.();
    if (focus === 'input') return;
    const target = focus === 'previous' ? prev : focus === 'next' ? next : focus === 'time' ? timeInput
      : focus ? grid.querySelector('[data-day="' + focus + '"]')
      : grid.querySelector('button:not(:disabled)[aria-pressed="true"]') || grid.querySelector('button:not(:disabled)[aria-current="date"]') || grid.querySelector('button:not(:disabled)') || prev;
    target?.focus({ preventScroll: true });
  }

  render(keepInputFocus ? 'input' : undefined);
}

document.addEventListener('pointerdown', event => {
  if (current?.panel.contains(event.target)) return;
  if (current && event.target !== current.input) close(false);
  // Keep the browser's own picker from opening, while leaving direct keyboard entry available.
  if (event.button === 0 && editable(event.target) && event.target.type !== 'text') event.preventDefault();
}, true);

document.addEventListener('click', event => {
  if (!editable(event.target) || event.defaultPrevented) return;
  event.preventDefault();
  open(event.target, event.target.type === 'text');
}, true);

document.addEventListener('focusin', event => {
  if (editable(event.target)) event.target.setAttribute('aria-haspopup', 'dialog');
  if (current && current.input !== event.target && !current.panel.contains(event.target)) close(false);
});
const closeOnManualEntry = event => { if (current?.input === event.target) close(false); };
document.addEventListener('input', closeOnManualEntry, true);
document.addEventListener('paste', closeOnManualEntry, true);

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && current) {
    event.preventDefault();
    event.stopPropagation();
    close();
    return;
  }
  if (editable(event.target) && (event.key === 'Enter' || event.altKey && event.key === 'ArrowDown' || event.target.type === 'time' && event.key === ' ')) {
    event.preventDefault();
    open(event.target);
    return;
  }
  if (!current?.panel.contains(event.target) || event.key !== 'Tab') return;
  const controls = [...current.panel.querySelectorAll('button:not(:disabled):not([tabindex="-1"]), input:not(:disabled)')].filter(control => !control.closest('[hidden]'));
  if (event.shiftKey ? event.target === controls[0] : event.target === controls.at(-1)) {
    event.preventDefault();
    (event.shiftKey ? controls.at(-1) : controls[0])?.focus();
  }
}, true);

window.addEventListener('popstate', () => close(false));
window.addEventListener('resize', position);
window.addEventListener('scroll', event => { if (!(event.target instanceof Node && current?.panel.contains(event.target))) position(); }, true);
window.visualViewport?.addEventListener('resize', position);
window.visualViewport?.addEventListener('scroll', position);
