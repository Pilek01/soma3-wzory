(() => {
    'use strict';

    const STORAGE_PREFIX = 'wzory.scan.draft.v1:';
    const owns = (object, key) => Object.prototype.hasOwnProperty.call(object, key);

    function storageKey(owner) {
        if (owner === null || owner === undefined || String(owner).trim() === '') return null;
        return STORAGE_PREFIX + encodeURIComponent(String(owner));
    }

    function load(owner) {
        const key = storageKey(owner);
        if (!key) return null;
        try {
            const value = JSON.parse(window.localStorage.getItem(key));
            return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
        } catch (_) {
            return null;
        }
    }

    function save(owner, data) {
        const key = storageKey(owner);
        if (!key || !data || typeof data !== 'object' || Array.isArray(data)) return false;
        try {
            window.localStorage.setItem(key, JSON.stringify(data));
            return true;
        } catch (_) {
            return false;
        }
    }

    function clear(owner) {
        const key = storageKey(owner);
        if (!key) return false;
        try {
            window.localStorage.removeItem(key);
            return true;
        } catch (_) {
            return false;
        }
    }

    function field(form, names) {
        for (const name of names) {
            const control = form.elements?.namedItem?.(name) || form.elements?.[name];
            if (control && 'value' in control) return control;
        }
        return null;
    }

    function sectionInputs(form, index) {
        const number = index + 1;
        return {
            color: field(form, [`kolor_${number}`, `color_${number}`])
                || form.querySelector(`[name="kolor_${number}"], [name="color_${number}"]`),
            anilox: field(form, [`anilox_${number}`, `wałek_${number}`, `roller_${number}`])
                || form.querySelector(`[name="anilox_${number}"], [name="wałek_${number}"], [name="roller_${number}"]`)
        };
    }

    function stringValue(value) {
        return value === null || value === undefined ? '' : String(value);
    }

    function getNumberAndNameFields(form) {
        let number = field(form, ['numer', 'number']);
        let name = field(form, ['nazwa', 'name']);
        if (!number || !name) {
            const metaInputs = [...form.querySelectorAll('.pattern-meta-grid input, .pattern-form-panel input[readonly]')];
            number ||= metaInputs[0] || null;
            name ||= metaInputs[1] || null;
        }
        return { number, name };
    }

    function sectionsFrom(source) {
        if (!source) return null;
        if (Array.isArray(source)) {
            const sections = Array(10).fill(null);
            let found = false;
            source.forEach((value, index) => {
                const normalized = normalizeSection(value);
                if (!normalized) return;
                const sectionNumber = normalized.number || index + 1;
                if (sectionNumber < 1 || sectionNumber > 10) return;
                sections[sectionNumber - 1] = normalized;
                found = true;
            });
            return found ? sections : null;
        }
        if (typeof source !== 'object') return null;

        if (Array.isArray(source.sections)) return sectionsFrom(source.sections);

        const sections = Array(10).fill(null);
        let found = false;
        for (const [key, value] of Object.entries(source)) {
            const normalized = normalizeSection(value);
            if (!normalized) continue;
            const sectionNumber = normalized.number || Number(key);
            if (!Number.isInteger(sectionNumber) || sectionNumber < 1 || sectionNumber > 10) continue;
            sections[sectionNumber - 1] = normalized;
            found = true;
        }
        return found ? sections : null;
    }

    function normalizeSection(value) {
        if (Array.isArray(value)) {
            return { color: stringValue(value[0]), anilox: stringValue(value[1]), number: 0 };
        }
        if (typeof value === 'string' || typeof value === 'number') {
            return { color: stringValue(value), anilox: '', number: 0 };
        }
        if (!value || typeof value !== 'object') return null;

        const colorKeys = ['color', 'kolor', 'ink', 'farba'];
        const aniloxKeys = ['anilox', 'wałek', 'walek', 'roller'];
        const numberKeys = ['section', 'sectionNumber', 'nr_sekcji', 'number'];
        const colorKey = colorKeys.find(key => owns(value, key));
        const aniloxKey = aniloxKeys.find(key => owns(value, key));
        const numberKey = numberKeys.find(key => owns(value, key));
        if (!colorKey && !aniloxKey) return null;
        return {
            color: colorKey ? stringValue(value[colorKey]) : '',
            anilox: aniloxKey ? stringValue(value[aniloxKey]) : '',
            number: numberKey ? Number(value[numberKey]) : 0
        };
    }

    function restore(form, data) {
        const draft = data.formDraft && typeof data.formDraft === 'object' ? data.formDraft : null;
        const values = data.values && typeof data.values === 'object' ? data.values : null;
        const { number, name } = getNumberAndNameFields(form);

        if (draft && owns(draft, 'number') && number) number.value = stringValue(draft.number);
        else if (number && !number.value) number.value = stringValue(values?.number ?? data.number);
        if (draft && owns(draft, 'name') && name) name.value = stringValue(draft.name);
        else if (name && !name.value) name.value = stringValue(values?.name ?? data.name);

        const notes = field(form, ['uwagi_tresc', 'notes', 'note']);
        if (draft && owns(draft, 'notes') && notes) notes.value = stringValue(draft.notes);
        else if (notes && !notes.value) {
            if (values && owns(values, 'notes')) notes.value = stringValue(values.notes);
            else if (owns(data, 'notes')) notes.value = stringValue(data.notes);
            else if (owns(data, 'note')) notes.value = stringValue(data.note);
        }

        const source = draft && owns(draft, 'sections')
            ? draft.sections
            : data.sections ?? values?.sections ?? data.form?.sections;
        const sections = sectionsFrom(source);
        if (sections) {
            sections.forEach((section, index) => {
                if (!section) return;
                const inputs = sectionInputs(form, index);
                if (inputs.color) {
                    inputs.color.value = section.color;
                    inputs.color.dispatchEvent(new Event('input', { bubbles: true }));
                }
                if (inputs.anilox) {
                    inputs.anilox.value = section.anilox;
                    inputs.anilox.dispatchEvent(new Event('input', { bubbles: true }));
                }
            });
        }

        for (let index = 1; index <= 10; index++) updatePresetActive(form, index);
    }

    function updatePresetActive(form, sectionNumber) {
        const inputs = sectionInputs(form, sectionNumber - 1);
        const normalize = value => stringValue(value).trim().toLocaleLowerCase();
        const color = normalize(inputs.color?.value);
        const anilox = normalize(inputs.anilox?.value);
        form.querySelectorAll(`.mini-preset-btn[data-section="${sectionNumber}"]`).forEach(button => {
            const value = normalize(button.dataset.value);
            const kind = button.dataset.kind;
            if (kind === 'color') button.classList.toggle('active', !!color && value === color);
            else if (kind === 'anilox' || !kind) button.classList.toggle('active', !!anilox && value === anilox);
        });
    }

    function capture(form) {
        const { number, name } = getNumberAndNameFields(form);
        const notes = field(form, ['uwagi_tresc', 'notes', 'note']);
        return {
            number: stringValue(number?.value),
            name: stringValue(name?.value),
            notes: stringValue(notes?.value),
            sections: Array.from({ length: 10 }, (_, index) => {
                const inputs = sectionInputs(form, index);
                return {
                    color: stringValue(inputs.color?.value),
                    anilox: stringValue(inputs.anilox?.value)
                };
            })
        };
    }

    function track(form, owner, data = {}) {
        if (!form || typeof form.addEventListener !== 'function') return () => {};
        const baseData = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
        let stopped = false;
        let restoring = true;
        let classObserver = null;
        let detachObserver = null;

        const persist = () => {
            if (stopped || restoring) return;
            save(owner, { ...baseData, formDraft: capture(form) });
        };
        const stop = () => {
            if (stopped) return;
            stopped = true;
            form.removeEventListener('input', persist);
            form.removeEventListener('change', persist);
            form.removeEventListener('click', persist);
            form.removeEventListener('pattern-saved', onPatternSaved);
            document.removeEventListener('pattern-saved', onPatternSaved);
            classObserver?.disconnect();
            detachObserver?.disconnect();
        };
        const onPatternSaved = () => stop();
        const onClick = () => persist();

        restore(form, baseData);
        restoring = false;
        form.addEventListener('input', persist);
        form.addEventListener('change', persist);
        form.addEventListener('click', onClick);
        form.addEventListener('pattern-saved', onPatternSaved);
        document.addEventListener('pattern-saved', onPatternSaved);
        persist();

        const modal = form.closest?.('.modal');
        if (typeof MutationObserver !== 'undefined') {
            if (modal) {
                classObserver = new MutationObserver(() => {
                    if (!modal.classList.contains('active')) stop();
                });
                classObserver.observe(modal, { attributes: true, attributeFilter: ['class'] });
                detachObserver = new MutationObserver(() => {
                    if (!form.isConnected) stop();
                });
                detachObserver.observe(modal, { childList: true, subtree: true });
            } else if (document.body) {
                detachObserver = new MutationObserver(() => {
                    if (!form.isConnected) stop();
                });
                detachObserver.observe(document.body, { childList: true, subtree: true });
            }
        }

        return stop;
    }

    window.ScanDraft = { load, save, clear, track };
})();
