// Rotation Lite: one item. Its picture and details, the outfits it's in, Edit and Delete.
import { html, render as paint, safeUrl } from '../../../js/lib/html.js';
import { icon } from '../../../js/lib/icons.js';
import { confirmDialog, toast, toastError, withBusy } from '../../../js/lib/ui.js';
import { colorLabel } from '../../../js/data/colors.js';
import { checkItem, kindOne } from '../model.js';
import { deleteItem, getItem, listOutfits, updateItem } from '../store.js';
import { clearErrors, itemFields, picture, readItemFields, showErrors, storeLink, swatch } from '../views.js';

const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });

/** Draws the item page. */
export async function render(ctx) {
  const [id] = ctx.params;
  const [item, outfits] = await Promise.all([getItem(id), listOutfits()]);
  if (!ctx.live()) return;
  if (!item) {
    ctx.setTitle('Item not found');
    paint(
      ctx.main,
      html`<section class="state">
        <span class="state-icon">${icon('hanger')}</span>
        <h1>This item isn't in your closet</h1>
        <p>It may have been deleted.</p>
        <div class="button-row"><a class="btn btn-primary" href="#/closet">Go to your closet</a></div>
      </section>`,
    );
    return;
  }
  ctx.setTitle(item.name);
  const inOutfits = outfits.filter((o) => o.itemIds.includes(item.id));

  paint(
    ctx.main,
    html`<header class="back-head">
        <a class="icon-btn" href="#/closet" aria-label="Back to your closet">${icon('chevron-left')}</a>
        <h1>${item.name}</h1>
      </header>
      <div class="lite-detail">
        ${picture(item, { wide: true })}
        <div class="stack">
          <dl class="facts lite-facts">
            <div><dt>Kind</dt><dd>${kindOne(item.kind)}</dd></div>
            <div><dt>Color</dt><dd>${item.color ? html`${swatch(item.color)} ${colorLabel(item.color)}` : 'Not set'}</dd></div>
            <div><dt>Added</dt><dd>${day(item.addedAt)}, ${item.addedBy === 'example' ? 'as an example' : item.addedBy === 'online' ? 'from an online search' : 'from your photo'}</dd></div>
            ${item.credit?.text
              ? html`<div><dt>Picture</dt><dd>${item.credit.url ? html`<a href="${safeUrl(item.credit.url)}" target="_blank" rel="noopener noreferrer">${item.credit.text}</a>` : item.credit.text}</dd></div>`
              : ''}
            ${item.link
              ? html`<div><dt>Store</dt><dd>${storeLink(item.link)}${item.link.priceText ? html`<span class="muted"> · ${item.link.priceText} when you added it</span>` : ''}</dd></div>`
              : ''}
          </dl>
          <div class="button-row">
            <button type="button" class="btn btn-secondary" data-edit aria-expanded="false" aria-controls="edit-form">${icon('edit')}Edit</button>
            <button type="button" class="btn btn-ghost" data-delete>${icon('trash')}Delete</button>
          </div>
          <form class="panel stack" id="edit-form" data-edit-form hidden novalidate>
            <h2>Edit item</h2>
            ${itemFields(item, 'edit')}
            <div class="button-row">
              <button type="submit" class="btn btn-primary">Save changes</button>
              <button type="button" class="btn btn-ghost" data-cancel>Cancel</button>
            </div>
          </form>
          <section class="stack stack-sm" aria-labelledby="in-outfits">
            <h2 id="in-outfits">In outfits</h2>
            ${inOutfits.length
              ? html`<ul class="list">${inOutfits.map(
                  (o) => html`<li><a class="list-item" href="#/outfit/${encodeURIComponent(o.id)}">${icon('layers')}<span class="grow">${o.name}</span>${icon('chevron-right')}</a></li>`,
                )}</ul>`
              : html`<p class="muted">Not in any outfit yet. <a href="#/outfits/new">New outfit</a></p>`}
          </section>
        </div>
      </div>`,
  );

  const form = ctx.main.querySelector('[data-edit-form]');
  const editButton = ctx.main.querySelector('[data-edit]');
  const setEditing = (on) => {
    form.hidden = !on;
    editButton.setAttribute('aria-expanded', String(on));
    if (on) form.querySelector('input[name="name"]').focus();
    else editButton.focus();
  };
  editButton.addEventListener('click', () => setEditing(form.hidden), { signal: ctx.signal });
  form.querySelector('[data-cancel]').addEventListener('click', () => setEditing(false), { signal: ctx.signal });
  form.addEventListener(
    'submit',
    (event) => {
      event.preventDefault();
      clearErrors(form);
      const checked = checkItem(readItemFields(form));
      if (!checked.ok) return showErrors(form, checked.errors);
      withBusy(form.querySelector('[type="submit"]'), async () => {
        try {
          await updateItem(item.id, checked.value);
        } catch (error) {
          toastError(error, "Your browser couldn't save the changes. Try again.");
          return;
        }
        toast('Saved your changes.');
        if (!ctx.live()) return;
        await render(ctx);
        ctx.main.focus({ preventScroll: true });
      });
    },
    { signal: ctx.signal },
  );

  ctx.main.querySelector('[data-delete]').addEventListener(
    'click',
    async () => {
      const ok = await confirmDialog({
        title: `Delete ${item.name}?`,
        message: inOutfits.length
          ? `It will also be taken out of ${inOutfits.length === 1 ? '1 outfit' : `${inOutfits.length} outfits`}. This can't be undone.`
          : "This can't be undone.",
        confirmLabel: 'Delete item',
        tone: 'danger',
      });
      if (!ok) return;
      try {
        await deleteItem(item.id);
      } catch (error) {
        toastError(error, "Your browser couldn't delete this item. Try again.");
        return;
      }
      toast(`Deleted ${item.name}.`);
      if (ctx.live()) ctx.go('#/closet');
    },
    { signal: ctx.signal },
  );
}
