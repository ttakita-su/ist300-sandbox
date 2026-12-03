// Rotation Lite: the app shell. Three tabs (Closet, Add, Outfits) and a hash router.
//
// Each screen module exports render(ctx) and draws into ctx.main. ctx.signal is aborted when the
// person leaves the screen: listeners added with { signal } go away with it, and a screen still
// waiting on storage or the network checks ctx.live() before drawing.
import { html, render } from '../../js/lib/html.js';
import { icon } from '../../js/lib/icons.js';
import { addExampleOnce } from './demo.js';
import { releasePhotos } from './media.js';
import * as closet from './screens/closet.js';
import * as item from './screens/item.js';
import * as add from './screens/add.js';
import * as outfits from './screens/outfits.js';

const main = document.getElementById('main');
const tabbar = document.getElementById('tabbar');

const TABS = [
  { id: 'closet', label: 'Closet', href: '#/closet', icon: 'hanger' },
  { id: 'add', label: 'Add clothes', href: '#/add', icon: 'plus', add: true },
  { id: 'outfits', label: 'Outfits', href: '#/outfits', icon: 'layers' },
];

// [pattern, tab, screen function]; the first match wins.
const ROUTES = [
  [/^\/(?:closet)?$/, 'closet', closet.render],
  [/^\/item\/([\w-]+)$/, 'closet', item.render],
  [/^\/add$/, 'add', add.renderChoice],
  [/^\/add\/photo$/, 'add', add.renderPhoto],
  [/^\/add\/search$/, 'add', add.renderSearch],
  [/^\/outfits$/, 'outfits', outfits.renderList],
  [/^\/outfits\/new$/, 'outfits', outfits.renderEditor],
  [/^\/outfit\/([\w-]+)$/, 'outfits', outfits.renderOutfit],
  [/^\/outfit\/([\w-]+)\/edit$/, 'outfits', outfits.renderEditor],
];

render(
  tabbar,
  html`<a class="tabbar-brand" href="#/closet"><img class="lite-logo" src="./icons/logo.svg" alt="" width="28" height="28">Rotation <span class="lite-badge">Lite</span></a>
    ${TABS.map(
      (t) => html`<a class="tab${t.add ? ' tab-add' : ''}" href="${t.href}" data-tab="${t.id}">
        ${icon(t.icon)}<span class="tab-text">${t.label}</span>
      </a>`,
    )}`,
);

let controller = null;
let first = true;

function notFound(ctx) {
  ctx.setTitle('Not found');
  render(
    ctx.main,
    html`<section class="state">
      <span class="state-icon">${icon('compass')}</span>
      <h1>This page doesn't exist</h1>
      <p>It may have been deleted.</p>
      <div class="button-row"><a class="btn btn-primary" href="#/closet">Go to your closet</a></div>
    </section>`,
  );
}

async function route() {
  controller?.abort();
  controller = new AbortController();
  const { signal } = controller;
  releasePhotos();

  const rawPath = location.hash.replace(/^#/, '').split('?')[0];
  let path;
  try {
    // A hash that isn't a route (such as #main) opens the closet.
    path = rawPath.startsWith('/') ? decodeURIComponent(rawPath) : '/';
  } catch {
    path = '\u0000'; // a malformed %-escape: Not found
  }
  let match = null;
  let tab = null;
  let screen = notFound;
  for (const [pattern, routeTab, fn] of ROUTES) {
    match = pattern.exec(path);
    if (match) {
      tab = routeTab;
      screen = fn;
      break;
    }
  }
  for (const link of tabbar.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }

  const ctx = {
    main,
    params: match ? match.slice(1) : [],
    signal,
    live: () => !signal.aborted,
    go: (hash) => {
      location.hash = hash;
    },
    setTitle: (title) => {
      document.title = title ? `${title} · Rotation Lite` : 'Rotation Lite';
    },
  };
  try {
    await screen(ctx);
  } catch (error) {
    if (signal.aborted) return;
    console.error(error);
    render(
      main,
      html`<section class="state state-danger" role="alert">
        <span class="state-icon">${icon('warning')}</span>
        <h1>Something went wrong</h1>
        <p>${error?.message || 'Try again.'}</p>
        <div class="button-row"><button type="button" class="btn btn-secondary" data-retry>${icon('refresh')}Try again</button></div>
      </section>`,
    );
    main.querySelector('[data-retry]')?.addEventListener('click', route, { signal });
  }
  if (signal.aborted) return;
  // Move focus to the new screen so keyboard and screen reader users start at its top.
  if (!first) main.focus({ preventScroll: true });
  window.scrollTo(0, 0);
  first = false;
  document.documentElement.dataset.ready = 'true';
}

// The skip link would change the hash (and so the screen); it moves focus instead.
document.querySelector('.skip-link')?.addEventListener('click', (event) => {
  event.preventDefault();
  main.focus();
});

window.addEventListener('hashchange', route);
route();
// A first visit to an empty closet gets the example outfit in the background, so a slow picture
// never holds up the first screen. Once it lands, only the closet and outfits lists are redrawn:
// any other screen may hold something the person has started.
addExampleOnce()
  .then((added) => {
    if (added && /^#?\/?(closet|outfits)?$/.test(location.hash)) route();
  })
  .catch((error) => console.warn('Example outfit:', error));
