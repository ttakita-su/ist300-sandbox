// Rotation Lite: adding clothes. Two ways only:
//   Take a photo   take or choose a photo, then Rotation AI labels it and finds the best match
//                  online (with the local server and a vision key), or name it yourself; save.
//   Search online  type words or paste a store link (needs the local server, npm start), pick a
//                  result, check the details, save. The store's picture is downloaded and kept.
import { html, raw, render as paint, safeUrl } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { toast, toastError, withBusy } from '../../../js/lib/ui.js';
import { asStoreLink, checkItem, formFromDraft, formFromLabel, linkFromDraft, linkProblem } from '../model.js';
import { addItem } from '../store.js';
import { downloadStoreImage, draftFromWeb, photoUrl, preparePhoto, searchCopy, web } from '../media.js';
import { clearErrors, itemFields, readItemFields, showErrors, storeLink } from '../views.js';

const MAX_LISTINGS = 12;
const MAX_PAGES = 8;

// Where a photo goes for a photo search, by the engine the local server uses. Bing visual search
// (the fallback with no vision model) currently asks for browser verification, so Lite doesn't
// offer the photo search with it.
// With Google, Rotation AI works like a visual search: Google looks for this exact item from the
// photo itself, and its own matches are the results (no search for a name).
const EXACT_ENGINES = new Set(['google-claude', 'google']);

const PHOTO_SENDS = {
  'google-claude': "Sends this photo to Google to find this exact item online, and to Anthropic's Claude to fill in its name, kind and color. Rotation doesn't keep a copy.",
  google: "Sends this photo to Google to find this exact item online. Rotation doesn't keep a copy.",
  claude: "Sends this photo to Anthropic's Claude to name the item, then searches Bing Shopping for that name. Rotation doesn't keep a copy.",
  local: "Sends this photo to a vision model on the computer running Rotation to name the item, then searches Bing Shopping for that name. The photo doesn't go to any online service.",
};

/** The loading screen's steps for Rotation AI, by the engine the local server uses. */
function aiSteps(engine) {
  const looking = {
    'google-claude': 'Labeling your item and looking for the same photo online…',
    claude: 'Labeling your item…',
    google: 'Looking for the same photo online…',
    local: 'Labeling your item on the computer running Rotation…',
  }[engine] ?? 'Labeling your item…';
  return [
    { key: 'prepare', todo: 'Get your photo ready', active: () => 'Getting your photo ready…', done: () => 'Photo ready' },
    {
      key: 'label',
      todo: 'Label the item',
      active: () => looking,
      done: (label) => (label ? `Labeled it “${label}”` : 'Labeled it'),
      wait: engine === 'local' ? 'This can take up to half a minute.' : 'This usually takes a few seconds.',
    },
    EXACT_ENGINES.has(engine)
      ? { key: 'search', todo: 'Find this exact item online', active: () => 'Looking online for this exact item…', done: () => 'Looked online' }
      : { key: 'search', todo: 'Search stores for it', active: (label) => (label ? `Searching stores for “${label}”…` : 'Searching stores…'), done: () => 'Searched stores' },
    { key: 'best', todo: 'Pick the best match', active: () => 'Picking the best match…', done: () => 'Picked the best match' },
  ];
}

const backHead = (title, back = '#/add') => html`<header class="back-head">
  <a class="icon-btn" href="${back}" aria-label="Back">${icon('chevron-left')}</a>
  <h1>${title}</h1>
</header>`;

const failure = (title, body) => html`<div class="notice notice-warn" role="alert">${icon('warning')}<div class="stack stack-xs">
  <strong>${title}</strong>${body ? html`<span>${body}</span>` : ''}</div></div>`;

// One short message for screen readers, instead of re-reading whole result lists.
const announcer = html`<p class="visually-hidden" role="status" data-announce></p>`;
const announce = (ctx, text) => {
  const el = ctx.main.querySelector('[data-announce]');
  if (el) el.textContent = text;
};

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// ---------- The choice ----------

