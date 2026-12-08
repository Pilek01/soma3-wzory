(() => {
    const mobile = matchMedia('(max-width: 760px), (max-width: 960px) and (max-height: 520px) and (pointer: coarse)');
    let activeDetail;
    let trackedForm;
    let initialValues;

    function syncModalViewport() {
        const viewport = window.visualViewport;
        const style = document.documentElement.style;
        if (!mobile.matches || !viewport || !document.body.classList.contains('wzory-modal-open')) {
            style.removeProperty('--wzory-viewport-height');
            style.removeProperty('--wzory-viewport-top');
            return;
        }
        style.setProperty('--wzory-viewport-height', viewport.height + 'px');
        style.setProperty('--wzory-viewport-top', viewport.offsetTop + 'px');
    }

    function formValues(form) {
        return JSON.stringify(Array.from(form.elements)
            .filter(field => /^(INPUT|SELECT|TEXTAREA)$/.test(field.tagName) &&
                !['submit', 'button', 'reset', 'password'].includes(field.type))
            .map(field => [field.name || field.id, field.value, field.checked]));
    }

    function trackModal(root) {
        trackedForm = root.querySelector('#addPatternForm, #editPatternForm, #copyPatternForm, #addClientForm, form[onsubmit^="addComment"], form[onsubmit^="saveColorsAdmin"]');
        initialValues = trackedForm ? formValues(trackedForm) : null;
        if (window.WzoryMobileForms) window.WzoryMobileForms.enhance(root);
        requestAnimationFrame(syncModalViewport);
    }

    function canCloseModal() {
        if (!mobile.matches || !trackedForm || !trackedForm.isConnected ||
            !document.getElementById('modal').classList.contains('active')) return true;
        const submit = trackedForm.querySelector('button[type="submit"]');
        if (submit && submit.disabled) {
            alert('Trwa zapisywanie. Poczekaj na zakończenie.');
            return false;
        }
        return formValues(trackedForm) === initialValues ||
            confirm('Masz niezapisane zmiany. Czy chcesz je odrzucić?');
    }

    function modalClosed() {
        trackedForm = null;
        initialValues = null;
        document.body.classList.remove('wzory-modal-open');
        syncModalViewport();
    }

    function changePanel(state, panelName, focus = false) {
        const notes = panelName === 'notes';
        state.recipe.hidden = notes;
        state.notes.hidden = !notes;
        state.tabs.querySelectorAll('button').forEach(button => {
            const selected = button.dataset.panel === panelName;
            button.setAttribute('aria-selected', String(selected));
            button.tabIndex = selected ? 0 : -1;
            if (selected && focus) button.focus();
        });
    }

    function restoreDetail() {
        if (!activeDetail) return;
        const state = activeDetail;
        state.buttons.forEach(button => state.actions.append(button));
        state.actions.classList.remove('wzory-mobile-actions');
        state.actions.querySelectorAll('.wzory-mobile-only').forEach(node => node.remove());
        state.tabs.remove();
        [state.recipe, state.notes].forEach(panel => {
            panel.hidden = false;
            panel.removeAttribute('role');
            panel.removeAttribute('aria-labelledby');
        });
        activeDetail = null;
    }

    function enhanceDetail(root) {
        if (!mobile.matches) return;
        const detail = root.querySelector('.pattern-detail-pro');
        if (!detail || (activeDetail && activeDetail.detail === detail)) return;
        const actions = detail.querySelector('.pattern-action-bar');
        const recipe = detail.querySelector('.recipe-panel');
        const notes = detail.querySelector('.notes-panel');
        if (!actions || !recipe || !notes) return;

        const state = { detail, actions, recipe, notes, buttons: Array.from(actions.children) };
        const edit = state.buttons.find(button => button.getAttribute('onclick') === 'showEditPatternModal()');
        const addNote = notes.querySelector('button[onclick="showAddCommentModal()"]');
        actions.classList.add('wzory-mobile-actions');
        const more = document.createElement('details');
        more.className = 'wzory-mobile-more wzory-mobile-only';
        const summary = document.createElement('summary');
        summary.textContent = '⋯';
        summary.setAttribute('aria-label', 'Więcej działań');
        const menu = document.createElement('div');
        menu.className = 'wzory-mobile-menu';
        more.append(summary, menu);
        for (const button of state.buttons) {
            if (button === edit) continue;
            menu.append(button);
            button.addEventListener('click', () => more.removeAttribute('open'));
        }
        if (addNote) {
            const shortcut = document.createElement('button');
            shortcut.className = 'btn btn-secondary wzory-mobile-only';
            shortcut.type = 'button';
            shortcut.textContent = '+ Uwaga';
            shortcut.addEventListener('click', () => addNote.click());
            actions.append(shortcut);
        }
        actions.append(more);

        const tabs = document.createElement('div');
        tabs.className = 'wzory-mobile-tabs wzory-mobile-only';
        tabs.setAttribute('role', 'tablist');
        tabs.setAttribute('aria-label', 'Szczegóły wzoru');
        const count = notes.querySelector('.notes-count');
        for (const [name, label, panel] of [
            ['sections', 'Sekcje', recipe],
            ['notes', 'Uwagi' + (count ? ' (' + (count.textContent.match(/\d+/)?.[0] || '0') + ')' : ''), notes]
        ]) {
            const button = document.createElement('button');
            button.type = 'button';
            button.id = 'wzory-tab-' + name;
            button.dataset.panel = name;
            button.className = 'btn btn-secondary';
            button.setAttribute('role', 'tab');
            button.setAttribute('aria-controls', 'wzory-panel-' + name);
            button.textContent = label;
            panel.id = 'wzory-panel-' + name;
            panel.setAttribute('role', 'tabpanel');
            panel.setAttribute('aria-labelledby', button.id);
            button.addEventListener('click', () => changePanel(state, name));
            tabs.append(button);
        }
        tabs.addEventListener('keydown', event => {
            if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
            event.preventDefault();
            const current = tabs.querySelector('[aria-selected="true"]').dataset.panel;
            const next = event.key === 'Home' ? 'sections' : event.key === 'End' ? 'notes' :
                current === 'sections' ? 'notes' : 'sections';
            changePanel(state, next, true);
        });
        recipe.closest('.pattern-workspace').before(tabs);
        state.tabs = tabs;
        activeDetail = state;
        changePanel(state, 'sections');
    }

    const handleViewportChange = () => {
        if (mobile.matches) enhanceDetail(document.getElementById('content'));
        else restoreDetail();
        syncModalViewport();
    };
    if (mobile.addEventListener) mobile.addEventListener('change', handleViewportChange);
    else mobile.addListener(handleViewportChange);
    window.visualViewport?.addEventListener('resize', syncModalViewport);
    window.visualViewport?.addEventListener('scroll', syncModalViewport);

    document.addEventListener('click', event => {
        if (!activeDetail || event.target.closest('.wzory-mobile-more')) return;
        activeDetail.actions.querySelector('.wzory-mobile-more')?.removeAttribute('open');
    });
    document.addEventListener('keydown', event => {
        if (!mobile.matches || event.key !== 'Escape') return;
        const menu = document.querySelector('.wzory-mobile-more[open]');
        if (menu) {
            menu.removeAttribute('open');
            menu.querySelector('summary').focus();
            return;
        }
        if (document.getElementById('modal').classList.contains('active')) closeModal();
    });
    document.addEventListener('submit', event => {
        const form = event.target;
        if (!mobile.matches || !form.querySelector('.pattern-sections-table') || !window.WzoryMobileForms) return;
        for (let section = 1; section <= 10; section++) {
            const color = form.elements.namedItem('kolor_' + section);
            const anilox = form.elements.namedItem('anilox_' + section);
            const missingAnilox = color?.value.trim() && !anilox?.value.trim();
            const missingColor = form.id === 'addPatternForm' && anilox?.value.trim() && !color?.value.trim();
            if (missingAnilox || missingColor) {
                const field = missingAnilox ? anilox : color;
                WzoryMobileForms.revealField(field);
                field.focus();
                break;
            }
        }
    }, true);
    window.addEventListener('beforeunload', event => {
        if (mobile.matches && trackedForm && trackedForm.isConnected && formValues(trackedForm) !== initialValues) {
            event.preventDefault();
            event.returnValue = '';
        }
    });

    window.WzoryMobile = { enhanceDetail, trackModal, canCloseModal, modalClosed };
    window.somaBeforeAppReload = () => {
        if (!canCloseModal()) return false;
        modalClosed();
        return true;
    };
})();
