// =====================================================================
//  Keybinds & keyboard input
//  Replaces: toggleKeybindsModal, populateKeybindsForm, saveKeybinds,
//            getStandardizedKey, performShortcutAction, handleKeyDown,
//            handleKeyUp, setupShortcutListeners
//
//  Still expects these globals to exist where they already live:
//    shiftDown, keybindMap, panKeyMap, panKeyState, userConfig, defaultConfig
//
//  defaultConfig.keybinds needs:
//    lineModifier: 0, // 0: Shift to Drag, 1: Space to Drag, 2: Always Drag
//    paintInput: 0,   // 0: Click to paint, 1: Space to paint
// =====================================================================

// keybinds.lineModifier: what turns a click-drag into a drawn line
const DRAG_MODE = Object.freeze({
    SHIFT: 0,   // hold Shift + click-drag draws, plain drag moves the map
    SPACE: 1,   // hold Space + click-drag draws, plain drag moves the map
    ALWAYS: 2,  // click-drag always moves the map
});

// keybinds.paintInput: what places pixels
const PAINT_INPUT = Object.freeze({
    CLICK: 0,   // a mouse click / tap paints (default)
    SPACE: 1,   // tapping Space = click at the cursor, holding Space and moving = stroke.
                // Mouse clicks no longer paint (tools and inspect still work).
});

// Keybinds entries that are settings, not keys
const SETTING_KEYS = new Set(['lineModifier', 'paintInput']);

const PAN_ACTIONS = { panUp: 'up', panDown: 'down', panLeft: 'left', panRight: 'right' };

// Actions that may auto-repeat while the key is held
const REPEATABLE_ACTIONS = new Set(['zoomIn', 'zoomOut']);

// Physical key (event.code) -> US-QWERTY label, so shortcuts stay on the
// same physical key on Cyrillic, Greek, AZERTY, etc. layouts.
const CODE_TO_KEY = {
    Space: ' ',
    Minus: '-', Equal: '=',
    BracketLeft: '[', BracketRight: ']', Backslash: '\\',
    Semicolon: ';', Quote: "'", Backquote: '`',
    Comma: ',', Period: '.', Slash: '/',
    NumpadAdd: '=', NumpadSubtract: '-', // numpad +/- zoom out of the box
    NumpadMultiply: '*', NumpadDivide: '/', NumpadDecimal: '.',
};

const NON_BINDABLE_KEYS = new Set([
    'Shift', 'Control', 'Alt', 'AltGraph', 'Meta', 'OS', 'CapsLock', 'Fn',
    'Tab', ' ', 'Process', 'Dead', 'Unidentified', '',
]);

let spaceHeld = false;     // Space is down in "Space to paint" mode
let dragKeyHeld = false;   // physical drag modifier (Shift or Space) is down
let shiftLocked = false;   // padlock button; only the button changes this

// shiftDown is what the drawing code reads: held key OR padlock
function updateShiftDown() {
    shiftDown = dragKeyHeld || shiftLocked;
}

// ---------------------------------------------------------------------
//  Helpers
// ---------------------------------------------------------------------

function getStandardizedKey(event) {
    const code = event.code;
    if (code) {
        if (code.startsWith('Key')) return code.slice(3).toLowerCase(); // KeyW -> w
        if (code.startsWith('Digit')) return code.slice(5);             // Digit1 -> 1
        if (/^Numpad\d$/.test(code)) return code.slice(6);              // Numpad1 -> 1
        if (code in CODE_TO_KEY) return CODE_TO_KEY[code];
    }
    // Shift, Enter, Escape, ArrowUp... ('Shift' for both sides)
    return event.key || '';
}

// Merged with defaults so newly added keys exist for older saved configs.
function getKeybinds() {
    const saved = { ...(userConfig.keybinds || {}) };

    // Migration from the earlier single-setting version, where 2 = hold
    // Space to paint and 3 = toggle Space painting (both: click-drag pans).
    if (saved.paintInput === undefined && (saved.lineModifier == 2 || saved.lineModifier == 3)) {
        saved.lineModifier = DRAG_MODE.ALWAYS;
        saved.paintInput = PAINT_INPUT.SPACE;
    }

    return { ...defaultConfig.keybinds, ...saved };
}

