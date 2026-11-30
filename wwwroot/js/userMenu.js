/* =====================================================================
   userMenu.js — User Menu (inspect / customize) + Decoration Shop
   ---------------------------------------------------------------------
   Replaces the old hover-info panel. Defines the global functions
   showPixelUser(), hidePixelUser() and inspectPixel() keeps calling them unchanged.

   Uses these existing globals: userData, userID, tokenUser, pixelUser,
   currentSelectedKey, favoritedPixels, isBlockingFingerprint, showAlert,
   synchronize, currentUserPfpBlob, currentUserBannerBlob,
   toggleFavorite, sharePixelLocation, openReportForm
   ===================================================================== */

/* ---------------------------------------------------------------------
   Required: id, name, slug, price, currency
   Frontend-only extras:
     slot  : "pfpDeco" | "bannerDeco" | "pfpFx" | "bannerFx"  (one item equipped per slot)
     type  : "image"  -> /img/decorations/<slug>.webp
             "effect" -> pure CSS, `fx` picks the animation (snow | stars | sparkle | aurora)
     cls   : placement class for pfp images (see userMenu.css)
     head  : how far (fraction of pfp height) the item sticks out above the pfp
   --------------------------------------------------------------------- */
const DECORATIONS = [
    // Profile picture decorations
    { id: 1,  name: "Santa Hat",         slug: "santa-hat",         price: 15,    currency: "stars",        slot: "pfpDeco",    type: "image",  cls: "deco-hat",     head: 0.44 },
    { id: 2,  name: "Elf Hat",           slug: "elf-hat",           price: 20,    currency: "stars",        slot: "pfpDeco",    type: "image",  cls: "deco-hat",     head: 0.44 },
    { id: 3,  name: "Antlers",           slug: "antlers",           price: 20,    currency: "stars",        slot: "pfpDeco",    type: "image",  cls: "deco-antlers", head: 0.26 },
    { id: 4,  name: "Holly",             slug: "holly",             price: 25,    currency: "stars",        slot: "pfpDeco",    type: "image",  cls: "deco-holly",   head: 0.07 },
    { id: 5,  name: "Candy Cane Frame",  slug: "candy-cane-frame",  price: 7,     currency: "event_days",   slot: "pfpDeco",    type: "image",  cls: "deco-frame" },
    { id: 6,  name: "Golden Hat",        slug: "golden-hat",        price: 60,    currency: "stars",        slot: "pfpDeco",    type: "image",  cls: "deco-hat",     head: 0.44 },

    // Banner decorations (full-banner overlays, 128x64)
    { id: 7,  name: "Wreath",            slug: "wreath",            price: 25,    currency: "stars",        slot: "bannerDeco", type: "image" },
    { id: 8,  name: "String Lights",     slug: "string-lights",     price: 30,    currency: "stars",        slot: "bannerDeco", type: "image" },
    { id: 9,  name: "Icicles",           slug: "icicles",           price: 30,    currency: "stars",        slot: "bannerDeco", type: "image" },
    { id: 10, name: "Candy Cane Border", slug: "candy-cane-border", price: 14,    currency: "event_days",   slot: "bannerDeco", type: "image" },
    { id: 11, name: "Golden Wreath",     slug: "golden-wreath",     price: 90,    currency: "stars",        slot: "bannerDeco", type: "image" },

    // Profile picture effects (CSS only)
    { id: 12, name: "Flurry",            slug: "flurry",            price: 5000,  currency: "event_pixels", slot: "pfpFx",      type: "effect", fx: "snow" },
    { id: 13, name: "Sparkles",          slug: "sparkles",          price: 40,    currency: "stars",        slot: "pfpFx",      type: "effect", fx: "sparkle" },
    { id: 14, name: "Twinkle",           slug: "twinkle",           price: 40,    currency: "stars",        slot: "pfpFx",      type: "effect", fx: "stars" },

    // Banner effects (CSS only)
    { id: 15, name: "Snowfall",          slug: "snowfall",          price: 20000, currency: "event_pixels", slot: "bannerFx",   type: "effect", fx: "snow" },
    { id: 16, name: "Starry Night",      slug: "starry-night",      price: 60,    currency: "stars",        slot: "bannerFx",   type: "effect", fx: "stars" },
    { id: 17, name: "Golden Sparkles",   slug: "golden-sparkles",   price: 60,    currency: "stars",        slot: "bannerFx",   type: "effect", fx: "sparkle" },
    { id: 18, name: "Aurora",            slug: "aurora",            price: 80,    currency: "stars",        slot: "bannerFx",   type: "effect", fx: "aurora" },
];

