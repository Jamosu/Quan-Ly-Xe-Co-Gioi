import { useEffect, useRef, useState } from 'react';
import { BookOpen, CheckCircle2, ChevronLeft, ChevronRight, ExternalLink, Search, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { NavGroup } from './Sidebar';
import { guideImage, guideTopics, relatedPages } from './guideTopics';
import { visibleTask, type Task } from './guide/task';
import './user-guide.css';

const normalize = (s: string) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g,'d').replace(/\*\*/g,'');
const rich = (s: string) => s.split('**').map((part, i) => i % 2 ? <strong key={i}>{part}</strong> : part);

export function guideGroups(modules: NavGroup[]) {
  const groups: { title: string; pages: {label: string; path: string}[] }[] = [];
  for (const module of modules) {
    const pages = module.path ? [{ label: module.title, path: module.path }]
      : (module.children ?? []).flatMap(item => item.children ?? [item]);
    const title = module.path && module.id !== 'alerts' ? 'Tổng quan và đội xe' : module.title;
    const group = groups.at(-1);
    if (group?.title === title) group.pages.push(...pages);
    else if (pages.length) groups.push({ title, pages });
  }
  return groups;
}

function Illustration({ name, label }: { name: string; label: string }) {
  return <details className="guide-picture">
    <summary title="Bấm để phóng to hoặc thu nhỏ">
      <img loading="lazy" alt={'Minh họa ' + label} src={'/user-guide/' + name + '.png'} />
    </summary>
  </details>;
}

