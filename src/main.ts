import 'uplot/dist/uPlot.min.css';
import './style.css';
import * as compare from './compare.ts';
import * as explorer from './explorer.ts';
import * as resolution from './resolution.ts';
import { plotPng } from './plots.ts';
import { byId, download, perFrame, tableCsv } from './ui.ts';

const VIEWS = [
  { tab: 'tab-leak', view: 'view-leak', form: 'leak-form', module: explorer },
  { tab: 'tab-cmp', view: 'view-cmp', form: 'cmp-form', module: compare },
  { tab: 'tab-res', view: 'view-res', form: 'res-form', module: resolution },
  { tab: 'tab-theory', view: 'view-theory', form: null, module: null },
] as const;
let current = 0;

// ---------------------------------------------------------------- shareable state

/** Every control's value lives in the URL hash, so a copied link reopens the same view. */
function saveState(): void {
  const p = new URLSearchParams({ tab: VIEWS[current].tab });
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLSelectElement>('input[id], select[id]')) {
    p.set(el.id, el instanceof HTMLInputElement && el.type === 'checkbox' ? (el.checked ? '1' : '0') : el.value);
  }
  for (const list of document.querySelectorAll<HTMLElement>('[data-list]')) {
    p.set(list.id, Array.from(list.querySelectorAll<HTMLInputElement>('input:checked'), (el) => el.value).join(','));
  }
  history.replaceState(null, '', `#${p}`);
}
const scheduleSave = perFrame(saveState);
document.addEventListener('input', scheduleSave);
document.addEventListener('change', scheduleSave);

/** Applies a shared link. Its values are untrusted: they only touch existing controls and known options. */
function loadState(): number {
  const p = new URLSearchParams(location.hash.slice(1));
  for (const [key, value] of p) {
    const el = document.getElementById(key);
    if (el instanceof HTMLInputElement) {
      if (el.type === 'checkbox') el.checked = value === '1';
      else el.value = value; // ranges clamp themselves; numbers are range-checked again when read
    } else if (el instanceof HTMLSelectElement) {
      if (Array.from(el.options).some((o) => o.value === value)) el.value = value;
    } else if (el?.dataset.list !== undefined) {
      const on = new Set(value.split(','));
      el.querySelectorAll<HTMLInputElement>('input').forEach((input) => {
        input.checked = on.has(input.value);
      });
    }
  }
  return Math.max(0, VIEWS.findIndex((v) => v.tab === p.get('tab')));
}

// ---------------------------------------------------------------- tabs

function selectTab(i: number): void {
  current = i;
  VIEWS.forEach((v, j) => {
    const tab = byId(v.tab);
    tab.setAttribute('aria-selected', String(i === j));
    tab.tabIndex = i === j ? 0 : -1;
    byId(v.view).hidden = i !== j;
  });
  VIEWS[i].module?.render();
  scheduleSave();
}

VIEWS.forEach((v, i) => {
  const tab = byId(v.tab);
  tab.addEventListener('click', () => selectTab(i));
  tab.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const j = (i + (e.key === 'ArrowRight' ? 1 : VIEWS.length - 1)) % VIEWS.length;
    selectTab(j);
    byId(VIEWS[j].tab).focus();
  });
  if (v.form && v.module) {
    const form = byId<HTMLFormElement>(v.form);
    const schedule = perFrame(v.module.render);
    form.addEventListener('input', schedule);
    form.addEventListener('change', schedule);
    form.addEventListener('submit', (e) => e.preventDefault());
  }
});
byId('c-trade').addEventListener('change', () => compare.render());
byId('r-try').addEventListener('click', () => {
  const pick = resolution.bestPick();
  if (!pick) return;
  explorer.showTwoTone(pick);
  selectTab(0);
});

// ---------------------------------------------------------------- theme

const themeButton = byId<HTMLButtonElement>('theme');

function setTheme(theme: string): void {
  document.documentElement.dataset.theme = theme;
  themeButton.setAttribute('aria-pressed', String(theme === 'dark'));
  themeButton.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
}

function storedTheme(): string | null {
  try {
    return localStorage.getItem('sp09-theme');
  } catch {
    return null; // storage blocked (private window): fall back to the system setting
  }
}

themeButton.addEventListener('click', () => {
  const theme = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  setTheme(theme);
  try {
    localStorage.setItem('sp09-theme', theme);
  } catch {
    // storage blocked: the choice is simply not remembered
  }
  for (const v of VIEWS) v.module?.reset(); // charts read colours when they mount
  VIEWS[current].module?.render();
});

// ---------------------------------------------------------------- share, export, install, offline

const shareStatus = byId('share-status');
byId('share').addEventListener('click', async () => {
  saveState();
  try {
    await navigator.clipboard.writeText(location.href);
    shareStatus.textContent = 'Link copied';
  } catch {
    window.prompt('Copy this link', location.href);
  }
  setTimeout(() => {
    shareStatus.textContent = '';
  }, 2500);
});

document.addEventListener('click', async (e) => {
  const button = (e.target as Element).closest<HTMLButtonElement>('button[data-png], button[data-csv]');
  if (button?.dataset.png) {
    const blob = await plotPng(byId(button.dataset.png));
    if (blob) download(blob, `sp09-${button.dataset.png}.png`);
  } else if (button?.dataset.csv) {
    const csv = tableCsv(byId<HTMLTableElement>(button.dataset.csv));
    download(new Blob([csv], { type: 'text/csv' }), `sp09-${button.dataset.csv}.csv`);
  }
});

const installButton = byId<HTMLButtonElement>('install');
let installPrompt: (Event & { prompt: () => Promise<void> }) | null = null;
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installPrompt = e as Event & { prompt: () => Promise<void> };
  installButton.hidden = false;
});
installButton.addEventListener('click', async () => {
  await installPrompt?.prompt();
  installPrompt = null;
  installButton.hidden = true;
});

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  navigator.serviceWorker.register('./sw.js').catch((err) => console.warn('Offline support unavailable:', err));
}

setTheme(storedTheme() ?? (window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'));
selectTab(loadState());