const DECO_IMG_PATH = "/img/decorations/";
const DECO_SLOTS = ["pfpDeco", "pfpFx", "bannerDeco", "bannerFx"];
const DECO_SLOT_INFO = {
    pfpDeco:    { title: "Profile Picture Decorations", kind: "pfp" },
    pfpFx:      { title: "Profile Picture Effects",     kind: "pfp" },
    bannerDeco: { title: "Banner Decorations",          kind: "banner" },
    bannerFx:   { title: "Banner Effects",              kind: "banner" },
};
const DECO_BY_ID = new Map(DECORATIONS.map(d => [d.id, d]));
/** Events.Id these decorations belong to (used to find the right eventEnergy entry). */
const DECO_EVENT_ID = 1;

/* Currency keys match Customizations.Currency on the server.
   spent: false -> requirement only, the balance is checked but never deducted. */
const CURRENCIES = {
    stars:        { icon: "★",  label: "Stars",             spent: true  },
    event_pixels: { icon: "❄",  label: "event pixels",      spent: true  },
    event_days:   { icon: "📅", label: "active event days", spent: false },
};

/* =====================================================================
   Helpers
   ===================================================================== */
function umEsc(s) {
    return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
function umNotify(title, msg) {
    if (typeof showAlert === "function") showAlert(title, msg); else alert(`${title}: ${msg}`);
}
function umStars()    { return (typeof userData !== "undefined" && userData?.eventStars?.stars) || 0; }
function umOwned()    { return new Set((typeof userData !== "undefined" && userData?.customizationsUnlocked) || []); }
function umSavedSet() { return (typeof userData !== "undefined" && userData?.customizationsSet) || []; }
function umEventEnergy() {
    const list = (typeof userData !== "undefined" && userData?.eventEnergy) || [];
    return list.find(e => e.eventId === DECO_EVENT_ID) || null;
}
/** Current balance for a currency key. */
function umBalance(currency) {
    switch (currency) {
        case "stars":        return umStars();
        case "event_pixels": return umEventEnergy()?.pixels || 0;
        case "event_days":   return umEventEnergy()?.activeDays || 0;
        default:             return 0;
    }
}
function umCanAfford(d) { return umBalance(d.currency) >= d.price; }
function umPrice(d) {
    const c = CURRENCIES[d.currency];
    const n = Number(d.price).toLocaleString();
    if (d.currency === "event_days") return `${c.icon} ${n} days`;
    return `${c?.icon || ""} ${n}`.trim();
}
/** "Not enough" message, phrased as a requirement for non-spent currencies. */
function umShortfallMsg(d) {
    const c = CURRENCIES[d.currency] || { label: d.currency, spent: true };
    const have = umBalance(d.currency).toLocaleString(), need = Number(d.price).toLocaleString();
    return c.spent
        ? `${d.name} costs ${need} ${c.label}, you have ${have}.`
        : `${d.name} requires ${need} ${c.label}, you have ${have}.`;
}

async function umCopy(text, btn) {
    try { await navigator.clipboard.writeText(text); } catch { return; }
    if (!btn) return;
    const label = btn.querySelector("span");
    if (label) { const old = label.textContent; label.textContent = "Copied"; setTimeout(() => label.textContent = old, 1200); }
    else { btn.classList.add("text-green-600"); setTimeout(() => btn.classList.remove("text-green-600"), 1200); }
}

/** customizationsSet [ids] -> { pfpDeco: item|null, ... } (later ids win on slot conflicts) */
function umSlotsFromSet(ids) {
    const out = { pfpDeco: null, pfpFx: null, bannerDeco: null, bannerFx: null };
    for (const id of ids || []) {
        const d = DECO_BY_ID.get(Number(id));
        if (d) out[d.slot] = d;
    }
    return out;
}

const _umBlobUrls = new WeakMap();
function umBlobUrl(blob) {
    if (!blob) return null;
    if (!_umBlobUrls.has(blob)) _umBlobUrls.set(blob, URL.createObjectURL(blob));
    return _umBlobUrls.get(blob);
}

/* =====================================================================
   Rendering: effects, slots, strips
   ===================================================================== */
function umRng(seed) { return () => (seed = (seed * 16807) % 2147483647) / 2147483647; }

function umFxLayer(type, kind) {
    if (!type) return "";
    const r = umRng(kind === "pfp" ? 11 : 29);
    const n = ({ snow: 14, stars: 10, sparkle: 6, aurora: 0 }[type] || 0) * (kind === "pfp" ? 1 : 2);
    let parts = "";
    for (let i = 0; i < n; i++) {
        const left = (r() * 94 + 2).toFixed(1), top = (r() * (type === "stars" ? 55 : 90) + 3).toFixed(1);
        if (type === "snow") {
            const d = (5 + r() * 5).toFixed(1);
            parts += `<i class="${r() < .25 ? "big" : ""}" style="left:${left}%;--d:${d}s;--delay:-${(r() * d).toFixed(1)}s"></i>`;
        } else {
            const d = (type === "stars" ? 3 + r() * 4 : 1.6 + r() * 1.6).toFixed(1);
            parts += `<i class="${type === "stars" && r() < .4 ? "dot" : ""}" style="left:${left}%;top:${top}%;--d:${d}s;--delay:-${(r() * d).toFixed(1)}s"></i>`;
        }
    }
    return `<div class="fx fx-${type}">${parts}</div>`;
}

/** One pfp or banner slot: base image + effect + decoration overlay. */
function umSlotHTML(kind, src, deco, fx, rounded) {
    const decoSrc = deco && deco.type === "image" ? `${DECO_IMG_PATH}${deco.slug}.webp` : null;
    const isFrame = kind === "banner" || deco?.cls === "deco-frame";
    return `
        <div class="w-full h-full overflow-hidden ${rounded} um-slot-bg relative">
            ${src ? `<img src="${umEsc(src)}" alt="" class="w-full h-full object-cover pixel-perfect" onerror="this.remove()">` : ""}
            ${fx ? umFxLayer(fx.fx, kind) : ""}
            ${decoSrc && isFrame ? `<img src="${decoSrc}" alt="" class="deco-layer deco-frame pixel-perfect">` : ""}
        </div>
        ${decoSrc && !isFrame ? `<img src="${decoSrc}" alt="" class="deco-layer ${deco.cls || ""} pixel-perfect">` : ""}`;
}

/** Render a [data-strip] element. slots = output of umSlotsFromSet. */
function umRenderStrip(stripEl, pfpSrc, bannerSrc, slots) {
    stripEl.querySelector('[data-slot="pfp"]').innerHTML    = umSlotHTML("pfp", pfpSrc, slots.pfpDeco, slots.pfpFx, "rounded-l-[11px]");
    stripEl.querySelector('[data-slot="banner"]').innerHTML = umSlotHTML("banner", bannerSrc, slots.bannerDeco, slots.bannerFx, "rounded-r-[11px]");
    // Reserve headroom so tall pfp decorations never clip (pfp is 1/3 of strip width)
    const head = slots.pfpDeco?.head || 0;
    stripEl.style.paddingTop = `calc(${(head / 3 * 100).toFixed(2)}% + .5rem)`;
}

/** Image URLs for the logged-in user's own pfp/banner. */
let _umOwnCacheBuster = Date.now();
function umOwnVisualSrc(kind) {
    if (typeof userData === "undefined" || !userData) return null;
    const lvl = kind === "pfp" ? (userData.ProfileLevel || 0) : (userData.BannersLevel || 0);
    if (!lvl) return null;
    const blob = kind === "pfp"
        ? (typeof currentUserPfpBlob !== "undefined" ? currentUserPfpBlob : null)
        : (typeof currentUserBannerBlob !== "undefined" ? currentUserBannerBlob : null);
    if (blob) return umBlobUrl(blob);
    const slot = kind === "pfp" ? (userData.activePfp ?? 0) : (userData.activeBanner ?? 0);
    return `/${kind === "pfp" ? "GetUserProfilePic" : "GetUserBanner"}/${userData.id}/${slot}?t=${_umOwnCacheBuster}`;
}

/* =====================================================================
   Overlay open / close / views
   ===================================================================== */
let _umCloseTimer = null;
let _umInspectIsOwn = false;

function umOpenOverlay() {
    const ov = document.getElementById("userMenuOverlay");
    clearTimeout(_umCloseTimer);
    ov.classList.remove("hidden");
    void ov.offsetWidth; // reflow so the transition runs
    ov.classList.remove("um-closed");
}

function showUserMenuView(view) {
    const ins = document.getElementById("umInspect");
    const cz = document.getElementById("umCustomize");
    ins.classList.toggle("hidden", view !== "inspect");
    ins.classList.toggle("flex", view === "inspect");
    cz.classList.toggle("hidden", view !== "customize");
    cz.classList.toggle("flex", view === "customize");
}

function hidePixelUser() {
    const ov = document.getElementById("userMenuOverlay");
    if (!ov) return;
    ov.classList.add("um-closed");
    clearTimeout(_umCloseTimer);
    _umCloseTimer = setTimeout(() => ov.classList.add("hidden"), 160);
    document.getElementById("buttonReport")?.classList.add("hidden");
}

/* =====================================================================
   INSPECT VIEW — replaces the old showPixelUser()
   ===================================================================== */
function showPixelUser(profile, key) {
    currentSelectedKey = key;

    const $ = id => document.getElementById(id);
    const strip = $("umInspectStrip");

    // ---- Reset ----
    $("pixelKey").textContent = key || "";
    $("pixelUser").textContent = "";
    $("pixelUserId").textContent = "";
    $("umGuildLine").classList.add("hidden");
    $("umGuildTagWrap").classList.add("hidden");
    $("guildTagContainer").innerHTML = "";
    $("userBadges").innerHTML = "";
    $("umSocialsGrid").innerHTML = "";
    $("socialsContainer").classList.add("hidden");
    ["umStatPixels", "umStatGuild", "umStatJoined", "umLevelBarWrap", "umPixelsEvent"].forEach(id => $(id).classList.add("hidden"));
    strip.classList.add("hidden");
    $("umStats").classList.remove("hidden");
    $("umEmptyState").classList.add("hidden");
    $("umCustomizeBtn").classList.add("hidden");
    $("buttonReport").classList.add("hidden");
    _umInspectIsOwn = false;

    if (profile) {
        pixelUser = profile;
        _umInspectIsOwn = typeof userData !== "undefined" && userData && profile.id === userData.id;
        $("umInspectTitle").textContent = _umInspectIsOwn ? "Your Profile" : "User Profile";

        // ---- Identity ----
        $("pixelUser").textContent = profile.name;
        $("pixelUserId").textContent = `#${profile.id}`;

        if (profile.guildTag) {
            $("guildTagContainer").innerHTML = profile.guildTag; // server-provided tag HTML (same as before)
            $("umGuildTagWrap").classList.remove("hidden");
        }
        if (profile.guildName) {
            const line = $("umGuildLine");
            line.innerHTML = `${profile.isGuildOwner ? "Captain" : "Member"} of <span class="font-semibold text-gray-700">${umEsc(profile.guildName)}</span>`;
            line.classList.remove("hidden");
            $("umGuildName").textContent = profile.guildName;
            $("umGuildRole").textContent = profile.isGuildOwner ? "Captain" : "Member";
            $("umStatGuild").classList.remove("hidden");
        } else if (profile.isGuildOwner) {
            $("umGuildLine").textContent = "Guild Captain";
            $("umGuildLine").classList.remove("hidden");
        }

        // ---- Visual strip ----
        const pickSlot = (active, slots) => {
            if (!Array.isArray(slots)) return active ?? 0;   // pfpSlots/bannerSlots missing -> trust active
            if (slots.length === 0) return null;
            return slots.includes(active) ? active : slots[0];
        };
        const t = Date.now();
        let pfpSrc = null, bannerSrc = null;
        if (profile.profileLevel > 0) {
            const i = pickSlot(profile.activePfp, profile.pfpSlots);
            if (i !== null) pfpSrc = `/GetUserProfilePic/${profile.id}/${i}?t=${t}`;
        }
        if (profile.bannersLevel > 0) {
            const i = pickSlot(profile.activeBanner, profile.bannerSlots);
            if (i !== null) bannerSrc = `/GetUserBanner/${profile.id}/${i}?t=${t}`;
        }
        const slots = umSlotsFromSet(profile.customizationsSet);
        if (pfpSrc || bannerSrc || Object.values(slots).some(Boolean)) {
            umRenderStrip(strip, pfpSrc, bannerSrc, slots);
            strip.classList.remove("hidden");
        }

        // ---- Badges (section hidden for now, still populated for later) ----
        const badges = [];
        if (profile.isGuildOwner) badges.push(`<span class="um-badge um-b-captain" title="Guild Captain">⚓ Captain</span>`);
        if (profile.moderator) badges.push(`<span class="um-badge um-b-mod" title="Moderator">🛡️ MOD</span>`);
        if (profile.punishmentState === "Banned") badges.push(`<span class="um-badge um-b-banned" title="Permanently Banned">BANNED</span>`);
        if (profile.punishmentState === "Punished") badges.push(`<span class="um-badge um-b-punished" title="Temporarily Restricted">PUNISHED</span>`);
        $("userBadges").innerHTML = badges.join("");

        // ---- Stats ----
        $("pixelUserLevel").textContent = `Lvl ${profile.level + 1}`;
        const xp = umLevelProgress(profile);
        if (xp) {
            const pct = Math.max(0, Math.min(100, xp.current / xp.required * 100));
            $("umLevelBar").style.width = `${pct.toFixed(1)}%`;
            $("umLevelBarWrap").classList.remove("hidden");
            $("umLevelXp").textContent = `${xp.current.toLocaleString()} / ${xp.required.toLocaleString()} XP`;
        } else {
            $("umLevelXp").textContent = profile.experience != null ? `${Number(profile.experience).toLocaleString()} XP` : "";
        }

        // Pixels placed = total experience (1 XP per pixel)
        const placed = profile.pixelsPlaced ?? profile.experience;
        if (placed != null) {
            $("umPixelsPlaced").textContent = Number(placed).toLocaleString();
            $("umStatPixels").classList.remove("hidden");
            if (profile.eventPixels != null) {
                $("umPixelsEvent").textContent = `❄ ${Number(profile.eventPixels).toLocaleString()} this event`;
                $("umPixelsEvent").classList.remove("hidden");
            }
        }

        const joined = umParseDay(profile.firstSeen);
        if (joined) {
            const early = profile.firstSeen.slice(0, 10) <= UM_STATS_TRACKING_START; // tracking began this day
            const dateStr = joined.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });
            $("umPlayingFor").textContent = umDuration(joined) + (early ? "+" : "");
            $("umJoinedOn").textContent = early ? `Since ${dateStr} or earlier` : `Joined ${dateStr}`;
            $("umStatJoined").classList.remove("hidden");
        }

        // ---- Socials ----
        const rows = [];
        if (profile.discordUser) rows.push(umSocialRow("Discord", profile.discordUser, "bg-[#5865F2]", UM_DISCORD_SVG, null));
        if (profile.xUser)       rows.push(umSocialRow("X", profile.xUser, "bg-gray-900", "𝕏", umXUrl(profile.xUser)));
        if (profile.redditUser)  rows.push(umSocialRow("Reddit", profile.redditUser, "bg-[#FF4500]", "r/", umRedditUrl(profile.redditUser)));
        if (rows.length) {
            if (rows.length % 2 === 1) rows[rows.length - 1] = rows[rows.length - 1].replace("data-social", "data-social sm:col-span-2");
            $("umSocialsGrid").innerHTML = rows.join("");
            $("socialsContainer").classList.remove("hidden");
        }

        // ---- Own profile / report ----
        if (_umInspectIsOwn) $("umCustomizeBtn").classList.remove("hidden");
        if (typeof tokenUser !== "undefined" && tokenUser !== "" && !(typeof isBlockingFingerprint !== "undefined" && isBlockingFingerprint) && !_umInspectIsOwn) {
            $("buttonReport").classList.remove("hidden");
        }
    } else {
        $("umInspectTitle").textContent = "Pixel";
        $("pixelUser").textContent = "Empty";
        $("pixelUserLevel").textContent = "";
        $("umLevelXp").textContent = "";
        $("umStats").classList.add("hidden");
        $("umEmptyState").classList.remove("hidden");
    }

    umUpdateFavoriteBtn(key);
    showUserMenuView("inspect");
    umOpenOverlay();
}

