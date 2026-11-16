// =====================================================================
// eventLayer.js — generic event-layer painting machinery
// ---------------------------------------------------------------------
// Assumes these globals already exist:
//   serverEvents, activeEvent, userData, serverNow(), url, tokenUser, userID
//
// Event states: 0 = hidden (never pulled), 1 = read-only, 2 = active.
// activeEvent: event id, or null / "" / 0 when painting the base layer.
// =====================================================================

const EVENT_STATE = Object.freeze({ HIDDEN: 0, READ_ONLY: 1, ACTIVE: 2 });

// ---------- Selection ----------

/** Selected event id as a number, or null when the base layer is the target. */
function getSelectedEventId() {
    if (activeEvent === null || activeEvent === undefined || activeEvent === "") return null;
    const id = Number(activeEvent);
    return Number.isFinite(id) && id > 0 ? id : null;
}

/** True when an event is picked, i.e. painting goes to an event layer (even if read-only). */
function isEventLayerSelected() {
    return getSelectedEventId() !== null;
}

/** Event object for an id (defaults to the selected one), or null. */
function getEventById(eventId = getSelectedEventId()) {
    if (eventId === null || !Array.isArray(serverEvents)) return null;
    return serverEvents.find(ev => ev.id === eventId) || null;
}

/**
 * Whether the selected event accepts new pixels right now.
 * Returns { ok: boolean, reason: string|null }.
 * The server is the real authority; this only avoids pointless requests.
 */
function getEventPaintStatus(eventId = getSelectedEventId()) {
    const ev = getEventById(eventId);
    if (!ev) return { ok: false, reason: "This event is not available." };
    if (ev.state !== EVENT_STATE.ACTIVE) return { ok: false, reason: `"${ev.name}" is read-only.` };

    const now = serverNow();
    //if (ev.startsAt && now < ev.startsAt) return { ok: false, reason: `"${ev.name}" has not started yet.` };
    //if (ev.endsAt && now > ev.endsAt) return { ok: false, reason: `"${ev.name}" has ended.` };

    return { ok: true, reason: null };
}

/** True if the current paint target (base or event) accepts pixels. */
function canPaintOnCurrentLayer() {
    return !isEventLayerSelected() || getEventPaintStatus().ok;
}

// ---------- Energy ----------

/** The userData.eventEnergy entry for an event, or null if the server hasn't sent one. */
function getEventEnergyEntry(eventId = getSelectedEventId()) {
    if (eventId === null || !userData || !Array.isArray(userData.eventEnergy)) return null;
    return userData.eventEnergy.find(e => e.eventId === eventId) || null;
}

/**
 * The object energy is read from for the current paint target.
 * Base layer -> userData; event layer -> its eventEnergy entry.
 * Both share { energy, maxEnergy, energyRate, checkedTick, pixels }.
 */
function getActiveEnergySource() {
    if (isEventLayerSelected()) return getEventEnergyEntry();
    return (userData && Object.keys(userData).length > 0) ? userData : null;
}

/** Key that changes whenever the energy source switches (used to avoid a spurious "max" sound). */
function getEnergySourceKey() {
    const id = getSelectedEventId();
    return id === null ? "base" : `event:${id}`;
}

/** Max energy for the current paint target (0 if unknown). */
function getActiveMaxEnergy() {
    const src = getActiveEnergySource();
    return src ? src.maxEnergy : 0;
}

/**
 * Pure energy calculation, same rules as the original timer:
 * regenerates 1 per energyRate seconds up to maxEnergy; an over-cap
 * stored value (energy > maxEnergy) is kept as is.
 */
function computeEnergyState(src, now = serverNow()) {
    const rate = src.energyRate > 0 ? src.energyRate : 1;
    const elapsed = Math.max(0, now - src.checkedTick);

    let current = Math.min(src.energy + Math.floor(elapsed / rate), src.maxEnergy);
    if (src.energy >= src.maxEnergy) current = src.energy;

    const full = current >= src.maxEnergy;
    const timer = full ? 0 : rate - (elapsed % rate);
    const secondsToFull = full ? 0 : timer + (src.maxEnergy - current - 1) * rate;

    return { current, full, timer, secondsToFull };
}

/**
 * Subtract energy locally right after a successful commit, so the counter
 * drops immediately and stays dropped until the next server sync.
 * Rebases energy/checkedTick so the regen cycle in progress is preserved.
 */
function spendLocalEnergy(src, amount) {
    if (!src || amount <= 0) return;
    const now = serverNow();
    const rate = src.energyRate > 0 ? src.energyRate : 1;
    const st = computeEnergyState(src, now);

    src.energy = st.current - amount;
    // Keep partial progress toward the next point; if we were full, the cycle starts now.
    const elapsed = Math.max(0, now - src.checkedTick);
    src.checkedTick = st.full ? now : now - (elapsed % rate);
    src.pixels = (src.pixels || 0) + amount;
}

// ---------- Placing ----------

/** Request body matching EventPixelRequest / EventPixelInput on the server. */
function buildEventPixelRequest(eventId, pixels) {
    return {
        UserId: userID,
        Token: tokenUser,
        EventId: eventId,
        Pixels: pixels.map(p => ({ GridX: p.GridX, GridY: p.GridY, Color: p.Color }))
    };
}

/** POST pixels to an event layer. Returns { ok, status, text }. */
async function sendEventPixels(eventId, pixels) {
    const res = await fetch(url + "/PlacePixelsEvent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildEventPixelRequest(eventId, pixels))
    });
    const text = await res.text();
    return { ok: res.ok && text === "Ok", status: res.status, text };
}

/**
 * Hook called after pixels land on an event layer.
 * Empty for now: event-layer rendering/sync plugs in here later.
 */
async function onEventPixelsCommitted(eventId, pixels) {
    // TODO: refresh event-layer tiles once event rendering exists.
}
