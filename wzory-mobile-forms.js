(function (window, document) {
    'use strict';

    const MOBILE_QUERY = '(max-width: 760px), (max-width: 960px) and (max-height: 520px) and (pointer: coarse)';
    const FORM_SELECTOR = 'form#addPatternForm, form#editPatternForm, form#copyPatternForm';
    const mediaQuery = typeof window.matchMedia === 'function'
        ? window.matchMedia(MOBILE_QUERY)
        : null;
    const formStates = new WeakMap();
    let activeRoot = null;

    function isMobile() {
        return Boolean(mediaQuery && mediaQuery.matches);
    }

    function getForms(root) {
        if (!root) return [];
        const forms = [];
        if (root.matches && root.matches(FORM_SELECTOR)) forms.push(root);
        if (root.querySelectorAll) forms.push(...root.querySelectorAll(FORM_SELECTOR));
        return forms;
    }

    function getSectionNumber(row, fallback) {
        const cell = row.querySelector('.section-number-cell');
        const match = cell && cell.textContent.match(/\d+/);
        return match ? Number(match[0]) : fallback;
    }

    function getInputs(row, sectionNumber) {
        return {
            color: row.querySelector(`[name="kolor_${sectionNumber}"]`),
            anilox: row.querySelector(`[name="anilox_${sectionNumber}"]`)
        };
    }

    function inputValue(input) {
        return input ? String(input.value || '').trim() : '';
    }

    function setSummary(rowState) {
        const values = getInputs(rowState.row, rowState.sectionNumber);
        const color = inputValue(values.color) || '—';
        const anilox = inputValue(values.anilox) || '—';

        rowState.colorValue.textContent = color;
        rowState.aniloxValue.textContent = anilox;
        rowState.button.setAttribute('aria-label', `Sekcja ${rowState.sectionNumber}. Kolor: ${color}. Anilox: ${anilox}.`);
    }

    function setExpanded(table, targetRow, expanded) {
        table.querySelectorAll('tbody tr.wzory-mobile-section-row').forEach(row => {
            const isExpanded = row === targetRow && expanded;
            row.classList.toggle('is-open', isExpanded);
            const button = row.querySelector('.wzory-mobile-section-toggle');
            if (button) button.setAttribute('aria-expanded', String(isExpanded));
        });
    }

    function makeToggle(row, sectionNumber, colorCell, aniloxCell, state) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'wzory-mobile-section-toggle';

        const title = document.createElement('span');
        title.className = 'wzory-mobile-section-title';
        title.textContent = `Sekcja ${sectionNumber}`;

        const summary = document.createElement('span');
        summary.className = 'wzory-mobile-section-summary';

        const colorSummary = document.createElement('span');
        colorSummary.className = 'wzory-mobile-section-summary-item';
        colorSummary.append(document.createTextNode('Kolor: '));
        const colorValue = document.createElement('span');
        colorValue.className = 'wzory-mobile-section-color-value';
        colorSummary.append(colorValue);

        const aniloxSummary = document.createElement('span');
        aniloxSummary.className = 'wzory-mobile-section-summary-item';
        aniloxSummary.append(document.createTextNode('Anilox: '));
        const aniloxValue = document.createElement('span');
        aniloxValue.className = 'wzory-mobile-section-anilox-value';
        aniloxSummary.append(aniloxValue);

        const caret = document.createElement('span');
        caret.className = 'wzory-mobile-section-caret';
        caret.setAttribute('aria-hidden', 'true');
        caret.textContent = '⌄';

        summary.append(colorSummary, aniloxSummary);
        button.append(title, summary, caret);

        if (!colorCell.id) {
            colorCell.id = `wzory-mobile-${state.form.id}-section-${sectionNumber}-color`;
            colorCell.dataset.wzoryMobileGeneratedId = 'true';
        }
        if (!aniloxCell.id) {
            aniloxCell.id = `wzory-mobile-${state.form.id}-section-${sectionNumber}-anilox`;
            aniloxCell.dataset.wzoryMobileGeneratedId = 'true';
        }
        button.setAttribute('aria-controls', `${colorCell.id} ${aniloxCell.id}`);

        const numberCell = row.querySelector('.section-number-cell');
        const originalNumberText = numberCell.textContent;
        numberCell.textContent = '';
        numberCell.append(button);
        row.classList.add('wzory-mobile-section-row');
        row.dataset.sectionNumber = String(sectionNumber);

        const rowState = {
            row,
            sectionNumber,
            numberCell,
            originalNumberText,
            button,
            colorValue,
            aniloxValue,
            colorCell,
            aniloxCell
        };
        setSummary(rowState);
        return rowState;
    }

    function installForm(form) {
        if (formStates.has(form)) return;
        const table = form.querySelector('.pattern-sections-table');
        const buttonGroup = form.querySelector('.button-group');
        if (!table || !buttonGroup) return;

        const state = {
            form,
            table,
            rowStates: [],
            addedFormClass: !form.classList.contains('wzory-mobile-form'),
            buttonGroup,
            addedActionsClass: !buttonGroup.classList.contains('wzory-mobile-actions')
        };

        if (state.addedFormClass) form.classList.add('wzory-mobile-form');
        if (state.addedActionsClass) buttonGroup.classList.add('wzory-mobile-actions');

        const rows = Array.from(table.querySelectorAll('tbody tr'));
        rows.forEach((row, index) => {
            const numberCell = row.querySelector('.section-number-cell');
            const colorCell = row.cells && row.cells[1];
            const aniloxCell = row.cells && row.cells[2];
            if (!numberCell || !colorCell || !aniloxCell) return;

            const sectionNumber = getSectionNumber(row, index + 1);
            state.rowStates.push(makeToggle(row, sectionNumber, colorCell, aniloxCell, state));
        });

        if (!state.rowStates.length) {
            if (state.addedFormClass) form.classList.remove('wzory-mobile-form');
            if (state.addedActionsClass) buttonGroup.classList.remove('wzory-mobile-actions');
            return;
        }

        const syncRow = row => {
            const rowState = state.rowStates.find(item => item.row === row);
            if (rowState) setSummary(rowState);
        };
        const onInput = event => syncRow(event.target.closest('tr.wzory-mobile-section-row'));
        const onChange = event => syncRow(event.target.closest('tr.wzory-mobile-section-row'));
        const onClick = event => {
            const toggle = event.target.closest && event.target.closest('.wzory-mobile-section-toggle');
            if (toggle) {
                const row = toggle.closest('tr.wzory-mobile-section-row');
                const expand = row && !row.classList.contains('is-open');
                if (row) {
                    const scroller = table.closest('.modal-content');
                    const beforeTop = toggle.getBoundingClientRect().top;
                    setExpanded(table, row, expand);
                    if (scroller) {
                        window.requestAnimationFrame(() => {
                            if (!toggle.isConnected) return;
                            const bounds = scroller.getBoundingClientRect();
                            const rect = toggle.getBoundingClientRect();
                            const visibleTop = Math.max(0, bounds.top) + 8;
                            const visibleBottom = Math.min(window.innerHeight, bounds.bottom) - rect.height - 8;
                            const targetTop = Math.max(visibleTop, Math.min(beforeTop, visibleBottom));
                            scroller.scrollTop += rect.top - targetTop;
                        });
                    }
                }
                return;
            }

            const row = event.target.closest && event.target.closest('tr.wzory-mobile-section-row');
            if (row) window.requestAnimationFrame(() => syncRow(row));
        };

        table.addEventListener('input', onInput);
        table.addEventListener('change', onChange);
        table.addEventListener('click', onClick);
        state.removeListeners = () => {
            table.removeEventListener('input', onInput);
            table.removeEventListener('change', onChange);
            table.removeEventListener('click', onClick);
        };

        const initialRow = state.rowStates.find(rowState => {
            const values = getInputs(rowState.row, rowState.sectionNumber);
            return inputValue(values.color) || inputValue(values.anilox);
        }) || state.rowStates[0];
        setExpanded(table, initialRow.row, true);
        formStates.set(form, state);
    }

    function restoreForm(form) {
        const state = formStates.get(form);
        if (!state) return;

        state.removeListeners();
        state.rowStates.forEach(rowState => {
            rowState.button.remove();
            rowState.numberCell.textContent = rowState.originalNumberText;
            rowState.row.classList.remove('wzory-mobile-section-row', 'is-open');
            rowState.row.removeAttribute('data-section-number');

            [rowState.colorCell, rowState.aniloxCell].forEach(cell => {
                if (cell.dataset.wzoryMobileGeneratedId === 'true') {
                    cell.removeAttribute('id');
                    delete cell.dataset.wzoryMobileGeneratedId;
                }
            });
        });

        if (state.addedFormClass) form.classList.remove('wzory-mobile-form');
        if (state.addedActionsClass) state.buttonGroup.classList.remove('wzory-mobile-actions');
        formStates.delete(form);
    }

    function applyToRoot(root) {
        const forms = getForms(root);
        forms.forEach(form => {
            if (isMobile()) installForm(form);
            else restoreForm(form);
        });
    }

    function enhance(root) {
        activeRoot = root || document.getElementById('modalContent');
        applyToRoot(activeRoot);
    }

    function revealField(input) {
        if (!input || typeof input.focus !== 'function') return;

        const form = input.closest && input.closest(FORM_SELECTOR);
        if (isMobile() && form) installForm(form);

        const row = input.closest && input.closest('tr.wzory-mobile-section-row');
        if (row) {
            const table = row.closest('.pattern-sections-table');
            if (table) setExpanded(table, row, true);
            window.requestAnimationFrame(() => {
                row.scrollIntoView({ block: 'center', behavior: 'smooth' });
                try {
                    input.focus({ preventScroll: true });
                } catch (_error) {
                    input.focus();
                }
            });
            return;
        }

        input.focus();
    }

    if (mediaQuery) {
        const onMediaChange = () => {
            if (activeRoot) applyToRoot(activeRoot);
        };
        if (typeof mediaQuery.addEventListener === 'function') {
            mediaQuery.addEventListener('change', onMediaChange);
        } else if (typeof mediaQuery.addListener === 'function') {
            mediaQuery.addListener(onMediaChange);
        }
    }

    window.WzoryMobileForms = {
        enhance,
        revealField,
        matchesMobile: isMobile
    };
})(window, document);
