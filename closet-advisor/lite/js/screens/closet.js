// Rotation Lite: the closet. Every item as a tile, a filter by kind, and the "your data" box
// (download a copy, delete everything).
import { html, render as paint } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { confirmDialog, downloadBlob, toast, toastError, withBusy } from '../../../js/lib/ui.js';
import { isExample, removeExampleOutfit } from '../demo.js';
import { KINDS } from '../model.js';
import { clearAll, exportAll, isKept, isSaved, listItems } from '../store.js';
import { itemTile } from '../views.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Draws the closet. */
export async function render(ctx) {
  ctx.setTitle('My closet');
  const [items, saved, kept] = await Promise.all([listItems(), isSaved(), isKept()]);
  if (!ctx.live()) return;

  const kinds = KINDS.filter((k) => items.some((i) => i.kind === k.id));
  // Not saved at all (storage blocked), or saved but the browser may clear it on its own
  // (Safari after a week without a visit, a private window when it closes, low space).
  const notSavedNote = !saved
    ? html`<div class="notice notice-warn" role="note">${icon('warning')}<div class="stack stack-xs">
        <strong>This browser isn't keeping your closet</strong>
        <span>What you add is gone when you close or reload this page.</span>
      </div></div>`
    : items.some((i) => !isExample(i)) && kept === false
      ? html`<div class="notice notice-info" role="note">${icon('info')}<div class="stack stack-xs">
          <strong>Keep a copy of your closet</strong>
          <span>Some browsers clear saved sites after a while, or when a private window closes. Use Download a copy below now and then.</span>
        </div></div>`
      : '';

  if (!items.length) {
    paint(
      ctx.main,
      html`<header class="screen-head"><div><h1>My closet</h1></div></header>
        ${notSavedNote}
        <section class="state lite-empty">
          <img class="lite-empty-logo" src="./icons/logo.svg" alt="" width="72" height="72">
          <h2>Your closet is empty</h2>
          <p>Add the clothes you own. Take a photo of something, or search for it online.</p>
          <div class="button-row">
            <a class="btn btn-primary" href="#/add/photo">${icon('camera')}Take a photo</a>
            <a class="btn btn-secondary" href="#/add/search">${icon('search')}Search online</a>
          </div>
        </section>
        ${dataBox(false, saved)}`,
    );
    wireData(ctx);
    return;
  }

  const exampleNote = items.some(isExample)
    ? html`<div class="notice notice-info lite-example-note" role="note">${icon('info')}<div class="stack stack-xs">
        <strong>${plural(items.filter(isExample).length, 'example item')} to show what Rotation Lite does</strong>
        <span>Remove the examples whenever you like; they won't come back. Outfits of your own keep your own items.</span>
        <div><button type="button" class="btn btn-secondary" data-remove-examples>${icon('trash')}Remove the examples</button></div>
      </div></div>`
    : '';

  paint(
    ctx.main,
    html`<header class="screen-head">
        <div><h1>My closet</h1><p class="lede">${plural(items.length, 'item')}</p></div>
        <a class="btn btn-primary lite-head-add" href="#/add">${icon('plus')}Add clothes</a>
      </header>
      ${notSavedNote}
      ${exampleNote}
      ${kinds.length > 1
        ? html`<div class="cluster lite-filter" role="group" aria-label="Show">
            <button type="button" class="chip" data-kind="" aria-pressed="true">All <span class="count">${items.length}</span></button>
            ${kinds.map(
              (k) => html`<button type="button" class="chip" data-kind="${k.id}" aria-pressed="false">${k.label}
                <span class="count">${items.filter((i) => i.kind === k.id).length}</span></button>`,
            )}
          </div>`
        : ''}
      <p class="visually-hidden" role="status" data-filter-status></p>
      <div class="tile-grid" data-grid>
        ${items.map((item) => html`<div data-tile-kind="${item.kind}">${itemTile(item)}</div>`)}
      </div>
      ${dataBox(true, saved)}`,
  );

  const status = ctx.main.querySelector('[data-filter-status]');
  for (const button of ctx.main.querySelectorAll('[data-kind]')) {
    button.addEventListener(
      'click',
      () => {
        const kind = button.dataset.kind;
        for (const b of ctx.main.querySelectorAll('[data-kind]')) b.setAttribute('aria-pressed', String(b === button));
        let shown = 0;
        for (const tile of ctx.main.querySelectorAll('[data-tile-kind]')) {
          const show = !kind || tile.dataset.tileKind === kind;
          tile.hidden = !show;
          if (show) shown += 1;
        }
        status.textContent = `Showing ${plural(shown, 'item')}`;
      },
      { signal: ctx.signal },
    );
  }
  const removeButton = ctx.main.querySelector('[data-remove-examples]');
  removeButton?.addEventListener(
    'click',
    () =>
      withBusy(removeButton, async () => {
        try {
          await removeExampleOutfit();
        } catch (error) {
          toastError(error, "Your browser couldn't remove the examples. Try again.");
          return;
        }
        toast('Removed the examples.');
        if (!ctx.live()) return;
        await render(ctx);
        ctx.main.focus({ preventScroll: true });
      }),
    { signal: ctx.signal },
  );
  wireData(ctx);
}

/** The "Your data" box. `saved` is false when the browser isn't keeping the closet at all. */
function dataBox(hasItems, saved) {
  return html`<section class="panel lite-data" aria-labelledby="data-heading">
    <h2 id="data-heading">Your data</h2>
    <p class="small muted">${saved
      ? "Your closet is saved in this browser only, on this device, and isn't uploaded anywhere. Download a copy saves a file of your items, photos and outfits to keep; Rotation Lite can't load that file back yet, so clearing this browser's data still deletes your closet."
      : "This browser isn't saving your closet, and nothing is uploaded anywhere, so what you add is gone when you close or reload this page. Download a copy saves a file of your items, photos and outfits to keep; Rotation Lite can't load that file back yet."}</p>
    ${hasItems
      ? html`<div class="button-row">
          <button type="button" class="btn btn-secondary" data-export>${icon('download')}Download a copy</button>
          <button type="button" class="btn btn-ghost" data-clear>${icon('trash')}Delete everything</button>
        </div>`
      : ''}
  </section>`;
}

function wireData(ctx) {
  const exportButton = ctx.main.querySelector('[data-export]');
  exportButton?.addEventListener(
    'click',
    () =>
      withBusy(exportButton, async () => {
        try {
          const blob = await exportAll();
          downloadBlob(blob, `rotation-lite-${new Date().toISOString().slice(0, 10)}.json`);
          toast('Downloaded a copy of your closet.');
        } catch (error) {
          toastError(error, "Your browser couldn't make the file. Try again.");
        }
      }),
    { signal: ctx.signal },
  );
  ctx.main.querySelector('[data-clear]')?.addEventListener(
    'click',
    async () => {
      const ok = await confirmDialog({
        title: 'Delete everything?',
        message: "Every item, photo and outfit in this browser will be deleted. This can't be undone.",
        confirmLabel: 'Delete everything',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await clearAll();
      } catch (error) {
        toastError(error, "Your browser couldn't delete everything. Try again.");
        return;
      }
      toast('Deleted everything in your closet.');
      if (!ctx.live()) return;
      await render(ctx);
      ctx.main.focus({ preventScroll: true });
    },
    { signal: ctx.signal },
  );
}
