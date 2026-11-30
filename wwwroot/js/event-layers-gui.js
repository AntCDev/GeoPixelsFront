// =====================================================================
// event-layers-gui.js — GUI for event layers
// ---------------------------------------------------------------------
// Load AFTER eventLayer.js and BEFORE init() runs.
//
// Replaces these old functions (delete them from your main JS):
//   renderLayerPicker, refreshLayerPicker, setupLayerPickerButton,
//   updateLayerPickerButton, getSelectableEvents
//
// NOTE: eventLayer.js owns syncEventLayers('partial') (tile sync); the
// reconcile function here is applyEventPrefs() to avoid clobbering it.
//
// Uses from your code: serverEvents, activeEvent, activeLayers,
//   EVENT_STATE, getSelectedEventId, getEventById, setLayerVisible,
//   refreshEventLayers, onActiveEventChanged, toggleConfig,
//   updateEnergyCounter (optional)
//
// Three GUIs:
//   1. Bottom bar  (#paintLayerBar)      -> which layer you paint on
//   2. Top right   (#layerPickerWrap)    -> which layers are visible
//   3. Settings    (#eventsConfigSection) -> opt into read-only events
// =====================================================================

/**
 * Event ids (never 0) the user can see and pick:
 * every live event (state 2), plus read-only events (state 1)
 * the user has turned on in Settings. Base layer 0 is implicit.
 */
let selectableEvents = [];

const EVENT_PREFS_KEY = 'eventLayerPrefs';

/**
 * Saved in localStorage.
 *   optIn:  read-only event ids the user turned on in Settings
 *   hidden: layer ids (0 included) the user switched off in the layer picker
 *   paint:  last paint target (0 = World)
 */
let eventPrefs = { optIn: [], hidden: [], paint: 0 };

/** True once the map layers exist; before that we only set globals. */
let eventGuiReady = false;

// ---------------------------------------------------------------------
// Prefs
// ---------------------------------------------------------------------

function toIdList(v) {
    if (!Array.isArray(v)) return [];
    return [...new Set(v.map(Number).filter(n => Number.isInteger(n) && n >= 0))];
}

function loadEventPrefs() {
    try {
        const raw = JSON.parse(localStorage.getItem(EVENT_PREFS_KEY) || 'null');
        if (raw && typeof raw === 'object') {
            eventPrefs = {
                optIn: toIdList(raw.optIn),
                hidden: toIdList(raw.hidden),
                paint: Number(raw.paint) || 0
            };
        }
    } catch (e) {
        console.error('Could not parse eventLayerPrefs from localStorage:', e);
    }
}

function saveEventPrefs() {
    try {
        localStorage.setItem(EVENT_PREFS_KEY, JSON.stringify(eventPrefs));
    } catch (e) {
        console.error('Could not save eventLayerPrefs:', e);
    }
}

/** Copy the current visibility (activeLayers) into prefs.hidden. */
function rememberVisibility() {
    const universe = [0, ...selectableEvents];
    // Keep hidden ids for events that aren't selectable right now (e.g. opted out).
    const outside = eventPrefs.hidden.filter(id => !universe.includes(id));
    eventPrefs.hidden = [...outside, ...universe.filter(id => !activeLayers.includes(id))];
}

// ---------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------

/** Events the client may show at all (state 0 is ignored even if sent). */
function getVisibleServerEvents() {
    if (!Array.isArray(serverEvents)) return [];
    return serverEvents.filter(ev =>
        ev.state === EVENT_STATE.READ_ONLY || ev.state === EVENT_STATE.ACTIVE);
}

/** Event objects for selectableEvents. */
function getSelectableEvents() {
    return selectableEvents.map(id => getEventById(id)).filter(Boolean);
}

/** Selectable events that accept pixels (state 2). */
function getPaintableEvents() {
    return getSelectableEvents().filter(ev => ev.state === EVENT_STATE.ACTIVE);
}

function isPaintTarget(id) {
    return id === 0 || getPaintableEvents().some(ev => ev.id === id);
}

/** Current paint target as a number, 0 = World. */
function currentPaintId() {
    return getSelectedEventId() ?? 0;
}