/** "Add clothes": the two ways. */
export async function renderChoice(ctx) {
  ctx.setTitle('Add clothes');
  paint(
    ctx.main,
    html`<header class="screen-head"><div><h1>Add clothes</h1><p class="lede">Two ways to add something you own.</p></div></header>
      <ul class="lite-ways">
        <li>
          <a class="lite-way" href="#/add/photo" data-photo-way>
            <span class="lite-way-icon">${icon('camera')}</span>
            <span class="lite-way-text"><strong>Take a photo <span class="lite-ai-badge" data-ai-badge hidden>${icon('sparkle')}Rotation AI</span></strong>
              <span data-photo-text>Snap it, give it a name, done. Your photo stays in this browser.</span></span>
            ${icon('chevron-right')}
          </a>
        </li>
        <li>
          <a class="lite-way" href="#/add/search">
            <span class="lite-way-icon">${icon('search')}</span>
            <span class="lite-way-text"><strong>Search online</strong><span>Type what it is, or paste a link from a store. Rotation finds the picture and details.</span>
              <span class="lite-way-note" data-search-note hidden></span></span>
            ${icon('chevron-right')}
          </a>
        </li>
      </ul>`,
  );
  const { live, photoEngine } = await web.status();
  if (!ctx.live()) return;
  if (live && PHOTO_SENDS[photoEngine]) {
    // Rotation AI is the headline way to add: say what it does, on the card itself. Only here can
    // the photo leave the browser, so only here does the card say when it would.
    ctx.main.querySelector('[data-photo-way]').classList.add('is-ai');
    ctx.main.querySelector('[data-ai-badge]').hidden = false;
    ctx.main.querySelector('[data-photo-text]').textContent = `${EXACT_ENGINES.has(photoEngine)
      ? 'Snap it, and Rotation AI finds the exact item online and fills in the details.'
      : 'Snap it, and Rotation AI names it and fills in the details.'} You check everything before it’s saved. Your photo stays in this browser unless you choose Rotation AI.`;
  }
  if (live) return;
  const note = ctx.main.querySelector('[data-search-note]');
  note.textContent = 'Not available on this site.';
  note.hidden = false;
}

// ---------- Take a photo ----------

