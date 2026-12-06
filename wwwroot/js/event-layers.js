/**
 * /js/event-layers.js
 *
 * Main-thread side of the event layers: layer picker, one PixelTileLayer per
 * visible event, stacking, sync, and drawing.
 *
 * Load AFTER the script that defines PixelTileLayer, map, pixelTileLayer,
 * tileImageCache, tileTextureState, generationTaskQueue, processGenerationQueue,
 * generateUserViewBitmap, getTileMercatorCoordinates, sampleBitmapTexel.
 *
 * Uses these globals: serverEvents, activeEvent, activeLayers.
 *
 * This file REPLACES two existing functions (see the bottom section):
 *   drawCachedTilesOnMap()  and  updatePunchedHoleTile(tileKey)
 * Delete the old definitions, or whichever script loads last will win.
 *
 * Stacking order, bottom to top: base (0), then events by ascending id.
 * Event layers only add pixels: a transparent texel in an event layer shows
 * whatever is underneath, so erasing on an event never punches the base.
 */

const EVENT_LAYER_PREFS_KEY = 'pixelmap.activeLayers.v1';
const EVENT_LAYER_ID_PREFIX = 'pixel-tiles-event-';
const EVENT_SYNC_TIMEOUT_MS = 30000;

/**
 * eventId -> {
 *   id,
 *   layer:    PixelTileLayer,
 *   cache:    Map<tileKey, { colorBitmap, userBitmap, timestamp }>,  // timestamp = local revision
 *   texState: Map<tileKey, { timestamp, viewMode, isGenerating }>
 * }
 * Same shape as { pixelTileLayer, tileImageCache, tileTextureState } for the base,
 * so the drawing and hole-punching code doesn't care which layer it's handling.
 */
const eventLayers = new Map();
const goneEventIds = new Set();   // got a 404 from the server; hidden until refreshEventLayers()
let eventTileRevision = 0;

let eventSyncWorker = null;
let eventSyncRequestId = 0;
const eventSyncWaiters = new Map(); // requestId -> resolve
let eventSyncInFlight = false;
let eventSyncQueued = null;         // 'partial' | 'full' | null

let layerPickerContainer = null;

// ------------------------------------------------------------------
// Small helpers
// ------------------------------------------------------------------

function normalizeEventId(v) {
    const n = Number(v);
    return Number.isInteger(n) && n > 0 ? n : 0;
}

function isBaseLayerVisible() {
    return activeLayers.includes(0);
}

/** Event ids that should currently be rendered, ascending. */
function getVisibleEventIds() {
    const selectable = new Set(getSelectableEvents().map(e => e.id));
    return [...new Set(activeLayers)]
        .filter(id => id > 0 && selectable.has(id))
        .sort((a, b) => a - b);
}

function orderedEventLayers() {
    return [...eventLayers.keys()].sort((a, b) => a - b).map(id => eventLayers.get(id));
}

function closeTileBitmaps(tiles) {
    for (const t of tiles || []) {
        if (t.colorBitmap) t.colorBitmap.close();
        if (t.userBitmap) t.userBitmap.close();
    }
}

let tileRedrawScheduled = false;
function scheduleTileRedraw() {
    if (tileRedrawScheduled) return;
    tileRedrawScheduled = true;
    requestAnimationFrame(() => {
        tileRedrawScheduled = false;
        drawCachedTilesOnMap();
    });
}

// ------------------------------------------------------------------
// Preferences
// ------------------------------------------------------------------

function loadLayerPrefs() {
    try {
        const raw = localStorage.getItem(EVENT_LAYER_PREFS_KEY);
        if (!raw) return;
        const arr = JSON.parse(raw);
        if (!Array.isArray(arr)) return;
        const clean = [...new Set(arr.map(Number).filter(n => Number.isInteger(n) && n >= 0))].sort((a, b) => a - b);
        activeLayers.length = 0;          // mutate in place: works whether activeLayers is let or const
        activeLayers.push(...clean);
    } catch (e) { /* storage unavailable: keep defaults */ }
}

function saveLayerPrefs() {
    try { localStorage.setItem(EVENT_LAYER_PREFS_KEY, JSON.stringify(activeLayers)); } catch (e) { /* ignore */ }
}

