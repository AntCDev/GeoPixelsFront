/**
 * /js/event-sync-worker.js
 *
 * Event-layer counterpart of sync-worker.js + merge-worker.js in one.
 *
 * The worker OWNS the canonical bitmaps for every event layer it is asked about:
 *   - it decides which tiles to request (timestamp 0 = never seen, else delta),
 *   - fetches /GetPixelsCachedEvent once per event,
 *   - decodes WebP, applies deltas, keeps the result,
 *   - and posts back *clones* of only the tiles that changed.
 *
 * Because the main thread never sends bitmaps here, there is no "bitmap is
 * in flight, null it out and hope" dance like the base layer has.
 *
 * Messages in:
 *   { type: 'sync', requestId, eventIds: number[], origins: [{x,y}], mode: 'partial'|'full', tileSize }
 *   { type: 'retain-only', eventIds: number[] }   // drop every other event's cache
 *   { type: 'drop-event', eventId }
 *
 * Messages out:
 *   { type: 'sync-result', requestId, results: [{
 *        eventId, ok, gone?, error?,
 *        tiles:   [{ key: "x,y", colorBitmap, userBitmap }],   // transferred
 *        evicted: ["x,y", ...]
 *   }]}
 *   { type: 'log', message }
 */
'use strict';

const ENDPOINT = '/GetPixelsCachedEvent';
const MAX_TILES_PER_EVENT = 36; // 3x3 view + room to pan back and forth without refetching

/** eventId -> Map<tileKey, { color: ImageBitmap|null, user: ImageBitmap|null, timestamp: number, lastUsed: number }> */
const layers = new Map();
let clock = 0;

function log(...args) {
    try { self.postMessage({ type: 'log', message: args.map(String).join(' ') }); } catch (e) { /* ignore */ }
}

function closeEntry(e) {
    if (!e) return;
    if (e.color) e.color.close();
    if (e.user) e.user.close();
    e.color = null;
    e.user = null;
}

function dropEvent(eventId) {
    const cache = layers.get(eventId);
    if (!cache) return;
    for (const e of cache.values()) closeEntry(e);
    cache.clear();
    layers.delete(eventId);
}

self.onmessage = async (ev) => {
    const msg = ev.data || {};
    switch (msg.type) {
        case 'sync':
            await handleSync(msg);
            break;
        case 'retain-only': {
            const keep = new Set(msg.eventIds || []);
            for (const id of [...layers.keys()]) if (!keep.has(id)) dropEvent(id);
            break;
        }
        case 'drop-event':
            dropEvent(msg.eventId);
            break;
    }
};

async function handleSync(msg) {
    const { requestId, eventIds = [], origins = [], mode = 'partial', tileSize } = msg;
    try {
        const results = await Promise.all(eventIds.map(id =>
            syncOneEvent(id, origins, mode, tileSize)
                .catch(err => ({ eventId: id, ok: false, error: String(err?.message ?? err), tiles: [], evicted: [] }))
        ));

        const transfer = [];
        for (const r of results) {
            for (const t of r.tiles || []) transfer.push(t.colorBitmap, t.userBitmap);
        }
        self.postMessage({ type: 'sync-result', requestId, results }, transfer);
    } catch (err) {
        self.postMessage({ type: 'sync-result', requestId, results: [], error: String(err?.message ?? err) });
    }
}

