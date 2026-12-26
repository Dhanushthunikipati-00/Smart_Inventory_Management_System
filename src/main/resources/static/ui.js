export const $ = selector => document.querySelector(selector);
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
export const icon = (name, size = '') =>
  `<svg class="icon ${size}" aria-hidden="true"><use href="icons.svg#${name}"/></svg>`;
const rupees = new Intl.NumberFormat('en-IN', {style: 'currency', currency: 'INR'});
export const money = value => rupees.format(value);
export const number = value => value.toLocaleString('en-US');
export const statuses = {IN_STOCK: 'In stock', LOW_STOCK: 'Low stock', OUT_OF_STOCK: 'Out of stock'};
export const kinds = {IN: 'Stock in', OUT: 'Stock out', OPENING: 'Opening stock', REMOVED: 'Removed'};
export const badge = key => `<span class="badge ${key}">${statuses[key] || kinds[key]}</span>`;
export const thumb = p => `<span class="thumb">${p.hasPhoto
  ? `<img src="/api/products/${p.id}/photo" alt="">` : icon('package')}</span>`;
export const categoryOptions = (categories, current) => categories.map(c =>
  `<option value="${c.id}" ${String(current) === String(c.id) ? 'selected' : ''}>${escapeHtml(c.name)}</option>`).join('');
export const button = (action, text, glyph, style = '', id = '') =>
  `<button type="button" class="btn ${style}" data-action="${action}" data-id="${id}">${glyph ? icon(glyph) : ''}${text}</button>`;
export const iconButton = (action, label, glyph, id = '', extra = '') =>
  `<button type="button" class="icon-button" data-action="${action}" data-id="${id}" title="${label}" aria-label="${label}" ${extra}>${icon(glyph)}</button>`;

export async function api(path, method = 'GET', body) {
  const response = await fetch('/api' + path, {
    method,
    headers: body === undefined ? {} : {'Content-Type': 'application/json'},
    body: JSON.stringify(body)
  });
  if (response.status === 204) return;
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.detail || 'Could not complete this request. Please try again.');
  if (!data) throw new Error('Unexpected server response.');
  return data;
}

let toastTimer;
export function toast(message, error = false) {
  const element = $('#toast');
  element.innerHTML = icon(error ? 'circle-alert' : 'circle-check') + escapeHtml(message);
  element.className = error ? 'failure' : '';
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3500);
}