function getPaintInput() {
    return Number(getKeybinds().paintInput) === PAINT_INPUT.SPACE ? PAINT_INPUT.SPACE : PAINT_INPUT.CLICK;
}

function paintsWithSpace() {
    return getPaintInput() === PAINT_INPUT.SPACE;
}

function getDragMode() {
    let mode = Number(getKeybinds().lineModifier);
    if (!Object.values(DRAG_MODE).includes(mode)) mode = DRAG_MODE.SHIFT;
    // Space can't be both the paint key and the drag modifier
    if (mode === DRAG_MODE.SPACE && paintsWithSpace()) mode = DRAG_MODE.ALWAYS;
    return mode;
}

function getDragModifierKey() {
    const mode = getDragMode();
    if (mode === DRAG_MODE.SHIFT) return 'Shift';
    if (mode === DRAG_MODE.SPACE) return ' ';
    return null; // ALWAYS: no modifier, click-drag only moves the map
}

// Fields where keys belong to the field, not to shortcuts
function isTypingTarget(el) {
    if (!el) return false;
    if (el.isContentEditable) return true;
    const tag = el.tagName;
    if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (tag === 'INPUT') {
        const type = (el.type || 'text').toLowerCase();
        return !['checkbox', 'radio', 'range', 'button', 'submit', 'reset', 'color', 'file'].includes(type);
    }
    return false;
}

function getActionLabel(action) {
    const label = document.querySelector(`label[for="keybind-${action}"]`);
    return label ? label.textContent.trim() : action;
}

// ---------------------------------------------------------------------
//  Space painting. The map code provides window.mapInput.
// ---------------------------------------------------------------------

function spacePaintDown() {
    if (spaceHeld) return;
    spaceHeld = true;
    window.mapInput?.keyPaintDown();
}

function spacePaintUp() {
    if (!spaceHeld) return;
    spaceHeld = false;
    window.mapInput?.keyPaintUp();
}

// Called when the window loses focus. keyup never arrives then, which would
// leave panning, the modifier or painting stuck on.
function resetKeyboardState() {
    dragKeyHeld = false;
    updateShiftDown(); // padlock survives blur / tab switch / prefs reload
    if (typeof panKeyState === 'object' && panKeyState) {
        for (const dir in panKeyState) panKeyState[dir] = false;
    }
    if (spaceHeld) {
        spaceHeld = false;
        window.mapInput?.keyPaintCancel();
    }
}

function handleVisibilityChange() {
    if (document.hidden) resetKeyboardState();
}

// ---------------------------------------------------------------------
//  Key handlers
// ---------------------------------------------------------------------

function handleKeyDown(event) {
    if (event.isComposing) return;

    // Leave browser / OS shortcuts alone: Ctrl+C, Ctrl+F, Cmd+..., AltGr...
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    if (isTypingTarget(document.activeElement)) return;

    const key = getStandardizedKey(event);
    const keyLower = key.toLowerCase();

    // Escape abandons a Space press/stroke without clicking
    if (key === 'Escape' && spaceHeld) {
        spaceHeld = false;
        window.mapInput?.keyPaintCancel();
        return;
    }

    // Space to paint
    if (key === ' ' && paintsWithSpace()) {
        event.preventDefault(); // no page scroll, no "pressing" a focused button
        if (!event.repeat) spacePaintDown();
        return;
    }

    // Drag modifier (Shift or Space)
    const dragKey = getDragModifierKey();
    if (dragKey && key === dragKey) {
        dragKeyHeld = true;
        updateShiftDown();
        event.preventDefault();
        return;
    }

    // Panning (read by panLoop)
    const panDirection = panKeyMap[keyLower];
    if (panDirection) {
        panKeyState[panDirection] = true;
        event.preventDefault();
        return;
    }

    // One-shot actions
    const action = keybindMap[keyLower];
    if (action) {
        event.preventDefault();
        if (event.repeat && !REPEATABLE_ACTIONS.has(action)) return;
        performShortcutAction(action);
    }
}

