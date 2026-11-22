// styles.js
// Map style list, loading, and the primary/secondary quick switch.
//
// Expects these globals from your other files:
//   url, map, userConfig, drawCachedTilesOnMap(), pixelTileLayer
// Provides these globals:
//   availableStyles, defaultStyleIds, styleCustom, activeStyleSlot + the functions below.
//
// Delete the old `styleBright`, `styleDark` and `styleCustom` declarations elsewhere,
// along with applyTheme() and the dark-mode timer block.
// Load this file BEFORE the scripts that call these functions.

const CUSTOM_STYLE_ID = 'custom';
const STYLE_SLOT_STORAGE_KEY = 'activeStyleSlot';
const CUSTOM_STYLE_STORAGE_KEY = 'customTheme'; // old key, so existing uploads carry over
const STYLE_PLACEHOLDER_ORIGIN = 'http://localhost:5039';

// Set this to "https://geopixels.net" when developing locally against production tiles.
// When it's null, the style's asset URLs point at `url`.
const STYLE_ASSET_ORIGIN_OVERRIDE = null;

let availableStyles = [];                                 // [{ id, name }] from /Init
let defaultStyleIds = { primary: null, secondary: null }; // from /Init
let styleCustom = null;                                   // the user's uploaded style, kept on this device only
let activeStyleSlot = 'primary';                          // 'primary' | 'secondary'

let _currentStyleKey;           // style now on the map ('' = server default; undefined = none yet)
let _styleApplySeq = 0;         // so the newest switch wins if clicks overlap
const _styleCache = new Map();  // key -> Promise<style object>


// ---------------------------------------------------------------------------
// List from /Init
// ---------------------------------------------------------------------------

// Called from syncServerState() with data.styles ([[Name, Id], ...]) and data.defaultStyles ([primaryId, secondaryId]).
function setAvailableStyles(list, defaults) {
    availableStyles = (Array.isArray(list) ? list : []).map(([name, id]) => ({ id, name }));
    if (Array.isArray(defaults)) {
        defaultStyleIds = { primary: defaults[0] ?? null, secondary: defaults[1] ?? null };
    }
    updateStyleToggleButton();
}

function getStyleLabel(id) {
    if (id === CUSTOM_STYLE_ID) return 'Custom';
    if (!id) return 'Default';
    return availableStyles.find(s => s.id === id)?.name ?? id;
}

// Turn a slot into a style id.
// In userConfig, a null slot means "follow the server default", so changing the default
// on the server (for example, for an event) reaches every user who never picked a style.
function resolveStyleId(slot) {
    const isSecondary = slot === 'secondary';
    const chosen = isSecondary ? userConfig?.secondaryStyle : userConfig?.primaryStyle;

    if (chosen === CUSTOM_STYLE_ID) {
        if (styleCustom) return CUSTOM_STYLE_ID;
    } else if (chosen && (availableStyles.length === 0 || availableStyles.some(s => s.id === chosen))) {
        // If /Init failed, the list is empty, so trust the saved id; a 404 falls back to the default.
        return chosen;
    }

    let id = defaultStyleIds[slot] || null;

    // If the secondary is on default and that default is the same as the primary
    // (for example, someone who set Dark as primary), use a different style so the button still does something.
    if (isSecondary && id && id === resolveStyleId('primary')) {
        id = (defaultStyleIds.primary && defaultStyleIds.primary !== id)
            ? defaultStyleIds.primary
            : (availableStyles.find(s => s.id !== id)?.id ?? id);
    }
    return id;
}


// ---------------------------------------------------------------------------
// Fetching
// ---------------------------------------------------------------------------

// Returns a Promise of the parsed style. id === null fetches /style without an id, which gives the server default.
function fetchStyle(id) {
    if (id === CUSTOM_STYLE_ID) {
        return styleCustom ? Promise.resolve(styleCustom) : Promise.reject(new Error('No custom style loaded'));
    }

    const key = id || '';
    let p = _styleCache.get(key);
    if (!p) {
        const origin = STYLE_ASSET_ORIGIN_OVERRIDE || url;
        p = fetch(url + '/style' + (id ? '?id=' + encodeURIComponent(id) : ''))
            .then(r => {
                if (!r.ok) throw new Error(`HTTP ${r.status}`);
                return r.text();
            })
            .then(text => JSON.parse(text.replaceAll(STYLE_PLACEHOLDER_ORIGIN, origin)));
        p.catch(() => _styleCache.delete(key)); // don't cache failures
        _styleCache.set(key, p);
    }
    return p;
}

