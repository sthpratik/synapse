(function () {
  function bindTableFilter(input) {
    const sel = input.getAttribute('data-filter-table');
    const table = sel && document.querySelector(sel);
    if (!table) return;
    const rows = Array.from(table.tBodies[0] ? table.tBodies[0].rows : []);
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      rows.forEach((row) => {
        row.hidden = q ? !row.textContent.toLowerCase().includes(q) : false;
      });
    });
  }

  function bindListFilter(input) {
    const sel = input.getAttribute('data-filter-list');
    const list = sel && document.querySelector(sel);
    if (!list) return;
    const items = Array.from(list.children);
    input.addEventListener('input', () => {
      const q = input.value.trim().toLowerCase();
      items.forEach((item) => {
        const hay = (item.getAttribute('data-filter-text') || item.textContent || '').toLowerCase();
        item.hidden = q ? !hay.includes(q) : false;
      });
    });
  }

  document.querySelectorAll('[data-filter-table]').forEach(bindTableFilter);
  document.querySelectorAll('[data-filter-list]').forEach(bindListFilter);
})();
