(() => {
  const button = document.getElementById('feedback-btn');
  const panel = document.getElementById('feedback-panel');
  const form = document.getElementById('feedback-form');
  const nameInput = document.getElementById('feedback-name');
  const kindInput = document.getElementById('feedback-kind');
  const descriptionInput = document.getElementById('feedback-description');
  const errorEl = document.getElementById('feedback-error');
  const successEl = document.getElementById('feedback-success');
  const submitBtn = document.getElementById('feedback-submit');
  const closeBtn = document.getElementById('feedback-close');

  function showError(message) {
    errorEl.hidden = !message;
    errorEl.textContent = message || '';
  }

  function openPanel() {
    panel.hidden = false;
    successEl.hidden = true;
    showError('');
    nameInput.focus();
  }

  function closePanel() {
    panel.hidden = true;
  }

  button.addEventListener('click', () => {
    if (panel.hidden) {
      openPanel();
    } else {
      closePanel();
    }
  });

  closeBtn.addEventListener('click', closePanel);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    showError('');
    successEl.hidden = true;
    submitBtn.disabled = true;
    try {
      const response = await fetch('/api/reports', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          playerName: nameInput.value,
          kind: kindInput.value,
          description: descriptionInput.value,
        }),
      });
      const result = await response.json();
      if (!response.ok || !result.ok) {
        showError((result && result.error) || 'Could not send that report.');
        return;
      }
      form.reset();
      successEl.hidden = false;
    } catch (err) {
      showError('Could not send that report.');
    } finally {
      submitBtn.disabled = false;
    }
  });
})();