// Try the requested style, then fall back to the server default.
async function loadStyleWithFallback(id) {
    try {
        return { key: id || '', style: await fetchStyle(id) };
    } catch (err) {
        console.error(`Failed to load style "${id ?? 'default'}":`, err);
        if (!id) throw err;
        return { key: '', style: await fetchStyle(null) };
    }
}

function readSavedStyleSlot() {
    try {
        return localStorage.getItem(STYLE_SLOT_STORAGE_KEY) === 'secondary' ? 'secondary' : 'primary';
    } catch {
        return 'primary';
    }
}


// ---------------------------------------------------------------------------
// Applying to the map
// ---------------------------------------------------------------------------

// Used by initMap(): returns the style object to pass to `new maplibregl.Map`.
async function getInitialStyle() {
    activeStyleSlot = readSavedStyleSlot();
    const { key, style } = await loadStyleWithFallback(resolveStyleId(activeStyleSlot));
    _currentStyleKey = key;
    updateStyleToggleButton();
    return style;
}

// Show the style for a slot. Does nothing if that style is already on the map, unless force is set.
async function applyStyleSlot(slot = activeStyleSlot, { force = false } = {}) {
    activeStyleSlot = slot === 'secondary' ? 'secondary' : 'primary';
    try { localStorage.setItem(STYLE_SLOT_STORAGE_KEY, activeStyleSlot); } catch { /* storage full or blocked */ }
    updateStyleToggleButton();

    if (!map) return;

    const seq = ++_styleApplySeq; // bump first, so an older load still in flight can't overwrite this one
    const id = resolveStyleId(activeStyleSlot);
    if (!force && (id || '') === _currentStyleKey) return;

    let loaded;
    try {
        loaded = await loadStyleWithFallback(id);
    } catch {
        return; // nothing usable, so keep the current map
    }
    if (seq !== _styleApplySeq) return; // the user switched again while this was loading

    _currentStyleKey = loaded.key;
    map.off('style.load', onMapStyleReplaced);
    map.once('style.load', onMapStyleReplaced);
    // diff:false forces a full reload, so 'style.load' always fires. ('load' fires only once per map.)
    map.setStyle(loaded.style, { diff: false });
}

function onMapStyleReplaced() {
    // setStyle drops every layer that isn't in the new style JSON, so add ours back.
    if (typeof drawCachedTilesOnMap === 'function') drawCachedTilesOnMap();
    if (typeof pixelTileLayer !== 'undefined' && pixelTileLayer && map.getLayer(pixelTileLayer.id)) {
        map.moveLayer(pixelTileLayer.id);
    }
    // Add any other layers you create at runtime back here (event decorations, grid, ...).
}

function toggleStyleSlot() {
    applyStyleSlot(activeStyleSlot === 'primary' ? 'secondary' : 'primary');
}

function updateStyleToggleButton() {
    const btn = document.getElementById('styleToggle');
    if (!btn) return;
    const onSecondary = activeStyleSlot === 'secondary';
    const otherName = getStyleLabel(resolveStyleId(onSecondary ? 'primary' : 'secondary'));
    btn.title = `Switch to ${otherName} style`;
    btn.setAttribute('aria-pressed', String(onSecondary));
    btn.classList.toggle('ring-2', onSecondary);
    btn.classList.toggle('ring-blue-500', onSecondary);
}


// ---------------------------------------------------------------------------
// Settings: migration, custom style, pickers
// ---------------------------------------------------------------------------

// Converts the old `theme` key. Run it on the RAW saved config, before merging with defaultConfig.
function migrateStyleConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return cfg;
    if ('theme' in cfg) {
        if (cfg.primaryStyle === undefined) {
            cfg.primaryStyle = { dark: 'dark_matter', custom: CUSTOM_STYLE_ID }[cfg.theme] ?? null;
        }
        delete cfg.theme;
    }
    return cfg;
}

function configUsesCustomStyle() {
    return userConfig?.primaryStyle === CUSTOM_STYLE_ID || userConfig?.secondaryStyle === CUSTOM_STYLE_ID;
}

// The custom style stays on the device that uploaded it. On other devices, that slot falls back to the default.
function loadCustomStyleFromStorage() {
    styleCustom = null;
    if (!configUsesCustomStyle()) return;
    const raw = localStorage.getItem(CUSTOM_STYLE_STORAGE_KEY);
    if (!raw) return;
    try {
        styleCustom = JSON.parse(raw);
    } catch (e) {
        console.error('Could not parse custom style from localStorage:', e);
    }
}

