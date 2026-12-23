// ══════════════════════════════════════════════════════════
//  cookie-consent.js — cookie banner + "Cookie settings" panel
//
//  Loaded on every page by main.js. Text comes from the Strapi single type
//  `cookie-consent` (built-in copy below is used if Strapi is unreachable).
//
//  How consent reaches the trackers: the server injects a tiny inline script
//  before Google Tag Manager on every page (CONSENT_DEFAULT_SNIPPET in
//  server.js) that sets Google consent mode to "denied" by default and
//  re-applies a stored choice. GA4 and Google Ads respect it, so they set no
//  cookies until the visitor accepts. This file stores the choice and sends
//  the consent update when it changes.
//
//  Stored in localStorage["icsdc-consent"] = { v, functional, analytics,
//  advertising, ts }. Bump CONSENT_VERSION (here AND in server.js) to ask
//  everyone again.
// ══════════════════════════════════════════════════════════

import { fetchAPI } from './services/strapiClient.js';
import { inlineRichText } from './utils/cms-helpers.js';

const CONSENT_VERSION = 1;
const STORAGE_KEY = 'icsdc-consent';

// Built-in copy — same as the Strapi seed; only used if Strapi is unreachable.
const DEFAULTS = {
    title: 'We care about your privacy',
    message: 'This website uses cookies that are needed for the site to work properly and to get data on how you interact with it, as well as for marketing purposes. By accepting, you agree to store cookies on your device for ad targeting, personalization, and analytics as described in our <a href="/legal/cookie-policy">Cookie policy</a>.',
    acceptText: 'Accept all',
    rejectText: 'Reject all',
    settingsText: 'Cookie settings',
    settingsTitle: 'Cookie settings',
    settingsIntro: 'We respect your right to make choices about how cookies and similar technologies are used.',
    saveText: 'Save preferences',
    alwaysActiveText: 'Always active',
    necessaryTitle: 'Strictly Necessary Cookies',
    necessaryDesc: 'These cookies are essential for the basic operation and security of our website.',
    functionalTitle: 'Functional or Preference Cookies',
    functionalDesc: 'Functional cookies help remember choices and preferences made during previous visits.',
    analyticsTitle: 'Analytics and Performance Cookies',
    analyticsDesc: 'Analytics cookies help us understand how visitors use our website and measure its performance.',
    advertisingTitle: 'Advertising and Marketing Cookies',
    advertisingDesc: 'Advertising cookies help us measure advertising campaigns and understand how visitors interact with promotional content.',
};

const OPTIONAL = ['functional', 'analytics', 'advertising'];

let text = DEFAULTS;
let banner = null;
let panel = null;
let lastFocus = null;

// ── storage ───────────────────────────────────────────────
function readChoice() {
    try {
        const c = JSON.parse(localStorage.getItem(STORAGE_KEY));
        return c && c.v === CONSENT_VERSION ? c : null;
    } catch (e) { return null; }
}

function writeChoice(choice) {
    const c = { v: CONSENT_VERSION, functional: !!choice.functional, analytics: !!choice.analytics, advertising: !!choice.advertising, ts: new Date().toISOString() };
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(c)); } catch (e) { /* private mode: applies for this page view only */ }
    return c;
}

// ── consent mode ──────────────────────────────────────────
function gtag() {
    window.dataLayer = window.dataLayer || [];
    window.dataLayer.push(arguments);
}

function consentState(c) {
    const g = (on) => (on ? 'granted' : 'denied');
    return {
        functionality_storage: g(c.functional),
        personalization_storage: g(c.functional),
        analytics_storage: g(c.analytics),
        ad_storage: g(c.advertising),
        ad_user_data: g(c.advertising),
        ad_personalization: g(c.advertising),
    };
}