// ------------------------------------------------------------------
// Public API
// ------------------------------------------------------------------

/** Call once after `map` and `pixelTileLayer` exist. */
function initEventLayers(pickerContainer = document.getElementById('layerPickerList')) {
    loadLayerPrefs();
    reconcileEventLayers();
    if (pickerContainer) renderLayerPicker(pickerContainer);
    setupLayerPickerButton();
    syncEventLayers('partial');
}

/** Call whenever serverEvents is reloaded (state changes, new event, etc.). */
function refreshEventLayers() {
    goneEventIds.clear();
    reconcileEventLayers();
    refreshLayerPicker();
    drawCachedTilesOnMap();
    syncEventLayers('partial');
}

/** Show or hide a layer (0 = base). */
function setLayerVisible(layerId, visible) {
    const id = Number(layerId);
    const i = activeLayers.indexOf(id);
    if (visible && i < 0) activeLayers.push(id);
    if (!visible && i >= 0) activeLayers.splice(i, 1);
    activeLayers.sort((a, b) => a - b);

    saveLayerPrefs();
    reconcileEventLayers();
    refreshLayerPicker();
    drawCachedTilesOnMap();
    // A newly shown event layer has an empty worker cache, so 'partial'
    // already asks for all of its tiles with timestamp 0.
    if (visible && id > 0) syncEventLayers('partial');
}

/**
 * Call wherever activeEvent changes, passing the OLD value.
 * Moves the queued-erase holes from the old target layer to the new one, and
 * makes sure the layer being painted on is visible.
 */
function onActiveEventChanged(prevEventId) {
    const prevId = normalizeEventId(prevEventId);
    const prev = prevId
        ? eventLayers.get(prevId)
        : { layer: pixelTileLayer, texState: tileTextureState };

    if (prev && prev.layer) {
        // Holes were only punched in the texture; force a clean re-upload.
        for (const tileKey of [...prev.layer.holes.keys()]) {
            const s = prev.texState.get(tileKey);
            if (s) s.timestamp = -1;
        }
        prev.layer.clearHoles();
    }

    const newId = normalizeEventId(activeEvent);
    if (!activeLayers.includes(newId)) {
        setLayerVisible(newId, true);      // you should see what you're painting on
    } else {
        refreshLayerPicker();
        drawCachedTilesOnMap();
    }

    // Re-punch the queue's erasures on the new target.
    const tileKeys = new Set();
    for (const p of queuedPixels.values()) {
        if (p.color !== '#00000000') continue;
        const tx = Math.floor(p.gridX / SYNC_TILE_SIZE) * SYNC_TILE_SIZE;
        const ty = Math.floor(p.gridY / SYNC_TILE_SIZE) * SYNC_TILE_SIZE;
        tileKeys.add(`${tx},${ty}`);
    }
    for (const k of tileKeys) updatePunchedHoleTile(k);
}

// ------------------------------------------------------------------
// Layer lifecycle
// ------------------------------------------------------------------

function reconcileEventLayers() {
    const want = new Set(getVisibleEventIds());

    for (const id of [...eventLayers.keys()]) {
        if (!want.has(id)) destroyEventLayer(id);
    }
    for (const id of want) {
        if (!eventLayers.has(id)) {
            eventLayers.set(id, {
                id,
                layer: new PixelTileLayer(EVENT_LAYER_ID_PREFIX + id),
                cache: new Map(),
                texState: new Map()
            });
        }
    }

    // Hiding the base frees its GPU textures; the data in tileImageCache stays,
    // and base syncing keeps running, so re-enabling is instant.
    if (!isBaseLayerVisible() && pixelTileLayer) {
        pixelTileLayer.clear();
        tileTextureState.clear();
    }

    ensureEventSyncWorker().postMessage({ type: 'retain-only', eventIds: [...want] });
}

function destroyEventLayer(id) {
    const st = eventLayers.get(id);
    if (!st) return;

    if (map && map.getLayer(st.layer.id)) map.removeLayer(st.layer.id); // onRemove frees textures
    else st.layer.clear();

    for (const e of st.cache.values()) {
        if (e.colorBitmap) e.colorBitmap.close();
        if (e.userBitmap) e.userBitmap.close();
    }
    st.cache.clear();
    st.texState.clear();
    eventLayers.delete(id);
}

