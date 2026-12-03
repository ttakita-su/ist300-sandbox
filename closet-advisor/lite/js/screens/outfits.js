// Rotation Lite: outfits. A list, one outfit, and the editor: name it and tap the items.
import { html, raw, render as paint } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { confirmDialog, toast, toastError, withBusy } from '../../../js/lib/ui.js';
import { LIMITS, checkOutfit } from '../model.js';
import { deleteOutfit, getOutfit, listItems, listOutfits, saveOutfit } from '../store.js';
import { web } from '../media.js';
import { clearErrors, itemLine, itemTile, picture, showErrors } from '../views.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// Rotation AI's latest outfit ideas, kept while the app is open so saving one (which redraws the
// list) or closing the panel doesn't lose them. Each is { name, itemIds, why, savedId: string|null }.
let ideas = [];
// Whether the panel is open. It starts folded into one button, so the outfits list stays on screen.
let ideasOpen = false;

const SENDS = 'Sends item names, kinds and colors (never photos) to Anthropic’s Claude.';

/** The folded panel: one button and what it sends. */
function ideasBar(count) {
  return html`<div class="lite-ideas-bar">
    <button type="button" class="btn btn-block lite-ideas-open" data-ideas-open aria-describedby="ideas-sends">
      ${icon('sparkle')}${count ? `Show ${plural(count, 'outfit idea')}` : 'Make outfits with Rotation AI'}
    </button>
    <p class="small muted" id="ideas-sends">${SENDS}</p>
  </div>`;
}

/** The open panel: a close button, the ideas in a row you swipe on phones, and Make different outfits. */
function ideasPanel(shown, { busy = false, failure = null } = {}) {
  return html`<section class="panel lite-ai lite-ideas stack stack-sm" aria-labelledby="ideas-heading">
    <div class="lite-ideas-head">
      <h2 id="ideas-heading">${icon('sparkle')}Rotation AI outfits</h2>
      <button type="button" class="icon-btn" data-ideas-close aria-label="Close Rotation AI outfits">${icon('x')}</button>
    </div>
    <p class="visually-hidden" role="status" data-ideas-status></p>
    ${busy ? html`<p class="small" aria-hidden="true">${icon('sparkle')} Putting outfits together from your closet…</p>` : ''}
    ${failure ? html`<div class="notice notice-warn" role="alert">${icon('warning')}<div class="stack stack-xs"><strong>No outfits this time</strong><span>${failure}</span></div></div>` : ''}
    ${shown.length && !busy
      ? html`<ul class="lite-idea-list" aria-label="Outfit ideas">${shown.map(
          (idea, i) => html`<li class="lite-idea">
            <span class="lite-idea-strip" aria-hidden="true">${idea.parts.slice(0, 4).map((item) => picture(item, { alt: '' }))}</span>
            <strong>${idea.name}</strong>
            <span class="small lite-idea-why">${idea.why}</span>
            <span class="small muted lite-idea-items">${idea.parts.map((p) => p.name).join(', ')}</span>
            ${idea.savedId
              ? html`<a class="btn btn-ghost" href="#/outfit/${encodeURIComponent(idea.savedId)}">${icon('check')}Saved</a>`
              : html`<button type="button" class="btn btn-secondary" data-save-idea="${i}">${icon('plus')}Save outfit</button>`}
          </li>`,
        )}</ul>`
      : ''}
    <button type="button" class="btn btn-ghost btn-block" data-ideas-go aria-describedby="ideas-sends-open" ${busy ? raw('disabled aria-busy="true"') : ''}>
      ${icon('refresh')}${shown.length ? 'Make different outfits' : 'Try again'}
    </button>
    <p class="small muted" id="ideas-sends-open">${SENDS}</p>
  </section>`;
}

/** Shows Rotation AI outfits in `box` when the server has the outfit generator. */
async function wireIdeas(ctx, box, items) {
  if (!box || items.length < LIMITS.outfitMin || typeof web.suggestOutfits !== 'function') return;
  const { live, outfitEngine } = await web.status();
  if (!ctx.live() || !live || !outfitEngine) return;
  const byId = new Map(items.map((i) => [i.id, i]));
  // Ideas whose items are still in the closet.
  const shown = () => ideas.map((idea) => ({ ...idea, parts: idea.itemIds.map((id) => byId.get(id)).filter(Boolean) })).filter((idea) => idea.parts.length >= LIMITS.outfitMin);
  const draw = (state = {}) => {
    if (!ideasOpen) {
      paint(box, ideasBar(shown().length));
      box.querySelector('[data-ideas-open]').addEventListener('click', open, { signal: ctx.signal });
      return;
    }
    paint(box, ideasPanel(shown(), state));
    box.querySelector('[data-ideas-close]').addEventListener('click', close, { signal: ctx.signal });
    box.querySelector('[data-ideas-go]').addEventListener('click', () => go(), { signal: ctx.signal });
    for (const button of box.querySelectorAll('[data-save-idea]')) {
      button.addEventListener('click', () => withBusy(button, () => save(Number(button.dataset.saveIdea))), { signal: ctx.signal });
    }
  };
  const say = (text) => {
    const el = box.querySelector('[data-ideas-status]');
    if (el) el.textContent = text;
  };
  const open = () => {
    ideasOpen = true;
    // The first time, opening is the request to make outfits; later it shows the last ideas.
    if (!shown().length) return go();
    draw();
    box.querySelector('[data-ideas-close]').focus();
  };
  const close = () => {
    ideasOpen = false;
    draw();
    box.querySelector('[data-ideas-open]').focus();
  };
  const go = async () => {
    draw({ busy: true });
    say('Putting outfits together…');
    box.querySelector('[data-ideas-close]').focus();
    const res = await web.suggestOutfits({ items: items.map(({ id, name, kind, color }) => ({ id, name, kind, color })), count: 3 });
    if (!ctx.live() || !ideasOpen || !box.isConnected) return;
    if (res.status !== 'ok') {
      draw({ failure: res.reason || 'Try again in a moment.' });
      say(`No outfits this time. ${res.reason ?? ''}`);
      return;
    }
    ideas = res.outfits.map((o) => ({ ...o, savedId: null }));
    draw();
    say(`Rotation AI made ${plural(shown().length, 'outfit')}. Swipe to see them all.`);
    const list = box.querySelector('.lite-idea-list');
    list?.setAttribute('tabindex', '-1');
    list?.focus({ preventScroll: true });
  };
  const save = async (index) => {
    const idea = ideas.find((o) => o.itemIds === shown()[index]?.itemIds);
    if (!idea) return;
    const checked = checkOutfit({ name: idea.name, itemIds: idea.itemIds }, new Set(byId.keys()));
    if (!checked.ok) {
      toast(checked.errors.items ?? checked.errors.name ?? "This outfit can't be saved.");
      return;
    }
    let saved;
    try {
      saved = await saveOutfit(checked.value);
    } catch (error) {
      toastError(error, "Your browser couldn't save the outfit. Try again.");
      return;
    }
    idea.savedId = saved.id;
    toast(`Saved ${saved.name}.`);
    if (ctx.live()) await renderList(ctx);
  };
  draw();
}

/** The outfits list. */
export async function renderList(ctx) {
  ctx.setTitle('Outfits');
  const [outfits, items] = await Promise.all([listOutfits(), listItems()]);
  if (!ctx.live()) return;
  const byId = new Map(items.map((i) => [i.id, i]));
  const canMake = items.length >= LIMITS.outfitMin;

  if (!outfits.length) {
    paint(
      ctx.main,
      html`<header class="screen-head"><div><h1>Outfits</h1></div></header>
        <section class="state">
          <span class="state-icon">${icon('layers')}</span>
          <h2>No outfits yet</h2>
          ${canMake
            ? html`<p>Pick two or more things from your closet that you'd wear together, and give the outfit a name.</p>
                <div class="button-row"><a class="btn btn-primary" href="#/outfits/new">${icon('plus')}New outfit</a></div>`
            : html`<p>An outfit needs at least two items. ${items.length ? 'Add one more item to your closet first.' : 'Add some clothes to your closet first.'}</p>
                <div class="button-row"><a class="btn btn-primary" href="#/add">${icon('plus')}Add clothes</a></div>`}
        </section>
        <div data-ideas></div>`,
    );
    await wireIdeas(ctx, ctx.main.querySelector('[data-ideas]'), items);
    return;
  }

  paint(
    ctx.main,
    html`<header class="screen-head">
        <div><h1>Outfits</h1><p class="lede">${plural(outfits.length, 'outfit')}</p></div>
        ${canMake ? html`<a class="btn btn-primary" href="#/outfits/new">${icon('plus')}New outfit</a>` : ''}
      </header>
      <div data-ideas></div>
      <ul class="lite-outfits">
        ${outfits.map((outfit) => {
          const parts = outfit.itemIds.map((id) => byId.get(id)).filter(Boolean);
          return html`<li>
            <a class="lite-outfit" href="#/outfit/${encodeURIComponent(outfit.id)}">
              <span class="lite-outfit-strip" aria-hidden="true">
                ${parts.slice(0, 4).map((item) => picture(item, { alt: '' }))}
              </span>
              <span class="lite-outfit-text">
                <strong>${outfit.name}</strong>
                <span class="small muted">${plural(parts.length, 'item')}${parts.length ? `: ${parts.map((p) => p.name).join(', ')}` : ''}</span>
              </span>
              ${icon('chevron-right')}
            </a>
          </li>`;
        })}
      </ul>`,
  );
  await wireIdeas(ctx, ctx.main.querySelector('[data-ideas]'), items);
}

/** One outfit: its items, Edit and Delete. */
export async function renderOutfit(ctx) {
  const [id] = ctx.params;
  const [outfit, items] = await Promise.all([getOutfit(id), listItems()]);
  if (!ctx.live()) return;
  if (!outfit) return missing(ctx);
  ctx.setTitle(outfit.name);
  const byId = new Map(items.map((i) => [i.id, i]));
  const parts = outfit.itemIds.map((itemId) => byId.get(itemId)).filter(Boolean);

  paint(
    ctx.main,
    html`<header class="back-head">
        <a class="icon-btn" href="#/outfits" aria-label="Back to outfits">${icon('chevron-left')}</a>
        <h1>${outfit.name}</h1>
      </header>
      ${parts.length < LIMITS.outfitMin
        ? html`<div class="notice notice-warn" role="note">${icon('warning')}<div class="stack stack-xs">
            <strong>${parts.length ? 'Only one item is left in this outfit' : 'This outfit is empty'}</strong>
            <span>Its other items were deleted from your closet. Edit it to pick more.</span></div></div>`
        : ''}
      <div class="tile-grid">${parts.map((item) => itemTile(item))}</div>
      <div class="button-row">
        <a class="btn btn-secondary" href="#/outfit/${encodeURIComponent(outfit.id)}/edit">${icon('edit')}Edit outfit</a>
        <button type="button" class="btn btn-ghost" data-delete>${icon('trash')}Delete outfit</button>
      </div>`,
  );
  ctx.main.querySelector('[data-delete]').addEventListener(
    'click',
    async () => {
      const ok = await confirmDialog({
        title: `Delete ${outfit.name}?`,
        message: 'Only the outfit is deleted. Its clothes stay in your closet.',
        confirmLabel: 'Delete outfit',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteOutfit(outfit.id);
      } catch (error) {
        toastError(error, "Your browser couldn't delete this outfit. Try again.");
        return;
      }
      toast(`Deleted ${outfit.name}.`);
      if (ctx.live()) ctx.go('#/outfits');
    },
    { signal: ctx.signal },
  );
}

/** New outfit (#/outfits/new) or editing one (#/outfit/:id/edit). */
export async function renderEditor(ctx) {
  const [id] = ctx.params;
  const [outfit, items] = await Promise.all([id ? getOutfit(id) : null, listItems()]);
  if (!ctx.live()) return;
  if (id && !outfit) return missing(ctx);
  const editing = Boolean(outfit);
  ctx.setTitle(editing ? `Edit ${outfit.name}` : 'New outfit');
  const chosen = new Set(outfit?.itemIds ?? []);
  const back = editing ? `#/outfit/${encodeURIComponent(outfit.id)}` : '#/outfits';

  if (items.length < LIMITS.outfitMin) {
    paint(
      ctx.main,
      html`<header class="back-head"><a class="icon-btn" href="${back}" aria-label="Back">${icon('chevron-left')}</a><h1>New outfit</h1></header>
        <section class="state">
          <span class="state-icon">${icon('layers')}</span>
          <h2>Add more clothes first</h2>
          <p>An outfit needs at least two items, and your closet has ${plural(items.length, 'item')}.</p>
          <div class="button-row"><a class="btn btn-primary" href="#/add">${icon('plus')}Add clothes</a></div>
        </section>`,
    );
    return;
  }

  const countText = (n) => (n ? `${plural(n, 'item')} picked` : 'Nothing picked yet');
  paint(
    ctx.main,
    html`<header class="back-head">
        <a class="icon-btn" href="${back}" aria-label="Back">${icon('chevron-left')}</a>
        <h1>${editing ? 'Edit outfit' : 'New outfit'}</h1>
      </header>
      <form class="stack" data-outfit novalidate>
        <div class="field">
          <label class="field-label" for="outfit-name">Outfit name</label>
          <input class="input" id="outfit-name" name="name" type="text" maxlength="${LIMITS.outfitNameMax}" autocomplete="off"
            value="${outfit?.name ?? ''}" placeholder="For example: Friday dinner" required>
        </div>
        <fieldset class="field">
          <legend class="field-label">Pick ${LIMITS.outfitMin} to ${LIMITS.outfitMax} items</legend>
          <input type="hidden" name="items">
          <div class="tile-grid lite-pick">
            ${items.map(
              (item) => html`<label class="lite-pick-tile">
                <input class="visually-hidden" type="checkbox" name="pick" value="${item.id}" ${chosen.has(item.id) ? raw('checked') : ''}>
                <span class="lite-pick-check" aria-hidden="true">${icon('check')}</span>
                ${picture(item, { alt: '' })}
                <span class="lite-pick-name">${item.name}</span>
                <span class="small muted">${itemLine(item)}</span>
              </label>`,
            )}
          </div>
        </fieldset>
        <div class="sticky-actions lite-save-bar">
          <span class="small" data-count role="status">${countText(chosen.size)}</span>
          <button type="submit" class="btn btn-primary">${icon('check')}Save outfit</button>
        </div>
      </form>`,
  );

  const form = ctx.main.querySelector('[data-outfit]');
  const count = form.querySelector('[data-count]');
  const picked = () => [...form.querySelectorAll('input[name="pick"]:checked')].map((el) => el.value);
  form.addEventListener(
    'change',
    () => {
      count.textContent = countText(picked().length);
      form.querySelector('.field-error[data-for="items"]')?.remove();
    },
    { signal: ctx.signal },
  );
  if (!editing) form.querySelector('#outfit-name').focus();
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      clearErrors(form);
      const checked = checkOutfit({ name: form.elements.name.value, itemIds: picked() }, new Set(items.map((i) => i.id)));
      if (!checked.ok) {
        showErrors(form, checked.errors);
        // The picker's message also goes in the always-visible bar, which announces it.
        if (checked.errors.items) count.textContent = checked.errors.items;
        if (!checked.errors.name && checked.errors.items) form.querySelector('input[name="pick"]')?.focus();
        return;
      }
      withBusy(form.querySelector('[type="submit"]'), async () => {
        let saved;
        try {
          saved = await saveOutfit({ id: outfit?.id, ...checked.value });
        } catch (error) {
          toastError(error, "Your browser couldn't save the outfit. Try again.");
          return;
        }
        toast(`Saved ${saved.name}.`);
        if (ctx.live()) ctx.go(`#/outfit/${encodeURIComponent(saved.id)}`);
      });
    },
    { signal: ctx.signal },
  );
}

function missing(ctx) {
  ctx.setTitle('Outfit not found');
  paint(
    ctx.main,
    html`<section class="state">
      <span class="state-icon">${icon('layers')}</span>
      <h1>This outfit doesn't exist</h1>
      <p>It may have been deleted.</p>
      <div class="button-row"><a class="btn btn-primary" href="#/outfits">Go to outfits</a></div>
    </section>`,
  );
}
