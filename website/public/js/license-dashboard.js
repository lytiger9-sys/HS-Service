(() => {
  const form = document.querySelector('[data-license-search]');
  const exportButton = document.querySelector('[data-license-export]');
  const tbody = document.querySelector('[data-license-tbody]');
  const count = document.querySelector('[data-license-count]');
  const searchButton = form?.querySelector('button[type="submit"]');
  if (!form || !exportButton || !tbody || !count || !searchButton) return;

  const escapeHtml = (value) => String(value ?? '').replace(/[&<>'"]/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', "'": '&#39;', '"': '&quot;'
  }[character]));
  const formatDate = (value) => value ? new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }) : '-';
  const renderRows = (licenses) => {
    if (!licenses.length) return '<tr><td colspan="7" class="muted">검색 조건에 맞는 라이선스가 없습니다.</td></tr>';
    return licenses.map((license) => `
      <tr>
        <td><code class="license-plain-key">${escapeHtml(license.key)}</code></td>
        <td>${escapeHtml(license.plan)}</td>
        <td>${Number(license.durationDays) === 0 ? '영구' : `${escapeHtml(license.durationDays)}일`}</td>
        <td><span class="status-badge status-${escapeHtml(license.status)}">${escapeHtml(license.status)}</span></td>
        <td>${escapeHtml(license.assignedGuildId)}</td>
        <td>${escapeHtml(formatDate(license.expiresAt))}</td>
        <td>${license.canRevoke ? `<form method="post" action="/license/${encodeURIComponent(license.id)}/revoke"><button class="ghost danger" type="submit">폐기</button></form>` : '-'}</td>
      </tr>`).join('');
  };

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const params = new URLSearchParams(new FormData(form));
    searchButton.disabled = true;
    searchButton.classList.add('is-loading');
    searchButton.dataset.originalLabel = searchButton.textContent;
    searchButton.textContent = '검색 중';
    try {
      const response = await fetch(`/license/licenses.json?${params.toString()}`, { headers: { Accept: 'application/json' } });
      const result = await response.json();
      if (!response.ok || !result.ok) throw new Error(result.message || '검색에 실패했습니다.');
      tbody.innerHTML = renderRows(result.licenses);
      count.textContent = `${result.count} / ${result.total}개`;
      count.dataset.count = result.count;
      count.dataset.total = result.total;
    } catch (error) {
      window.showSiteToast?.(error.message || '검색에 실패했습니다.', 'error');
    } finally {
      searchButton.disabled = false;
      searchButton.classList.remove('is-loading');
      searchButton.textContent = searchButton.dataset.originalLabel || '검색';
    }
  });

  exportButton.addEventListener('click', () => {
    const params = new URLSearchParams(new FormData(form));
    window.location.href = `/license/licenses.xlsx?${params.toString()}`;
  });

  window.addEventListener('license:changed', () => {
    form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });

  const serverSearch = document.querySelector('[data-server-search]');
  const serverSort = document.querySelector('[data-server-sort]');
  const serverBody = document.querySelector('[data-server-tbody]');
  const serverRows = serverBody ? [...serverBody.querySelectorAll('[data-server-row]')] : [];
  const renderServers = () => {
    const query = String(serverSearch?.value || '').trim().toLowerCase();
    const visible = serverRows
      .filter((row) => `${row.dataset.serverName} ${row.dataset.serverId}`.toLowerCase().includes(query))
      .sort((left, right) => serverSort?.value === 'license'
        ? String(left.dataset.licenseStatus).localeCompare(String(right.dataset.licenseStatus))
        : String(left.dataset.serverName).localeCompare(String(right.dataset.serverName), 'ko'));
    serverRows.forEach((row) => { row.hidden = !visible.includes(row); });
    visible.forEach((row) => serverBody.append(row));
  };
  serverSearch?.addEventListener('input', renderServers);
  serverSort?.addEventListener('change', renderServers);
})();