function ensureLayerOnMap(layer, texState) {
    // Custom layers are dropped by setStyle -> re-add
    if (!map.getLayer(layer.id)) {
        layer.clear();
        texState.clear();
        map.addLayer(layer);
    }
}

function restackPixelLayers(eventStates) {
    // Each moveLayer() puts the layer on top, so this yields
    // base < event 1 < event 2 < ... at the top of the style.
    if (map.getLayer(pixelTileLayer.id)) map.moveLayer(pixelTileLayer.id);
    for (const st of eventStates) {
        if (map.getLayer(st.layer.id)) map.moveLayer(st.layer.id);
    }
    // Queued / ghost pixels are canvas overlays above the map element,
    // so they're always above every placed layer.
}

// ------------------------------------------------------------------
// Sync
// ------------------------------------------------------------------

function ensureEventSyncWorker() {
    if (eventSyncWorker) return eventSyncWorker;

    const w = new Worker('/js/event-sync-worker.js');

    w.onmessage = (ev) => {
        const msg = ev.data;
        if (!msg || msg.type === 'log') return;
        if (msg.type !== 'sync-result') return;

        // Always apply, even if the waiter timed out: the worker has already
        // committed these tiles to its cache and won't send them again.
        applyEventSyncResult(msg);

        const resolve = eventSyncWaiters.get(msg.requestId);
        if (resolve) {
            eventSyncWaiters.delete(msg.requestId);
            resolve(msg);
        }
    };

    w.onerror = (err) => {
        console.error('Event sync worker error:', err);
        for (const resolve of eventSyncWaiters.values()) resolve(null);
        eventSyncWaiters.clear();
        w.terminate();
        if (eventSyncWorker === w) eventSyncWorker = null;
        // The next worker starts with an empty cache, so every tile is refetched
        // with timestamp 0 and replaces what the main thread holds.
    };

    eventSyncWorker = w;
    return w;
}

function requestEventSync(payload) {
    const worker = ensureEventSyncWorker();
    const requestId = ++eventSyncRequestId;
    return new Promise((resolve) => {
        eventSyncWaiters.set(requestId, resolve);
        setTimeout(() => {
            if (eventSyncWaiters.delete(requestId)) resolve(null); // release the lock; late result is still applied
        }, EVENT_SYNC_TIMEOUT_MS);
        worker.postMessage({ ...payload, requestId });
    });
}

/** Same 3x3 tile grid around the map centre as synchronize(). */
function getSyncTileOrigins() {
    const center = map.getCenter();
    const merc = turf.toMercator([center.lng, center.lat]);
    const cgx = Math.round(merc[0] / gridSize);
    const cgy = Math.round(merc[1] / gridSize);
    const ctx = Math.floor(cgx / SYNC_TILE_SIZE) * SYNC_TILE_SIZE;
    const cty = Math.floor(cgy / SYNC_TILE_SIZE) * SYNC_TILE_SIZE;

    const origins = [];
    for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
            origins.push({ x: ctx + i * SYNC_TILE_SIZE, y: cty + j * SYNC_TILE_SIZE });
        }
    }
    return origins;
}

/**
 * Has its own lock, separate from the base layer's isSyncing.
 * 'partial' = only tiles never fetched; 'full' = also delta-poll cached tiles.
 */
async function syncEventLayers(syncType = 'partial') {
    if (!isPageVisible || !map || map.getZoom() < minZoom) return;

    const eventIds = [...eventLayers.keys()];
    if (eventIds.length === 0) return;

    if (eventSyncInFlight) {
        if (syncType === 'full' || !eventSyncQueued) eventSyncQueued = syncType;
        return;
    }

    eventSyncInFlight = true;
    try {
        await requestEventSync({
            type: 'sync',
            eventIds,
            origins: getSyncTileOrigins(),
            mode: syncType,
            tileSize: SYNC_TILE_SIZE   // must equal EventTileSize on the server
        });
    } catch (err) {
        console.error('Event layer sync failed:', err);
    } finally {
        eventSyncInFlight = false;
        if (eventSyncQueued) {
            const next = eventSyncQueued;
            eventSyncQueued = null;
            syncEventLayers(next);
        }
    }
}

