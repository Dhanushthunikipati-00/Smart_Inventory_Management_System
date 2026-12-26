import { $, api, badge, button, categoryOptions, escapeHtml as esc, icon, iconButton,
         money, number, statuses, thumb, toast } from './ui.js';

const dialog = $('#dialog');
const cancel = button('close', 'Cancel');
const submit = (label, danger = false) =>
  `<button type="submit" class="btn ${danger ? 'danger' : 'primary'}">${label}</button>`;

function show(title, body, actions, save) {
  dialog.innerHTML = `<form>
    <div class="dialog-title"><h2 id="dialog-title">${title}</h2>${iconButton('close', 'Close', 'x')}</div>
    <div class="dialog-body">${body}<p class="error" role="alert" hidden></p></div>
    ${actions ? `<div class="dialog-footer">${actions}</div>` : ''}
  </form>`;
  if (!dialog.open) dialog.showModal();
  dialog.scrollTop = 0;
  dialog.querySelector('[autofocus]')?.focus();
  dialog.onsubmit = async e => {
    e.preventDefault();
    if (!save) return;
    const form = e.target;
    const values = Object.fromEntries(new FormData(form));
    const error = form.querySelector('.error');
    const submitButton = form.querySelector('[type=submit]');
    if (submitButton.disabled) return;
    submitButton.disabled = true;
    error.hidden = true;
    try {
      await save(values);
    } catch (ex) {
      error.textContent = ex.message;
      error.hidden = false;
      error.scrollIntoView({block: 'nearest'});
    } finally {
      submitButton.disabled = false;
    }
  };
}

function summary(p) {
  return `<div class="summary product-summary">${thumb(p)}
    <div class="wrap-text"><h3>${esc(p.name)}</h3><span class="sub">${esc(p.sku)}</span></div>
    ${badge(p.status)}</div>`;
}

function field(label, name, value, attrs = '') {
  return `<label class="field">${label}<input name="${name}" value="${esc(value)}" ${attrs} required></label>`;
}

function integer(label, name, value, extra = '') {
  return field(label, name, value, `type="number" min="0" max="999999999" step="1" ${extra}`);
}

export function openDialog(action, id, catalog, reload) {
  const product = catalog.products.find(p => p.id === id);
  const category = catalog.categories.find(c => c.id === id);
  const next = (action, id) => openDialog(action, id, catalog, reload);
  const done = async message => {
    dialog.close();
    toast(message);
    await reload(action);
  };
  dialog.onclick = event => {
    const target = event.target.closest('[data-action]');
    if (!target) return;
    event.stopPropagation();
    const {action, id} = target.dataset;
    if (action === 'close') dialog.close();
    else if (action === 'choose-photo') $('#photo').click();
    else if (action === 'remove-photo') {
      $('#photo').value = '';
      $('#photoPreview').innerHTML = icon('package');
      $('#photoPreview').dataset.removed = 'true';
      target.hidden = true;
    } else next(action, Number(id));
  };

  switch (action) {
    case 'alerts': return notifications(catalog, done);
    case 'adjust': return adjustment(catalog, product, done);
    case 'details': return details(product);
    case 'new': case 'edit': return productForm(catalog, product, done);
    case 'store':
      return show('Store settings',
        field('Store name', 'name', catalog.store.name, 'maxlength="40" autofocus')
        + integer('Default low-stock threshold', 'defaultThreshold', catalog.store.defaultThreshold)
        + '<p class="help">Applies to new products. Existing thresholds stay the same.</p>',
        cancel + submit('Save changes'), async data => {
          await api('/store', 'PUT', {name: data.name.trim(), defaultThreshold: Number(data.defaultThreshold)});
          await done('Store settings updated');
        });
    case 'new-category': case 'rename':
      return show(category ? 'Edit category' : 'Add category',
        field('Category name', 'name', category?.name, 'maxlength="50" autofocus'),
        cancel + submit(category ? 'Save changes' : 'Add category'), async data => {
          await api(category ? '/categories/' + id : '/categories', category ? 'PUT' : 'POST', {name:data.name.trim()});
          await done(category ? 'Category updated' : 'Category added');
        });
    case 'delete-category':
      if (catalog.products.some(p => p.categoryId === id)) {
        return show('Category in use', `<p>Move all products out of <b>${esc(category.name)}</b> before deleting it.</p>`,
          button('close', 'Got it', null, 'primary'));
      }
      return show('Delete category?', `<p>Delete <b>${esc(category.name)}</b> from your store?</p>`,
        cancel + submit('Delete category', true), async () => {
          await api('/categories/' + id, 'DELETE');
          await done('Category deleted');
        });
    case 'delete':
      return show('Delete product?', summary(product) + `<p>This removes the product and its
        ${number(product.quantity)} remaining units. Stock history will be kept. This cannot be undone.</p>`,
        cancel + submit('Delete product', true), async () => {
          await api('/products/' + id, 'DELETE');
          await done('Product deleted');
        });
  }
}