function umUpdateFavoriteBtn(key) {
    const favBtn = document.getElementById("favoriteBtn");
    const fav = typeof favoritedPixels !== "undefined" && favoritedPixels.has(key);
    favBtn.textContent = fav ? "📌" : "📍";
    favBtn.classList.toggle("text-red-500", fav);
    favBtn.classList.toggle("text-gray-400", !fav);
}

/** First day UserDaily has data — anyone first seen on this day may have joined earlier. */
const UM_STATS_TRACKING_START = "2025-09-27";

/** Same math as the own-profile level ring (getExperienceForLevel / XP_PER_LEVEL). */
function umLevelProgress(p) {
    if (p.experience == null || p.level == null) return null;
    const xpFor = typeof getExperienceForLevel === "function"
        ? getExperienceForLevel
        : lvl => (lvl <= 0 ? 0 : ((typeof XP_PER_LEVEL !== "undefined" ? XP_PER_LEVEL : 50) * lvl * (lvl + 1)) / 2);
    const base = xpFor(p.level);
    const required = xpFor(p.level + 1) - base;
    if (!(required > 0)) return null;
    return { current: Math.max(0, p.experience - base), required };
}

/** "YYYY-MM-DD" -> local Date (new Date("YYYY-MM-DD") is UTC and shows the day before in the Americas). */
function umParseDay(s) {
    const m = typeof s === "string" && s.match(/^(\d{4})-(\d{2})-(\d{2})/);
    if (!m) return null;
    const d = new Date(+m[1], +m[2] - 1, +m[3]);
    return isNaN(d) ? null : d;
}

