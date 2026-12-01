// Rotation Lite: adding clothes. Two ways only:
//   Take a photo   take or choose a photo, name it, save. Works without any server; a photo
//                  search can suggest the name when the local server is running.
//   Search online  type words or paste a store link (needs the local server, npm start), pick a
//                  result, check the details, save. The store's picture is downloaded and kept.
import { html, render as paint, safeUrl } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { toast, toastError, withBusy } from '../../../js/lib/ui.js';
import { asStoreLink, checkItem, formFromDraft, linkFromDraft } from '../model.js';
import { addItem } from '../store.js';
import { downloadStoreImage, draftFromWeb, photoUrl, preparePhoto, searchCopy, web } from '../media.js';
import { clearErrors, itemFields, readItemFields, showErrors, storeLink } from '../views.js';

const MAX_LISTINGS = 12;
const MAX_PAGES = 8;

// Where a photo goes for a photo search, by the engine the local server uses. Bing visual search
// (the fallback with no vision model) currently asks for browser verification, so Lite doesn't
// offer the photo search with it.
const PHOTO_SENDS = {
  'google-claude': "Sends this photo to Google to find matching items online, and to Anthropic's Claude to name it, then searches Bing Shopping for that name. Rotation doesn't keep a copy.",
  google: "Sends this photo to Google to find matching items online, then searches Bing Shopping for what Google found. Rotation doesn't keep a copy.",
  claude: "Sends this photo to Anthropic's Claude to name the item, then searches Bing Shopping for that name. Rotation doesn't keep a copy.",
  local: "Sends this photo to a vision model on the computer running Rotation to name the item, then searches Bing Shopping for that name. The photo doesn't go to any online service.",
};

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
          <a class="lite-way" href="#/add/photo">
            <span class="lite-way-icon">${icon('camera')}</span>
            <span class="lite-way-text"><strong>Take a photo</strong><span>Snap it, give it a name, done. Your photo stays in this browser unless you choose to search online with it.</span></span>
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
  const { live } = await web.status();
  if (!ctx.live() || live) return;
  const note = ctx.main.querySelector('[data-search-note]');
  note.textContent = 'Not available on this site.';
  note.hidden = false;
}

// ---------- Take a photo ----------