/** "Take a photo": pick or take a photo, then name it and save. */
export async function renderPhoto(ctx) {
  ctx.setTitle('Take a photo');
  let photo = null;
  let photoSrc = null; // one object URL for the photo, shared by every repaint of this screen
  let link = null; // a store page the person picked from Rotation AI's matches
  let matchPicture = null; // that match's picture, which can be kept instead of the person's photo
  // On a phone the camera and the photo library are different; on a computer both open the same picker.
  const touch = (navigator.maxTouchPoints ?? 0) > 0 || (window.matchMedia?.('(any-pointer: coarse)').matches ?? false);

  const pickStep = (error = null) => {
    paint(
      ctx.main,
      html`${backHead('Take a photo')}
        <div data-ai-promo></div>
        <div class="lite-capture">
          <span class="lite-capture-art">${icon('camera')}</span>
          <p>Lay the item flat or hang it up, in good light, with nothing else in the picture.</p>
          ${touch
            ? html`<label class="btn btn-primary btn-block lite-file">${icon('camera')}Take a photo
                  <input class="visually-hidden" type="file" accept="image/*" capture="environment" data-file>
                </label>
                <label class="btn btn-secondary btn-block lite-file">${icon('image')}Choose from your photos
                  <input class="visually-hidden" type="file" accept="image/*" data-file>
                </label>`
            : html`<label class="btn btn-primary btn-block lite-file">${icon('image')}Choose a photo
                  <input class="visually-hidden" type="file" accept="image/*" data-file>
                </label>
                <p class="small muted">Pick a photo of the item from your computer.</p>`}
          <p class="small muted" data-busy hidden role="status">Getting your photo ready…</p>
          ${error ? failure("This photo can't be used", error) : ''}
        </div>`,
    );
    // With Rotation AI on, the photo screen says up front what it will do with the photo.
    const promo = ctx.main.querySelector('[data-ai-promo]');
    web.status().then(({ live, photoEngine }) => {
      if (!ctx.live() || !live || !PHOTO_SENDS[photoEngine] || !promo.isConnected) return;
      paint(
        promo,
        html`<section class="panel lite-ai is-hero lite-ai-promo stack stack-xs" aria-labelledby="ai-promo-heading">
          <h2 id="ai-promo-heading">${icon('sparkle')}Rotation AI does the rest</h2>
          <p>${EXACT_ENGINES.has(photoEngine)
            ? 'After your photo, Rotation AI finds the exact item online, then fills in its name, kind and color. You check everything before it’s saved.'
            : 'After your photo, Rotation AI names the item and fills in its kind and color. You check everything before it’s saved.'}</p>
        </section>`,
      );
    });
    for (const input of ctx.main.querySelectorAll('[data-file]')) {
      input.addEventListener(
        'change',
        async () => {
          const file = input.files?.[0];
          if (!file) return;
          ctx.main.querySelector('[data-busy]').hidden = false;
          try {
            photo = await preparePhoto(file);
            photoSrc = photoUrl(photo);
            ai = null;
            link = null;
            matchPicture = null;
            manual = false;
          } catch (err) {
            if (!ctx.live()) return;
            pickStep(err?.message || 'Choose another photo.');
            ctx.main.focus({ preventScroll: true });
            return;
          }
          if (ctx.live()) await nameStep();
        },
        { signal: ctx.signal },
      );
    }
  };

  // Rotation AI's answer for this photo: { label, rows } once it has run, { label, rows: [],
  // searchFailed: true } when it labeled the photo but the store search failed, { failed: true }
  // when it couldn't label it; null before. A new photo clears it. aiTurn drops answers the person cancelled.
  let ai = null;
  let aiTurn = 0;
  let manual = false; // the person chose to name it themselves instead

  const nameStep = async (values = {}) => {
    const { live, photoEngine } = await web.status();
    if (!ctx.live()) return;
    const aiOn = live && Boolean(PHOTO_SENDS[photoEngine]);
    const best = ai?.rows?.[0] ?? null;
    const more = ai?.rows?.slice(1) ?? [];
    const firstChoice = aiOn && !ai;
    // Naming it yourself is the fallback: shown when there's no Rotation AI, after it has answered
    // (to check its label), when it failed, or when the person asks for it.
    const showForm = !aiOn || Boolean(ai) || manual;
    paint(
      ctx.main,
      html`${backHead('Name it')}
        ${announcer}
        <div class="lite-detail">
          <div class="stack stack-sm">
            <div class="media is-photo media-wide"><img src="${safeUrl(photoSrc)}" alt="Your photo"></div>
            <button type="button" class="btn btn-ghost" data-retake>${icon('camera')}Use a different photo</button>
          </div>
          <div class="stack">
            ${aiOn ? aiPanel(photoEngine, best, more) : ''}
            ${showForm
              ? ''
              : html`<p class="lite-manual"><button type="button" class="link-btn" data-manual>Name it yourself instead</button></p>`}
            <form class="stack" data-save novalidate ${showForm ? '' : raw('hidden')}>
              ${aiOn ? html`<h2 class="lite-form-head">${ai && !ai.failed ? 'Check the details' : 'Name it yourself'}</h2>` : ''}
              ${itemFields(values, 'photo')}
              <p class="small muted" data-link-note ${link ? '' : raw('hidden')}>${link ? `Using the match from ${link.host}.` : ''}</p>
              <label class="lite-check" data-picture-choice ${matchPicture ? '' : raw('hidden')}>
                <input type="checkbox" name="online-picture" checked>
                <span>Keep the sharper picture from the match instead of my photo</span>
              </label>
              <button type="submit" class="btn btn-primary btn-block">${icon('check')}Save to my closet</button>
            </form>
          </div>
        </div>`,
    );
    const form = ctx.main.querySelector('[data-save]');
    (ctx.main.querySelector('[data-ai]') && firstChoice && !manual ? ctx.main.querySelector('[data-ai]') : form.querySelector('input[name="name"]')).focus();
    ctx.main.querySelector('[data-manual]')?.addEventListener(
      'click',
      () => {
        manual = true;
        nameStep(values);
      },
      { signal: ctx.signal },
    );
    ctx.main.querySelector('[data-retake]').addEventListener(
      'click',
      () => {
        ai = null;
        link = null;
        matchPicture = null;
        manual = false;
        pickStep();
        ctx.main.focus({ preventScroll: true });
      },
      { signal: ctx.signal },
    );
    form.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        clearErrors(form);
        const checked = checkItem(readItemFields(form));
        if (!checked.ok) return showErrors(form, checked.errors);
        // The match's picture, when the person kept that choice; their own photo otherwise, or when
        // the picture can't be downloaded.
        const wantsOnline = Boolean(matchPicture) && !form.querySelector('[data-picture-choice]').hidden && form.querySelector('input[name="online-picture"]').checked;
        withBusy(form.querySelector('[type="submit"]'), async () => {
          let kept = photo;
          let from = 'camera';
          let fellBack = false;
          try {
            if (wantsOnline) {
              const online = await downloadStoreImage(matchPicture);
              if (online) {
                kept = online;
                from = 'store';
              } else fellBack = true;
            }
            await addItem({ ...checked.value, photo: kept, photoFrom: from, addedBy: 'photo', link });
          } catch (error) {
            toastError(error, "Your browser couldn't save this item. Try again.");
            return;
          }
          toast(
            fellBack
              ? `Added ${checked.value.name}. The online picture couldn't be downloaded, so your photo is kept.`
              : `Added ${checked.value.name} to your closet.`,
          );
          if (ctx.live()) ctx.go('#/closet');
        });
      },
      { signal: ctx.signal },
    );

    // Start Rotation AI (or try again after a failure).
    ctx.main.querySelector('[data-ai]')?.addEventListener('click', () => runAi(photoEngine, readItemFields(form)), { signal: ctx.signal });

    // Use a match: its name, kind and color fill the form, and its store page is kept with the item.
    const useMatch = (row) => {
      const draft = row.listing
        ? draftFromWeb({ listing: row.listing, query: ai.label ?? null, via: 'photo', now: Date.now() })
        : draftFromWeb({ result: row.result, query: ai.label ?? null, via: 'photo', now: Date.now() });
      if (!draft) return;
      const picked = formFromDraft(draft);
      form.querySelector('input[name="name"]').value = picked.name;
      if (picked.kind) form.querySelector(`input[name="kind"][value="${picked.kind}"]`).checked = true;
      if (picked.color) form.querySelector('select[name="color"]').value = picked.color;
      link = linkFromDraft(draft, row.listing?.priceText ?? null);
      matchPicture = rowImage(row);
      const note = form.querySelector('[data-link-note]');
      note.textContent = link ? `Using the match from ${link.host}. Check the name, then save.` : 'Filled in from the match. Check the name, then save.';
      note.hidden = false;
      form.querySelector('[data-picture-choice]').hidden = !matchPicture;
      announce(ctx, 'Filled in from the match. Check the name, then save.');
      form.querySelector('input[name="name"]').focus();
    };
    ctx.main.querySelector('[data-use-best]')?.addEventListener('click', () => useMatch(best), { signal: ctx.signal });
    const moreBox = ctx.main.querySelector('[data-more-matches]');
    if (moreBox) wirePicks(ctx, moreBox, more, async (row) => useMatch(row));
  };

  // The panel above the form: the first choice before Rotation AI runs, its answer after.
  const aiPanel = (engine, best, more) => {
    if (!ai) {
      return html`<section class="panel lite-ai is-hero stack stack-sm" aria-labelledby="ai-heading">
        <h2 id="ai-heading">${icon('sparkle')}Rotation AI</h2>
        <p>Let Rotation AI do it: it labels your item from the photo, then searches the web for the best match. You check everything before it's saved.</p>
        <p class="small muted" id="ai-sends">${PHOTO_SENDS[engine]}</p>
        <button type="button" class="btn btn-primary btn-block" data-ai aria-describedby="ai-sends">${icon('sparkle')}Label it with Rotation AI</button>
      </section>`;
    }
    if (ai.failed) {
      return html`<section class="panel lite-ai stack stack-sm" aria-labelledby="ai-heading">
        <h2 id="ai-heading">${icon('sparkle')}Rotation AI</h2>
        ${failure("Rotation AI couldn't label this photo", 'Try again, or name it yourself below.')}
        <button type="button" class="btn btn-secondary" data-ai>${icon('refresh')}Try again</button>
      </section>`;
    }
    if (ai.searchFailed) {
      // It named the item, then the store search after it failed: the label is still good.
      return html`<section class="panel lite-ai stack stack-sm" aria-labelledby="ai-heading">
        <h2 id="ai-heading">${icon('sparkle')}Rotation AI's label</h2>
        <p class="lite-ai-label">${ai.label}</p>
        <p class="small muted">The label is filled in below. Change anything that's wrong.</p>
        ${failure("Labeled it, but couldn't search stores just now", 'Try again to look for the best match online, or check the details below and save.')}
        <button type="button" class="btn btn-secondary" data-ai>${icon('refresh')}Try again</button>
      </section>`;
    }
    const title = best ? (best.listing?.title ?? best.result?.title ?? '') : '';
    const meta = best ? rowMeta(best) : '';
    const bestImage = best ? rowImage(best) : null;
    return html`<section class="panel lite-ai stack stack-sm" aria-labelledby="ai-heading">
      <h2 id="ai-heading">${icon('sparkle')}Rotation AI's label</h2>
      <p class="lite-ai-label">${ai.label || 'No label'}</p>
      <p class="small muted">The label is filled in below. Change anything that's wrong.</p>
      ${best
        ? html`<div class="lite-best">
            <p class="lite-best-head">${ai.similar ? 'No exact match online. The closest item for its label' : 'Best match online'}</p>
            <div class="lite-best-row">
              ${bestImage
                ? html`<img class="lite-result-img" src="${safeUrl(bestImage)}" alt="" referrerpolicy="no-referrer">`
                : html`<span class="lite-result-img">${icon('globe')}</span>`}
              <span class="lite-result-text"><span class="lite-result-title">${title}</span><span class="small muted">${meta}</span></span>
            </div>
            <button type="button" class="btn btn-secondary btn-block" data-use-best>${icon('check')}Use this match</button>
          </div>
          ${more.length
            ? html`<details class="lite-more"><summary>See ${plural(more.length, 'more match', 'more matches')}</summary>
                <div data-more-matches>${resultList(more, 'More matches')}</div></details>`
            : ''}`
        : html`<p class="small">Nothing online matched this photo. Check the details below, or search by name.</p>`}
    </section>`;
  };

  // The loading screen while Rotation AI works, with a step for each part of the job.
  const runAi = async (engine, keep) => {
    const mine = ++aiTurn;
    const steps = aiSteps(engine);
    let at = 0;
    let label = null;
    const draw = () => {
      const pct = Math.round(((at + 0.5) / steps.length) * 100);
      paint(
        ctx.main,
        html`${backHead('Rotation AI')}
          <section class="lite-ai-loading" aria-labelledby="ai-loading-heading" aria-busy="true">
            <div class="media is-photo lite-ai-photo"><img src="${safeUrl(photoSrc)}" alt="Your photo"></div>
            <h2 id="ai-loading-heading">Finding your item</h2>
            <div class="progress" role="progressbar" aria-label="Rotation AI progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"
              aria-valuetext="Step ${at + 1} of ${steps.length}"><span style="width: ${pct}%"></span></div>
            <ol class="steps">
              ${steps.map((s, i) => {
                const state = i < at ? 'is-done' : i === at ? 'is-active' : '';
                const text = i < at ? s.done(label) : i === at ? s.active(label) : s.todo;
                return html`<li class="${state}" data-ai-step="${s.key}"><span class="step-dot" aria-hidden="true">${i < at ? icon('check') : ''}</span><span>${text}</span></li>`;
              })}
            </ol>
            <p class="small muted">${steps[at].wait ?? ''}</p>
            <p class="visually-hidden" role="status">Step ${at + 1} of ${steps.length}: ${steps[at].active(label)}</p>
            <button type="button" class="btn btn-ghost" data-ai-cancel>Cancel</button>
          </section>`,
      );
      ctx.main.querySelector('[data-ai-cancel]').addEventListener(
        'click',
        () => {
          aiTurn += 1;
          nameStep(keep);
        },
        { signal: ctx.signal },
      );
    };
    const go = (key, query) => {
      if (!ctx.live() || mine !== aiTurn) return;
      if (query) label = query;
      const next = steps.findIndex((s) => s.key === key);
      if (next > at) at = next;
      draw();
    };
    draw();
    ctx.main.querySelector('[data-ai-cancel]').focus();
    let res;
    try {
      const copy = await searchCopy(photo);
      res = await web.searchImage({ blob: copy, exact: EXACT_ENGINES.has(engine), onProgress: (p) => go(p.step === 'preparing' ? 'prepare' : p.step === 'naming' ? 'label' : 'search', p.query) });
    } catch {
      res = { status: 'invalid' };
    }
    if (!ctx.live() || mine !== aiTurn) return;
    if (res.status !== 'ok' && res.status !== 'no_match') {
      console.warn('Rotation AI:', res.reason);
      link = null;
      matchPicture = null;
      if (!label) {
        ai = { failed: true };
        return nameStep(keep);
      }
      // The photo engine named the item (the label came with the progress report), but the store
      // search after it failed. Keep the label; Try again reuses it on the server and searches again.
      ai = { label, rows: [], searchFailed: true };
      const fromLabel = formFromLabel(label);
      await nameStep({ name: keep.name || fromLabel.name, kind: keep.kind || fromLabel.kind, color: keep.color || fromLabel.color });
      if (ctx.live() && mine === aiTurn) announce(ctx, `Rotation AI labeled it ${label}, but couldn't search stores just now.`);
      return;
    }
    go('best', res.query);
    await new Promise((resolve) => setTimeout(resolve, 500));
    if (!ctx.live() || mine !== aiTurn) return;
    // mode 'similar': Google found no exact match, so these came from a search for the label.
    ai = { label: res.query ?? '', rows: resultRows(res), similar: res.mode === 'similar' };
    link = null;
    matchPicture = null;
    const fromLabel = formFromLabel(ai.label);
    // A label like "Court Classic White" doesn't say what it is; the best match's title usually does.
    const top = ai.rows[0];
    const topDraft = top ? draftFromWeb({ ...(top.listing ? { listing: top.listing } : { result: top.result }), query: ai.label, via: 'photo', now: Date.now() }) : null;
    const kind = fromLabel.kind ?? (topDraft ? formFromDraft(topDraft).kind : null);
    // The person's own typing wins over the label.
    await nameStep({ name: keep.name || fromLabel.name, kind: keep.kind || kind, color: keep.color || fromLabel.color });
    if (ctx.live() && mine === aiTurn) announce(ctx, ai.rows.length ? `Rotation AI labeled it ${ai.label}. Best match found.` : `Rotation AI labeled it ${ai.label}.`);
  };

  pickStep();
}