function notifications(catalog, done) {
  const alerts = catalog.products.filter(p => p.status !== 'IN_STOCK')
    .sort((a,b) => Number(a.alertRead) - Number(b.alertRead) || a.quantity - b.quantity);
  const body = alerts.length ? `<p class="muted">${alerts.length} ${alerts.length === 1 ? 'product needs' : 'products need'} restocking.</p>
    <div class="alerts">${alerts.map(p => `<div class="line alert ${p.alertRead ? '' : 'unseen'}">
      ${thumb(p)}<div><b class="wrap-text">${esc(p.name)}</b>
      <span class="sub"><span class="${p.quantity === 0 ? 'red' : ''}">${statuses[p.status]}</span> · ${number(p.quantity)} left · Threshold ${number(p.threshold)}</span></div>
      ${button('adjust','Restock',null,'compact',p.id)}</div>`).join('')}</div>`
    : `<div class="empty"><span class="empty-icon">${icon('check-check')}</span><h3>All stocked up</h3>
      <p>Products at or below their thresholds will appear here.</p></div>`;
  show('Notifications', body, button('close','Close') + (catalog.summary.unread ? submit('Mark all as read') : ''),
    async () => {
      await api('/notifications/read', 'POST');
      await done('Notifications marked as read');
    });
}