// Withdrawing consent: also remove the Google cookies already set on this site.
function clearCookies(prefixes) {
    const host = location.hostname;
    const domains = ['', host, '.' + host, '.' + host.split('.').slice(-2).join('.')];
    document.cookie.split(';').forEach((pair) => {
        const name = pair.split('=')[0].trim();
        if (!prefixes.some((p) => name.indexOf(p) === 0)) return;
        domains.forEach((d) => {
            document.cookie = name + '=; Max-Age=0; path=/' + (d ? '; domain=' + d : '');
        });
    });
}

function applyChoice(choice, previous) {
    const c = writeChoice(choice);
    gtag('consent', 'update', consentState(c));
    window.dataLayer.push({ event: 'cookie_consent_update', cookie_consent: { functional: c.functional, analytics: c.analytics, advertising: c.advertising } });
    if (previous && previous.analytics && !c.analytics) clearCookies(['_ga']);
    if (previous && previous.advertising && !c.advertising) clearCookies(['_gcl', '_gac']);
    // Tags that wait for consent outside Google consent mode (OpenAI pixel in server.js).
    try { window.dispatchEvent(new CustomEvent('icsdc:consent', { detail: { functional: c.functional, analytics: c.analytics, advertising: c.advertising } })); } catch (e) { /* old browser */ }
}

// ── UI helpers ────────────────────────────────────────────
function el(tag, cls, txt) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (txt != null) e.textContent = txt;
    return e;
}

function t(key) {
    const v = text[key];
    return v != null && String(v).trim() !== '' ? v : DEFAULTS[key];
}

// ── banner ────────────────────────────────────────────────
function showBanner() {
    if (banner) return;
    banner = el('div', 'cc-banner');
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', t('title'));

    const h = el('p', 'cc-banner-title', t('title'));
    const msg = el('p', 'cc-banner-text');
    msg.innerHTML = inlineRichText(t('message'));

    const btns = el('div', 'cc-banner-btns');
    const accept = el('button', 'cc-btn cc-btn-primary', t('acceptText'));
    const reject = el('button', 'cc-btn cc-btn-outline', t('rejectText'));
    const settings = el('button', 'cc-btn cc-btn-link', t('settingsText'));
    [accept, reject, settings].forEach((b) => (b.type = 'button'));

    accept.addEventListener('click', () => { applyChoice({ functional: true, analytics: true, advertising: true }, readChoice()); hideBanner(); });
    reject.addEventListener('click', () => { applyChoice({}, readChoice()); hideBanner(); });
    settings.addEventListener('click', () => openSettings());

    btns.append(accept, reject, settings);
    banner.append(h, msg, btns);
    document.body.appendChild(banner);
    requestAnimationFrame(() => banner.classList.add('is-open'));
}

function hideBanner() {
    if (!banner) return;
    const b = banner;
    banner = null;
    b.classList.remove('is-open');
    setTimeout(() => b.remove(), 250);
}

// ── settings panel ────────────────────────────────────────
function categoryRow(key, title, desc, locked, checked) {
    const row = el('div', 'cc-cat');
    const head = el('div', 'cc-cat-head');
    const id = 'cc-cat-' + key;
    const label = el('label', 'cc-cat-title', title);
    head.appendChild(label);

    if (locked) {
        head.appendChild(el('span', 'cc-cat-always', t('alwaysActiveText')));
    } else {
        label.htmlFor = id;
        const sw = el('span', 'cc-switch');
        const input = el('input');
        input.type = 'checkbox';
        input.id = id;
        input.dataset.cat = key;
        input.checked = !!checked;
        input.setAttribute('role', 'switch');
        sw.append(input, el('span', 'cc-switch-track'));
        head.appendChild(sw);
    }
    row.append(head, el('p', 'cc-cat-desc', desc));
    return row;
}