function applyEventSyncResult(msg) {
    if (msg.error) console.warn('Event sync error:', msg.error);
    let goneChanged = false;

    for (const r of msg.results || []) {
        const st = eventLayers.get(r.eventId);
        if (!st) { closeTileBitmaps(r.tiles); continue; } // layer was hidden mid-flight

        if (!r.ok) {
            if (r.gone) { goneEventIds.add(r.eventId); goneChanged = true; }
            else if (r.error !== 'dropped') console.warn(`Event ${r.eventId} sync failed:`, r.error);
            closeTileBitmaps(r.tiles);
            continue;
        }

        for (const key of r.evicted || []) {
            const e = st.cache.get(key);
            if (e) {
                if (e.colorBitmap) e.colorBitmap.close();
                if (e.userBitmap) e.userBitmap.close();
                st.cache.delete(key);
            }
            st.layer.removeTile(key);
            st.texState.delete(key);
        }

        for (const t of r.tiles || []) {
            const old = st.cache.get(t.key);
            if (old) {
                // Safe: queued generation tasks re-read the cache when they run.
                if (old.colorBitmap) old.colorBitmap.close();
                if (old.userBitmap) old.userBitmap.close();
            }
            st.cache.set(t.key, {
                colorBitmap: t.colorBitmap,
                userBitmap: t.userBitmap,
                timestamp: ++eventTileRevision
            });
        }
    }

    if (goneChanged) {
        reconcileEventLayers();
        refreshLayerPicker();
    }
    scheduleTileRedraw();
}

// ------------------------------------------------------------------
// Drawing
// ------------------------------------------------------------------

function getBufferedMapBounds() {
    const MIN_BUFFER_METERS = 7 * SYNC_TILE_SIZE * gridSize;

    const mapBounds = map.getBounds();
    const swMerc = turf.toMercator(mapBounds.getSouthWest().toArray());
    const neMerc = turf.toMercator(mapBounds.getNorthEast().toArray());
    const mercWidth = neMerc[0] - swMerc[0];
    const mercHeight = neMerc[1] - swMerc[1];
    const centerMerc = turf.toMercator(map.getCenter().toArray());

    const w = Math.max(mercWidth * 2, MIN_BUFFER_METERS);
    const h = Math.max(mercHeight * 2, MIN_BUFFER_METERS);

    return new maplibregl.LngLatBounds(
        turf.toWgs84([centerMerc[0] - w / 2, centerMerc[1] - h / 2]),
        turf.toWgs84([centerMerc[0] + w / 2, centerMerc[1] + h / 2])
    );
}

/** Generic version of the old per-tile loop; works for the base or any event layer. */
function drawLayerTiles(layer, cache, texState, bb) {
    for (const [tileKey, entry] of cache.entries()) {
        if (!entry.colorBitmap || !entry.userBitmap) continue;

        const tileCoords = getTileMercatorCoordinates(tileKey);
        const tb = new maplibregl.LngLatBounds(tileCoords[0], tileCoords[2]);
        const isOutside = bb.getWest() > tb.getEast() || bb.getEast() < tb.getWest() ||
            bb.getSouth() > tb.getNorth() || bb.getNorth() < tb.getSouth();

        if (isOutside) {
            layer.removeTile(tileKey);
            texState.delete(tileKey);
            continue;
        }

        const state = texState.get(tileKey);
        const needsUpdate = !state || !layer.hasTile(tileKey) ||
            state.timestamp !== entry.timestamp ||
            state.viewMode !== isUserViewEnabled;
        if (!needsUpdate) continue;
        if (state && state.isGenerating) continue;

        const version = entry.timestamp;
        const viewMode = isUserViewEnabled;
        const job = { timestamp: version, viewMode, isGenerating: true };
        texState.set(tileKey, job);

        generationTaskQueue.push(async () => {
            let temp = null;
            try {
                if (texState.get(tileKey) !== job) return; // superseded / scrolled away / layer hidden

                // Re-read at run time: the bitmaps captured when this was queued
                // may have been closed and replaced by a newer sync since.
                const cur = cache.get(tileKey);
                if (!cur || cur.timestamp !== version || !cur.colorBitmap || !cur.userBitmap || !layer.gl) {
                    texState.delete(tileKey);
                    scheduleTileRedraw();
                    return;
                }

                let source = cur.colorBitmap;
                if (viewMode) {
                    temp = await generateUserViewBitmap(cur.userBitmap);
                    source = temp;
                }
                layer.setTile(tileKey, source, tileCoords); // re-applies holes
                job.isGenerating = false;
            } catch (err) {
                console.error(`Failed to upload texture for ${layer.id} tile ${tileKey}:`, err);
                if (texState.get(tileKey) === job) texState.delete(tileKey);
            } finally {
                if (temp) temp.close();
            }
        });
        processGenerationQueue();
    }
}

