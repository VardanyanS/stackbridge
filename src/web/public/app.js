(function () {
  function filterSelectOptions(select, query) {
    if (!(select instanceof HTMLSelectElement)) return 0;
    const normalized = query.trim().toLowerCase();
    let visibleCount = 0;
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
      if (!option.hidden) {
        visibleCount += 1;
      }
    }
    return visibleCount;
  }

  function updateFilterStatus(input, count) {
    const statusSelector = input.getAttribute('data-filter-status');
    if (!statusSelector) return;
    const statusEl = document.querySelector(statusSelector);
    if (!statusEl) return;
    const query = input.value.trim();
    statusEl.textContent = query
      ? `${count} matching skill option(s) shown`
      : '';
  }

  function applyAllSkillFilters() {
    document.querySelectorAll('[data-skill-filter]').forEach((input) => {
      if (!(input instanceof HTMLInputElement)) return;
      const targetSelector = input.getAttribute('data-skill-filter');
      if (!targetSelector) return;
      let lastCount = 0;
      document.querySelectorAll(targetSelector).forEach((select) => {
        lastCount = filterSelectOptions(select, input.value);
      });
      updateFilterStatus(input, lastCount);
    });
  }

  // Progressive skill filter for select elements
  document.querySelectorAll('[data-skill-filter]').forEach((input) => {
    const targetSelector = input.getAttribute('data-skill-filter');
    if (!targetSelector) return;

    input.addEventListener('input', () => {
      const query = input instanceof HTMLInputElement ? input.value : '';
      let lastCount = 0;
      document.querySelectorAll(targetSelector).forEach((select) => {
        lastCount = filterSelectOptions(select, query);
      });
      if (input instanceof HTMLInputElement) {
        updateFilterStatus(input, lastCount);
      }
    });
  });

  applyAllSkillFilters();

  // Recovery code reveal / copy controls on /profile
  const recoveryDisplay = document.getElementById('recovery-code-display');
  const toggleRecoveryBtn = document.getElementById('toggle-recovery-btn');
  const copyRecoveryBtn = document.getElementById('copy-recovery-btn');
  const recoveryStatus = document.getElementById('recovery-copy-status');

  if (recoveryDisplay && toggleRecoveryBtn) {
    toggleRecoveryBtn.addEventListener('click', () => {
      const isVisible = recoveryDisplay.getAttribute('data-visible') === 'true';
      const nextVisible = !isVisible;
      const nextText = nextVisible
        ? recoveryDisplay.getAttribute('data-revealed') || ''
        : recoveryDisplay.getAttribute('data-masked') || '';
      recoveryDisplay.textContent = nextText;
      recoveryDisplay.setAttribute('data-visible', String(nextVisible));
      toggleRecoveryBtn.setAttribute('aria-expanded', String(nextVisible));
      toggleRecoveryBtn.textContent = nextVisible ? 'Hide' : 'Reveal';
    });
  }

  if (recoveryDisplay && copyRecoveryBtn) {
    copyRecoveryBtn.addEventListener('click', async () => {
      const fullCode = recoveryDisplay.getAttribute('data-revealed') || '';
      if (!fullCode) return;
      try {
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          await navigator.clipboard.writeText(fullCode);
          if (recoveryStatus) {
            recoveryStatus.textContent = 'Full recovery code copied to clipboard.';
          }
          return;
        }
      } catch {
        // Fallback notice below
      }
      if (recoveryStatus) {
        recoveryStatus.textContent = 'Clipboard unavailable here; click Reveal to view and copy manually.';
      }
    });
  }

  // Dynamic existing-skill row management on /profile
  const list = document.getElementById('existing-skills-list');
  const addBtn = document.getElementById('add-skill-row-btn');
  const template = document.getElementById('skill-row-template');

  function appendSkillRow(skillId, level, yearsExperience) {
    if (!list || !(template instanceof HTMLTemplateElement)) return;
    const fragment = template.content.cloneNode(true);
    list.appendChild(fragment);
    const addedRow = list.lastElementChild;
    if (addedRow) {
      const skillSelect = addedRow.querySelector('select[name="existingSkillId"]');
      const levelSelect = addedRow.querySelector('select[name="existingSkillLevel"]');
      const yearsInput = addedRow.querySelector('input[name="existingSkillYears"]');
      if (skillSelect instanceof HTMLSelectElement && skillId !== undefined) {
        skillSelect.value = skillId;
      }
      if (levelSelect instanceof HTMLSelectElement && level !== undefined) {
        levelSelect.value = String(level);
      }
      if (yearsInput instanceof HTMLInputElement && yearsExperience !== undefined) {
        yearsInput.value = String(yearsExperience);
      }
    }
    applyAllSkillFilters();
  }

  if (list && addBtn && template instanceof HTMLTemplateElement) {
    addBtn.addEventListener('click', () => {
      appendSkillRow();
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

  // Preset convenience autofill & preview note on /profile
  const presetSelect = document.querySelector('[data-preset-select]');
  const presetPreviewNote = document.getElementById('preset-preview-note');
  const specSelect = document.getElementById('specialization');
  const goalTypeSelect = document.getElementById('goalType');
  const goalDesc = document.getElementById('goalDescription');

  function renderPresetNote() {
    if (!presetPreviewNote || !(presetSelect instanceof HTMLSelectElement)) return;
    const option = presetSelect.selectedOptions[0];
    if (!option || !option.value) {
      presetPreviewNote.textContent =
        'Custom goal mode: configure target skills manually on the Gap Analysis page.';
      return;
    }
    const compCount = option.getAttribute('data-comp-count') || '0';
    const summary = option.getAttribute('data-summary') || '';
    presetPreviewNote.textContent = `Includes ${compCount} curated target competencies: ${summary}`;
  }

  if (
    presetSelect instanceof HTMLSelectElement &&
    specSelect instanceof HTMLSelectElement &&
    goalTypeSelect instanceof HTMLSelectElement &&
    goalDesc instanceof HTMLTextAreaElement
  ) {
    let lastAutoSummary = '';
    presetSelect.addEventListener('change', () => {
      const option = presetSelect.selectedOptions[0];
      renderPresetNote();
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
    renderPresetNote();
  }

  // Synthetic demo quick-fill buttons on /profile
  const SYNTHETIC_DEMOS = {
    'backend-to-ai': {
      displayLabel: 'Backend Builder',
      specialization: 'ai_engineering',
      experienceYears: '4',
      experienceSummary: 'Built REST APIs and SQL services in Python and Docker.',
      goalType: 'role',
      goalPresetId: 'ai-engineer-role',
      skills: [
        { skillId: '75', level: '3', years: '4' },
        { skillId: '377', level: '3', years: '3' },
        { skillId: '92', level: '3', years: '3' },
      ],
    },
    'frontend-to-fullstack': {
      displayLabel: 'Frontend Builder',
      specialization: 'fullstack',
      experienceYears: '3',
      experienceSummary: 'Built React and TypeScript interfaces.',
      goalType: 'role',
      goalPresetId: 'fullstack-engineer-role',
      skills: [
        { skillId: '21', level: '3', years: '3' },
        { skillId: '22', level: '3', years: '3' },
        { skillId: '7', level: '3', years: '3' },
        { skillId: '26', level: '3', years: '2' },
        { skillId: '9', level: '3', years: '2' },
      ],
    },
    'scripting-to-devops': {
      displayLabel: 'Ops Automator',
      specialization: 'devops',
      experienceYears: '2',
      experienceSummary: 'Automated local tasks with Python and Git.',
      goalType: 'role',
      goalPresetId: 'devops-engineer-role',
      skills: [
        { skillId: '75', level: '2', years: '2' },
        { skillId: '233', level: '2', years: '2' },
      ],
    },
  };

  document.querySelectorAll('[data-quick-fill]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.getAttribute('data-quick-fill');
      if (!key || !(key in SYNTHETIC_DEMOS)) return;
      const demo = SYNTHETIC_DEMOS[key];
      const aliasInput = document.getElementById('displayLabel');
      const yearsInput = document.getElementById('experienceYears');
      const summaryInput = document.getElementById('experienceSummary');
      const applyCheckbox = document.querySelector('input[type="checkbox"][name="applyPreset"]');
      const existingFilter = document.getElementById('existingSkillFilter');

      if (aliasInput instanceof HTMLInputElement) aliasInput.value = demo.displayLabel;
      if (specSelect instanceof HTMLSelectElement) specSelect.value = demo.specialization;
      if (yearsInput instanceof HTMLInputElement) yearsInput.value = demo.experienceYears;
      if (summaryInput instanceof HTMLTextAreaElement) summaryInput.value = demo.experienceSummary;
      if (goalTypeSelect instanceof HTMLSelectElement) goalTypeSelect.value = demo.goalType;
      if (applyCheckbox instanceof HTMLInputElement) applyCheckbox.checked = true;
      if (existingFilter instanceof HTMLInputElement) existingFilter.value = '';

      if (presetSelect instanceof HTMLSelectElement) {
        presetSelect.value = demo.goalPresetId;
        const selectedOpt = presetSelect.selectedOptions[0];
        if (goalDesc instanceof HTMLTextAreaElement && selectedOpt) {
          goalDesc.value = selectedOpt.getAttribute('data-summary') || demo.experienceSummary;
        }
        renderPresetNote();
      }

      if (list && template instanceof HTMLTemplateElement) {
        list.innerHTML = '';
        for (const row of demo.skills) {
          appendSkillRow(row.skillId, row.level, row.years);
        }
      }
    });
  });

  // Loading feedback for AI Advisor form submission
  document.querySelectorAll('form[data-loading-form]').forEach((form) => {
    form.addEventListener('submit', () => {
      const submitBtn = form.querySelector('button[type="submit"]');
      const statusEl = form.querySelector('.advisor-loading-status');
      if (submitBtn instanceof HTMLButtonElement) {
        const loadingLabel = submitBtn.getAttribute('data-loading-label') || 'Working...';
        submitBtn.disabled = true;
        submitBtn.setAttribute('aria-busy', 'true');
        submitBtn.textContent = loadingLabel;
        if (statusEl) {
          statusEl.textContent = 'Analyzing active steps via openrouter/free...';
        }
      }
    });
  });
})();
