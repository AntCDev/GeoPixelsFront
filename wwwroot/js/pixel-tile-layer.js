// pixel-tile-layer.js
//
// Change summary vs. previous version:
//  - The base layer now composites itself + all event layers ("overlays")
//    PER TEXEL, and only then applies the 1px anti-aliasing. This removes the
//    seam/grid that appeared where an event-layer pixel abutted a base-layer
//    pixel (two independent 50% AA edges only cover 75%).
//  - Event layers are marked `passive`: they own textures (setTile / setTexel /
//    holes all still work) but don't draw themselves.
//  - Textures use NEAREST; the shader does the bilinear blend manually after
//    compositing.
//
// Wiring (in drawCachedTilesOnMap, after restackPixelLayers):
//     for (const st of events) st.layer.passive = true;
//     pixelTileLayer.overlays = events.map(st => st.layer);   // bottom -> top
//
// Assumes all layers share tile keys AND texel resolution per tile.

const HOLE_TEXEL = new Uint8Array([0, 0, 0, 0]);
const MAX_COMPOSITE_LAYERS = 4; // base + up to 3 event layers (must match shader)

const PIXEL_TILE_VERT = `
attribute vec2 a_pos;   // unit quad (0..1), placed via u_matrix
attribute vec2 a_uv;
uniform mat4 u_matrix;
varying vec2 v_uv;
void main() {
    v_uv = a_uv;
    gl_Position = u_matrix * vec4(a_pos, 0.0, 1.0);
}
`;

const PIXEL_TILE_FRAG = `
precision highp float;

// bottom -> top. Unused slots are bound to a 1x1 transparent texture.
uniform sampler2D u_tex0;
uniform sampler2D u_tex1;
uniform sampler2D u_tex2;
uniform sampler2D u_tex3;

uniform vec2  u_texSize;         // texture size in texels
uniform float u_texelsPerPixel;  // how many texels one *device* pixel covers
uniform float u_softness;        // 0 = hard nearest, 1 = natural, >1 = softer
uniform float u_opacity;

varying vec2 v_uv;

// premultiplied "over"
vec4 over(vec4 top, vec4 bottom) { return top + bottom * (1.0 - top.a); }

// Composite all layers at ONE texel (integer texel index).
vec4 compositeAt(vec2 texel) {
    vec2 uv = (texel + 0.5) / u_texSize;
    vec4 c = texture2D(u_tex0, uv);
    c = over(texture2D(u_tex1, uv), c);
    c = over(texture2D(u_tex2, uv), c);
    c = over(texture2D(u_tex3, uv), c);
    return c;
}

void main() {
    vec2 p = v_uv * u_texSize;          // texel space

    // nearest texel border ("seam")
    vec2 seam = floor(p + 0.5);

    // width of the blend band, in texels (one device pixel by default)
    vec2 w = max(vec2(u_texelsPerPixel * u_softness), vec2(1e-6));

    // 0 = fully the texel before the seam, 1 = fully the texel after it.
    // Same curve the old shader got from hardware LINEAR + snapping.
    vec2 t = clamp((p - seam) / w, vec2(-0.5), vec2(0.5)) + 0.5;

    vec2 lo = clamp(seam - 1.0, vec2(0.0), u_texSize - 1.0);
    vec2 hi = clamp(seam,       vec2(0.0), u_texSize - 1.0);

    // composite first, filter second -> no seams between layers
    vec4 c00 = compositeAt(lo);
    vec4 c10 = compositeAt(vec2(hi.x, lo.y));
    vec4 c01 = compositeAt(vec2(lo.x, hi.y));
    vec4 c11 = compositeAt(hi);

    gl_FragColor = mix(mix(c00, c10, t.x), mix(c01, c11, t.x), t.y) * u_opacity;
}
`;

class PixelTileLayer {
    constructor(id = 'pixel-tiles') {
        this.id = id;
        this.type = 'custom';
        this.renderingMode = '2d';

        this.map = null;
        this.gl = null;
        this.program = null;

        // tileKey -> { tex, w, h, west, east, north, south, ox, oy, sx, sy, verts }
        this.tiles = new Map();

        // tileKey -> Set<"x,y">
        this.holes = new Map();

        // compositing
        this.overlays = [];   // PixelTileLayers composited on top of this one (bottom -> top)
        this.passive = false; // true = holds textures only; another layer draws them

        // tunables
        this.softness = 1.0;
        this.opacity = 1.0;
        this.maxSoftTexels = 4.0; // clamp so extreme zoom-out doesn't smear
    }