const _STYLE_PICKERS = [
    { selectId: 'primaryStylePicker', slot: 'primary', key: 'primaryStyle' },
    { selectId: 'secondaryStylePicker', slot: 'secondary', key: 'secondaryStyle' },
];

// Call this when the settings panel opens (where you used to set themePicker.value).
function populateStylePickers() {
    for (const { selectId, slot, key } of _STYLE_PICKERS) {
        const sel = document.getElementById(selectId);
        if (!sel) continue;

        sel.replaceChildren();
        const defId = defaultStyleIds[slot];
        sel.add(new Option(defId ? `Default (${getStyleLabel(defId)})` : 'Default', ''));
        for (const s of availableStyles) sel.add(new Option(s.name, s.id));
        sel.add(new Option('Custom (upload JSON)', CUSTOM_STYLE_ID));

        const val = userConfig?.[key] ?? '';
        sel.value = [...sel.options].some(o => o.value === val) ? val : '';
    }
    updateCustomStyleInputVisibility();
}

function resetStylePickers() {
    for (const { selectId } of _STYLE_PICKERS) {
        const sel = document.getElementById(selectId);
        if (sel) sel.value = '';
    }
    updateCustomStyleInputVisibility();
}

function updateCustomStyleInputVisibility() {
    const wantsCustom = _STYLE_PICKERS.some(({ selectId }) => document.getElementById(selectId)?.value === CUSTOM_STYLE_ID);
    document.getElementById('customThemeInput')?.classList.toggle('hidden', !wantsCustom);

    const status = document.getElementById('customStyleStatus');
    if (status) {
        status.classList.toggle('hidden', !wantsCustom);
        status.textContent = styleCustom
            ? 'Using your uploaded style. Choose a file to replace it.'
            : 'No custom style on this device yet. Choose a .json file.';
    }
}

// Call this from saveUserConfig() in place of the old theme block and applyTheme().
async function commitStyleConfig() {
    let primary = document.getElementById('primaryStylePicker')?.value || null;
    let secondary = document.getElementById('secondaryStylePicker')?.value || null;
    const input = document.getElementById('customThemeInput');
    const wantsCustom = primary === CUSTOM_STYLE_ID || secondary === CUSTOM_STYLE_ID;
    let customChanged = false;

    if (wantsCustom && input?.files.length > 0) {
        try {
            const json = JSON.parse(await input.files[0].text());
            if (!json || json.version !== 8 || typeof json.sources !== 'object' || !Array.isArray(json.layers)) {
                throw new Error('it is not a MapLibre style (needs "version": 8, "sources" and "layers").');
            }
            localStorage.setItem(CUSTOM_STYLE_STORAGE_KEY, JSON.stringify(json)); // can throw if the file is too big
            styleCustom = json;
            customChanged = true;
        } catch (e) {
            alert("Couldn't use that style file: " + e.message);
            console.error('Failed to process custom style file:', e);
        }
        input.value = '';
    } else if (wantsCustom && !styleCustom) {
        alert('Choose a style .json file for the Custom option.');
    }

    // Custom selected but nothing usable: put that slot back on default.
    if (!styleCustom) {
        if (primary === CUSTOM_STYLE_ID) primary = null;
        if (secondary === CUSTOM_STYLE_ID) secondary = null;
    }

    // Neither slot uses custom anymore: clean it up, as before.
    if (primary !== CUSTOM_STYLE_ID && secondary !== CUSTOM_STYLE_ID && styleCustom) {
        localStorage.removeItem(CUSTOM_STYLE_STORAGE_KEY);
        styleCustom = null;
    }

    userConfig.primaryStyle = primary;
    userConfig.secondaryStyle = secondary;
    delete userConfig.theme;

    await applyStyleSlot(activeStyleSlot, {
        force: customChanged && resolveStyleId(activeStyleSlot) === CUSTOM_STYLE_ID,
    });
}


// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

document.addEventListener('DOMContentLoaded', () => {
    document.getElementById('styleToggle')?.addEventListener('click', toggleStyleSlot);
    for (const { selectId } of _STYLE_PICKERS) {
        document.getElementById(selectId)?.addEventListener('change', updateCustomStyleInputVisibility);
    }
    updateStyleToggleButton();
});