function drawCachedTilesOnMap() {
    if (!map || !pixelTileLayer) return;
    if (map.getZoom() < minZoom) return;

    const events = orderedEventLayers();

    ensureLayerOnMap(pixelTileLayer, tileTextureState);
    for (const st of events) ensureLayerOnMap(st.layer, st.texState);
    restackPixelLayers(events);

    for (const st of events) st.layer.passive = true;
    pixelTileLayer.overlays = events.map(st => st.layer); // bottom -> top

    const bounds = getBufferedMapBounds();

    if (isBaseLayerVisible()) {
        drawLayerTiles(pixelTileLayer, tileImageCache, tileTextureState, bounds);
    }
    for (const st of events) {
        drawLayerTiles(st.layer, st.cache, st.texState, bounds);
    }
}

/** Layer that queued pixels are going to: base when activeEvent is 0/null/''. */
function getPaintTarget() {
    const id = normalizeEventId(activeEvent);
    if (!id) return { layer: pixelTileLayer, cache: tileImageCache, texState: tileTextureState };
    return eventLayers.get(id) || null;
}

function updatePunchedHoleTile(tileKey) {
    if (!map) return;
    const target = getPaintTarget();
    if (!target || !target.layer) return;
    const { layer, cache, texState } = target;

    const entry = cache.get(tileKey);
    // Event tile with nothing on it: erasing there is invisible anyway.
    if (!entry || !entry.colorBitmap) return;

    const [originXStr, originYStr] = tileKey.split(',');
    const tileOriginX = parseInt(originXStr, 10);
    const tileOriginY = parseInt(originYStr, 10);
    const width = entry.colorBitmap.width;
    const height = entry.colorBitmap.height;

    // 1. What SHOULD be punched, per the current queue
    const desired = new Set();
    for (const pixel of queuedPixels.values()) {
        if (pixel.color !== '#00000000') continue;
        const localX = pixel.gridX - tileOriginX;
        const localY = pixel.gridY - tileOriginY;
        if (localX >= 0 && localX < width && localY >= 0 && localY < height) {
            desired.add(localX + ',' + localY);
        }
    }

    // 2. Diff against what IS punched
    const applied = layer.getHoles(tileKey);
    const toAdd = [];
    for (const k of desired) if (!applied.has(k)) toAdd.push(k);
    const toRemove = [];
    for (const k of applied) if (!desired.has(k)) toRemove.push(k);
    if (toAdd.length === 0 && toRemove.length === 0) return;

    const parse = (k) => {
        const i = k.indexOf(',');
        return [+k.slice(0, i), +k.slice(i + 1)];
    };

    // 3. Punch new holes
    for (const k of toAdd) {
        const [x, y] = parse(k);
        layer.addHole(tileKey, x, y);
    }

    // 4. Restore un-erased pixels
    if (toRemove.length > 0) {
        if (isUserViewEnabled) {
            for (const k of toRemove) {
                const [x, y] = parse(k);
                layer.removeHole(tileKey, x, y);
            }
            const st = texState.get(tileKey);
            if (st) st.timestamp = -1; // force a clean re-upload
            drawCachedTilesOnMap();
        } else {
            for (const k of toRemove) {
                const [x, y] = parse(k);
                layer.removeHole(tileKey, x, y);
                layer.setTexel(tileKey, x, y, sampleBitmapTexel(entry.colorBitmap, x, y));
            }
        }
    }
}
