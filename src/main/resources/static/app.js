import { $, api, badge, button, categoryOptions, escapeHtml as esc, icon, iconButton,
         kinds, money, number, statuses, thumb, toast } from './ui.js';
import { openDialog } from './dialogs.js';

const perPage = 8;
const titles = {inventory: 'Inventory overview', movements: 'Stock movements', categories: 'Categories'};
const main = $('#main');
const menu = $('#menu');
let catalog, movements = [], page, requestId = 0;
let layout = localStorage.getItem('layout') === 'grid' ? 'grid' : 'list';
let filters = defaults();

function defaults() {
  return {query: '', category: '', status: '', kind: '', sort: '', direction: 1, current: 1};
}

async function load(quiet = false) {
  const request = ++requestId;
  try {
    const [next, history] = await Promise.all([
      api('/inventory'), page === 'movements' ? api('/movements') : []
    ]);
    if (request !== requestId) return;
    if (quiet && ($('#dialog').open || !menu.hidden)) return;
    const search = $('#search');
    const selection = quiet && search && search === document.activeElement
      ? [search.selectionStart, search.selectionEnd] : null;
    if (quiet && JSON.stringify([catalog, movements]) === JSON.stringify([next, history])) return;
    catalog = next;
    movements = history;
    if (!catalog.categories.some(c => c.id === Number(filters.category))) filters.category = '';
    render();
    if (selection) {
      $('#search').focus({preventScroll: true});
      $('#search').setSelectionRange(...selection);
    }
  } catch (error) {
    if (request !== requestId) return;
    if (quiet) return toast('Inventory refresh failed. Check your connection.', true);
    main.innerHTML = `<div class="panel empty"><h2>Could not load inventory</h2><p>${esc(error.message)}</p>
      <button class="link" data-action="retry">Try again</button></div>`;
  }
}

