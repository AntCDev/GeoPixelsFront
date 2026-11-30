/* ============================================================
   Mobile bottom controls
   Load after your main script (or anywhere; it waits for DOM).
   ============================================================ */
(function () {
    const MQ_DESKTOP = window.matchMedia('(min-width: 768px)');
    const STORE_KEY = 'mobileColorsCollapsed';
    const $ = (id) => document.getElementById(id);

    // ---------- collapsed state (persisted, default collapsed) ----------
    function readCollapsed() {
        try {
            const v = localStorage.getItem(STORE_KEY);
            return v === null ? true : v === '1';
        } catch { return true; }
    }
    function writeCollapsed(v) {
        try { localStorage.setItem(STORE_KEY, v ? '1' : '0'); } catch { /* ignore */ }
    }
    let collapsed = readCollapsed();

    function applyCollapsed() {
        const drawer = $('mobileColorsDrawer');
        const btn = $('mobileColorsToggle');
        if (!drawer || !btn) return;
        drawer.classList.toggle('hidden', collapsed);
        btn.setAttribute('aria-expanded', String(!collapsed));
        btn.title = collapsed ? 'Show colors' : 'Hide colors';
        const chev = btn.querySelector('[data-chevron]');
        if (chev) chev.style.transform = collapsed ? '' : 'rotate(180deg)';
    }

    window.toggleMobileColors = function (force) {
        collapsed = typeof force === 'boolean' ? force : !collapsed;
        writeCollapsed(collapsed);
        applyCollapsed();
    };

    // ---------- move the single color grid between panels ----------
    function placeColorGrid() {
        const grid = document.querySelector('.control-container-colors');
        if (!grid) return;
        const target = MQ_DESKTOP.matches ? $('bottomPanel') : $('mobileColorsDrawer');
        if (target && grid.parentElement !== target) target.appendChild(grid);
    }

    // ---------- mirror desktop elements into the mobile panel ----------
    function mirror(src, fn, attrs) {
        if (!src) return;
        const run = () => fn(src);
        run();
        new MutationObserver(run).observe(src, {
            childList: true, characterData: true, subtree: true,
            attributes: !!attrs, attributeFilter: attrs || undefined,
        });
    }

    function setupMirrors() {
        // Energy "60/60 24s"
        const energyDst = $('currentEnergyDisplayMobile');
        mirror($('currentEnergyDisplay'), (src) => {
            if (energyDst) energyDst.textContent = src.textContent.trim();
        });

        // Selected color swatch (from #hexDisplay)
        const swatch = $('mobileColorSwatch');
        mirror($('hexDisplay'), (src) => {
            if (!swatch) return;
            let hex = src.textContent.trim();
            if (/^#?[0-9a-f]{6}([0-9a-f]{2})?$/i.test(hex)) {
                if (hex[0] !== '#') hex = '#' + hex;
                swatch.style.background = hex;
            } else {
                swatch.style.background = '';
            }
        });

        // Commit button title (e.g. "Log in with Google to paint")
        const mBtn = $('commitBtnMobile');
        mirror($('commitBtn'), (src) => {
            if (mBtn && src.title !== mBtn.title) mBtn.title = src.title;
        }, ['title']);
    }

    // ---------- init ----------
    function init() {
        placeColorGrid();
        applyCollapsed();
        setupMirrors();
        MQ_DESKTOP.addEventListener('change', placeColorGrid);
        if (typeof window.refresh === 'function') window.refresh();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