function formatEventDates(ev) {
    const fmt = s => new Date(s * 1000).toLocaleDateString(undefined,
        { month: 'short', day: 'numeric', year: 'numeric' });
    if (ev.startsAt && ev.endsAt) return `${fmt(ev.startsAt)} – ${fmt(ev.endsAt)}`;
    if (ev.startsAt) return `From ${fmt(ev.startsAt)}`;
    if (ev.endsAt) return `Until ${fmt(ev.endsAt)}`;
    return '';
}

// ---------------------------------------------------------------------
// Core state
// ---------------------------------------------------------------------

/**
 * Rebuilds selectableEvents from serverEvents + prefs, then brings
 * activeLayers and activeEvent in line with them.
 * Before the map exists it only sets the globals; afterwards it goes
 * through refreshEventLayers / setLayerVisible / onActiveEventChanged.
 */
function applyEventPrefs() {
    selectableEvents = getVisibleServerEvents()
        .filter(ev => ev.state === EVENT_STATE.ACTIVE || eventPrefs.optIn.includes(ev.id))
        .map(ev => ev.id);

    const universe = [0, ...selectableEvents];
    const wanted = universe.filter(id => !eventPrefs.hidden.includes(id));

    if (!eventGuiReady) {
        activeEvent = isPaintTarget(eventPrefs.paint) ? eventPrefs.paint : 0;
        if (!wanted.includes(activeEvent)) wanted.push(activeEvent);
        activeLayers = wanted;
        return;
    }

    const paint = currentPaintId();
    const paintOk = isPaintTarget(paint);
    if (paintOk && !wanted.includes(paint)) wanted.push(paint);

    refreshEventLayers();

    for (const id of universe) {
        const want = wanted.includes(id);
        if (activeLayers.includes(id) !== want) setLayerVisible(id, want);
    }
    // Drop layers for events that are gone or opted out.
    activeLayers = activeLayers.filter(id => universe.includes(id));

    // The event we were painting on ended / went read-only.
    if (!paintOk) setActiveEvent(0);
}

/**
 * Call this wherever serverEvents is (re)loaded, instead of calling
 * refreshEventLayers() directly.
 */
function onServerEventsUpdated() {
    applyEventPrefs();
    if (eventGuiReady) refreshEventGui();
}

/** Change the paint target. 0 = World. Ignores ids that can't be painted. */
function setActiveEvent(id) {
    id = Number(id) || 0;
    if (!isPaintTarget(id)) id = 0;

    if (id !== currentPaintId()) {
        const old = activeEvent;
        activeEvent = id;
        // Moves queued erasures to the new layer and makes sure it's visible.
        if (eventGuiReady) onActiveEventChanged(old);
    }

    eventPrefs.paint = id;
    rememberVisibility();
    saveEventPrefs();
    refreshEventGui();
    tickEnergy(); 
}

/** Opt-in list from Settings -> prefs -> layers. */
function applyEventOptIns(ids) {
    const added = ids.filter(id => !eventPrefs.optIn.includes(id));
    eventPrefs.optIn = ids;
    // An event you just turned on should show up, even if you hid it long ago.
    eventPrefs.hidden = eventPrefs.hidden.filter(id => !added.includes(id));
    saveEventPrefs();
    applyEventPrefs();
    refreshEventGui();
}

/**
 * Call once, after initMap() and initEventLayers().
 * initEventLayers() runs loadLayerPrefs(), which may overwrite activeLayers,
 * so this re-applies the event prefs (opt-ins, hidden, paint target) on top.
 */
function startEventGui() {
    setupLayerPickerButton(); // no-op if initEventLayers already bound it
    eventGuiReady = true;
    applyEventPrefs();
    refreshEventGui();
}

function refreshEventGui() {
    refreshLayerPicker();
    renderPaintLayerBar();
}

// ---------------------------------------------------------------------
// 1. Bottom bar: paint target
// ---------------------------------------------------------------------