// ---------- Search online ----------

function resultRows(res) {
  const listings = (res.shopping ?? []).slice(0, MAX_LISTINGS).map((listing) => ({ listing }));
  const pages = (res.results ?? []).slice(0, MAX_PAGES).map((result) => ({ result }));
  return [...listings, ...pages];
}

/** A result's picture: a shopping listing's, or the matching image Google found on a page. */
const rowImage = (row) => row.listing?.imageUrl ?? row.result?.imageUrl ?? null;

/** The line under a result: price and seller, or how closely Google matched it, and the site. */
function rowMeta(row) {
  if (row.listing) return [row.listing.priceText, row.listing.seller].filter(Boolean).join(' · ');
  const how = row.result.match === 'exact' ? 'Same photo' : row.result.match === 'partial' ? 'Similar photo' : null;
  return [how, row.result.host].filter(Boolean).join(' · ');
}

function resultList(rows, heading) {
  return html`<h2 class="lite-results-head">${heading}</h2>
    <ul class="lite-results">${rows.map((row, i) => {
      const title = row.listing?.title ?? row.result?.title ?? '';
      const meta = rowMeta(row);
      const image = rowImage(row);
      return html`<li><button type="button" class="lite-result" data-pick="${i}">
        ${image
          ? html`<img class="lite-result-img" src="${safeUrl(image)}" alt="" loading="lazy" referrerpolicy="no-referrer">`
          : html`<span class="lite-result-img">${icon('globe')}</span>`}
        <span class="lite-result-text"><span class="lite-result-title">${title}</span><span class="small muted">${meta}</span></span>
        ${icon('chevron-right')}
      </button></li>`;
    })}</ul>`;
}