type Page = { path: string; label: string; tasks: Task[] };
function Walkthrough({ page, current, change, close, exit, related, browse }: {
  related: Page[]; browse: (path: string) => void;
  page: Page; current: Task; change: (task: Task) => void; close: () => void; exit: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  function go(n: number) {
    setIndex(n);
    dialog.current?.querySelectorAll('li')[n]?.scrollIntoView({ block: 'nearest' });
  }
  const other = page.tasks.filter(item => item !== current);
  const image = current.image || guideImage(page.path);
  return <dialog ref={dialog} aria-labelledby="guide-action" className="guide-task"
      onCancel={event => { event.stopPropagation(); close(); }}>
    <header>
      <div className="min-w-0 flex-1">
        <div className="text-sm font-semibold text-emerald-800">{page.label}</div>
        <h2 id="guide-action" className="font-bold text-lg">{current.title}</h2>
      </div>
      <button className="p-2 rounded-lg hover:bg-slate-100" onClick={close} aria-label="Đóng thao tác"><X size={20}/></button>
    </header>
    <div className="guide-instructions">
      <ol>
        {current.steps.map((step, i) => <li key={i}>
          <button type="button" onClick={() => go(i)} aria-current={index === i ? 'step' : undefined}>
            <b>{i+1}</b><span>{rich(step)}</span>
          </button>
        </li>)}
      </ol>
      <div className="guide-result">
        <CheckCircle2 size={19}/><div><h3>Kết quả cần kiểm tra</h3>{rich(current.result)}</div>
      </div>
      {image && <details className="guide-example" open={!!current.image}>
        <summary>{current.image ? 'Minh họa thao tác' : 'Xem hình minh họa trang'}</summary>
        <Illustration name={image} label={current.image ? current.title : page.label} />
      </details>}
      {!!other.length && <div className="guide-related">
        <h3>Thao tác khác trên trang này</h3>
        {other.map(item => <button key={item.title} onClick={() => change(item)}>{item.title} <ChevronRight size={15}/></button>)}
      </div>}
      {!!related.length && <div className="guide-related">
        <h3>Xem tiếp hướng dẫn ở trang liên quan</h3>
        {related.map(item => <button key={item.path} onClick={() => browse(item.path)}>{item.label} <ChevronRight size={15}/></button>)}
      </div>}
    </div>
    <footer>
      <div className="flex items-center gap-2">
        <button type="button" disabled={!index} aria-label="Bước trước" onClick={() => go(index-1)}><ChevronLeft size={17}/></button>
        <span aria-live="polite">Bước {index+1}/{current.steps.length}</span>
        <button type="button" disabled={index === current.steps.length-1} aria-label="Bước tiếp theo" onClick={() => go(index+1)}><ChevronRight size={17}/></button>
      </div>
      <Link to={page.path} onClick={exit}>Mở trang <ExternalLink size={15}/></Link>
    </footer>
  </dialog>;
}

export default function UserGuide({ modules, onClose }: { modules: NavGroup[]; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const nav = useRef<HTMLElement>(null);
  const [selected, setSelected] = useState('');
  const [query, setQuery] = useState('');
  const [opened, setOpened] = useState<{ path: string; title: string }>();
  const terms = normalize(query.trim()).split(/\s+/);
  const authorized = guideGroups(modules).map(group => ({ ...group, pages: group.pages.map(page => ({
    ...page, tasks: (guideTopics[page.path] ?? []).filter(item => visibleTask(page.path, item))
  })) }));
  const groups = !query.trim() ? authorized : authorized.map(group => ({ ...group, pages: group.pages.map(page => ({
    ...page, tasks: page.tasks.filter(item => {
      const text = normalize([page.label, item.title, ...item.steps, item.result].join(' '));
      return terms.every(word => text.includes(word));
    })
  })).filter(page => page.tasks.length) })).filter(group => group.pages.length);
  const pages = authorized.flatMap(group => group.pages);
  const page = opened && pages.find(p => p.path === opened.path);
  const related = page ? pages.filter(p => relatedPages[page.path]?.includes(p.path)) : [];
  const current = page?.tasks.find(item => item.title === opened?.title);
  const active = groups.some(group => group.pages.some(p => p.path === selected))
    ? selected : groups[0]?.pages[0]?.path || '';
  useEffect(() => {
    const element = dialog.current!;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    element.showModal();
    return () => { element.close(); document.body.style.overflow = previous; };
  }, []);
  useEffect(() => {
    if (opened && !current) setOpened(undefined);
  }, [opened, current]);
  useEffect(() => {
    nav.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest' });
  }, [active]);

  function jump(path: string) {
    const target = Array.from(content.current!.children).find(el => el.getAttribute('data-path') === path);
    if (!target) return;
    target.scrollIntoView({ block: 'start' });
    setSelected(path);
  }
  function browse(path: string) {
    setOpened(undefined);
    setQuery('');
    requestAnimationFrame(() => { if (content.current) jump(path); });
  }

  function track() {
    const panel = content.current!;
    const line = panel.getBoundingClientRect().top + 50;
    const sections = Array.from(panel.querySelectorAll('section'));
    const entry = panel.scrollTop + panel.clientHeight >= panel.scrollHeight - 1
      ? sections.at(-1) : sections.reverse().find(section => section.getBoundingClientRect().top <= line);
    if (entry) setSelected(entry.dataset.path!);
  }

  return <dialog ref={dialog} aria-labelledby="fleet-guide-title" className="fleet-guide" onCancel={onClose}>
    <header className="guide-header">
      <h1 id="fleet-guide-title"><BookOpen size={21} className="text-emerald-800" />Hướng dẫn sử dụng</h1>
      <label><Search size={18}/><input type="search" placeholder="Tìm trang hoặc thao tác…" aria-label="Tìm trang hoặc thao tác"
        value={query} onChange={event => { setQuery(event.target.value); setSelected(''); content.current!.scrollTop = 0; }}/></label>
      <button type="button" aria-label="Đóng hướng dẫn" className="p-2 rounded-lg hover:bg-slate-100" onClick={onClose}><X size={20}/></button>
    </header>
    {!!groups.length && <select className="guide-select" aria-label="Mục lục" value={active} onChange={event => jump(event.target.value)}>
      {groups.map(group => <optgroup label={group.title} key={group.title}>
        {group.pages.map(p => <option key={p.path} value={p.path}>{p.label}</option>)}
      </optgroup>)}
    </select>}
    <div className="guide-layout">
      <nav ref={nav} aria-label="Mục lục">
        <strong>Mục lục</strong>
        {groups.map(group => <div key={group.title}>
          <h2>{group.title}</h2>
          {group.pages.map(({ path, label }, i) => <button type="button" key={path}
            aria-current={active === path ? 'location' : undefined} onClick={() => jump(path)}>
            <b>{i + 1}</b>{label}
          </button>)}
        </div>)}
      </nav>
      <div className="guide-content" ref={content} onScroll={track}>
        {!groups.length && <p className="p-6 text-center" role="status">Không tìm thấy thao tác phù hợp. Hãy thử từ khóa ngắn hơn.</p>}
        {groups.map(group => group.pages.map(({ path, label, tasks }, i) => {
          const picture = guideImage(path);
          return <section data-path={path} key={path}>
            <header className="flex items-center gap-2 mb-3">
              <b>{i + 1}</b><h2 className="flex-1 font-bold text-lg">{label}</h2>
              <Link to={path} onClick={onClose} aria-label={'Mở ' + label}
                className="flex items-center gap-1 text-emerald-800 text-sm font-semibold hover:underline">Mở trang <ExternalLink size={15} /></Link>
            </header>
            <div className={picture ? 'guide-body illustrated' : 'guide-body'}>
              <div className="guide-options">
                {tasks.map(item => <button type="button" key={item.title} aria-haspopup="dialog"
                  onClick={() => setOpened({ path, title: item.title })}>
                  <span>{item.title}</span><small>{item.steps.length} bước</small><ChevronRight size={16}/>
                </button>)}
              </div>
              {picture && <Illustration name={picture} label={label}/>}
            </div>
          </section>;
        }))}
      </div>
    </div>
    {page && current && <Walkthrough key={page.path + current.title} page={page} current={current} related={related} browse={browse}
      change={item => setOpened({ path: page.path, title: item.title })} close={() => setOpened(undefined)} exit={onClose}/>}
  </dialog>;
}
