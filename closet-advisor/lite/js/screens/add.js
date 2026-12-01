// Rotation Lite: adding clothes. Two ways only:
//   Take a photo   take or choose a photo, name it, save. Works without any server; a photo
//                  search can suggest the name when the local server is running.
//   Search online  type words or paste a store link (needs the local server, npm start), pick a
//                  result, check the details, save. The store's picture is downloaded and kept.
import { html, render as paint, safeUrl } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { toast, withBusy } from '../../../js/lib/ui.js';
import { asStoreLink, checkItem, formFromDraft, linkFromDraft } from '../model.js';
import { addItem } from '../store.js';
import { downloadStoreImage, draftFromWeb, photoUrl, preparePhoto, web } from '../media.js';
import { clearErrors, itemFields, readItemFields, showErrors, storeLink } from '../views.js';

const MAX_LISTINGS = 12;
const MAX_PAGES = 8;

// Where a photo goes for a photo search, by the engine the local server uses (as in the full app).
const PHOTO_SENDS = {
  google: "Sends this photo to Google Cloud Vision for a reverse image search, then searches Bing for what Google matched. Rotation's server doesn't keep the photo.",
  claude: "Sends this photo to Anthropic's Claude to name the item, then searches Bing for that name. Rotation's server doesn't keep the photo.",
  local: 'Sends this photo to a vision model on the computer running Rotation to name the item, then searches Bing for that name. The photo itself goes to no online service.',
  bing: "Sends this photo to Microsoft Bing to recognize it. Rotation's server doesn't keep it.",
};

const backHead = (title, back = '#/add') => html`<header class="back-head">
  <a class="icon-btn" href="${back}" aria-label="Back">${icon('chevron-left')}</a>
  <h1>${title}</h1>
</header>`;

const failure = (title, body) => html`<div class="notice notice-warn" role="alert">${icon('warning')}<div class="stack stack-xs">
  <strong>${title}</strong>${body ? html`<span>${body}</span>` : ''}</div></div>`;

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
            <span class="lite-way-text"><strong>Take a photo</strong><span>Snap it, give it a name, done. Your photo stays in this browser.</span></span>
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
  note.textContent = 'Needs Rotation running on your computer (npm start).';
  note.hidden = false;
}

// ---------- Take a photo ----------

