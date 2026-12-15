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

  function showToast(message, href) {
    let el = document.getElementById('app-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'app-toast';
      el.className = 'toast';
      el.setAttribute('role', 'status');
      document.body.appendChild(el);
    }
    el.innerHTML = '';
    el.appendChild(document.createTextNode(message + ' '));
    if (href) {
      const a = document.createElement('a');
      a.href = href;
      a.textContent = 'Open run';
      el.appendChild(a);
    }
    el.hidden = false;
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => {
      el.hidden = true;
    }, 8000);
  }

  async function triggerConfig(btn) {
    const name = btn.getAttribute('data-trigger-config');
    if (!name) return;
    const compare = btn.getAttribute('data-compare') === 'true';
    const url =
      '/api/runs/trigger/' + encodeURIComponent(name) + (compare ? '?compare=true' : '');
    btn.disabled = true;
    try {
      const res = await fetch(url);
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        showToast(data.error || 'Trigger failed (' + res.status + ')');
        return;
      }
      showToast('Queued ' + (data.status || 'run') + ' · ' + (data.id || ''), data.id ? '/runs/' + data.id : null);
      // Refresh runs list when on home page
      if (location.pathname === '/' || location.pathname === '/runs') {
        setTimeout(() => location.reload(), 600);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Trigger failed');
    } finally {
      btn.disabled = false;
    }
  }

  document.querySelectorAll('[data-filter-table]').forEach(bindTableFilter);
  document.querySelectorAll('[data-filter-list]').forEach(bindListFilter);
  document.querySelectorAll('[data-trigger-config]').forEach((btn) => {
    btn.addEventListener('click', () => triggerConfig(btn));
  });
})();