    // ---------- lifecycle ----------

    onAdd(map, gl) {
        this.map = map;
        this.gl = gl;
        this.isWebGL2 = (typeof WebGL2RenderingContext !== 'undefined') &&
            (gl instanceof WebGL2RenderingContext);

        const compile = (type, src) => {
            const s = gl.createShader(type);
            gl.shaderSource(s, src);
            gl.compileShader(s);
            if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
                throw new Error('PixelTileLayer shader: ' + gl.getShaderInfoLog(s));
            }
            return s;
        };

        const vs = compile(gl.VERTEX_SHADER, PIXEL_TILE_VERT);
        const fs = compile(gl.FRAGMENT_SHADER, PIXEL_TILE_FRAG);

        this.program = gl.createProgram();
        gl.attachShader(this.program, vs);
        gl.attachShader(this.program, fs);
        gl.linkProgram(this.program);
        if (!gl.getProgramParameter(this.program, gl.LINK_STATUS)) {
            throw new Error('PixelTileLayer link: ' + gl.getProgramInfoLog(this.program));
        }
        gl.deleteShader(vs);
        gl.deleteShader(fs);

        this.aPos = gl.getAttribLocation(this.program, 'a_pos');
        this.aUv = gl.getAttribLocation(this.program, 'a_uv');
        this.uMatrix = gl.getUniformLocation(this.program, 'u_matrix');
        this.uTexs = [];
        for (let i = 0; i < MAX_COMPOSITE_LAYERS; i++) {
            this.uTexs.push(gl.getUniformLocation(this.program, 'u_tex' + i));
        }
        this.uTexSize = gl.getUniformLocation(this.program, 'u_texSize');
        this.uTexels = gl.getUniformLocation(this.program, 'u_texelsPerPixel');
        this.uSoftness = gl.getUniformLocation(this.program, 'u_softness');
        this.uOpacity = gl.getUniformLocation(this.program, 'u_opacity');