/** "Take a photo": pick or take a photo, then name it and save. */
export async function renderPhoto(ctx) {
  ctx.setTitle('Take a photo');
  let photo = null;
  let link = null; // a store page the person picked from a photo search
  // On a phone the camera and the photo library are different; on a computer both open the same picker.
  const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;

  const pickStep = (error = null) => {
    paint(
      ctx.main,
      html`${backHead('Take a photo')}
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
    for (const input of ctx.main.querySelectorAll('[data-file]')) {
      input.addEventListener(
        'change',
        async () => {
          const file = input.files?.[0];
          if (!file) return;
          ctx.main.querySelector('[data-busy]').hidden = false;
          try {
            photo = await preparePhoto(file);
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

  const nameStep = async () => {
    link = null;
    const { live, photoEngine } = await web.status();
    if (!ctx.live()) return;
    const lookupOn = live && Boolean(PHOTO_SENDS[photoEngine]);
    paint(
      ctx.main,
      html`${backHead('Name it')}
        ${announcer}
        <div class="lite-detail">
          <div class="stack stack-sm">
            <div class="media is-photo media-wide"><img src="${safeUrl(photoUrl(photo))}" alt="Your photo"></div>
            <button type="button" class="btn btn-ghost" data-retake>${icon('camera')}Use a different photo</button>
          </div>
          <div class="stack">
            <form class="stack" data-save novalidate>
              ${itemFields({}, 'photo')}
              <p class="small muted" data-link-note hidden></p>
              <button type="submit" class="btn btn-primary btn-block">${icon('check')}Save to my closet</button>
            </form>
            ${lookupOn
              ? html`<section class="panel stack stack-sm" aria-labelledby="lookup-heading">
                  <h2 id="lookup-heading">Not sure what it's called?</h2>
                  <p class="small muted">Search online with this photo and pick the closest match. Rotation fills in the name for you.</p>
                  <p class="small" id="lookup-sends">${PHOTO_SENDS[photoEngine]}</p>
                  <button type="button" class="btn btn-secondary" data-lookup aria-describedby="lookup-sends">${icon('search')}Search online with this photo</button>
                  <div data-lookup-results></div>
                </section>`
              : ''}
          </div>
        </div>`,
    );
    const form = ctx.main.querySelector('[data-save]');
    form.querySelector('input[name="name"]').focus();
    ctx.main.querySelector('[data-retake]').addEventListener(
      'click',
      () => {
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
        withBusy(form.querySelector('[type="submit"]'), async () => {
          try {
            await addItem({ ...checked.value, photo, photoFrom: 'camera', addedBy: 'photo', link });
          } catch (error) {
            toastError(error, "Your browser couldn't save this item. Try again.");
            return;
          }
          toast(`Added ${checked.value.name} to your closet.`);
          if (ctx.live()) ctx.go('#/closet');
        });
      },
      { signal: ctx.signal },
    );

    const lookup = ctx.main.querySelector('[data-lookup]');
    lookup?.addEventListener(
      'click',
      () =>
        withBusy(lookup, async () => {
          const box = ctx.main.querySelector('[data-lookup-results]');
          paint(box, html`<p class="small muted">Searching…</p>`);
          announce(ctx, 'Searching…');
          let res;
          try {
            res = await web.searchImage({ blob: await searchCopy(photo) });
          } catch {
            res = { status: 'invalid', reason: "This photo couldn't be prepared for the search." };
          }
          if (!ctx.live()) return;
          if (res.status !== 'ok' && res.status !== 'no_match') {
            paint(box, failure("The photo search didn't work", 'Type the name yourself above, or try again later.'));
            console.warn('Photo search:', res.reason);
            return;
          }
          const rows = resultRows(res);
          if (!rows.length) {
            paint(box, html`<p class="small">No matches came up. Type the name yourself above.</p>`);
            announce(ctx, 'No matches came up.');
            return;
          }
          paint(box, resultList(rows, 'Pick the closest match'));
          announce(ctx, `${plural(rows.length, 'match', 'matches')} found.`);
          wirePicks(ctx, box, rows, async (row) => {
            const draft = row.listing
              ? draftFromWeb({ listing: row.listing, query: res.query ?? null, via: 'photo', now: Date.now() })
              : draftFromWeb({ result: row.result, query: res.query ?? null, via: 'photo', now: Date.now() });
            if (!draft) return;
            const values = formFromDraft(draft);
            form.querySelector('input[name="name"]').value = values.name;
            if (values.kind) form.querySelector(`input[name="kind"][value="${values.kind}"]`).checked = true;
            if (values.color) form.querySelector('select[name="color"]').value = values.color;
            link = linkFromDraft(draft, row.listing?.priceText ?? null);
            const note = form.querySelector('[data-link-note]');
            note.textContent = link ? `Filled in from ${link.host}. Your own photo is kept. Check the name, then save.` : 'Filled in. Check the name, then save.';
            note.hidden = false;
            form.querySelector('input[name="name"]').focus();
          });
        }),
      { signal: ctx.signal },
    );
  };

  pickStep();
}

// ---------- Search online ----------

function resultRows(res) {
  const listings = (res.shopping ?? []).slice(0, MAX_LISTINGS).map((listing) => ({ listing }));
  const pages = (res.results ?? []).slice(0, MAX_PAGES).map((result) => ({ result }));
  return [...listings, ...pages];
}

function resultList(rows, heading) {
  return html`<h2 class="lite-results-head">${heading}</h2>
    <ul class="lite-results">${rows.map((row, i) => {
      const title = row.listing?.title ?? row.result?.title ?? '';
      const meta = row.listing ? [row.listing.priceText, row.listing.seller].filter(Boolean).join(' · ') : row.result.host;
      const image = row.listing?.imageUrl;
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
          // The server's own reasons talk about its setup; Lite says what to do instead.
          if (res.status !== 'invalid_url') console.warn('Store link:', res.reason);
          showFailure(
            "That link didn't work",
            res.status === 'invalid_url' && res.reason
              ? res.reason
              : "Rotation Lite couldn't read this store's page. Try typing the item's name instead, or add it with a photo.",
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
