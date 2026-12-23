(() => {
  const listEl = document.getElementById('reports-list');
  const errorEl = document.getElementById('reports-error');

  function kindLabel(kind) {
    if (kind === 'feature') return 'Feature idea';
    if (kind === 'bug') return 'Bug';
    return 'Other';
  }

  function statusLabel(status) {
    if (status === 'in_progress') return 'In progress';
    if (status === 'closed') return 'Closed';
    return 'Open';
  }

  function showError(message) {
    errorEl.hidden = !message;
    errorEl.textContent = message || '';
  }

  async function post(url, body) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : '{}',
    });
    const result = await response.json();
    if (!response.ok || !result.ok) {
      throw new Error((result && result.error) || 'Could not update that report.');
    }
    return result.report;
  }

  function render(reports) {
    listEl.innerHTML = '';
    if (!reports.length) {
      const empty = document.createElement('p');
      empty.className = 'hint';
      empty.textContent = 'No reports yet.';
      listEl.appendChild(empty);
      return;
    }
    reports
      .slice()
      .reverse()
      .forEach((report) => {
        const card = document.createElement('section');
        card.className = 'panel report-card';
        card.dataset.reportId = report.id;

        const title = document.createElement('h2');
        title.textContent = `${kindLabel(report.kind)} from ${report.playerName}`;
        card.appendChild(title);

        const meta = document.createElement('p');
        meta.className = 'hint';
        meta.textContent = `${statusLabel(report.status)} · ${report.createdAt} · ${report.id}`;
        card.appendChild(meta);

        const description = document.createElement('p');
        description.textContent = report.description;
        card.appendChild(description);

        if (report.close) {
          const closed = document.createElement('p');
          closed.className = 'hint';
          closed.textContent = `Closed with ${report.close.pullRequestUrl}, merge ${report.close.mergeCommit}, feature ${report.close.featureCommit}. Files: ${report.close.changedFiles.join(', ')}.`;
          card.appendChild(closed);
        }

        if (report.status !== 'closed') {
          const progress = document.createElement('button');
          progress.type = 'button';
          progress.textContent = 'Mark in progress';
          progress.disabled = report.status === 'in_progress';
          progress.addEventListener('click', async () => {
            showError('');
            try {
              await post(`/api/reports/${report.id}/progress`);
              await load();
            } catch (err) {
              showError(err.message);
            }
          });
          card.appendChild(progress);

          const form = document.createElement('form');
          form.className = 'close-form';
          form.innerHTML = `
            <label>Pull request link <input name="pullRequestUrl" type="url" required /></label>
            <label>Merge commit <input name="mergeCommit" type="text" required /></label>
            <label>Feature commit <input name="featureCommit" type="text" required /></label>
            <label>Changed files <textarea name="changedFiles" rows="3" required></textarea></label>
            <button type="submit">Close report</button>
          `;
          form.addEventListener('submit', async (event) => {
            event.preventDefault();
            showError('');
            const data = new FormData(form);
            try {
              await post(`/api/reports/${report.id}/close`, {
                pullRequestUrl: data.get('pullRequestUrl'),
                mergeCommit: data.get('mergeCommit'),
                featureCommit: data.get('featureCommit'),
                changedFiles: data.get('changedFiles'),
              });
              await load();
            } catch (err) {
              showError(err.message);
            }
          });
          card.appendChild(form);
        }

        listEl.appendChild(card);
      });
  }

  async function load() {
    const response = await fetch('/api/reports');
    const result = await response.json();
    if (!response.ok || !result.ok) {
      showError('Could not load reports.');
      return;
    }
    render(result.reports || []);
  }

  load();
})();