function umDuration(from) {
    const now = new Date();
    let months = (now.getFullYear() - from.getFullYear()) * 12 + (now.getMonth() - from.getMonth());
    if (now.getDate() < from.getDate()) months--;
    if (months < 1) {
        const days = Math.max(0, Math.floor((now - from) / 86400000));
        return `${days} day${days === 1 ? "" : "s"}`;
    }
    const y = Math.floor(months / 12), m = months % 12;
    return [y ? `${y} yr` : "", m ? `${m} mo` : ""].filter(Boolean).join(", ");
}

const UM_DISCORD_SVG = `<svg class="w-4 h-4" viewBox="0 0 127.14 96.36" fill="currentColor"><path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/></svg>`;
const UM_COPY_SVG = `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>`;
const UM_OPEN_SVG = `<svg class="w-4 h-4" fill="none" stroke="currentColor" stroke-width="2" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>`;

function umXUrl(v) {
    const h = String(v).trim().replace(/^https?:\/\/(www\.)?(x|twitter)\.com\//i, "").replace(/^@/, "");
    return /^[A-Za-z0-9_]{1,15}$/.test(h) ? `https://x.com/${h}` : null;
}
function umRedditUrl(v) {
    const s = String(v).trim().replace(/^https?:\/\/(www\.)?reddit\.com/i, "").replace(/^\//, "");
    const m = s.match(/^(r|u|user)\/([A-Za-z0-9_-]{2,30})\/?$/i) || s.match(/^()([A-Za-z0-9_-]{2,30})$/);
    if (!m) return null;
    return m[1].toLowerCase() === "r" ? `https://www.reddit.com/r/${m[2]}` : `https://www.reddit.com/user/${m[2]}`;
}

function umSocialRow(label, value, iconBg, icon, href) {
    const v = umEsc(value);
    return `
        <div data-social class="flex items-center justify-between gap-2 bg-gray-50 border border-gray-200/80 rounded-xl px-3.5 py-2.5">
            <div class="flex items-center gap-2.5 min-w-0">
                <span class="w-7 h-7 rounded-lg ${iconBg} text-white flex items-center justify-center shrink-0 text-xs font-bold">${icon}</span>
                <div class="min-w-0">
                    <span class="block text-[11px] font-medium text-gray-400 leading-none">${label}</span>
                    <span class="block text-sm font-medium text-gray-800 break-all leading-tight mt-0.5">${v}</span>
                </div>
            </div>
            <div class="flex items-center gap-1 shrink-0">
                <button type="button" title="Copy" data-v="${v}" onclick="umCopy(this.dataset.v, this)"
                        class="p-1.5 rounded-lg text-gray-500 hover:text-gray-800 hover:bg-gray-200/70 transition cursor-pointer">${UM_COPY_SVG}</button>
                ${href ? `<a href="${umEsc(href)}" target="_blank" rel="noopener noreferrer" title="Open"
                        class="p-1.5 rounded-lg text-gray-500 hover:text-blue-600 hover:bg-blue-50 transition">${UM_OPEN_SVG}</a>` : ""}
            </div>
        </div>`;
}

/* =====================================================================
   CUSTOMIZE VIEW (own profile)
   ===================================================================== */
let umDraft = { pfpDeco: null, pfpFx: null, bannerDeco: null, bannerFx: null };

function umDraftFromSaved() {
    const s = umSlotsFromSet(umSavedSet());
    umDraft = Object.fromEntries(DECO_SLOTS.map(k => [k, s[k]?.id ?? null]));
}
function umDraftIds() { return DECO_SLOTS.map(k => umDraft[k]).filter(v => v != null); }

function openCustomize(fromInspect = false) {
    if (typeof userData === "undefined" || !userData) return;
    _umOwnCacheBuster = Date.now();
    umDraftFromSaved();
    document.getElementById("umCzBack").classList.toggle("hidden", !fromInspect);
    umRenderCustomize();
    showUserMenuView("customize");
    umOpenOverlay();
}

function umRenderCustomize() {
    const slots = umSlotsFromSet(umDraftIds());
    umRenderStrip(document.getElementById("umCustomizeStrip"), umOwnVisualSrc("pfp"), umOwnVisualSrc("banner"), slots);
    umRenderPickers();
    umRenderCustomizeFooter();
    umRenderStarBalances();
}

function umRenderPickers() {
    const owned = umOwned();
    for (const slot of DECO_SLOTS) {
        const host = document.querySelector(`[data-picker="${slot}"]`);
        if (!host) continue;
        const kind = DECO_SLOT_INFO[slot].kind;
        const isFx = slot.endsWith("Fx");
        const sizeCls = kind === "pfp" ? "um-thumb-pfp" : "um-thumb-banner";
        const flat = kind === "pfp" && isFx ? "margin-top:4px" : "";
        const items = [null, ...DECORATIONS.filter(d => d.slot === slot)];

        host.innerHTML = items.map(d => {
            const id = d ? d.id : null;
            const isOwned = !d || owned.has(d.id);
            const on = umDraft[slot] === id;
            const thumb = umSlotHTML(kind, null, isFx ? null : d, isFx ? d : null, "rounded-md");
            const sub = !d ? `<span class="text-[10px] leading-none">&nbsp;</span>`
                : isOwned ? `<span class="text-[10px] text-green-600 font-semibold leading-none">Owned</span>`
                : `<button type="button" onclick="event.stopPropagation(); umBuy(${d.id}, this)"
                          class="text-[10px] font-bold leading-none px-2 py-1 rounded-md bg-amber-100 text-amber-700 hover:bg-amber-200 cursor-pointer">Buy ${umPrice(d)}</button>`;
            return `
                <div role="button" tabindex="0" onclick="umEquip('${slot}', ${id})" onkeydown="if(event.key==='Enter')umEquip('${slot}', ${id})"
                     title="${d ? umEsc(d.name) + (isOwned ? "" : " — click to preview") : "None"}"
                     class="um-tile ${on ? "on" : ""} ${isOwned ? "" : "locked"} bg-white border border-gray-200 rounded-xl p-2 flex flex-col items-center gap-1.5 hover:border-gray-300 hover:bg-gray-50 transition cursor-pointer">
                    <div class="um-thumb ${sizeCls}" style="${flat}">
                        ${thumb}
                        ${!d ? `<span class="absolute inset-0 grid place-items-center bg-white/60 rounded-md text-gray-400 text-xl z-30">⊘</span>` : ""}
                    </div>
                    <span class="text-[11px] font-semibold text-gray-700 leading-tight text-center">${d ? umEsc(d.name) : "None"}</span>
                    ${sub}
                </div>`;
        }).join("");
    }
}

function umEquip(slot, id) {
    umDraft[slot] = id;
    umRenderCustomize();
}

function umRenderCustomizeFooter() {
    const owned = umOwned();
    const ids = umDraftIds();
    const unowned = ids.map(id => DECO_BY_ID.get(id)).filter(d => d && !owned.has(d.id));
    const saved = [...umSavedSet()].map(Number).sort((a, b) => a - b).join(",");
    const dirty = [...ids].sort((a, b) => a - b).join(",") !== saved;
    const btn = document.getElementById("umCzSave");
    const hint = document.getElementById("umCzHint");

    if (unowned.length) {
        btn.disabled = true;
        btn.textContent = "Save Changes";
        hint.textContent = `Previewing ${unowned.map(d => d.name).join(", ")}. Buy or unequip to save.`;
        hint.className = "text-xs text-amber-600";
    } else {
        btn.disabled = !dirty;
        btn.textContent = dirty ? "Save Changes" : "Saved";
        hint.textContent = "Locked items can be previewed before you buy them";
        hint.className = "text-xs text-gray-400 hidden sm:block";
    }
}

function resetCustomizations() {
    umDraftFromSaved();
    umRenderCustomize();
}

async function saveCustomizations() {
    const btn = document.getElementById("umCzSave");
    const ids = umDraftIds();
    btn.disabled = true;
    btn.textContent = "Saving…";
    try {
        const res = await fetch("/SetCustomizations", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ UserId: userID, Token: tokenUser, Customizations: ids }),
        });
        if (res.status === 200) {
            const data = await res.json();
            userData.customizationsSet = data.customizationsSet ?? ids;
            if (_umInspectIsOwn && typeof pixelUser !== "undefined" && pixelUser) {
                pixelUser.customizationsSet = userData.customizationsSet;
                showPixelUser(pixelUser, currentSelectedKey); // refresh inspect strip behind
                showUserMenuView("customize");
            }
            umDraftFromSaved();
            umRenderCustomize();
            renderDecorationShop();
            _umLastSig = umSignature();
        } else if (res.status === 401) {
            umNotify("Unauthorized", "Your session has expired. Please log in again.");
        } else {
            umNotify("Error", await res.text());
        }
    } catch (err) {
        umNotify("Error", "Failed to save: " + err.message);
    } finally {
        umRenderCustomizeFooter();
    }
}

