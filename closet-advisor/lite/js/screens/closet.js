// Rotation Lite: the closet. Every item as a tile, a filter by kind, and the "your data" box
// (download a copy, delete everything).
import { html, render as paint } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { confirmDialog, downloadBlob, toast, withBusy } from '../../../js/lib/ui.js';
import { KINDS } from '../model.js';
import { clearAll, exportAll, isSaved, listItems } from '../store.js';
import { itemTile } from '../views.js';

const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Draws the closet. */
export async function render(ctx) {
  ctx.setTitle('My closet');
  const [items, saved] = await Promise.all([listItems(), isSaved()]);
  if (!ctx.live()) return;

  const kinds = KINDS.filter((k) => items.some((i) => i.kind === k.id));
  const notSavedNote = saved
    ? ''
    : html`<div class="notice notice-warn" role="note">${icon('warning')}<div class="stack stack-xs">
        <strong>This browser isn't keeping your closet</strong>
        <span>It's probably a private window. What you add stays until you close this tab.</span>
      </div></div>`;

  if (!items.length) {
    paint(
      ctx.main,
      html`<header class="screen-head"><div><h1>My closet</h1></div></header>
        ${notSavedNote}
        <section class="state lite-empty">
          <span class="state-icon">${icon('hanger')}</span>
          <h2>Your closet is empty</h2>
          <p>Add the clothes you own. Take a photo of something, or search for it online.</p>
          <div class="button-row">
            <a class="btn btn-primary" href="#/add/photo">${icon('camera')}Take a photo</a>
            <a class="btn btn-secondary" href="#/add/search">${icon('search')}Search online</a>
          </div>
        </section>
        ${dataBox(false)}`,
    );
    wireData(ctx);
    return;
  }

  paint(
    ctx.main,
    html`<header class="screen-head">
        <div><h1>My closet</h1><p class="lede">${plural(items.length, 'item')}</p></div>
        <a class="btn btn-primary lite-head-add" href="#/add">${icon('plus')}Add clothes</a>
      </header>
      ${notSavedNote}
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
      ${dataBox(true)}`,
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
  wireData(ctx);
}

function dataBox(hasItems) {
  return html`<section class="panel lite-data" aria-labelledby="data-heading">
    <h2 id="data-heading">Your data</h2>
    <p class="small muted">Your closet is saved in this browser only, on this device. Nothing is uploaded. Clearing your browser's site data deletes it, so download a copy if you want one.</p>
    ${hasItems
      ? html`<div class="button-row">
          <button type="button" class="btn btn-secondary btn-sm" data-export>${icon('download')}Download a copy</button>
          <button type="button" class="btn btn-ghost btn-sm" data-clear>${icon('trash')}Delete everything</button>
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
        const blob = await exportAll();
        downloadBlob(blob, `rotation-lite-${new Date().toISOString().slice(0, 10)}.json`);
        toast('Downloaded a copy of your closet.');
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
      await clearAll();
      toast('Deleted everything in your closet.');
      if (ctx.live()) render(ctx);
    },
    { signal: ctx.signal },
  );
}