function renderPaintLayerBar() {
    const bar = document.getElementById('paintLayerBar');
    const lists = [
        { el: document.getElementById('paintLayerOptions'), compact: false },
        { el: document.getElementById('paintLayerOptionsMobile'), compact: true },
    ].filter(l => l.el);
    if (!lists.length) return;

    const events = getPaintableEvents();
    const paint = currentPaintId();
    const hasEvents = events.length > 0;

    if (bar) bar.classList.toggle('hidden', !hasEvents);

    // Green outline on the whole panel (desktop + mobile) while painting on an event layer.
    for (const id of ['bottomPanel', 'mobilePanel']) {
        const panel = document.getElementById(id);
        if (!panel) continue;
        panel.classList.toggle('ring-2', paint !== 0);
        panel.classList.toggle('ring-emerald-500', paint !== 0);
    }

    const layers = [{ id: 0, name: 'World' }, ...events];

    for (const { el, compact } of lists) {
        if (compact) el.classList.toggle('hidden', !hasEvents);
        el.replaceChildren();

        for (const ev of layers) {
            const on = ev.id === paint;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className =
                'rounded-full whitespace-nowrap transition cursor-pointer ' +
                (compact
                    ? 'shrink-0 h-7 px-2.5 text-xs font-medium max-w-[7rem] truncate '
                    : 'px-3 py-1 text-sm ') +
                (on
                    ? (ev.id === 0 ? 'bg-blue-500 text-white shadow' : 'bg-emerald-600 text-white shadow')
                    : 'bg-gray-100 text-gray-700 hover:bg-gray-200');
            btn.textContent = ev.name; // textContent: names come from the DB
            btn.title = ev.description || (ev.id === 0 ? 'Paint on the main canvas' : ev.name);
            btn.setAttribute('role', 'radio');
            btn.setAttribute('aria-checked', String(on));
            btn.addEventListener('click', () => setActiveEvent(ev.id));
            el.appendChild(btn);
        }
    }
}

// ---------------------------------------------------------------------
// 2. Top right: visible layers
// ---------------------------------------------------------------------

function renderLayerPicker(container) {
    container = container || document.getElementById('layerPickerList');
    if (!container) return;
    container.replaceChildren();

    const painting = currentPaintId();
    const rows = [{ id: 0, name: 'World', state: EVENT_STATE.ACTIVE }, ...getSelectableEvents()];

    for (const ev of rows) {
        const isPainting = ev.id === painting;

        const label = document.createElement('label');
        label.className = 'flex items-center gap-2 px-2 py-1 select-none rounded ' +
            (isPainting ? 'cursor-default' : 'cursor-pointer hover:bg-gray-100');
        label.title = isPainting
            ? "You're painting on this layer, so it stays visible"
            : (ev.description || '');

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.checked = activeLayers.includes(ev.id);
        cb.disabled = isPainting; // never paint on a layer you can't see
        cb.addEventListener('change', () => {
            setLayerVisible(ev.id, cb.checked);
            rememberVisibility();
            saveEventPrefs();
            refreshEventGui();
        });

        const name = document.createElement('span');
        name.textContent = ev.name;
        name.className = 'flex-1 truncate';

        label.append(cb, name);

        let tag = '';
        if (isPainting) tag = 'painting';
        else if (ev.state === EVENT_STATE.READ_ONLY) tag = 'read only';
        if (tag) {
            const badge = document.createElement('span');
            badge.className = 'text-xs px-1.5 rounded ' +
                (tag === 'painting' ? 'bg-blue-200' : 'bg-gray-200 text-gray-600');
            badge.textContent = tag;
            label.appendChild(badge);
        }

        container.appendChild(label);
    }
}

function refreshLayerPicker() {
    renderLayerPicker(document.getElementById('layerPickerList'));
    updateLayerPickerButton();
}