        // static unit quad, triangle strip: TL, BL, TR, BR (v flipped)
        this.buffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, 1, 0, 1, 0, 0, 1, 0, 1, 1, 1, 1, 1, 0]), gl.STATIC_DRAW);

        // 1x1 transparent texture for empty composite slots
        this.emptyTex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, this.emptyTex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, HOLE_TEXEL);
        this._setTexParams(gl);
    }

    onRemove(map, gl) {
        for (const t of this.tiles.values()) gl.deleteTexture(t.tex);
        this.tiles.clear();
        if (this.buffer) gl.deleteBuffer(this.buffer);
        if (this.emptyTex) gl.deleteTexture(this.emptyTex);
        if (this.program) gl.deleteProgram(this.program);
        this.buffer = null;
        this.emptyTex = null;
        this.program = null;
        this.gl = null;
    }

    _setTexParams(gl) {
        // NEAREST: the shader fetches exact texel centres and blends manually
        // AFTER compositing the layers.
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    }

    // ---------- tile management ----------

    /**
     * Upload / replace a tile.
     * @param {string} tileKey
     * @param {ImageBitmap|HTMLCanvasElement|OffscreenCanvas} source
     * @param {Array<[number,number]>} lngLatCorners the 4 corners (any order)
     */
    setTile(tileKey, source, lngLatCorners) {
        const gl = this.gl;
        if (!gl) return; // layer not added yet

        let entry = this.tiles.get(tileKey);
        if (!entry) {
            entry = { tex: gl.createTexture(), w: 0, h: 0 };
            this.tiles.set(tileKey, entry);
        }

        gl.bindTexture(gl.TEXTURE_2D, entry.tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        this._setTexParams(gl);

        entry.w = source.width;
        entry.h = source.height;
        entry.key = tileKey;
        this._setGeometry(entry, lngLatCorners);
        this._applyHoles(entry);

        if (this.map) this.map.triggerRepaint();
    }

    hasTile(tileKey) { return this.tiles.has(tileKey); }

    removeTile(tileKey) {
        const entry = this.tiles.get(tileKey);
        if (!entry) return;
        if (this.gl) this.gl.deleteTexture(entry.tex);
        this.tiles.delete(tileKey);
        if (this.map) this.map.triggerRepaint();
    }

    clear() {
        for (const k of [...this.tiles.keys()]) this.removeTile(k);
    }

    // ---------- render ----------

    render(gl, args) {
        if (this.passive || !this.program) return;

        // bottom -> top: this layer, then its overlays (only ones with live GL)
        const layers = [this];
        for (const l of this.overlays) {
            if (l && l !== this && l.gl === gl) layers.push(l);
        }
        if (layers.length > MAX_COMPOSITE_LAYERS) {
            if (!this._warnedMax) {
                console.warn(`PixelTileLayer: ${layers.length} layers, only ${MAX_COMPOSITE_LAYERS} composited`);
                this._warnedMax = true;
            }
            layers.length = MAX_COMPOSITE_LAYERS;
        }

        // union of tile keys across all layers (base may be hidden/empty)
        const keys = this._keys || (this._keys = new Set());
        keys.clear();
        for (const l of layers) for (const k of l.tiles.keys()) keys.add(k);
        if (keys.size === 0) return;

        const raw = (args && args.defaultProjectionData)
            ? args.defaultProjectionData.mainMatrix
            : args;

        // widen to f64 once per frame
        const m = this._m64 || (this._m64 = new Float64Array(16));
        for (let i = 0; i < 16; i++) m[i] = raw[i];

        const out = this._out || (this._out = new Float64Array(16));
        const outF = this._outF || (this._outF = new Float32Array(16));

        const vpWidth = gl.drawingBufferWidth;

        gl.useProgram(this.program);
        for (let i = 0; i < MAX_COMPOSITE_LAYERS; i++) gl.uniform1i(this.uTexs[i], i);
        gl.uniform1f(this.uOpacity, this.opacity);
        gl.uniform1f(this.uSoftness, this.softness);

        gl.disable(gl.DEPTH_TEST);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // premultiplied

        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.enableVertexAttribArray(this.aPos);
        gl.enableVertexAttribArray(this.aUv);
        gl.vertexAttribPointer(this.aPos, 2, gl.FLOAT, false, 16, 0);
        gl.vertexAttribPointer(this.aUv, 2, gl.FLOAT, false, 16, 8);

        for (const key of keys) {
            // bind every slot; first existing entry supplies geometry + size
            let geo = null;
            for (let i = 0; i < MAX_COMPOSITE_LAYERS; i++) {
                const e = i < layers.length ? layers[i].tiles.get(key) : null;
                gl.activeTexture(gl.TEXTURE0 + i);
                gl.bindTexture(gl.TEXTURE_2D, e ? e.tex : this.emptyTex);
                if (e && !geo && e.verts) geo = e;
            }
            if (!geo) continue;

            // out = m * translate(ox, oy) * scale(sx, sy), all in f64
            for (let r = 0; r < 4; r++) {
                const c0 = m[r], c1 = m[4 + r], c2 = m[8 + r], c3 = m[12 + r];
                out[r] = c0 * geo.sx;
                out[4 + r] = c1 * geo.sy;
                out[8 + r] = c2;
                out[12 + r] = c0 * geo.ox + c1 * geo.oy + c3;
            }
            for (let i = 0; i < 16; i++) outF[i] = out[i];

            // width of the tile's top edge, in device pixels
            const x0 = (out[12]) / (out[15]);
            const x1 = (out[0] + out[12]) / (out[3] + out[15]);
            const tileScreenPx = Math.abs(x1 - x0) * 0.5 * vpWidth;
            if (!(tileScreenPx > 0)) continue;

            const pxPerTexel = tileScreenPx / geo.w;
            const texelsPerPixel = Math.min(1 / pxPerTexel, this.maxSoftTexels);

            gl.uniformMatrix4fv(this.uMatrix, false, outF);
            gl.uniform2f(this.uTexSize, geo.w, geo.h);
            gl.uniform1f(this.uTexels, texelsPerPixel);

            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }

        gl.activeTexture(gl.TEXTURE0); // leave MapLibre on unit 0
    }

    // ---------- holes / texel edits ----------

    getHoles(tileKey) {
        let s = this.holes.get(tileKey);
        if (!s) { s = new Set(); this.holes.set(tileKey, s); }
        return s;
    }

    /**
     * Write a single texel. rgba must be PREMULTIPLIED — the
     * UNPACK_PREMULTIPLY_ALPHA_WEBGL flag does not apply to ArrayBufferView
     * uploads, only to DOM/ImageBitmap sources.
     */
    setTexel(tileKey, x, y, rgba) {
        const gl = this.gl;
        const e = this.tiles.get(tileKey);
        if (!gl || !e || !e.tex) return false;               // texture not resident
        if (x < 0 || y < 0 || x >= e.w || y >= e.h) return false;

        gl.bindTexture(gl.TEXTURE_2D, e.tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
        if (this.map) this.map.triggerRepaint();
        return true;
    }

    /** Register a hole and punch it. Un-registering does NOT restore the
     *  pixel — the caller owns the source image, so restoring is its job. */
    addHole(tileKey, x, y) {
        this.getHoles(tileKey).add(x + ',' + y);
        this.setTexel(tileKey, x, y, HOLE_TEXEL);
    }

    removeHole(tileKey, x, y) {
        const s = this.holes.get(tileKey);
        if (s) {
            s.delete(x + ',' + y);
            if (s.size === 0) this.holes.delete(tileKey);
        }
    }

    clearHoles(tileKey) {
        if (tileKey === undefined) this.holes.clear();
        else this.holes.delete(tileKey);
    }

    _applyHoles(entry) {
        const s = this.holes.get(entry.key);
        if (!s || s.size === 0) return;

        const gl = this.gl;
        gl.bindTexture(gl.TEXTURE_2D, entry.tex);
        for (const k of s) {
            const i = k.indexOf(',');
            const x = +k.slice(0, i);
            const y = +k.slice(i + 1);
            if (x < 0 || y < 0 || x >= entry.w || y >= entry.h) continue;
            gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, HOLE_TEXEL);
        }
    }

    readTile(tileKey) {
        const gl = this.gl;
        const e = this.tiles.get(tileKey);
        if (!gl || !e || !e.w || !e.h) return null;

        const prevFb = gl.getParameter(gl.FRAMEBUFFER_BINDING);
        const fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, e.tex, 0);

        let data = null;
        if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
            data = new Uint8Array(e.w * e.h * 4);
            gl.readPixels(0, 0, e.w, e.h, gl.RGBA, gl.UNSIGNED_BYTE, data);
        }

        // put MapLibre's state back exactly how we found it
        gl.bindFramebuffer(gl.FRAMEBUFFER, prevFb);
        gl.deleteFramebuffer(fb);

        return data && {
            data, w: e.w, h: e.h,
            west: e.west, east: e.east, south: e.south, north: e.north
        };
    }

    /**
     * Upload a tile from raw PREMULTIPLIED RGBA bytes (e.g. the output of readTile).
     * The premultiply flag stays off on purpose: the data is already premultiplied.
     */
    setTileRaw(tileKey, pixels, w, h, lngLatCorners) {
        const gl = this.gl;
        if (!gl) return;

        let entry = this.tiles.get(tileKey);
        if (!entry) {
            entry = { tex: gl.createTexture(), w: 0, h: 0 };
            this.tiles.set(tileKey, entry);
        }

        gl.bindTexture(gl.TEXTURE_2D, entry.tex);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        this._setTexParams(gl);

        entry.w = w;
        entry.h = h;
        entry.key = tileKey;
        this._setGeometry(entry, lngLatCorners);

        if (this.map) this.map.triggerRepaint();
    }

    _setGeometry(entry, lngLatCorners) {
        let west = Infinity, east = -Infinity, south = Infinity, north = -Infinity;
        for (const [lng, lat] of lngLatCorners) {
            west = Math.min(west, lng); east = Math.max(east, lng);
            south = Math.min(south, lat); north = Math.max(north, lat);
        }
        entry.west = west; entry.east = east; entry.south = south; entry.north = north;

        // local unit quad + double-precision placement, folded into the
        // matrix at draw time to dodge float32 precision loss at high zoom.
        const M = maplibregl.MercatorCoordinate;
        const a = M.fromLngLat({ lng: west, lat: north });
        const b = M.fromLngLat({ lng: east, lat: south });
        entry.ox = a.x;
        entry.oy = a.y;
        entry.sx = b.x - a.x;
        entry.sy = b.y - a.y;

        entry.verts = true; // geometry lives in the shared static quad buffer
    }
}
