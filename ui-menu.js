// Small pop-up menus: a button with data-menu="id" opens the .pop-menu with that id. The menu's buttons are the
// app's own (moved out of crowded rows); picking one, pressing elsewhere or Escape closes it.
(() => {
  const phone = document.documentElement.classList.contains('is-mobile');
  let open = null; // { button, menu }
  // phones: the menu is a sheet at the bottom, over everything; pressing the shade only closes it
  const shade = document.createElement('div');
  shade.className = 'pop-shade';
  shade.hidden = true;
  if (phone) document.body.append(shade);
  function close(focus) {
    if (!open) return;
    open.menu.hidden = shade.hidden = true;
    open.button.setAttribute('aria-expanded', 'false');
    if (focus) open.button.focus();
    open = null;
  }
  document.addEventListener('click', (e) => {
    const button = e.target.closest('[data-menu]');
    const was = open && open.button;
    if (open && !(e.target.closest('.pop-menu') && !e.target.closest('.pop-menu button'))) close();
    if (!button || button === was) return;
    const menu = document.getElementById(button.dataset.menu);
    if (!menu) return;
    if (phone && menu.parentElement !== document.body) { menu.classList.add('sheet'); document.body.append(menu); }
    menu.hidden = false;
    if (phone) shade.hidden = false;
    menu.classList.remove('side');
    menu.style.maxHeight = menu.style.top = '';
    button.setAttribute('aria-expanded', 'true');
    open = { button, menu };
    if (phone) return;
    // no room below: beside the button, as high as it needs to be
    const page = document.querySelector('.main-content').getBoundingClientRect();
    if (menu.getBoundingClientRect().bottom > page.bottom - 8) {
      menu.classList.add('side');
      const over = menu.getBoundingClientRect().bottom - (page.bottom - 8);
      menu.style.top = `${-Math.max(0, over)}px`;
      menu.style.maxHeight = `${page.height - 16}px`;
    }
  });
  document.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') { e.stopPropagation(); close(true); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const all = [...open.menu.querySelectorAll('button')].filter((b) => b.offsetParent && !b.disabled);
    if (!all.length) return;
    e.preventDefault();
    const at = all.indexOf(document.activeElement);
    all[(at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + all.length) % all.length].focus();
  }, true);
  window.PhosphorMenu = { close: () => { const was = !!open; close(); return was; } };
  const desc = document.getElementById('playlist-detail-desc');
  const edit = document.getElementById('btn-describe-playlist');
  if (desc && edit) {
    edit.addEventListener('click', () => { desc.classList.add('editing'); setTimeout(() => { desc.focus(); desc.click(); }, 0); });
    desc.addEventListener('blur', () => desc.classList.remove('editing'));
  }
})();