function details(p) {
  const fields = [
    ['Category',esc(p.category)], ['Unit price',money(p.price)], ['Quantity',number(p.quantity)],
    ['Low-stock threshold',number(p.threshold)], ['Inventory value',money(p.quantity*p.price)]
  ];
  show('Product details', summary(p) + `<dl>${fields.map(([k,v]) =>
    `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`,
    button('edit','Edit product','pencil','',p.id) + button('adjust','Adjust stock','arrow-up-down','primary',p.id));
}

function adjustment(catalog, product, done) {
  if (!catalog.products.length) return show('Adjust stock', '<p>Add a product to start tracking stock.</p>',
    button('new', 'Add product', 'plus', 'primary'));
  const selector = product ? summary(product) : `<label class="field">Product<select name="id" required>
    ${catalog.products.map(p => `<option value="${p.id}">${esc(p.name)} · ${esc(p.sku)}</option>`).join('')}
    </select></label>`;
  show('Adjust stock', selector + `<div class="direction">
      <label><input type="radio" name="kind" value="IN" checked>${icon('circle-plus')}Stock in</label>
      <label><input type="radio" name="kind" value="OUT">${icon('circle-minus')}Stock out</label>
    </div>
    ${field('Quantity', 'units', '', 'type="number" min="1" max="999999999" step="1" placeholder="Enter units" autofocus')}
    <div class="balance"></div>
    <label class="field">Note (optional)<textarea name="note" placeholder="Reason for this adjustment" maxlength="240"></textarea></label>`,
    cancel + submit('Save adjustment'), async data => {
      const result = await api(`/products/${product?.id || data.id}/adjustments`, 'POST',
        {kind: data.kind, units:Number(data.units), note:data.note.trim()});
      await done(`${result.name} · ${number(result.quantity)} units · ${statuses[result.status]}`);
    });
  const form = dialog.querySelector('form');
  function updateBalance() {
    const p = product || catalog.products.find(p => p.id === Number(form.elements.id.value));
    const units = Number(form.elements.units.value);
    const balance = p.quantity + (form.elements.kind.value === 'IN' ? units : -units);
    const invalid = balance < 0 || balance > 999999999;
    form.querySelector('.balance').innerHTML =
      `<span>On hand <b>${number(p.quantity)}</b></span>${icon('arrow-right','small')}
      <span class="${invalid ? 'red' : ''}">After adjustment <b>${number(balance)}</b></span>`;
    form.elements.units.setCustomValidity(invalid ? 'Choose a quantity within the available stock limits.' : '');
  }
  form.oninput = updateBalance;
  updateBalance();
}

async function resizePhoto(file) {
  if (!file || !file.size) return undefined;
  if (!['image/jpeg','image/png','image/webp'].includes(file.type) || file.size > 8000000)
    throw new Error('Choose a JPG, PNG or WebP photo under 8 MB.');
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 360 / Math.max(bitmap.width, bitmap.height));
  canvas.width = Math.max(1, Math.round(scale*bitmap.width));
  canvas.height = Math.max(1, Math.round(scale*bitmap.height));
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#f3f4f7';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  return canvas.toDataURL('image/jpeg', .88).split(',')[1];
}

function productForm(catalog, p, done) {
  const title = p ? 'Edit product' : 'Add product';
  const empty = catalog.categories.length === 0;
  const category = `<label class="field">Category
    <select name="categoryId" required>
      <option disabled value="" ${!p && !empty ? 'selected' : ''}>Select a category</option>
      ${categoryOptions(catalog.categories, p?.categoryId)}
      <option value="add" ${empty ? 'selected' : ''}>+ New category</option>
    </select></label>`;
  show(title, `<div class="line photo-field">
      <span id="photoPreview" class="thumb">${p?.hasPhoto ? `<img src="/api/products/${p.id}/photo" alt="">` : icon('package')}</span>
      <input type="file" id="photo" accept="image/jpeg,image/png,image/webp" hidden>
      ${button('choose-photo', 'Choose photo', 'image-plus', 'compact')}
      <button type="button" data-action="remove-photo" class="link red" ${p?.hasPhoto ? '' : 'hidden'}>Remove</button>
    </div>
    ${field('Product name','name',p?.name,'placeholder="e.g. Wireless headphones" maxlength="100" autofocus')}
    <div class="field-row">
      ${field('SKU','sku',p?.sku,'maxlength="32" placeholder="e.g. ELC-101"')}
      ${category}
    </div>
    <div id="newCategory" ${empty ? '' : 'hidden'}>${field('New category name','categoryName','','maxlength="50"')}</div>
    <div class="field-row">
      ${field('Unit price ($)','price',p?.price.toFixed(2),'type="number" min="0" max="9999999999.99" step="0.01" placeholder="0.00"')}
      ${p ? integer('Quantity','quantity',p.quantity,'disabled') : integer('Opening quantity','quantity',0)}
    </div>
    ${integer('Low-stock threshold','threshold',p?.threshold ?? catalog.store.defaultThreshold)}
    <p class="help">An alert appears when stock falls to this level or below.</p>`,
    cancel + submit(p ? 'Save changes' : 'Add product'), async data => {
      const photo = $('#photoPreview').dataset.removed === 'true' ? '' : await resizePhoto($('#photo').files[0]);
      const category = data.categoryId === 'add'
        ? {newCategory: data.categoryName.trim()} : {categoryId: Number(data.categoryId)};
      const input = {name: data.name.trim(), sku: data.sku.trim(), ...category, price: Number(data.price),
        threshold: Number(data.threshold), photo};
      if (!p) input.quantity = Number(data.quantity);
      await api(p ? '/products/' + p.id : '/products', p ? 'PUT' : 'POST', input);
      await done(p ? 'Product updated' : 'Product added');
    });
  const select = dialog.querySelector('[name=categoryId]');
  select.onchange = () => {
    $('#newCategory').hidden = select.value !== 'add';
    $('#newCategory input').disabled = $('#newCategory').hidden;
  };
  select.onchange();
  $('#photo').onchange = event => {
    const file = event.target.files[0];
    if (!file) return;
    const preview = $('#photoPreview');
    const image = new Image();
    image.alt = '';
    image.onload = image.onerror = () => URL.revokeObjectURL(image.src);
    image.src = URL.createObjectURL(file);
    preview.replaceChildren(image);
    preview.dataset.removed = 'false';
    $('[data-action="remove-photo"]').hidden = false;
  };
}