function navigate() {
  const [hash, category] = location.hash.slice(1).split('/');
  page = Object.hasOwn(titles, hash) ? hash : 'inventory';
  document.title = titles[page] + ' · Stockmart';
  document.querySelectorAll('nav a').forEach(a => {
    if (a.hash === '#' + page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  menu.hidden = true;
  $('#dialog').close();
  filters = defaults();
  if (page === 'inventory' && category) filters.category = category;
  load();
}

function render() {
  $('#storeName').textContent = catalog.store.name;
  $('#unread').hidden = !catalog.summary.unread;
  $('.bell').setAttribute('aria-label', `Notifications, ${catalog.summary.unread} unread`);
  $('.bell').title = `Notifications (${catalog.summary.unread} unread)`;
  const controls = page === 'categories'
    ? button('new-category', 'Add category', 'plus', 'primary')
    : button('export', 'Export', 'download') + (page === 'inventory'
      ? button('new', 'Add product', 'plus', 'primary') : button('adjust', 'Adjust stock', 'arrow-up-down', 'primary'));
  main.innerHTML = `<div class="titlebar"><h1>${titles[page]}</h1><div class="actions">${controls}</div></div>
    ${page === 'inventory' ? stats() : ''}
    <section class="panel" aria-label="${page === 'inventory' ? 'Products' : titles[page]}">
      <div class="toolbar">${toolbar()}</div>
      <div id="results"></div>
    </section>`;
  updateResults();
}

function stats() {
  const s = catalog.summary;
  function stat(label, value, image, filter) {
    const tag = filter == null ? 'div' : 'button';
    const action = tag === 'button' ? `data-action="filter" data-status="${filter}"` : '';
    return `<${tag} class="stat" ${action}>
      <span><span class="label">${label}</span><strong class="${image === 'value' ? 'value' : ''} ${String(value).length > 11 ? 'long' : ''}">${value}</strong></span>
      <img src="images/${image}.svg" alt="">
    </${tag}>`;
  }
  return `<section class="stats" aria-label="Inventory totals">
    ${stat('Total products', number(s.totalProducts), 'products', '')}
    ${stat('Inventory value', money(s.inventoryValue), 'value')}
    ${stat('Low stock', number(s.lowStock), 'low', 'LOW_STOCK')}
    ${stat('Out of stock', number(s.outOfStock), 'out', 'OUT_OF_STOCK')}
  </section>`;
}

function select(key, label, glyph, options) {
  return `<label class="select">${icon(glyph)}<select aria-label="${label}" data-filter="${key}">
    <option value="">All ${label}</option>${options}</select>${icon('chevron-down')}</label>`;
}

function toolbar() {
  const prompt = page === 'categories' ? 'Search categories' : 'Search by name or SKU';
  const search = `<label class="search">${icon('search')}<input type="search" autocomplete="off"
    id="search" aria-label="${prompt}" placeholder="${prompt}..." value="${esc(filters.query)}"><kbd>/</kbd></label>`;
  const options = (items, key) => Object.entries(items).map(([id, name]) =>
    `<option value="${id}" ${filters[key] === id ? 'selected' : ''}>${name}</option>`).join('');
  if (page === 'categories') return search;
  if (page === 'movements') return search + select('kind', 'movements', 'arrow-left-right', options(kinds, 'kind'));
  return search + select('category', 'categories', 'layers', categoryOptions(catalog.categories, filters.category))
    + select('status', 'statuses', 'list-filter', options(statuses, 'status'))
    + `<div class="switch" role="group" aria-label="Product layout">
      ${iconButton('list', 'List view', 'list', '', `aria-pressed="${layout === 'list'}"`)}
      ${iconButton('grid', 'Grid view', 'layout-grid', '', `aria-pressed="${layout === 'grid'}"`)}
    </div>`;
}

function filtered() {
  const query = filters.query.trim().toLowerCase();
  const matches = (...values) => values.join(' ').toLowerCase().includes(query);
  if (page === 'movements') {
    return movements.filter(m => matches(m.productName, m.sku) && (!filters.kind || m.kind === filters.kind));
  }
  if (page === 'categories') {
    return catalog.categories.filter(c => matches(c.name)).map(c => {
      const products = catalog.products.filter(p => p.categoryId === c.id);
      const value = products.reduce((n, p) => n + Math.round(p.price * 100) * p.quantity, 0) / 100;
      return {...c, count: products.length, value};
    });
  }
  const items = catalog.products.filter(p => matches(p.name, p.sku)
    && (!filters.category || p.categoryId === Number(filters.category))
    && (!filters.status || p.status === filters.status));
  const key = filters.sort;
  if (key) items.sort((a, b) => filters.direction * (typeof a[key] === 'number'
    ? a[key] - b[key] : a[key].localeCompare(b[key], 'en', {numeric: true})));
  return items;
}

function updateResults() {
  const rows = filtered();
  const pages = Math.ceil(rows.length / perPage);
  filters.current = Math.max(1, Math.min(pages, filters.current));
  const start = (filters.current - 1) * perPage;
  const items = rows.slice(start, start + perPage);
  const renderer = {inventory: productsView, movements: movementsView, categories: categoriesView}[page];
  $('#results').innerHTML = rows.length ? renderer(items) + paging(start, rows.length, pages) : empty();
  document.querySelectorAll('[data-filter]').forEach(select => select.parentElement.classList.toggle('active', !!select.value));
  document.querySelectorAll('.stat[data-status]').forEach(b =>
    b.setAttribute('aria-pressed', String(!!b.dataset.status && filters.status === b.dataset.status)));
  const exportButton = $('[data-action="export"]');
  if (exportButton) exportButton.disabled = !rows.length;
}

function empty() {
  const searching = filters.query || filters.category || filters.kind || filters.status;
  const label = {inventory: 'products', movements: 'stock movements', categories: 'categories'}[page];
  return `<div class="empty"><span class="empty-icon">${icon('package-search')}</span>
    <h3>No ${searching ? 'matching ' : ''}${label}${searching ? '' : ' yet'}</h3>
    <p>${searching ? 'Try a different search or clear your filters.' : page === 'movements'
      ? 'Add a product or adjust its stock to start the history.' : 'Use the add button above to get started.'}</p>
    ${searching ? '<button class="link" data-action="reset">Clear filters</button>' : ''}</div>`;
}

function paging(start, total, count) {
  const current = filters.current;
  const indices = Array.from({length: count}, (_, i) => i + 1)
    .filter(n => n === 1 || n === count || Math.abs(n - current) <= 1);
  const links = indices.map((n, i) => (n - indices[i-1] > 1 ? '…' : '') +
    `<button class="page" data-action="page" data-id="${n}" ${n === current ? 'aria-current="page"' : ''}>${n}</button>`).join('');
  return `<div class="paging">
    <span>Showing ${start+1}–${Math.min(start+perPage, total)} of ${total} ${page === 'inventory' ? 'products' : page}</span>
    <div class="pages">
      <button class="page" data-action="page" aria-label="Previous page" data-id="${current-1}" ${current === 1 ? 'disabled' : ''}>${icon('chevron-left', 'small')}</button>
      ${links}
      <button class="page" data-action="page" aria-label="Next page" data-id="${current+1}" ${current === count ? 'disabled' : ''}>${icon('chevron-right', 'small')}</button>
    </div>
  </div>`;
}

function sortable(label, key) {
  const sorted = filters.sort === key;
  const direction = filters.direction === 1 ? 'ascending' : 'descending';
  const glyph = sorted ? (direction === 'ascending' ? 'arrow-up' : 'arrow-down') : 'arrow-up-down';
  return `<th ${sorted ? `aria-sort="${direction}"` : ''}><button data-action="sort" data-key="${key}">${label}${icon(glyph)}</button></th>`;
}

function productName(p) {
  return `<button class="product-name" data-action="details" data-id="${p.id}">${thumb(p)}
    <span>${esc(p.name)}<span class="sub mobile-only">${esc(p.sku)}</span></span></button>`;
}

function rowActions(p) {
  return `<div class="row-actions">${button('adjust', 'Adjust', 'arrow-up-down', 'compact adjust', p.id)}
    ${iconButton('menu', 'More actions for ' + esc(p.name), 'ellipsis', p.id, 'aria-haspopup="true"')}</div>`;
}

function productsView(items) {
  if (layout === 'grid') return `<div class="grid">${items.map(p => `<article class="tile">
      ${productName(p)}<div class="sku">${esc(p.sku)} · ${esc(p.category)}</div>
      <div class="summary"><b>${money(p.price)}</b>${badge(p.status)}</div>
      <span>${number(p.quantity)} units</span>${rowActions(p)}</article>`).join('')}</div>`;
  return `<table class="products"><thead><tr>
    ${sortable('Product', 'name')}${sortable('SKU', 'sku')}${sortable('Category', 'category')}
    ${sortable('Unit price', 'price')}${sortable('Quantity', 'quantity')}<th>Status</th><th>Actions</th>
    </tr></thead><tbody>${items.map(p => `<tr>
      <td>${productName(p)}</td><td class="sku">${esc(p.sku)}</td><td class="category">${esc(p.category)}</td>
      <td class="price">${money(p.price)}</td><td class="qty">${number(p.quantity)}<span class="mobile-only"> units</span></td>
      <td>${badge(p.status)}</td><td>${rowActions(p)}</td></tr>`).join('')}</tbody></table>`;
}

function movementsView(items) {
  return `<table class="history"><thead><tr><th>Product</th><th>Movement</th><th>Change</th>
    <th>Balance</th><th>Note</th><th>Date & time</th></tr></thead><tbody>${items.map(m => {
    const date = new Date(m.createdAt);
    return `<tr><td><span class="product-name">${esc(m.productName)}</span><span class="sku">${esc(m.sku)}</span></td>
      <td>${badge(m.kind)}</td>
      <td class="change ${m.delta < 0 ? 'red' : 'positive'}">${m.delta > 0 ? '+' : ''}${number(m.delta)}</td>
      <td><span class="mobile-only">Balance </span>${number(m.balance)}</td><td>${esc(m.note) || '—'}</td>
      <td>${date.toLocaleDateString('en-US', {dateStyle:'medium'})}
        <span class="sub">${date.toLocaleTimeString('en-US', {timeStyle:'short'})}</span></td></tr>`;
  }).join('')}</tbody></table>`;
}

function categoriesView(items) {
  return `<table class="category-table"><thead><tr><th>Category</th><th>Products</th><th>Inventory value</th><th>Actions</th>
    </tr></thead><tbody>${items.map(c => `<tr>
      <td><button class="product-name" data-action="category" data-id="${c.id}">
        <span class="category-icon">${icon('layers')}</span><span>${esc(c.name)}</span></button></td>
      <td>${c.count}<span class="mobile-only"> products</span></td><td>${money(c.value)}</td>
      <td><div class="row-actions">${button('rename', 'Edit', 'pencil', 'compact', c.id)}
        ${iconButton('delete-category', 'Delete ' + esc(c.name), 'trash-2', c.id)}</div></td>
    </tr>`).join('')}</tbody></table>`;
}

function showMenu(anchor, id) {
  const close = !menu.hidden && menu.dataset.id === String(id);
  menu.hidden = close;
  if (close) return;
  menu.dataset.id = id;
  menu.innerHTML = [['details','package','View details'],['edit','pencil','Edit product'],['delete','trash-2','Delete product']]
    .map(([action,glyph,label]) => `<button class="${action === 'delete' ? 'red' : ''}" data-action="${action}" data-id="${id}">${icon(glyph,'small')}${label}</button>`).join('');
  const rect = anchor.getBoundingClientRect();
  menu.style.left = Math.max(8, rect.right - menu.offsetWidth) + 'px';
  menu.style.top = (rect.bottom + menu.offsetHeight + 12 < innerHeight
    ? rect.bottom + 4 : rect.top - menu.offsetHeight - 4) + 'px';
  menu.querySelector('button').focus({preventScroll:true});
}

function exportCsv() {
  const rows = page === 'inventory'
    ? [['Product','SKU','Category','Unit price (INR)','Quantity','Low stock threshold','Status'],
       ...filtered().map(p => [p.name, p.sku, p.category, p.price.toFixed(2), p.quantity, p.threshold, statuses[p.status]])]
    : [['Product','SKU','Movement','Change','Balance','Note','Date (UTC)'],
       ...filtered().map(m => [m.productName, m.sku, kinds[m.kind], m.delta, m.balance, m.note, m.createdAt])];
  const cell = value => {
    let text = String(value);
    if (typeof value === 'string' && /^\s*[=+\-@]/.test(text)) text = "'" + text;
    return '"' + text.replaceAll('"','""') + '"';
  };
  const csv = rows.map(row => row.map(cell).join(',')).join('\r\n');
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob(['\ufeff', csv], {type:'text/csv;charset=utf-8'}));
  link.download = `stockmart-${page}-${new Date().toISOString().slice(0,10)}.csv`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}

document.addEventListener('click', async event => {
  if (event.target.closest('dialog')) return;
  const target = event.target.closest('[data-action]');
  if (target?.dataset.action !== 'menu') menu.hidden = true;
  if (!target || !catalog && target.dataset.action !== 'retry') return;
  const action = target.dataset.action;
  const id = Number(target.dataset.id);
  switch (action) {
    case 'retry': return load();
    case 'menu': return showMenu(target, id);
    case 'list': case 'grid':
      layout = action;
      localStorage.setItem('layout', layout);
      return render();
    case 'page':
      filters.current = id;
      updateResults();
      if ($('.toolbar').getBoundingClientRect().top < 0) $('.toolbar').scrollIntoView();
      return;
    case 'sort':
      filters.direction = filters.sort === target.dataset.key ? -filters.direction : 1;
      filters.sort = target.dataset.key;
      filters.current = 1;
      return updateResults();
    case 'filter': case 'reset': {
      const status = target.dataset.status || '';
      filters = {...defaults(), status: status === filters.status ? '' : status};
      return render();
    }
    case 'category':
      location.hash = 'inventory/' + id;
      return;
    case 'export': return exportCsv();
    default:
      openDialog(action, id, catalog, async mode => {
        if (mode === 'new' || mode === 'new-category') filters = defaults();
        await load();
      });
  }
});

main.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  filters.query = event.target.value;
  filters.current = 1;
  updateResults();
});
main.addEventListener('change', event => {
  const key = event.target.dataset.filter;
  if (!key) return;
  filters[key] = event.target.value;
  filters.current = 1;
  updateResults();
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape') menu.hidden = true;
  if (event.key === '/' && !$('#dialog').open && event.target.tagName !== 'INPUT' && $('#search')) {
    event.preventDefault();
    $('#search').focus();
  }
});
window.addEventListener('resize', () => { menu.hidden = true; });
window.addEventListener('scroll', () => { menu.hidden = true; });
window.addEventListener('hashchange', navigate);
setInterval(() => { if (!document.hidden && !$('#dialog').open) load(true); }, 30000);
navigate();
