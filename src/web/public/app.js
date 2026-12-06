(function () {
  function filterSelectOptions(select, query) {
    if (!(select instanceof HTMLSelectElement)) return;
    const normalized = query.trim().toLowerCase();
    for (const option of select.options) {
      if (option.value === '') {
        option.hidden = false;
        continue;
      }
      const matches = !normalized || option.textContent.toLowerCase().includes(normalized);
      option.hidden = !matches;
      if (option.selected) {
        option.hidden = false;
      }
    }
  }

  function applyAllSkillFilters() {
    document.querySelectorAll('[data-skill-filter]').forEach((input) => {
      if (!(input instanceof HTMLInputElement)) return;
      const targetSelector = input.getAttribute('data-skill-filter');
      if (!targetSelector) return;
      document.querySelectorAll(targetSelector).forEach((select) => {
        filterSelectOptions(select, input.value);
      });
    });
  }

  // Progressive skill filter for select elements
  document.querySelectorAll('[data-skill-filter]').forEach((input) => {
    const targetSelector = input.getAttribute('data-skill-filter');
    if (!targetSelector) return;

    input.addEventListener('input', () => {
      const query = input instanceof HTMLInputElement ? input.value : '';
      document.querySelectorAll(targetSelector).forEach((select) => {
        filterSelectOptions(select, query);
      });
    });
  });

  applyAllSkillFilters();

  // Dynamic existing-skill row management on /profile
  const list = document.getElementById('existing-skills-list');
  const addBtn = document.getElementById('add-skill-row-btn');
  const template = document.getElementById('skill-row-template');

  if (list && addBtn && template instanceof HTMLTemplateElement) {
    addBtn.addEventListener('click', () => {
      const fragment = template.content.cloneNode(true);
      list.appendChild(fragment);
      applyAllSkillFilters();
    });

    list.addEventListener('click', (event) => {
      const target = event.target;
      if (!(target instanceof HTMLElement)) return;
      if (!target.classList.contains('remove-skill-row')) return;
      const row = target.closest('.skill-row');
      if (!row) return;
      if (list.querySelectorAll('.skill-row').length > 1) {
        row.remove();
      } else {
        const selects = row.querySelectorAll('select');
        if (selects[0]) selects[0].value = '';
      }
    });
  }

  // Preset convenience autofill on /profile
  const presetSelect = document.querySelector('[data-preset-select]');
  const specSelect = document.getElementById('specialization');
  const goalTypeSelect = document.getElementById('goalType');
  const goalDesc = document.getElementById('goalDescription');

  if (
    presetSelect instanceof HTMLSelectElement &&
    specSelect instanceof HTMLSelectElement &&
    goalTypeSelect instanceof HTMLSelectElement &&
    goalDesc instanceof HTMLTextAreaElement
  ) {
    let lastAutoSummary = '';
    presetSelect.addEventListener('change', () => {
      const option = presetSelect.selectedOptions[0];
      if (!option || !option.value) return;
      const spec = option.getAttribute('data-spec');
      const goalType = option.getAttribute('data-goal-type');
      const summary = option.getAttribute('data-summary') || '';

      if (spec) specSelect.value = spec;
      if (goalType) goalTypeSelect.value = goalType;
      if (!goalDesc.value.trim() || goalDesc.value.trim() === lastAutoSummary) {
        goalDesc.value = summary;
        lastAutoSummary = summary;
      }
    });
  }
})();