/** "Take a photo": pick or take a photo, then name it and save. */
export async function renderPhoto(ctx) {
  ctx.setTitle('Take a photo');
  let photo = null;
  let link = null; // a store page the person picked from a photo search

  const pickStep = (error = null) => {
    paint(
      ctx.main,
      html`${backHead('Take a photo')}
        <div class="lite-capture">
          <span class="lite-capture-art">${icon('camera')}</span>
          <p>Lay the item flat or hang it up, in good light, with nothing else in the picture.</p>
          <label class="btn btn-primary btn-block lite-file">${icon('camera')}Take a photo
            <input class="visually-hidden" type="file" accept="image/*" capture="environment" data-file>
          </label>
          <label class="btn btn-secondary btn-block lite-file">${icon('image')}Choose from your photos
            <input class="visually-hidden" type="file" accept="image/*" data-file>
          </label>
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
            if (ctx.live()) pickStep(err?.message || 'Choose another photo.');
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
    paint(
      ctx.main,
      html`${backHead('Name it')}
        <div class="lite-detail">
          <div class="stack stack-sm">
            <div class="media is-photo media-wide"><img src="${safeUrl(photoUrl(photo))}" alt="Your photo"></div>
            <button type="button" class="btn btn-ghost btn-sm" data-retake>${icon('camera')}Use a different photo</button>
          </div>
          <div class="stack">
            <form class="stack" data-save novalidate>
              ${itemFields({}, 'photo')}
              <p class="small muted" data-link-note hidden></p>
              <button type="submit" class="btn btn-primary btn-block">${icon('check')}Save to my closet</button>
            </form>
            ${live
              ? html`<section class="panel stack stack-sm" aria-labelledby="lookup-heading">
                  <h2 id="lookup-heading">Not sure what it's called?</h2>
                  <p class="small muted">Search online with this photo and pick the closest match. Rotation fills in the name for you.</p>
                  <p class="small">${PHOTO_SENDS[photoEngine] ?? PHOTO_SENDS.bing}</p>
                  <button type="button" class="btn btn-secondary" data-lookup>${icon('search')}Search online with this photo</button>
                  <div data-lookup-results aria-live="polite"></div>
                </section>`
              : ''}
          </div>
        </div>`,
    );
    const form = ctx.main.querySelector('[data-save]');
    form.querySelector('input[name="name"]').focus();
    ctx.main.querySelector('[data-retake]').addEventListener('click', () => pickStep(), { signal: ctx.signal });
    form.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        clearErrors(form);
        const checked = checkItem(readItemFields(form));
        if (!checked.ok) return showErrors(form, checked.errors);
        withBusy(form.querySelector('[type="submit"]'), async () => {
          await addItem({ ...checked.value, photo, photoFrom: 'camera', addedBy: 'photo', link });
          toast(`Added ${checked.value.name} to your closet.`);
          ctx.go('#/closet');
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
          paint(box, html`<p class="small muted" role="status">Searching…</p>`);
          const res = await web.searchImage({ blob: photo });
          if (!ctx.live()) return;
          if (res.status !== 'ok' && res.status !== 'no_match') return paint(box, failure("The photo search didn't work", res.reason));
          const rows = resultRows(res);
          if (!rows.length) return paint(box, html`<p class="small">No matches came up. Type the name yourself above.</p>`);
          paint(box, resultList(rows, 'Pick the closest match'));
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
  const { live, reason } = await web.status();
  if (!ctx.live()) return;
  if (!live) {
    paint(
      ctx.main,
      html`${backHead('Search online')}
        ${failure('Search online needs Rotation running on your computer', reason)}
        <p>You can still add clothes with a photo. It works without the server.</p>
        <div class="button-row"><a class="btn btn-primary" href="#/add/photo">${icon('camera')}Take a photo instead</a></div>`,
    );
    return;
  }

  let rows = [];
  let lastQuery = '';

  paint(
    ctx.main,
    html`${backHead('Search online')}
      <form class="stack stack-sm" role="search" data-search novalidate>
        <label class="field-label" for="search-q">What is it? Or paste a link from a store</label>
        <div class="lite-search">
          <input class="input" id="search-q" name="q" type="search" enterkeyhint="search" autocomplete="off"
            placeholder="For example: black Levi's 501 jeans">
          <button type="submit" class="btn btn-primary">${icon('search')}Search</button>
        </div>
        <p class="field-hint">Brand and color help: "white Nike Air Force 1" finds more than "shoes".</p>
      </form>
      <div class="stack" data-results aria-live="polite"></div>`,
  );
  const form = ctx.main.querySelector('[data-search]');
  const input = form.querySelector('input');
  const box = ctx.main.querySelector('[data-results]');
  input.focus();

  const showResults = () => {
    if (!rows.length) {
      paint(box, html`<p>Nothing came up for “${lastQuery}”. Try fewer or different words.</p>`);
      return;
    }
    paint(box, resultList(rows, `Results for “${lastQuery}”`));
    wirePicks(ctx, box, rows, async (row) => {
      if (row.listing) return confirmStep(draftFromWeb({ listing: row.listing, query: lastQuery, via: 'search', now: Date.now() }), row.listing.priceText);
      // A web page: read it for its picture and price; if it can't be read, use what the search said.
      const page = await web.lookup({ url: row.result.url });
      if (!ctx.live()) return;
      const draft = page.status === 'found' ? draftFromWeb({ page: page.page, via: 'page', now: Date.now() }) : null;
      return confirmStep(draft ?? draftFromWeb({ result: row.result, query: lastQuery, via: 'search', now: Date.now() }), null);
    });
  };

  const confirmStep = (draft, priceText) => {
    if (!draft) {
      paint(box, failure("That result can't be used", 'Pick another one, or search again.'));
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
          <button type="button" class="btn btn-ghost btn-block" data-back-results>Back to results</button>
        </form>
      </div>`,
    );
    const save = box.querySelector('[data-save]');
    save.querySelector('input[name="name"]').focus();
    box.querySelector('[data-back-results]').addEventListener(
      'click',
      () => {
        form.hidden = false;
        showResults();
        input.focus();
      },
      { signal: ctx.signal },
    );
    save.addEventListener(
      'submit',
      (event) => {
        event.preventDefault();
        clearErrors(save);
        const checked = checkItem(readItemFields(save));
        if (!checked.ok) return showErrors(save, checked.errors);
        withBusy(save.querySelector('[type="submit"]'), async () => {
          const photo = await downloadStoreImage(draft.imageUrl);
          await addItem({ ...checked.value, photo, photoFrom: photo ? 'store' : null, addedBy: 'online', link });
          toast(
            photo || !draft.imageUrl
              ? `Added ${checked.value.name} to your closet.`
              : `Added ${checked.value.name}. The store's picture couldn't be downloaded, so it has none.`,
          );
          ctx.go('#/closet');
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
      withBusy(form.querySelector('[type="submit"]'), async () => {
        paint(box, html`<p class="muted" role="status">Searching…</p>`);
        const url = asStoreLink(query);
        if (url) {
          const res = await web.lookup({ url });
          if (!ctx.live()) return;
          if (res.status === 'found') return confirmStep(draftFromWeb({ page: res.page, via: 'page', now: Date.now() }), null);
          paint(box, failure("That link didn't work", res.reason));
          return;
        }
        const res = await web.search({ query });
        if (!ctx.live()) return;
        if (res.status !== 'ok') {
          paint(box, failure("The search didn't work", res.reason));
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
