// Rotation Lite: pieces of markup the screens share. Everything goes through the escaping
// `html` template; links and image sources go through safeUrl().
import { html, raw, cx, safeUrl } from '../../js/lib/html.js';
import { icon } from '../../js/lib/icons.js';
import { showFieldErrors } from '../../js/lib/ui.js';
import { colorHex, colorLabel } from '../../js/data/colors.js';
import { COLOR_OPTIONS, KINDS, cleanText, kindOne } from './model.js';
import { photoUrl } from './media.js';

const KIND_ICON = { shoes: 'sneaker', accessories: 'watch', bags: 'tag', other: 'tag' };

/** The icon for a kind of clothing. */
export function kindIcon(kind) {
  return icon(KIND_ICON[kind] ?? 'shirt');
}

/** One line under an item's name: its kind and color, e.g. "Top · Navy". */
export function itemLine(item) {
  return [kindOne(item.kind), item.color ? colorLabel(item.color) : null].filter(Boolean).join(' · ');
}

/**
 * An item's picture: the person's photo fills the frame; a store's product shot sits inside it.
 * @param {object} item
 * @param {{ wide?: boolean, alt?: string }} [opts]
 */
export function picture(item, opts = {}) {
  const alt = opts.alt ?? item.name;
  const inner = item.photo
    ? html`<img src="${safeUrl(photoUrl(item.photo))}" alt="${alt}" decoding="async">`
    : alt
      ? html`<div class="media-placeholder" role="img" aria-label="${alt}">${kindIcon(item.kind)}</div>`
      : html`<div class="media-placeholder" aria-hidden="true">${kindIcon(item.kind)}</div>`;
  return html`<div class="${cx('media', item.photoFrom === 'camera' && 'is-photo', opts.wide && 'media-wide')}">${inner}</div>`;
}

/** A closet tile that opens the item. */
export function itemTile(item) {
  return html`<article class="tile">
    <a class="tile-link" href="#/item/${encodeURIComponent(item.id)}">
      ${picture(item)}
      <div class="label">
        <div class="label-text">
          <span class="label-name">${item.name}</span>
          <span class="label-variant">${itemLine(item)}</span>
        </div>
      </div>
    </a>
  </article>`;
}

/** A small round color dot, or nothing. */
export function swatch(color) {
  return color ? html`<span class="swatch" style="background: ${colorHex(color)}" aria-hidden="true"></span>` : '';
}

/**
 * The fields for an item's name, kind and color.
 * @param {{ name?: string, kind?: string|null, color?: string|null }} values
 * @param {string} idPrefix keeps ids unique when two forms could share a page
 */
export function itemFields(values = {}, idPrefix = 'item') {
  return html`
    <div class="field">
      <label class="field-label" for="${idPrefix}-name">Name</label>
      <input class="input" id="${idPrefix}-name" name="name" type="text" value="${values.name ?? ''}" maxlength="80" autocomplete="off"
        placeholder="For example: Blue denim jacket" required>
    </div>
    <div class="field">
      <fieldset class="lite-kinds">
        <legend class="field-label">What kind of item is it?</legend>
        <div class="cluster">
          ${KINDS.map(
            (k) => html`<label class="lite-chip">
              <input class="visually-hidden" type="radio" name="kind" value="${k.id}" ${values.kind === k.id ? raw('checked') : ''}>
              <span class="chip">${k.one}</span>
            </label>`,
          )}
        </div>
      </fieldset>
    </div>
    <div class="field">
      <label class="field-label" for="${idPrefix}-color">Main color <span class="optional">(optional)</span></label>
      <select class="select" id="${idPrefix}-color" name="color">
        <option value="">Not set</option>
        ${COLOR_OPTIONS.map((c) => html`<option value="${c.value}" ${values.color === c.value ? raw('selected') : ''}>${c.label}</option>`)}
      </select>
    </div>`;
}

/** Reads the item fields of a form. */
export function readItemFields(form) {
  const data = new FormData(form);
  return { name: cleanText(data.get('name')), kind: data.get('kind') || null, color: data.get('color') || null };
}

/** Shows field messages from checkItem()/checkOutfit(), focusing the first. */
export function showErrors(form, errors) {
  return showFieldErrors(form, { details: { fields: errors } });
}

/** Clears field messages left from a previous try. */
export function clearErrors(form) {
  showFieldErrors(form, { details: { fields: {} } });
}

/** An external store link that never sends this page as the referrer. */
export function storeLink(link, text) {
  return html`<a href="${safeUrl(link.url)}" target="_blank" rel="noopener noreferrer">${text ?? link.host}${icon('external', { className: 'icon-sm' })}</a>`;
}
