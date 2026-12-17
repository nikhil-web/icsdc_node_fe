/**
 * builder-utils.js
 * ────────────────
 * Tiny helpers used by the builder renderer + admin editor.
 */

/* Generate a stable section id for new sections. */
export function generateSectionId() {
    return 'sec_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8);
}

/* HTML escape — used by renderers when emitting user-provided strings. */
export function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/* Resolve a Font Awesome icon key OR a raw fa-* class to a class string. */
export function resolveFaIcon(key, fallback = 'circle') {
    if (!key) return 'fa-solid fa-' + fallback;
    const k = String(key).trim();
    if (k.includes('fa-')) return k.startsWith('fa-') ? 'fa-solid ' + k : k;
    return 'fa-solid fa-' + k;
}

/* Build a CTA button anchor HTML for any of the design system button styles. */
export function ctaButtonHtml(cta, styleClass) {
    if (!cta || !cta.text) return '';
    const href = cta.link || '#';
    const text = esc(cta.text);
    const cls = styleClass || 'btn-primary';
    return '<a href="' + esc(href) + '" class="' + cls + '">' + text + '</a>';
}

/* ── Post dates ─────────────────────────────────────────────
   Blog "Publish Date" and Knowledge Base "Last Updated" are picked with a
   date picker and stored as ISO "2026-11-27"; shown as "27 November 2026".
   Anything else (text typed before the picker existed) is shown as typed.
   Keep in sync with formatPostDate() in server.js. */
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];

export function isIsoDate(v) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(v || '').trim());
}

export function formatPostDate(v) {
    const s = String(v == null ? '' : v).trim();
    if (!isIsoDate(s)) return s;
    const [y, m, d] = s.split('-').map(Number);
    if (m < 1 || m > 12 || d < 1 || d > 31) return s;
    return d + ' ' + MONTHS[m - 1] + ' ' + y;
}

export function todayIso() {
    const n = new Date();
    return n.getFullYear() + '-' + String(n.getMonth() + 1).padStart(2, '0') + '-' + String(n.getDate()).padStart(2, '0');
}

/* ── Blog Settings (Strapi single type `blog-setting`) ───────
   Saved authors (picked in the Blog Header) and the shared promo box (used by
   Article Body when "Use the shared promo box" is on). Loaded once per page
   before sections render; renderers read it synchronously. */
let blogSettings = null;
let blogSettingsPromise = null;

/* Same rule as assets/js/config.js — the admin page doesn't load config.js. */
export function strapiOrigin() {
    if (typeof window !== 'undefined' && window.STRAPI_URL) return window.STRAPI_URL;
    const h = typeof location !== 'undefined' ? location.hostname : '';
    if (h === 'localhost' || h === '127.0.0.1') return 'http://localhost:1337';
    return 'https://admin.icsdc.com';
}

function absMedia(url) {
    if (!url) return '';
    return /^https?:\/\//.test(url) ? url : strapiOrigin() + url;
}

export function loadBlogSettings() {
    if (blogSettingsPromise) return blogSettingsPromise;
    blogSettingsPromise = fetch('/api/strapi/api/blog-setting?populate[authors][populate][photo]=true&populate[promoCta]=true')
        .then((r) => (r.ok ? r.json() : null))
        .then((json) => {
            const d = json && json.data;
            if (!d) return null;
            blogSettings = {
                authors: (d.authors || []).filter((a) => a && a.name).map((a) => ({
                    name: a.name,
                    role: a.role || '',
                    photo: absMedia(a.photo && a.photo.url),
                })),
                promo: {
                    title: d.promoTitle || '',
                    text: d.promoText || '',
                    cta: d.promoCta && d.promoCta.text ? { text: d.promoCta.text, link: d.promoCta.link || '' } : null,
                },
            };
            return blogSettings;
        })
        .catch(() => null);
    return blogSettingsPromise;
}

export function getBlogSettings() {
    return blogSettings;
}

/* Does this page need Blog Settings? (a blog/KB header or an article body) */
export function needsBlogSettings(sections) {
    return (Array.isArray(sections) ? sections : [])
        .some((s) => s && (s.type === 'blogBody' || s.type === 'blogHeader' || s.type === 'kbHeader'));
}