function wirePicks(ctx, box, rows, onPick) {
  for (const button of box.querySelectorAll('[data-pick]')) {
    button.addEventListener('click', () => withBusy(button, () => onPick(rows[Number(button.dataset.pick)])), { signal: ctx.signal });
  }
}

/** "Search online": words or a store link, then pick a result and save it. */
export async function renderSearch(ctx) {
  ctx.setTitle('Search online');
  const { live } = await web.status();
  if (!ctx.live()) return;
  if (!live) {
    paint(
      ctx.main,
      html`${backHead('Search online')}
        ${failure("Online search isn't available here", "This copy of Rotation Lite can't search stores. You can still add anything you own by taking a photo of it.")}
        <div class="button-row"><a class="btn btn-primary" href="#/add/photo">${icon('camera')}Take a photo instead</a></div>`,
    );
    return;
  }

  let rows = [];
  let lastQuery = '';
  // Every search and every pick takes a number; an answer that arrives after a newer one is dropped.
  let turn = 0;
  const current = (mine) => ctx.live() && mine === turn;

  paint(
    ctx.main,
    html`${backHead('Search online')}
      ${announcer}
      <form class="stack stack-sm" role="search" data-search novalidate>
        <label class="field-label" for="search-q">What is it? Or paste a link from a store</label>
        <div class="lite-search">
          <input class="input" id="search-q" name="q" type="search" enterkeyhint="search" autocomplete="off"
            placeholder="For example: black Levi's 501 jeans" aria-describedby="search-hint">
          <button type="submit" class="btn btn-primary">${icon('search')}Search</button>
        </div>
        <p class="field-hint" id="search-hint">Brand and color help: "white Nike Air Force 1" finds more than "shoes". Rotation's server on your computer looks this up on Bing Shopping and the web, or opens the store link for you; result pictures load from the stores' sites.</p>
      </form>
      <div class="stack" data-results></div>`,
  );
  const form = ctx.main.querySelector('[data-search]');
  const input = form.querySelector('input');
  const box = ctx.main.querySelector('[data-results]');
  input.focus();

  const showFailure = (title, body) => {
    paint(box, failure(title, body));
    input.focus();
  };

  const showResults = () => {
    if (!lastQuery) {
      paint(box, '');
      return;
    }
    if (!rows.length) {
      paint(box, html`<p>Nothing came up for “${lastQuery}”. Try fewer or different words.</p>`);
      announce(ctx, 'Nothing came up.');
      return;
    }
    paint(box, resultList(rows, `Results for “${lastQuery}”`));
    announce(ctx, `${plural(rows.length, 'result')} for ${lastQuery}.`);
    wirePicks(ctx, box, rows, async (row) => {
      const mine = ++turn;
      if (row.listing) return confirmStep(draftFromWeb({ listing: row.listing, query: lastQuery, via: 'search', now: Date.now() }), row.listing.priceText);
      // A web page: read it for its picture and price; if it can't be read, use what the search said.
      const page = await web.lookup({ url: row.result.url });
      if (!current(mine)) return;
      const draft = page.status === 'found' ? draftFromWeb({ page: page.page, via: 'page', now: Date.now() }) : null;
      return confirmStep(draft ?? draftFromWeb({ result: row.result, query: lastQuery, via: 'search', now: Date.now() }), null);
    });
  };

  const backToSearch = () => {
    form.hidden = false;
    showResults();
    input.select();
    input.focus();
  };

  const confirmStep = (draft, priceText) => {
    if (!draft) {
      paint(box, html`${failure("That result can't be used", 'Pick another one, or search again.')}
        <button type="button" class="btn btn-secondary" data-back-results>${lastQuery ? 'Back to results' : 'Search again'}</button>`);
      box.querySelector('[data-back-results]').addEventListener('click', backToSearch, { signal: ctx.signal });
      return;
    }
    const values = formFromDraft(draft);
    const link = linkFromDraft(draft, priceText);
    form.hidden = true;
    paint(
      box,
      html`<div class="lite-detail">
        <div class="media media-wide">
          ${draft.imageUrl
            ? html`<img src="${safeUrl(draft.imageUrl)}" alt="The store's picture" referrerpolicy="no-referrer">`
            : html`<div class="media-placeholder" role="img" aria-label="No picture">${icon('image')}</div>`}
        </div>
        <form class="stack" data-save novalidate>
          <h2>Check the details</h2>
          ${link ? html`<p class="small muted">From ${storeLink(link)}${link.priceText ? html` · ${link.priceText}` : ''}</p>` : ''}
          ${itemFields(values, 'web')}
          ${draft.imageUrl ? html`<p class="small muted">The picture is downloaded and kept in this browser with the item.</p>` : ''}
          <button type="submit" class="btn btn-primary btn-block">${icon('check')}Save to my closet</button>
          <button type="button" class="btn btn-ghost btn-block" data-back-results>${lastQuery ? 'Back to results' : 'Search again'}</button>
        </form>
      </div>`,
    );
    const save = box.querySelector('[data-save]');
    const back = box.querySelector('[data-back-results]');
    save.querySelector('input[name="name"]').focus();
    announce(ctx, 'Check the details, then save.');
    back.addEventListener('click', backToSearch, { signal: ctx.signal });
    save.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        clearErrors(save);
        const checked = checkItem(readItemFields(save));
        if (!checked.ok) return showErrors(save, checked.errors);
        withBusy(save.querySelector('[type="submit"]'), async () => {
          // The picture can take a while; going back meanwhile would still save this item.
          back.disabled = true;
          try {
            const photo = await downloadStoreImage(draft.imageUrl);
            await addItem({ ...checked.value, photo, photoFrom: photo ? 'store' : null, addedBy: 'online', link });
            toast(
              photo || !draft.imageUrl
                ? `Added ${checked.value.name} to your closet.`
                : `Added ${checked.value.name}. The store's picture couldn't be downloaded, so it has none.`,
            );
            if (ctx.live()) ctx.go('#/closet');
          } catch (error) {
            toastError(error, "Your browser couldn't save this item. Try again.");
          } finally {
            back.disabled = false;
          }
        });
      },
      { signal: ctx.signal },
    );
  };

  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      const query = input.value.trim();
      if (!query) {
        paint(box, html`<p class="field-error">Type what you're looking for, or paste a store link.</p>`);
        input.focus();
        return;
      }
      // A link that is broken or can never be a store's is explained here, not sent as search words.
      const problem = linkProblem(query);
      if (problem) {
        turn += 1;
        showFailure(problem.title, problem.reason);
        announce(ctx, problem.title);
        return;
      }
      const mine = ++turn;
      withBusy(form.querySelector('[type="submit"]'), async () => {
        paint(box, html`<p class="muted">Searching…</p>`);
        announce(ctx, 'Searching…');
        const url = asStoreLink(query);
        if (url) {
          const res = await web.lookup({ url });
          if (!current(mine)) return;
          if (res.status === 'found') {
            rows = [];
            lastQuery = '';
            return confirmStep(draftFromWeb({ page: res.page, via: 'page', now: Date.now() }), null);
          }
          // A bad link or a page that isn't one product: the server says why. Its other reasons
          // talk about its setup; Lite says what to do instead.
          const explained = (res.status === 'invalid_url' || res.status === 'not_product') && res.reason;
          if (!explained) console.warn('Store link:', res.reason);
          showFailure(
            "That link didn't work",
            explained ? res.reason : "Rotation Lite couldn't read this store's page. Try typing the item's name instead, or add it with a photo.",
          );
          return;
        }
        const res = await web.search({ query });
        if (!current(mine)) return;
        if (res.status !== 'ok') {
          console.warn('Search:', res.reason);
          showFailure("The search didn't work", 'Try again in a moment, or add the item with a photo.');
          return;
        }
        lastQuery = query;
        rows = resultRows(res);
        showResults();
      });
    },
    { signal: ctx.signal },
  );
}