async function syncOneEvent(eventId, origins, mode, tileSize) {
    let cache = layers.get(eventId);
    if (!cache) { cache = new Map(); layers.set(eventId, cache); }

    const now = ++clock;
    const wanted = new Set();
    const req = [];

    for (const { x, y } of origins) {
        const key = `${x},${y}`;
        wanted.add(key);
        const e = cache.get(key);
        if (e) e.lastUsed = now;

        if (!e) req.push({ X: x, Y: y, Timestamp: 0 });
        else if (mode === 'full') req.push({ X: x, Y: y, Timestamp: e.timestamp });
        // partial + already cached -> nothing to ask for
    }

    const out = { eventId, ok: true, tiles: [], evicted: [] };
    const changed = new Set();

    if (req.length > 0) {
        const resp = await fetch(ENDPOINT, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ EventId: eventId, Tiles: req })
        });

        if (resp.status === 404) {
            // Event went to state 0 (or was deleted) since serverEvents was loaded.
            return { eventId, ok: false, gone: true, error: 'Event not found', tiles: [], evicted: [] };
        }
        if (!resp.ok) throw new Error(`${ENDPOINT} returned ${resp.status}`);

        const data = await resp.json();
        const serverTs = data.ServerTimestamp;

        // 1. Decode everything first (async), commit afterwards (sync), so a
        //    'retain-only' that lands mid-decode can't leave us half-written.
        const updates = [];
        for (const [responseKey, td] of Object.entries(data.Tiles || {})) {
            const m = /^tile_(-?\d+)_(-?\d+)$/.exec(responseKey);
            if (!m) continue;
            const ox = +m[1], oy = +m[2];
            const key = `${ox},${oy}`;
            const timestamp = serverTs || td.Timestamp || 0;

            if (td.Type === 'full' || td.Type === 'empty') {
                // Full/empty deltas come newest-first (same as the base layer's
                // processFullTile, which walks them backwards).
                const deltas = (td.Deltas || []).slice().reverse();
                let color = null, user = null;

                if (td.Type === 'full') {
                    [color, user] = await Promise.all([decodeWebP(td.ColorWebP), decodeWebP(td.UserWebP)]);
                }
                if (deltas.length > 0) {
                    const merged = applyDeltas(color, user, deltas, ox, oy, tileSize);
                    if (color) color.close();
                    if (user) user.close();
                    color = merged.color;
                    user = merged.user;
                }
                updates.push({ kind: 'base', key, color, user, timestamp });
            } else if (td.Type === 'delta') {
                updates.push({ kind: 'delta', key, ox, oy, pixels: td.Pixels || [], timestamp });
            }
        }

        if (layers.get(eventId) !== cache) {
            // Layer was dropped while we were fetching/decoding.
            for (const u of updates) { if (u.color) u.color.close(); if (u.user) u.user.close(); }
            return { eventId, ok: false, error: 'dropped', tiles: [], evicted: [] };
        }

        // 2. Commit.
        for (const u of updates) {
            const e = cache.get(u.key);
            if (u.kind === 'base') {
                if (e) closeEntry(e);
                cache.set(u.key, { color: u.color, user: u.user, timestamp: u.timestamp, lastUsed: now });
                if (u.color) changed.add(u.key); // empty tile with no deltas: nothing to draw
            } else {
                // Not cached (evicted mid-flight): leave it out, the next poll
                // asks for it with timestamp 0 and gets a full tile.
                if (!e) continue;
                e.timestamp = u.timestamp; // safe: server backdates by its safety margin
                if (u.pixels.length === 0) continue;

                const merged = applyDeltas(e.color, e.user, u.pixels, u.ox, u.oy, tileSize);
                closeEntry(e);
                e.color = merged.color;
                e.user = merged.user;
                changed.add(u.key);
            }
        }
    }

    // 3. Evict least-recently-used tiles that are not in the current view.
    if (cache.size > MAX_TILES_PER_EVENT) {
        const victims = [...cache.entries()]
            .filter(([k]) => !wanted.has(k))
            .sort((a, b) => a[1].lastUsed - b[1].lastUsed);
        for (const [k, e] of victims) {
            if (cache.size <= MAX_TILES_PER_EVENT) break;
            closeEntry(e);
            cache.delete(k);
            changed.delete(k);
            out.evicted.push(k);
        }
    }

    // 4. Clone changed tiles for the main thread. All createImageBitmap calls
    //    are started synchronously, so the source data is copied before any
    //    other message can close it.
    const keys = [...changed];
    const clones = await Promise.all(keys.map(k => {
        const e = cache.get(k);
        return Promise.all([createImageBitmap(e.color), createImageBitmap(e.user)]);
    }));
    keys.forEach((key, i) => {
        out.tiles.push({ key, colorBitmap: clones[i][0], userBitmap: clones[i][1] });
    });

    return out;
}

async function decodeWebP(base64) {
    const bin = atob(base64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    // colorSpaceConversion:'none' keeps the user-ID map's RGB bytes exact.
    return createImageBitmap(new Blob([bytes], { type: 'image/webp' }), { colorSpaceConversion: 'none' });
}

/**
 * Draws baseColor/baseUser (either may be null = transparent tile) and applies
 * [gridX, gridY, color, userId] pixels. color === -1 means erase. Does NOT
 * close the inputs; the caller owns them.
 */
function applyDeltas(baseColor, baseUser, pixels, ox, oy, tileSize) {
    const w = baseColor ? baseColor.width : tileSize;
    const h = baseColor ? baseColor.height : tileSize;

    const colorCanvas = new OffscreenCanvas(w, h);
    const userCanvas = new OffscreenCanvas(w, h);
    const cx = colorCanvas.getContext('2d');
    const ux = userCanvas.getContext('2d');

    if (baseColor) cx.drawImage(baseColor, 0, 0);
    if (baseUser) ux.drawImage(baseUser, 0, 0);

    for (const p of pixels) {
        const lx = p[0] - ox;
        const ly = p[1] - oy;
        if (lx < 0 || ly < 0 || lx >= w || ly >= h) continue;

        const color = p[2];
        const userId = p[3] | 0;

        if (color === -1 || color === null || color === undefined) {
            // Erasing on an event layer only clears THIS layer; the base shows through.
            cx.clearRect(lx, ly, 1, 1);
        } else {
            cx.fillStyle = '#' + (color & 0xFFFFFF).toString(16).padStart(6, '0');
            cx.fillRect(lx, ly, 1, 1);
        }

        // Same rule as merge-worker: the eraser's ID is recorded too.
        ux.fillStyle = `rgb(${(userId >> 16) & 255},${(userId >> 8) & 255},${userId & 255})`;
        ux.fillRect(lx, ly, 1, 1);
    }

    return { color: colorCanvas.transferToImageBitmap(), user: userCanvas.transferToImageBitmap() };
}

log('Event sync worker initialized.');