function openSettings() {
    closeSettings(true);
    lastFocus = document.activeElement;
    // No choice saved yet → every optional category starts switched ON and the
    // visitor switches off what they don't want (client's request, 2026-12-17).
    // Nothing is applied until they click a button; a saved choice is shown as saved.
    const current = readChoice() || { functional: true, analytics: true, advertising: true };

    panel = el('div', 'cc-backdrop');
    const card = el('div', 'cc-panel');
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'cc-panel-title');

    const close = el('button', 'cc-panel-close');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close');
    close.innerHTML = '<i class="fa-solid fa-xmark" aria-hidden="true"></i>';
    close.addEventListener('click', () => closeSettings());

    const title = el('h2', 'cc-panel-title', t('settingsTitle'));
    title.id = 'cc-panel-title';
    const intro = el('p', 'cc-panel-intro', t('settingsIntro'));

    const list = el('div', 'cc-cats');
    list.appendChild(categoryRow('necessary', t('necessaryTitle'), t('necessaryDesc'), true));
    OPTIONAL.forEach((k) => list.appendChild(categoryRow(k, t(k + 'Title'), t(k + 'Desc'), false, current[k])));

    const btns = el('div', 'cc-panel-btns');
    const save = el('button', 'cc-btn cc-btn-primary', t('saveText'));
    const reject = el('button', 'cc-btn cc-btn-outline', t('rejectText'));
    const accept = el('button', 'cc-btn cc-btn-outline', t('acceptText'));
    [save, reject, accept].forEach((b) => (b.type = 'button'));

    const finish = (choice) => { applyChoice(choice, readChoice()); hideBanner(); closeSettings(); };
    save.addEventListener('click', () => {
        const choice = {};
        list.querySelectorAll('input[data-cat]').forEach((i) => { choice[i.dataset.cat] = i.checked; });
        finish(choice);
    });
    reject.addEventListener('click', () => finish({}));
    accept.addEventListener('click', () => finish({ functional: true, analytics: true, advertising: true }));

    btns.append(reject, accept, save);
    card.append(close, title, intro, list, btns);
    panel.appendChild(card);
    panel.addEventListener('click', (e) => { if (e.target === panel) closeSettings(); });
    panel.addEventListener('keydown', onPanelKey);
    document.body.appendChild(panel);
    document.documentElement.classList.add('cc-lock');
    requestAnimationFrame(() => { panel.classList.add('is-open'); close.focus(); });
}

function onPanelKey(e) {
    if (e.key === 'Escape') { e.preventDefault(); closeSettings(); return; }
    if (e.key !== 'Tab' || !panel) return;
    const f = panel.querySelectorAll('button, input');
    const first = f[0], last = f[f.length - 1];
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

function closeSettings(instant) {
    if (!panel) return;
    const p = panel;
    panel = null;
    document.documentElement.classList.remove('cc-lock');
    if (instant) p.remove();
    else { p.classList.remove('is-open'); setTimeout(() => p.remove(), 200); }
    if (lastFocus && lastFocus.focus) lastFocus.focus();
}

// ── boot ──────────────────────────────────────────────────
function loadStyles() {
    return new Promise((resolve) => {
        const href = '/assets/css/cookie-consent.css';
        if (document.querySelector('link[href^="' + href + '"]')) return resolve();
        const l = document.createElement('link');
        l.rel = 'stylesheet';
        l.href = href;
        l.onload = l.onerror = () => resolve();
        document.head.appendChild(l);
    });
}

export async function initCookieConsent() {
    // Footer "Cookie Settings" link (and any [data-cookie-settings] element).
    document.addEventListener('click', (e) => {
        const trigger = e.target.closest && e.target.closest('[data-cookie-settings]');
        if (!trigger) return;
        e.preventDefault();
        loadStyles().then(openSettings);
    });
    window.openCookieSettings = () => loadStyles().then(openSettings);

    const [, res] = await Promise.all([
        loadStyles(),
        fetchAPI('/api/cookie-consent').catch(() => null),
    ]);
    if (res && res.data) text = Object.assign({}, DEFAULTS, res.data);

    if (!readChoice()) showBanner();
}