// Releases are never filtered by modifiers or focus, so nothing gets stuck.
function handleKeyUp(event) {
    const key = getStandardizedKey(event);
    const keyLower = key.toLowerCase();

    if (key === ' ' && spaceHeld) {
        event.preventDefault(); // buttons activate on Space keyup
        spacePaintUp();
        return;
    }

    if (key === 'Shift' || key === ' ') {
        if (key === getDragModifierKey()) {
            dragKeyHeld = false;
            updateShiftDown();
        }
    }

    const panDirection = panKeyMap[keyLower];
    if (panDirection) {
        panKeyState[panDirection] = false;
    }
}

function performShortcutAction(action) {
    switch (action) {
        // --- Drawing Tools ---
        // Call the state functions directly instead of clicking buttons, so the
        // result doesn't depend on which button/handler is wired to what.
        case 'primaryMode': togglePrimaryMode(); break;
        case 'brushMode': toggleBrushMode(); break;
        case 'eyedropper': toggleEyedropperMode(); break;

        // --- Brush Presets & Reset ---
        case 'brushPreset1': loadBrushFromPreset(0); break;
        case 'brushPreset2': loadBrushFromPreset(1); break;
        case 'brushPreset3': loadBrushFromPreset(2); break;
        case 'brushPreset4': loadBrushFromPreset(3); break;
        case 'brushPreset5': loadBrushFromPreset(4); break;
        case 'brushReset': resetBrush(); break;

        // --- Menu Items ---
        case 'help': document.getElementById('openWelcome')?.click(); break;
        case 'user': document.getElementById('toggleUser')?.click(); break;
        case 'favorites': document.getElementById('toggleFavoritesMenuBtn')?.click(); break;

        // --- Image Tools ---
        case 'ghost': document.getElementById('loadGhostImageBtn')?.click(); break;
        case 'pixelator': document.getElementById('toggleDitherer')?.click(); break;

        // --- Moderation Tools ---
        case 'reports': document.getElementById('toggleReports')?.click(); break;
        case 'appeals': document.getElementById('toggleAppeals')?.click(); break;

        // --- Zoom Controls ---
        case 'zoomIn': document.getElementById('zoomIn')?.click(); break;
        case 'zoomOut': document.getElementById('zoomOut')?.click(); break;

        default:
            console.warn(`Unknown shortcut action: ${action}`);
    }
}

function setupShortcutListeners() {
    keybindMap = {};
    panKeyMap = {};

    for (const [action, value] of Object.entries(getKeybinds())) {
        if (SETTING_KEYS.has(action)) continue;
        if (typeof value !== 'string' || !value) continue;

        const key = value.toLowerCase();
        if (PAN_ACTIONS[action]) {
            panKeyMap[key] = PAN_ACTIONS[action];
        } else {
            keybindMap[key] = action;
        }
    }

    // Start clean in case modes changed while something was held
    resetKeyboardState();

    // Remove whatever was attached last time *by reference we stored*, not by
    // name. If this file is ever loaded twice, or an older handleKeyDown was
    // attached before this one redefined the name, removing by name misses
    // the old listener and every key fires twice (toggles cancel out).
    const prev = window.__keyboardListeners;
    if (prev) {
        document.removeEventListener('keydown', prev.keydown);
        document.removeEventListener('keyup', prev.keyup);
        window.removeEventListener('blur', prev.blur);
        document.removeEventListener('visibilitychange', prev.visibility);
    }

    window.__keyboardListeners = {
        keydown: handleKeyDown,
        keyup: handleKeyUp,
        blur: resetKeyboardState,
        visibility: handleVisibilityChange,
    };

    document.addEventListener('keydown', handleKeyDown);
    document.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', resetKeyboardState);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    initKeybindsModalInputs();
}

// ---------------------------------------------------------------------
//  Keybinds modal
// ---------------------------------------------------------------------

// Shortcut boxes record the physical key pressed, not the typed character,
// so a Cyrillic user pressing the W-position key stores "W", not "Ц".
function initKeybindsModalInputs() {
    document.querySelectorAll('#keybindsModal .keybind-input').forEach((input) => {
        if (input.dataset.captureReady) return;
        input.dataset.captureReady = '1';
        input.readOnly = true;
        input.removeAttribute('maxlength'); // allow names like ARROWUP
        input.placeholder = 'Press a key';
        input.addEventListener('keydown', onKeybindCapture);
    });

    const paintSelect = document.getElementById('keybind-paintInput');
    if (paintSelect && !paintSelect.dataset.syncReady) {
        paintSelect.dataset.syncReady = '1';
        paintSelect.addEventListener('change', syncDragModeOptions);
    }
}