function setupLayerPickerButton() {
    const wrap = document.getElementById('layerPickerWrap');
    const btn = document.getElementById('layerPickerBtn');
    const pop = document.getElementById('layerPickerPopover');
    if (!wrap || !btn || !pop) return;
    // Safe to call more than once (e.g. if initEventLayers also calls it).
    if (wrap.dataset.bound) return;
    wrap.dataset.bound = '1';

    const open = () => {
        refreshLayerPicker();
        pop.classList.remove('hidden');
        btn.setAttribute('aria-expanded', 'true');
    };
    const close = () => {
        pop.classList.add('hidden');
        btn.setAttribute('aria-expanded', 'false');
    };

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        pop.classList.contains('hidden') ? open() : close();
    });

    // pointerdown + composedPath: rows are rebuilt on every toggle, so a later
    // 'click' target can be a detached node that no longer looks "inside".
    document.addEventListener('pointerdown', (e) => {
        if (pop.classList.contains('hidden')) return;
        if (!e.composedPath().includes(wrap)) close();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !pop.classList.contains('hidden')) close();
    });

    const settingsLink = document.getElementById('layerPickerSettings');
    if (settingsLink) {
        settingsLink.addEventListener('click', () => {
            close();
            toggleConfig();
        });
    }

    updateLayerPickerButton();
}

/**
 * Button only shows when there's more than one selectable layer (World + an event).
 * The dot means a live event (state 2) is hidden.
 */
function updateLayerPickerButton() {
    const wrap = document.getElementById('layerPickerWrap');
    if (!wrap) return;

    const events = getSelectableEvents();
    wrap.classList.toggle('hidden', events.length === 0);

}

// ---------------------------------------------------------------------
// 3. Settings: opt into read-only events
// ---------------------------------------------------------------------

/** Call from populateConfigMenu(). */
function populateEventsConfig() {
    const section = document.getElementById('eventsConfigSection');
    const list = document.getElementById('eventsConfigList');
    if (!section || !list) return;

    const events = getVisibleServerEvents();
    section.classList.toggle('hidden', events.length === 0);
    list.replaceChildren();

    for (const ev of events) {
        const live = ev.state === EVENT_STATE.ACTIVE;

        const row = document.createElement('label');
        row.className = 'flex items-start gap-2 ' + (live ? 'cursor-default' : 'cursor-pointer');
        if (ev.description) row.title = ev.description;

        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'mt-0.5 h-4 w-4 rounded border-gray-300 text-indigo-600 focus:ring-indigo-500';
        cb.dataset.eventId = String(ev.id);
        cb.checked = live || eventPrefs.optIn.includes(ev.id);
        cb.disabled = live; // live events are always available

        const text = document.createElement('div');
        text.className = 'flex-1 min-w-0';
        const name = document.createElement('span');
        name.className = 'block text-sm text-gray-900 truncate';
        name.textContent = ev.name;
        text.appendChild(name);
        const dates = formatEventDates(ev);
        if (dates) {
            const d = document.createElement('span');
            d.className = 'block text-xs text-gray-500';
            d.textContent = dates;
            text.appendChild(d);
        }

        const badge = document.createElement('span');
        badge.className = 'text-xs px-1.5 py-0.5 rounded whitespace-nowrap ' +
            (live ? 'bg-emerald-100 text-emerald-700' : 'bg-gray-200 text-gray-600');
        badge.textContent = live ? 'Live' : 'Read only';

        row.append(cb, text, badge);
        list.appendChild(row);
    }
}

/** Call from saveUserConfig(). */
function commitEventsConfig() {
    const list = document.getElementById('eventsConfigList');
    if (!list) return;

    const boxes = [...list.querySelectorAll('input[data-event-id]:not(:disabled)')];
    const shown = boxes.map(cb => Number(cb.dataset.eventId));
    const checked = boxes.filter(cb => cb.checked).map(cb => Number(cb.dataset.eventId));
    // Keep opt-ins for events not listed right now (e.g. temporarily live again).
    const kept = eventPrefs.optIn.filter(id => !shown.includes(id));

    applyEventOptIns([...new Set([...kept, ...checked])]);
}

/** Call from restoreDefaultConfig(). Only resets the form; Save applies it. */
function resetEventsConfig() {
    const list = document.getElementById('eventsConfigList');
    if (!list) return;
    list.querySelectorAll('input[data-event-id]:not(:disabled)').forEach(cb => { cb.checked = false; });
}

// ---------------------------------------------------------------------

loadEventPrefs();