/* =====================================================================
   PURCHASING (shop + customize "Buy" buttons)
   First click arms the button ("Confirm?"), second click buys.
   ===================================================================== */
const _umBuying = new Set();

function umBuy(id, btn) {
    const d = DECO_BY_ID.get(id);
    if (!d || _umBuying.has(id)) return;
    if (umOwned().has(id)) return;
    if (!umCanAfford(d)) {
        umNotify(CURRENCIES[d.currency]?.spent === false ? "Requirement not met" : `Not enough ${CURRENCIES[d.currency]?.label || ""}`.trim(), umShortfallMsg(d));
        return;
    }
    if (btn && !btn.dataset.armed) {
        btn.dataset.armed = "1";
        btn.dataset.label = btn.textContent;
        btn.textContent = CURRENCIES[d.currency]?.spent === false ? "Confirm unlock?" : `Confirm ${umPrice(d)}?`;
        btn._umTimer = setTimeout(() => { delete btn.dataset.armed; btn.textContent = btn.dataset.label; }, 3000);
        return;
    }
    if (btn) { clearTimeout(btn._umTimer); delete btn.dataset.armed; btn.textContent = "…"; }
    purchaseDecoration(id);
}

async function purchaseDecoration(id) {
    const d = DECO_BY_ID.get(id);
    _umBuying.add(id);
    try {
        const res = await fetch("/PurchaseCustomization", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ UserId: userID, Token: tokenUser, CustomizationId: id }),
        });
        if (res.status === 200) {
            const data = await res.json();
            userData.customizationsUnlocked = data.customizationsUnlocked ?? [...umOwned(), id];
            // Optimistic balance update until next sync (event_days is never spent)
            if (d.currency === "stars" && userData.eventStars) {
                userData.eventStars.stars = Math.max(0, (userData.eventStars.stars || 0) - d.price);
            } else if (d.currency === "event_pixels") {
                const ev = umEventEnergy();
                if (ev) ev.pixels = Math.max(0, (ev.pixels || 0) - d.price);
            }
            umNotify("Success", `${d.name} unlocked!`);
            if (typeof synchronize === "function") synchronize();
        } else if (res.status === 401) {
            umNotify("Unauthorized", "Your session has expired. Please log in again.");
        } else if (res.status === 402) {
            umNotify("Can't unlock yet", (await res.text()) || umShortfallMsg(d));
        } else {
            umNotify("Error", await res.text());
        }
    } catch (err) {
        umNotify("Error", "Failed to complete purchase: " + err.message);
    } finally {
        _umBuying.delete(id);
        umRefreshAll(true);
    }
}