// "Space to Drag" isn't available while "Space to paint" is selected
function syncDragModeOptions() {
    const paintSelect = document.getElementById('keybind-paintInput');
    const dragSelect = document.getElementById('keybind-lineModifier');
    if (!paintSelect || !dragSelect) return;

    const spacePaint = Number(paintSelect.value) === PAINT_INPUT.SPACE;
    const spaceDragOption = dragSelect.querySelector(`option[value="${DRAG_MODE.SPACE}"]`);
    if (spaceDragOption) spaceDragOption.disabled = spacePaint;

    if (spacePaint && Number(dragSelect.value) === DRAG_MODE.SPACE) {
        dragSelect.value = String(DRAG_MODE.ALWAYS);
    }
}

function onKeybindCapture(event) {
    if (event.key === 'Tab') return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.isComposing) return;

    const input = event.currentTarget;
    const key = getStandardizedKey(event);

    if (key === 'Escape') { input.blur(); return; }
    if (key === 'Backspace' || key === 'Delete') { input.value = ''; return; } // = default on save
    if (NON_BINDABLE_KEYS.has(key)) return; // modifiers and Space are reserved

    input.value = key.toUpperCase();
}

function toggleKeybindsModal(show) {
    const overlay = document.getElementById("keybindsModal");
    const panel = document.getElementById("keybindsPanel");
    if (!overlay || !panel) return;

    const isHidden = overlay.classList.contains("hidden");

    if (show && isHidden) {
        populateKeybindsForm();
        overlay.classList.remove("hidden");
        setTimeout(() => {
            panel.classList.remove("scale-95", "opacity-0");
            panel.classList.add("scale-100", "opacity-100");
        }, 10);
    } else if (!show && !isHidden) {
        // Drop focus so Space doesn't reopen a <select> or press a button
        if (overlay.contains(document.activeElement)) document.activeElement.blur();

        panel.classList.add("scale-95", "opacity-0");
        panel.classList.remove("scale-100", "opacity-100");
        setTimeout(() => overlay.classList.add("hidden"), 200);
    }
}

function populateKeybindsForm() {
    initKeybindsModalInputs();
    const keybinds = getKeybinds();

    for (const action in keybinds) {
        const element = document.getElementById(`keybind-${action}`);
        if (!element) {
            console.warn(`Element with ID 'keybind-${action}' not found for populating form.`);
            continue;
        }
        element.value = element.tagName === 'SELECT'
            ? String(Number(keybinds[action]) || 0)
            : String(keybinds[action]).toUpperCase();
    }

    syncDragModeOptions();
}

function saveKeybinds() {
    syncDragModeOptions();

    const current = getKeybinds();
    const newKeybinds = {};
    const usedKeys = new Map(); // key -> action
    const conflicts = [];

    for (const action in defaultConfig.keybinds) {
        const element = document.getElementById(`keybind-${action}`);

        if (!element) {
            newKeybinds[action] = current[action];
            continue;
        }

        if (element.tagName === 'SELECT') {
            newKeybinds[action] = Number(element.value) || 0; // stored as a number
            continue;
        }

        const value = element.value.trim().toUpperCase() || defaultConfig.keybinds[action];

        if (usedKeys.has(value)) {
            conflicts.push(`${value}: ${getActionLabel(usedKeys.get(value))} and ${getActionLabel(action)}`);
        } else {
            usedKeys.set(value, action);
        }
        newKeybinds[action] = value;
    }

    if (conflicts.length) {
        showAlert("Duplicate keybinds", `Each key can only have one action:\n${conflicts.join('\n')}`);
        return;
    }

    userConfig.keybinds = newKeybinds;
    localStorage.setItem('userConfig', JSON.stringify(userConfig));

    showAlert("Success", "Keybinds have been saved!");
    setupShortcutListeners();
    toggleKeybindsModal(false);
    saveConfigServer();
}
