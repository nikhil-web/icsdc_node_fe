// ══════════════════════════════════════════════════════════
//  strapiClient.js
//  Central API client for Strapi v5
//  Usage: import { fetchAPI, uploadURL } from './strapiClient.js'
// ══════════════════════════════════════════════════════════

// ── Config ───────────────────────────────────────────────
// API calls go through the local Express proxy (/api/strapi) — token is server-side only.
// STRAPI_URL is still used by uploadURL() to resolve media file paths.
const BASE_URL = (typeof STRAPI_URL !== "undefined" ? STRAPI_URL : "http://localhost:1337");

const DEFAULT_HEADERS = {
    "Content-Type": "application/json",
};

// ── Core fetch helper ─────────────────────────────────────
/**
 * fetchAPI(path)
 * @param {string} path  — e.g. "/api/testimonials?populate=avatar"
 * @returns {Promise<object>}  parsed Strapi JSON response
 * @throws  on non-2xx HTTP status
 */
export async function fetchAPI(path) {
    const url = `/api/strapi${path}`;
    const response = await fetch(url, { headers: DEFAULT_HEADERS });
    if (!response.ok) {
        throw new Error(`[strapiClient] HTTP ${response.status} on "${path}" — ${response.statusText}`);
    }
    let json;
    try {
        json = await response.json();
    } catch (parseErr) {
        throw new Error(`[strapiClient] Failed to parse JSON from "${path}": ${parseErr.message}`);
    }
    indexMediaAlt(json);
    return json;
}

// ── Image alt text from the Media Library ─────────────────
// Editors write an image's "Alternative text" in Strapi's Media Library, but
// each page script builds its own <img> and most of them never copied it
// across (hero images had no alt at all, others used hard-coded wording).
// Instead of patching ~40 renderers, every response that passes through
// fetchAPI is scanned for media objects, their alt text is remembered by file
// path (original + every resized format), and any <img> on the page showing
// one of those files gets that alt text. Rule: the Strapi alt text wins when
// it is filled in; when it is empty the page's own alt is left as it is.
const MEDIA_ALT = new Map();

function mediaKey(url) {
    if (!url) return "";
    try { return new URL(url, location.href).pathname; } catch (e) { return ""; }
}

export function indexMediaAlt(node, depth = 0) {
    if (!node || typeof node !== "object" || depth > 12) return;
    if (Array.isArray(node)) { node.forEach((n) => indexMediaAlt(n, depth + 1)); return; }
    if (typeof node.url === "string" && "alternativeText" in node) {
        const alt = typeof node.alternativeText === "string" ? node.alternativeText.trim() : "";
        if (alt) {
            [node.url, ...Object.values(node.formats || {}).map((f) => f && f.url)]
                .forEach((u) => { const k = mediaKey(u); if (k) MEDIA_ALT.set(k, alt); });
            scheduleAltPass();
        }
        return;
    }
    for (const k in node) indexMediaAlt(node[k], depth + 1);
}

function applyMediaAlt(img) {
    const alt = MEDIA_ALT.get(mediaKey(img.getAttribute("src")));
    if (alt && img.getAttribute("alt") !== alt) img.setAttribute("alt", alt);
}

let altPassQueued = false;
function scheduleAltPass() {
    if (altPassQueued || typeof document === "undefined") return;
    altPassQueued = true;
    queueMicrotask(() => {
        altPassQueued = false;
        document.querySelectorAll("img[src]").forEach(applyMediaAlt);
    });
}

if (typeof MutationObserver !== "undefined" && typeof document !== "undefined") {
    new MutationObserver((records) => {
        if (!MEDIA_ALT.size) return;
        for (const r of records) {
            if (r.type === "attributes") { if (r.target.tagName === "IMG") applyMediaAlt(r.target); continue; }
            r.addedNodes.forEach((n) => {
                if (n.nodeType !== 1) return;
                if (n.tagName === "IMG") applyMediaAlt(n);
                else if (n.querySelectorAll) n.querySelectorAll("img[src]").forEach(applyMediaAlt);
            });
        }
    }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ["src", "alt"] });
}

// ── Media URL helper ──────────────────────────────────────
/**
 * uploadURL(mediaObj, format?)
 * Converts a Strapi media object to an absolute URL.
 *
 * @param {object|null}  mediaObj  — the Strapi media response object
 * @param {string}       format    — preferred format key: "thumbnail"|"small"|"medium"|"large"
 * @returns {string}  absolute URL, or "" if media is null/undefined
 *
 * @example
 *   const src = uploadURL(data.avatar, "medium");
 *   img.src = src || "./assets/images/placeholder.png";
 */
export function uploadURL(mediaObj, format = "medium") {
    if (!mediaObj) return "";
    const url =
        mediaObj?.formats?.[format]?.url
        ?? mediaObj?.formats?.small?.url
        ?? mediaObj?.url
        ?? "";
    return url.startsWith("http") ? url : `${BASE_URL}${url}`;
}

// ── POST helper (contact form → Strapi) ───────────────────
/**
 * postAPI(path, payload)
 * @param {string} path     — e.g. "/api/contact-submissions"
 * @param {object} payload  — data to POST
 * @returns {Promise<object>}
 */
export async function postAPI(path, payload) {
    const url = `/api/strapi${path}`;
    const response = await fetch(url, {
        method: "POST",
        headers: DEFAULT_HEADERS,
        body: JSON.stringify({ data: payload }),
    });
    if (!response.ok) {
        throw new Error(`[strapiClient] POST failed on "${path}" — HTTP ${response.status}`);
    }
    return response.json();
}