/* =====================================================================
   SHOP (inside #profilePanel). Call renderDecorationShop() from toggleProfile().
   ===================================================================== */
function umRenderStarBalances() {
    document.querySelectorAll("[data-stars-balance]").forEach(el => el.textContent = umStars());
    const claimed = document.getElementById("starsClaimedText");
    if (claimed) {
        const total = userData?.eventStars?.starsClaimed;
        claimed.textContent = total != null ? `(${total} collected in total)` : "";
    }
}

function renderDecorationShop() {
    const host = document.getElementById("decorationShop");
    umRenderStarBalances();
    if (!host || typeof userData === "undefined" || !userData) return;
    _umOwnCacheBuster = Date.now();

    const owned = umOwned();
    const equipped = new Set(umSavedSet().map(Number));
    const pfpSrc = umOwnVisualSrc("pfp"), bannerSrc = umOwnVisualSrc("banner");

    host.innerHTML = DECO_SLOTS.map(slot => {
        const { title, kind } = DECO_SLOT_INFO[slot];
        const isFx = slot.endsWith("Fx");
        const items = DECORATIONS.filter(d => d.slot === slot);
        if (!items.length) return "";
        const cards = items.map(d => {
            const thumb = umSlotHTML(kind, kind === "pfp" ? pfpSrc : bannerSrc, isFx ? null : d, isFx ? d : null, "rounded-md");
            const size = kind === "pfp" ? `um-thumb-pfp" style="${isFx ? "margin-top:4px" : ""}` : "um-thumb-banner";
            let btn;
            if (equipped.has(d.id)) {
                btn = `<button type="button" onclick="openCustomize(false)" class="w-full px-3 py-1 text-sm rounded-lg bg-green-500 text-white cursor-pointer">Equipped</button>`;
            } else if (owned.has(d.id)) {
                btn = `<button type="button" onclick="openCustomize(false)" class="w-full px-3 py-1 text-sm rounded-lg bg-gray-200 text-gray-700 hover:bg-gray-300 cursor-pointer">Owned ✓</button>`;
            } else if (!umCanAfford(d)) {
                btn = `<button type="button" disabled title="${umEsc(umShortfallMsg(d))}" class="w-full px-3 py-1 text-sm rounded-lg bg-gray-300 text-gray-500 cursor-not-allowed">${umPrice(d)}</button>`;
            } else {
                btn = `<button type="button" onclick="umBuy(${d.id}, this)" class="w-full px-3 py-1 text-sm font-semibold rounded-lg bg-amber-400 text-amber-950 hover:bg-amber-500 cursor-pointer">${umPrice(d)}</button>`;
            }
            return `
                <div class="p-3 bg-gray-100 rounded-xl shadow flex flex-col items-center gap-2">
                    <div class="um-thumb ${size}">${thumb}</div>
                    <div class="text-sm font-medium text-gray-800 text-center leading-tight">${umEsc(d.name)}</div>
                    <div class="mt-auto w-full">${btn}</div>
                </div>`;
        }).join("");
        return `
            <div class="space-y-2">
                <h3 class="text-sm font-semibold text-gray-600">${title}</h3>
                <div class="grid grid-cols-2 gap-3 ${kind === "pfp" ? "sm:grid-cols-4 md:grid-cols-6" : "sm:grid-cols-3 md:grid-cols-4"}">${cards}</div>
            </div>`;
    }).join("");
}

/* =====================================================================
   Keep shop / customize in sync with the 5s userData refresh
   ===================================================================== */
let _umLastSig = "";
function umSignature() {
    if (typeof userData === "undefined" || !userData) return "";
    return JSON.stringify([umStars(), umBalance("event_pixels"), umBalance("event_days"), userData.customizationsUnlocked || [], userData.customizationsSet || []]);
}
function umRefreshAll(force = false) {
    const sig = umSignature();
    if (!force && sig === _umLastSig) return;
    _umLastSig = sig;
    renderDecorationShop();
    const cz = document.getElementById("umCustomize");
    const ov = document.getElementById("userMenuOverlay");
    if (cz && ov && !cz.classList.contains("hidden") && !ov.classList.contains("hidden")) {
        // keep the user's in-progress draft, just refresh ownership / balances
        umRenderPickers();
        umRenderCustomizeFooter();
        umRenderStarBalances();
    }
}
setInterval(umRefreshAll, 1500);

/* Close on Escape / backdrop click */
document.addEventListener("keydown", e => {
    const ov = document.getElementById("userMenuOverlay");
    if (e.key === "Escape" && ov && !ov.classList.contains("hidden")) hidePixelUser();
});
document.addEventListener("click", e => {
    if (e.target && e.target.id === "userMenuOverlay") hidePixelUser();
});
