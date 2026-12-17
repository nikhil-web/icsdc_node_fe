/**
 * builder-editor.js
 * ─────────────────
 * Main controller for the page builder. Vanilla JS — no Alpine, no SortableJS
 * required at this stage. Reordering is done via up/down buttons; drag-drop
 * can be layered on later without changing this state model.
 *
 * State:
 *   editor = {
 *     mode: 'list' | 'edit',
 *     pages: [...],          // for list view
 *     page: {                // when editing
 *       documentId, title, slug, sections[], metaTitle, metaDescription
 *     },
 *     selectedSectionId,
 *     dirty: bool,
 *   }
 */

import { COMPONENT_REGISTRY } from '/assets/js/builder/componentRegistry.js';
import { generateSectionId, todayIso, getBlogSettings, loadBlogSettings } from '/assets/js/builder/builder-utils.js';

// Saved authors + shared promo box (Strapi → Blog Settings), so new posts can be pre-filled.
loadBlogSettings();
import { BuilderAPI } from './builder-api.js';
import { renderComponentLibrary } from './component-library.js';
import { renderPropertyEditor, pendingPasteImageCount } from './property-editor.js';
import { openVersionHistory } from './version-history.js';
import { createCanvasBridge } from './canvas-bridge.js';
import { BUILDER_TEMPLATES, getTemplate } from '/assets/js/builder/templates.js';

const state = {
    mode: 'list',
    pages: [],
    // Slugs the server won't delete, fetched with the page list. Defaults to
    // empty: if the fetch fails the list still renders and the server still
    // enforces — see openList().
    protectedSlugs: [],
    page: null,
    selectedSectionId: null,
    dirty: false,
};

// Blog posts (built from the blog-post template) serve at /blogs/<slug>, and
// Knowledge Base articles at /knowledge-base/<slug> — not top-level /<slug>.
// Same "has a blogHeader/kbHeader section" check server.js's isBlogSlug()/
// isKbSlug() use, so the URL shown here can't drift from what's really live.
// Shared by livePathFor() and onPublish() below — those two computed this
// identically but separately before Knowledge Base added a third case.
function pathPrefixForSections(sections) {
    const types = new Set((sections || []).map((s) => s.type));
    if (types.has('blogHeader')) return '/blogs/';
    if (types.has('kbHeader')) return '/knowledge-base/';
    return '/';
}

function livePathFor(page) {
    return pathPrefixForSections(page.sections) + page.slug;
}

function esc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function clone(o) { return JSON.parse(JSON.stringify(o)); }

/* ── Mount detection ─────────────────────────────────────── */
function getRoot() { return document.getElementById('view-builder'); }
function isBuilderRoute() { return window.location.pathname.startsWith('/admin/builder'); }

/* ── Top-level entrypoint ──────────────────────────────────
   mountBuilder() is triggered from three places (module load, the
   icsdc:show-builder event from admin.js, and popstate) and on a fresh
   /admin/builder/<id> load the first two BOTH fire. Re-entering rebuilds the
   editor DOM mid-flight, which can leave the canvas bridge listening to an
   iframe that has already been replaced → a permanently blank canvas.
   Dedupe: ignore a repeat mount of the same route while one is in flight. */
let _mounting = false;
let _mountedKey = null;

export async function mountBuilder(force) {
    const root = getRoot();
    if (!root) return;

    // Determine sub-route
    const parts = window.location.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
    // parts: ['admin','builder'] or ['admin','builder',':documentId']
    const documentId = parts[2] || null;
    const key = documentId || '__list__';

    if (_mounting) return;                                   // mount already running
    if (!force && _mountedKey === key && root.childElementCount) return;  // already showing this route

    _mounting = true;
    _mountedKey = key;
    try {
        if (documentId) {
            await openEditor(documentId);
        } else {
            await openList();
        }
    } finally {
        _mounting = false;
    }
}

/* ══════ LIST VIEW ═══════════════════════════════════════ */
async function openList() {
    state.mode = 'list';
    state.page = null;
    state.dirty = false;
    const root = getRoot();
    root.innerHTML =
        '<div class="bld-list-wrap">' +
            '<div class="bld-list-head">' +
                '<div>' +
                    '<h2 class="admin-page-title">Page Builder</h2>' +
                    '<p class="admin-page-sub">Create and manage pages built with the visual editor.</p>' +
                '</div>' +
                '<div class="bld-list-actions">' +
                    '<button id="bld-new-page-btn" class="admin-login-btn"><i class="fa-solid fa-plus"></i> New Page</button>' +
                '</div>' +
            '</div>' +
            '<div class="admin-table-wrap">' +
                '<table class="admin-table">' +
                    '<thead><tr><th>Title</th><th>Slug</th><th>Status</th><th>Updated</th><th></th></tr></thead>' +
                    '<tbody id="bld-list-body"><tr><td colspan="5" class="admin-loading-cell"><i class="fa-solid fa-spinner fa-spin"></i> Loading…</td></tr></tbody>' +
                '</table>' +
            '</div>' +
        '</div>';

    document.getElementById('bld-new-page-btn').addEventListener('click', onNewPageClick);

    try {
        /* Both in parallel — the protected list is tiny and the page list is
           the slow one, so waiting for them in series would just add latency.
           A failure to read the protected slugs must NOT take the page list
           down with it: the list still renders, every row simply shows its
           delete button, and the server still refuses the protected ones with
           a 403. Degrading to "UI doesn't know, server still enforces" is the
           right direction; degrading to "no page list at all" is not. */
        const [res, prot] = await Promise.all([
            BuilderAPI.listPages(),
            BuilderAPI.protectedSlugs().catch(() => ({ slugs: [] })),
        ]);
        state.pages = res?.data || [];
        state.protectedSlugs = (prot && prot.slugs) || [];
        renderListBody();
    } catch (err) {
        document.getElementById('bld-list-body').innerHTML =
            '<tr><td colspan="5" class="admin-loading-cell">Failed: ' + esc(err.message) + '</td></tr>';
    }
}

// Mirrors isProtectedBuilderSlug() in server.js, but is only ever a UI hint —
// state.protectedSlugs comes FROM the server, and the delete route re-checks
// regardless, so a stale or empty list here cannot let a protected page through.
function isProtectedPage(page) {
    const slugs = state.protectedSlugs || [];
    return slugs.includes(String(page.slug || '').toLowerCase());
}

function renderListBody() {
    const tbody = document.getElementById('bld-list-body');
    if (!tbody) return;
    if (!state.pages.length) {
        tbody.innerHTML = '<tr><td colspan="5" class="admin-loading-cell">No pages yet. Click <strong>New Page</strong> to start.</td></tr>';
        return;
    }
    tbody.innerHTML = state.pages.map((p) => {
        const id = p.documentId || p.id;
        const published = !!p.publishedAt;
        const status = published
            ? '<span class="admin-status-badge live"><span class="admin-status-dot"></span>Published</span>'
            : '<span class="admin-status-badge hidden"><span class="admin-status-dot"></span>Draft</span>';
        const date = p.updatedAt ? new Date(p.updatedAt).toLocaleString() : '—';
        // Blog posts live at /blogs/<slug> — a bare /<slug> 404s for them.
        const livePath = livePathFor(p);
        return '<tr>' +
            '<td>' + esc(p.title) + '</td>' +
            '<td><code>' + esc(livePath) + '</code></td>' +
            '<td>' + status + '</td>' +
            '<td>' + esc(date) + '</td>' +
            '<td>' +
                '<button class="admin-toggle-btn btn-show bld-list-edit" data-id="' + esc(id) + '"><i class="fa-solid fa-pen-to-square"></i> Edit</button> ' +
                (published
                    ? '<a class="admin-toggle-btn bld-list-view" href="' + esc(livePath) + '" target="_blank" rel="noopener" title="Open the live page"><i class="fa-solid fa-arrow-up-right-from-square"></i></a> '
                    : '') +
                (isProtectedPage(p)
                    // Fixed page — editable, never deletable. Server enforces
                    // this too (403); this only keeps the button out of reach
                    // so nobody discovers the rule by having it refused.
                    ? '<span class="bld-list-locked" title="This is a fixed page and cannot be deleted. You can still edit its content.">' +
                          '<i class="fa-solid fa-lock" aria-hidden="true"></i></span>'
                    : '<button class="admin-toggle-btn btn-hide bld-list-delete" data-id="' + esc(id) + '" data-title="' + esc(p.title) + '"><i class="fa-solid fa-trash"></i></button>') +
            '</td>' +
        '</tr>';
    }).join('');

    tbody.querySelectorAll('.bld-list-edit').forEach((btn) =>
        btn.addEventListener('click', () => navigateTo('/admin/builder/' + btn.dataset.id)));
    tbody.querySelectorAll('.bld-list-delete').forEach((btn) =>
        btn.addEventListener('click', () => onDeleteClick(btn.dataset.id, btn.dataset.title)));
}

function slugify(s) {
    return String(s || '').toLowerCase().trim()
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/* Build the section list for a template. Sections get their ids/order here;
   props fall back to each component's own defaults when the template omits them. */
function sectionsFromTemplate(templateId) {
    const tpl = getTemplate(templateId);
    return (tpl.sections || []).map((s, i) => {
        const entry = COMPONENT_REGISTRY[s.type];
        return prefillPostDefaults({
            id: generateSectionId(),
            type: s.type,
            order: i,
            visible: true,
            props: clone(s.props || (entry && entry.defaultProps) || {}),
            layout: clone(s.layout || {}),
        });
    });
}

/* New blog posts / KB articles start with today's date, and blog posts with
   the first saved author from Strapi → Blog Settings, so neither has to be
   typed in each time. */
function prefillPostDefaults(section) {
    const p = section.props || {};
    if (section.type === 'blogHeader') {
        if (!p.publishDate) p.publishDate = todayIso();
        const settings = getBlogSettings();
        const a = settings && settings.authors && settings.authors[0];
        if (a) {
            p.authorName = a.name;
            p.authorRole = a.role || '';
            p.authorAvatar = a.photo || '';
        }
    }
    if (section.type === 'kbHeader' && !p.lastUpdated) p.lastUpdated = todayIso();
    section.props = p;
    return section;
}

/* New-page dialog — replaces two stacked window.prompt()s with a real form:
   live slug preview, template picker, inline validation. */
function onNewPageClick() {
    const existing = document.getElementById('bld-newpage');
    if (existing) existing.remove();

    /* Templates for one-off fixed pages mark themselves hidden (see the Help
       Center in templates.js) — they exist so the page can be re-seeded, not so
       a second copy can be made. Filter BEFORE mapping so the index-based
       "first card is preselected" logic lands on the first VISIBLE template
       rather than preselecting a card that was filtered out. */
    const pickable = BUILDER_TEMPLATES.filter((t) => !t.hidden);
    const cards = pickable.map((t, i) =>
        '<label class="bld-tpl' + (i === 0 ? ' is-selected' : '') + '">' +
        '<input type="radio" name="bld-tpl" value="' + t.id + '"' + (i === 0 ? ' checked' : '') + '>' +
        '<i class="fa-solid ' + t.icon + '" aria-hidden="true"></i>' +
        '<span class="bld-tpl-label">' + esc(t.label) + '</span>' +
        '<span class="bld-tpl-desc">' + esc(t.description) + '</span>' +
        '</label>').join('');

    const wrap = document.createElement('div');
    wrap.id = 'bld-newpage';
    wrap.className = 'bld-modal-backdrop';
    wrap.innerHTML =
        '<div class="bld-modal" role="dialog" aria-modal="true" aria-labelledby="bld-np-title">' +
        '<div class="bld-modal-head">' +
            '<h3 id="bld-np-title">New page</h3>' +
            '<button type="button" class="bld-modal-x" id="bld-np-cancel" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
        '<div class="bld-modal-body">' +
            '<label class="bld-field">' +
                '<span class="bld-field-label">Page title *</span>' +
                '<input type="text" class="bld-input" id="bld-np-title-input" placeholder="e.g. Summer Cloud Offer" autocomplete="off">' +
            '</label>' +
            '<label class="bld-field">' +
                '<span class="bld-field-label">URL slug</span>' +
                '<input type="text" class="bld-input" id="bld-np-slug" placeholder="summer-cloud-offer" autocomplete="off">' +
            '</label>' +
            '<p class="bld-np-preview">Will be live at <code id="bld-np-url">icsdc.com/…</code></p>' +
            '<p class="bld-np-error" id="bld-np-error" hidden></p>' +
            '<div class="bld-field-label bld-field-label-block">Start from</div>' +
            '<div class="bld-tpl-grid">' + cards + '</div>' +
        '</div>' +
        '<div class="bld-modal-foot">' +
            '<button type="button" class="admin-toggle-btn" id="bld-np-cancel2">Cancel</button>' +
            '<button type="button" class="admin-login-btn" id="bld-np-create"><i class="fa-solid fa-plus"></i> Create page</button>' +
        '</div>' +
        '</div>';
    document.body.appendChild(wrap);

    const titleEl = document.getElementById('bld-np-title-input');
    const slugEl = document.getElementById('bld-np-slug');
    const urlEl = document.getElementById('bld-np-url');
    const errEl = document.getElementById('bld-np-error');
    const createBtn = document.getElementById('bld-np-create');
    let slugTouched = false;

    // Keyed by template id, not sections — the page doesn't exist yet during
    // creation, so there is nothing to sniff. Mirrors pathPrefixForSections()'s
    // outcome for a page just created from each template (blog-post always
    // seeds a blogHeader, kb-article always seeds a kbHeader — see templates.js).
    const TEMPLATE_PATH_PREFIX = { 'blog-post': '/blogs/', 'kb-article': '/knowledge-base/' };
    function syncUrl() {
        const s = slugify(slugEl.value || titleEl.value);
        const tplId = (wrap.querySelector('.bld-tpl input:checked') || {}).value || 'blank';
        const prefix = TEMPLATE_PATH_PREFIX[tplId] || '/';
        urlEl.textContent = 'icsdc.com' + prefix + (s || '…');
    }
    titleEl.addEventListener('input', () => {
        if (!slugTouched) slugEl.value = slugify(titleEl.value);
        syncUrl();
    });
    slugEl.addEventListener('input', () => { slugTouched = true; syncUrl(); });

    function close() { wrap.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) {
        if (e.key === 'Escape') close();
        if (e.key === 'Enter' && document.activeElement !== createBtn) { e.preventDefault(); submit(); }
    }
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    document.getElementById('bld-np-cancel').addEventListener('click', close);
    document.getElementById('bld-np-cancel2').addEventListener('click', close);

    wrap.querySelectorAll('.bld-tpl input').forEach((r) => {
        r.addEventListener('change', () => {
            wrap.querySelectorAll('.bld-tpl').forEach((c) => c.classList.remove('is-selected'));
            r.closest('.bld-tpl').classList.add('is-selected');
            syncUrl();
        });
    });

    async function submit() {
        const title = titleEl.value.trim();
        const slug = slugify(slugEl.value || title);
        const tplId = (wrap.querySelector('.bld-tpl input:checked') || {}).value || 'blank';
        errEl.hidden = true;
        if (!title) { errEl.textContent = 'Give the page a title.'; errEl.hidden = false; titleEl.focus(); return; }
        if (!slug)  { errEl.textContent = 'That title has no usable URL slug — enter one manually.'; errEl.hidden = false; slugEl.focus(); return; }

        createBtn.disabled = true;
        createBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Creating…';
        try {
            const res = await BuilderAPI.createPage({ title, slug, sections: sectionsFromTemplate(tplId) });
            const newId = res?.data?.documentId || res?.data?.id;
            close();
            if (newId) navigateTo('/admin/builder/' + newId);
            else openList();
        } catch (err) {
            // The server rejects slugs that collide with an existing page — show it here.
            errEl.textContent = err.message || 'Could not create the page.';
            errEl.hidden = false;
            createBtn.disabled = false;
            createBtn.innerHTML = '<i class="fa-solid fa-plus"></i> Create page';
        }
    }
    createBtn.addEventListener('click', submit);
    syncUrl();
    titleEl.focus();
}

async function onDeleteClick(documentId, title) {
    if (!confirm('Delete "' + title + '"? This cannot be undone.')) return;
    try {
        await BuilderAPI.deletePage(documentId);
        await openList();
    } catch (err) {
        alert('Delete failed: ' + err.message);
    }
}

/* SEO fields modal — Meta Title / Meta Description on state.page.
   Mirrors onNewPageClick()'s modal shell. Both fields already round-trip
   through the save/publish payloads (see onSaveDraft/onPublish below) and
   already drive the server-side <head> injection and its title/excerpt/body
   fallback chain (server.js blogSeoFor / fetchBuilderPageMeta) — this dialog
   only adds the missing piece: somewhere in the editor to actually type them
   in. It edits state.page in memory and does not call the API itself; Save
   Draft / Publish send whatever is in state.page, same as the title field. */
const SEO_TITLE_MAX = 255;   // mirrors builder-page schema: metaTitle maxLength
const SEO_DESC_MAX = 500;    // mirrors builder-page schema: metaDescription maxLength

function onSeoClick() {
    const existing = document.getElementById('bld-seo-modal');
    if (existing) existing.remove();

    const wrap = document.createElement('div');
    wrap.id = 'bld-seo-modal';
    wrap.className = 'bld-modal-backdrop';
    wrap.innerHTML =
        '<div class="bld-modal" role="dialog" aria-modal="true" aria-labelledby="bld-seo-title">' +
        '<div class="bld-modal-head">' +
            '<h3 id="bld-seo-title">SEO</h3>' +
            '<button type="button" class="bld-modal-x" id="bld-seo-cancel" aria-label="Close"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
        '<div class="bld-modal-body">' +
            '<p class="bld-np-preview">Shown in search results and social shares. Leave a field ' +
            'blank to fall back to the page title' + (pageHasContentFallback() ?
                ' / excerpt / article text' : '') + ' automatically — this page is not required to set either.</p>' +
            '<label class="bld-field">' +
                '<span class="bld-field-label">Meta title</span>' +
                '<input type="text" class="bld-input" id="bld-seo-title-input" maxlength="' + SEO_TITLE_MAX + '" ' +
                    'placeholder="' + esc(state.page.title || 'Defaults to the page title') + '" autocomplete="off">' +
                '<span class="bld-field-hint" id="bld-seo-title-count"></span>' +
            '</label>' +
            '<label class="bld-field">' +
                '<span class="bld-field-label">Meta description</span>' +
                '<textarea class="bld-input bld-textarea" id="bld-seo-desc-input" maxlength="' + SEO_DESC_MAX + '" ' +
                    'rows="3" placeholder="Defaults to the article excerpt or body text" autocomplete="off"></textarea>' +
                '<span class="bld-field-hint" id="bld-seo-desc-count"></span>' +
            '</label>' +
        '</div>' +
        '<div class="bld-modal-foot">' +
            '<button type="button" class="admin-toggle-btn" id="bld-seo-cancel2">Cancel</button>' +
            '<button type="button" class="admin-login-btn" id="bld-seo-save"><i class="fa-solid fa-check"></i> Save</button>' +
        '</div>' +
        '</div>';
    document.body.appendChild(wrap);

    const titleEl = document.getElementById('bld-seo-title-input');
    const descEl = document.getElementById('bld-seo-desc-input');
    const titleCount = document.getElementById('bld-seo-title-count');
    const descCount = document.getElementById('bld-seo-desc-count');
    titleEl.value = state.page.metaTitle || '';
    descEl.value = state.page.metaDescription || '';

    function updateCount(el, countEl, max) {
        countEl.textContent = el.value.length + ' / ' + max;
        countEl.classList.toggle('is-near-limit', el.value.length > max * 0.9);
    }
    updateCount(titleEl, titleCount, SEO_TITLE_MAX);
    updateCount(descEl, descCount, SEO_DESC_MAX);
    titleEl.addEventListener('input', () => updateCount(titleEl, titleCount, SEO_TITLE_MAX));
    descEl.addEventListener('input', () => updateCount(descEl, descCount, SEO_DESC_MAX));

    function close() { wrap.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
    document.getElementById('bld-seo-cancel').addEventListener('click', close);
    document.getElementById('bld-seo-cancel2').addEventListener('click', close);

    document.getElementById('bld-seo-save').addEventListener('click', () => {
        state.page.metaTitle = titleEl.value.trim();
        state.page.metaDescription = descEl.value.trim();
        markDirty();
        close();
    });

    titleEl.focus();
}

// True for a blog post OR a Knowledge Base article — the two page kinds whose
// server-side SEO (blogSeoFor / kbSeoFor) falls all the way through to text
// pulled from the article body when both fields are left blank here. A plain
// builder page's fallback stops at its own title (fetchBuilderPageMeta), so
// only these two get the extra "/ excerpt / article text" wording in the
// modal's hint above.
function pageHasContentFallback() {
    const types = new Set((state.page.sections || []).map((s) => s.type));
    return types.has('blogHeader') || types.has('kbHeader');
}

/* ══════ EDITOR VIEW ═════════════════════════════════════ */
async function openEditor(documentId) {
    state.mode = 'edit';
    state.dirty = false;
    state.selectedSectionId = null;

    const root = getRoot();
    root.innerHTML =
        '<div class="bld-editor">' +
            '<div class="bld-editor-topbar">' +
                '<button class="bld-back-btn" id="bld-back-btn"><i class="fa-solid fa-arrow-left"></i> All Pages</button>' +
                '<div class="bld-editor-title">' +
                    '<input type="text" id="bld-page-title" class="bld-title-input" placeholder="Page title">' +
                    '<span class="bld-slug-display" id="bld-slug-display"></span>' +
                '</div>' +
                '<div class="bld-editor-actions">' +
                    '<div class="bld-viewport-toggle" role="group" aria-label="Preview width">' +
                        '<button data-vw="desktop" class="is-active" title="Desktop"><i class="fa-solid fa-display"></i></button>' +
                        '<button data-vw="tablet" title="Tablet (768px)"><i class="fa-solid fa-tablet-screen-button"></i></button>' +
                        '<button data-vw="mobile" title="Mobile (390px)"><i class="fa-solid fa-mobile-screen"></i></button>' +
                    '</div>' +
                    '<span class="bld-zoom-badge" id="bld-zoom-badge" title="Canvas render width · zoom"></span>' +
                    '<button id="bld-seo-btn"     class="admin-toggle-btn"><i class="fa-solid fa-magnifying-glass-chart"></i> SEO</button>' +
                    '<button id="bld-history-btn" class="admin-toggle-btn"><i class="fa-solid fa-clock-rotate-left"></i> History</button>' +
                    '<button id="bld-save-btn"    class="admin-toggle-btn btn-show"><i class="fa-solid fa-floppy-disk"></i> Save Draft</button>' +
                    '<button id="bld-preview-btn" class="admin-toggle-btn btn-show"><i class="fa-solid fa-eye"></i> Preview</button>' +
                    '<button id="bld-publish-btn" class="admin-login-btn"><i class="fa-solid fa-upload"></i> Publish</button>' +
                '</div>' +
            '</div>' +
            '<div class="bld-editor-body">' +
                '<aside class="bld-panel bld-panel-left">' +
                    '<h3 class="bld-panel-title">Components</h3>' +
                    '<div id="bld-library"></div>' +
                '</aside>' +
                '<main class="bld-canvas-wrap bld-canvas-wrap-live">' +
                    '<div class="bld-canvas-stage" id="bld-canvas-stage">' +
                        /* URL is deliberately STABLE — it used to carry &v=Date.now(),
                           which made every mount a unique URL and therefore a full cold
                           boot (nothing in the iframe could ever be reused). That existed
                           to dodge a stale cached module rendering a blank canvas, but
                           that's now handled properly: builder-template.html revalidates
                           on every load (Cache-Control: must-revalidate) and its scripts
                           carry explicit ?v= versions. Keeping it stable lets the browser
                           reuse the shell, CSS and modules between mounts. */
                        '<iframe id="bld-canvas-frame" class="bld-canvas-frame" src="/builder/__canvas?canvas=1" title="Page canvas"></iframe>' +
                    '</div>' +
                '</main>' +
                '<div class="bld-resize-handle" id="bld-resize-handle" title="Drag to resize"></div>' +
                '<aside class="bld-panel bld-panel-right">' +
                    '<h3 class="bld-panel-title">Properties</h3>' +
                    '<div id="bld-properties"></div>' +
                '</aside>' +
            '</div>' +
            '<div class="bld-editor-footer">' +
                '<span id="bld-status" class="bld-status">Loading…</span>' +
            '</div>' +
        '</div>';

    /* Attach the canvas bridge NOW — before the awaited page fetch below.

       The iframe starts loading the instant that innerHTML lands, and posts
       bld:ready as soon as canvas-mode.js finishes (measured ~76ms locally).
       initCanvas() used to run only AFTER `await BuilderAPI.getPage()`, so any
       Strapi round-trip slower than the iframe — routinely the case against a
       local `strapi develop` — meant bld:ready was posted with no listener
       attached yet and was lost outright. The bridge then never flipped to
       ready, the queued render never sent, and the canvas sat blank until the
       12s watchdog fired. Reloading the canvas appeared to "fix" it only
       because by then the listener existed.

       Running it here closes the window completely rather than narrowing it:
       innerHTML → addEventListener is one synchronous run, so the iframe
       cannot finish loading in between. render()/highlight() are NOT called
       here — they need page data — but the bridge queues both internally
       until ready, so pushing them later (see pushCanvasState below) is safe. */
    initCanvas();

    // Load page data
    try {
        const res = await BuilderAPI.getPage(documentId);
        const page = res?.data;
        if (!page) {
            alert('Page not found.');
            navigateTo('/admin/builder');
            return;
        }
        state.page = {
            documentId: page.documentId || documentId,
            title: page.title || '',
            slug: page.slug || '',
            sections: Array.isArray(page.sections) ? page.sections : [],
            metaTitle: page.metaTitle || '',
            metaDescription: page.metaDescription || '',
            publishedAt: page.publishedAt || null,
            currentVersion: page.currentVersion || 1,
        };
    } catch (err) {
        alert('Failed to load page: ' + err.message);
        navigateTo('/admin/builder');
        return;
    }

    document.getElementById('bld-page-title').value = state.page.title;
    document.getElementById('bld-slug-display').textContent = livePathFor(state.page);

    document.getElementById('bld-back-btn').addEventListener('click', () => {
        if (state.dirty && !confirm('You have unsaved changes. Leave anyway?')) return;
        navigateTo('/admin/builder');
    });

    document.getElementById('bld-page-title').addEventListener('input', (e) => {
        state.page.title = e.target.value;
        markDirty();
    });

    document.getElementById('bld-save-btn').addEventListener('click', onSaveDraft);
    document.getElementById('bld-preview-btn').addEventListener('click', onPreview);
    document.getElementById('bld-publish-btn').addEventListener('click', onPublish);
    document.getElementById('bld-seo-btn').addEventListener('click', onSeoClick);
    document.getElementById('bld-history-btn').addEventListener('click', () => {
        openVersionHistory(state.page.documentId, () => openEditor(state.page.documentId));
    });

    renderComponentLibrary(document.getElementById('bld-library'), onAddSection);
    // Auto-select the first section so the properties panel is useful immediately
    // instead of showing an empty "select a section" placeholder.
    if (!state.selectedSectionId && state.page.sections.length) {
        state.selectedSectionId = state.page.sections[0].id;
    }
    // Bridge was created before the page fetch above — hand it the sections now.
    pushCanvasState();
    initViewportToggle();
    initPanelResize();
    renderProperties();
    setStatus(state.page.publishedAt ? 'Published · v' + state.page.currentVersion : 'Draft · v' + state.page.currentVersion);
}

function markDirty() {
    state.dirty = true;
    setStatus('Unsaved changes');
}

function setStatus(text) {
    const el = document.getElementById('bld-status');
    if (el) el.textContent = text;
}

/* ── Live WYSIWYG canvas (iframe + bridge) ───────────────── */
let canvasBridge = null;
let _refreshTimer = null;

function initCanvas() {
    const frame = document.getElementById('bld-canvas-frame');
    if (!frame) return;
    if (canvasBridge) { canvasBridge.destroy(); canvasBridge = null; }
    canvasBridge = createCanvasBridge(frame, {
        onSelect(id) {
            state.selectedSectionId = id;
            if (canvasBridge) canvasBridge.highlight(id);   // keep bridge's lastHighlight in sync
            renderProperties();
        },
        onReorder(ids) {
            const byId = {};
            state.page.sections.forEach((s) => { byId[s.id] = s; });
            const next = ids.map((id) => byId[id]).filter(Boolean);
            // keep any sections the canvas didn't report (safety)
            state.page.sections.forEach((s) => { if (!ids.includes(s.id)) next.push(s); });
            state.page.sections = next;
            state.page.sections.forEach((s, i) => (s.order = i));
            markDirty();
        },
        onInsert(type, index) { onAddSection(type, index); },
        onTimeout() { showCanvasError(); },
        onAction(action, id) {
            if (action === 'up') moveSection(id, -1);
            else if (action === 'down') moveSection(id, +1);
            else if (action === 'dup') duplicateSection(id);
            else if (action === 'del') deleteSection(id);
        },
    });
}

/* Push the loaded page into the canvas. Split out of initCanvas() because the
   bridge is now created BEFORE page data is fetched (see openEditor), so
   initCanvas() can no longer assume state.page exists. Both calls queue
   internally until the iframe reports ready, so this is safe whether the
   canvas finishes loading before or after the page fetch resolves. */
function pushCanvasState() {
    if (!canvasBridge || !state.page) return;
    canvasBridge.render(state.page.sections);
    if (state.selectedSectionId) canvasBridge.highlight(state.selectedSectionId);
}

/* The canvas iframe never reported ready — almost always a stale cached copy of
   page-renderer.js / canvas-mode.js. Tell the user instead of showing a blank. */
function showCanvasError() {
    const wrap = document.querySelector('.bld-canvas-wrap-live');
    if (!wrap || document.getElementById('bld-canvas-error')) return;
    const box = document.createElement('div');
    box.id = 'bld-canvas-error';
    box.className = 'bld-canvas-error';
    box.innerHTML =
        '<i class="fa-solid fa-triangle-exclamation" aria-hidden="true"></i>' +
        '<h3>Canvas didn’t load</h3>' +
        '<p>The preview frame never finished starting up. This is almost always a cached ' +
        'copy of the editor scripts.</p>' +
        '<p><strong>Press Ctrl+Shift+R</strong> (Cmd+Shift+R on Mac) to hard-refresh, then reopen this page.</p>' +
        '<button type="button" id="bld-canvas-retry" class="admin-toggle-btn btn-show">' +
        '<i class="fa-solid fa-rotate"></i> Reload canvas</button>';
    wrap.appendChild(box);
    const btn = document.getElementById('bld-canvas-retry');
    if (btn) btn.addEventListener('click', () => {
        box.remove();
        const f = document.getElementById('bld-canvas-frame');
        if (f) f.src = '/builder/__canvas?canvas=1&v=' + Date.now();
        // Rebuild the bridge first, then push state — initCanvas() no longer
        // renders on its own (see pushCanvasState).
        initCanvas();
        pushCanvasState();
    });
}

/* Debounced re-render so typing in the property panel feels live
   without re-rendering the whole page on every keystroke. */
function refreshCanvas(immediate) {
    if (!canvasBridge) return;
    clearTimeout(_refreshTimer);
    if (immediate) { canvasBridge.render(state.page.sections); return; }
    _refreshTimer = setTimeout(() => canvasBridge.render(state.page.sections), 160);
}

/* ── Viewport + scale-to-fit ──────────────────────────────────
   The iframe always renders at a TRUE device width so the page picks the
   right CSS breakpoint, then we scale it down to fit the available panel.
   Rendering a desktop site into a ~600px panel would otherwise trigger the
   tablet layout — a WYSIWYG preview that lies about what visitors see. */
/* Desktop MUST sit above the site's largest breakpoint (max-width:1365px, used
   ~51 times) — at 1280px the canvas silently rendered the tablet layout, e.g.
   who-we-are stacked instead of side-by-side. 1440 is a standard desktop width
   comfortably clear of it. Tablet/mobile match real device widths. */
const VIEWPORT_WIDTHS = { desktop: 1440, tablet: 768, mobile: 390 };
let currentViewport = 'desktop';

function applyViewport() {
    const wrap = document.querySelector('.bld-canvas-wrap-live');
    const stage = document.getElementById('bld-canvas-stage');
    const frame = document.getElementById('bld-canvas-frame');
    if (!wrap || !stage || !frame) return;

    const deviceW = VIEWPORT_WIDTHS[currentViewport] || VIEWPORT_WIDTHS.desktop;
    const pad = 28;                                     // .bld-canvas-wrap-live padding × 2
    const availW = Math.max(240, wrap.clientWidth - pad);
    const availH = Math.max(320, wrap.clientHeight - pad);
    const scale = Math.min(1, availW / deviceW);        // never scale up past 1:1

    // Give the iframe enough CSS height that, once scaled, it fills the panel.
    const deviceH = Math.round(availH / scale);
    frame.style.width = deviceW + 'px';
    frame.style.height = deviceH + 'px';
    frame.style.transform = scale < 1 ? 'scale(' + scale + ')' : 'none';

    // The stage occupies the post-scale footprint so centring + scrolling work.
    stage.style.width = Math.round(deviceW * scale) + 'px';
    stage.style.height = Math.round(deviceH * scale) + 'px';

    const badge = document.getElementById('bld-zoom-badge');
    if (badge) badge.textContent = deviceW + 'px · ' + Math.round(scale * 100) + '%';
}

function initViewportToggle() {
    document.querySelectorAll('.bld-viewport-toggle button').forEach((btn) => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.bld-viewport-toggle button').forEach((b) => b.classList.remove('is-active'));
            btn.classList.add('is-active');
            currentViewport = btn.dataset.vw || 'desktop';
            applyViewport();
        });
    });

    applyViewport();
    // Keep the fit correct when the window (or panel) resizes.
    if (window.ResizeObserver) {
        const wrap = document.querySelector('.bld-canvas-wrap-live');
        if (wrap) {
            if (_canvasResizeObs) _canvasResizeObs.disconnect();
            _canvasResizeObs = new ResizeObserver(() => applyViewport());
            _canvasResizeObs.observe(wrap);
        }
    } else {
        window.addEventListener('resize', applyViewport);
    }
}
let _canvasResizeObs = null;

/* ── Resizable properties panel ────────────────────────────
   The right column width is a CSS var on .bld-editor-body so it can be
   dragged; persisted per-browser so it survives reloads. */
const RIGHT_PANEL_KEY = 'icsdc_bld_right_panel_w';
const RIGHT_PANEL_MIN = 280;
const RIGHT_PANEL_MAX = 640;

function initPanelResize() {
    const body = document.querySelector('.bld-editor-body');
    const handle = document.getElementById('bld-resize-handle');
    if (!body || !handle) return;

    const saved = Number(localStorage.getItem(RIGHT_PANEL_KEY));
    if (saved >= RIGHT_PANEL_MIN && saved <= RIGHT_PANEL_MAX) {
        body.style.setProperty('--bld-right-w', saved + 'px');
    }

    let startX = 0;
    let startWidth = 0;

    function onMove(e) {
        const x = e.touches ? e.touches[0].clientX : e.clientX;
        const next = Math.min(RIGHT_PANEL_MAX, Math.max(RIGHT_PANEL_MIN, startWidth + (startX - x)));
        body.style.setProperty('--bld-right-w', next + 'px');
        applyViewport();
    }

    function onUp() {
        document.removeEventListener('mousemove', onMove);
        document.removeEventListener('mouseup', onUp);
        document.removeEventListener('touchmove', onMove);
        document.removeEventListener('touchend', onUp);
        document.body.classList.remove('bld-resizing');
        handle.classList.remove('is-dragging');
        const width = parseFloat(getComputedStyle(body).getPropertyValue('--bld-right-w')) ||
            document.querySelector('.bld-panel-right').getBoundingClientRect().width;
        localStorage.setItem(RIGHT_PANEL_KEY, String(Math.round(width)));
    }

    function onDown(e) {
        e.preventDefault();
        startX = e.touches ? e.touches[0].clientX : e.clientX;
        startWidth = document.querySelector('.bld-panel-right').getBoundingClientRect().width;
        document.body.classList.add('bld-resizing');
        handle.classList.add('is-dragging');
        document.addEventListener('mousemove', onMove);
        document.addEventListener('mouseup', onUp);
        document.addEventListener('touchmove', onMove);
        document.addEventListener('touchend', onUp);
    }

    handle.addEventListener('mousedown', onDown);
    handle.addEventListener('touchstart', onDown, { passive: false });
}

function renderProperties() {
    const root = document.getElementById('bld-properties');
    if (!root) return;
    const sec = state.page.sections.find((s) => s.id === state.selectedSectionId);
    renderPropertyEditor(root, sec || null, (updated) => {
        const idx = state.page.sections.findIndex((s) => s.id === updated.id);
        if (idx >= 0) {
            state.page.sections[idx] = updated;
            markDirty();
            refreshCanvas();
        }
    });
}

/* ── Section ops ─────────────────────────────────────────── */
function onAddSection(type, atIndex) {
    const entry = COMPONENT_REGISTRY[type];
    if (!entry) return;
    const section = prefillPostDefaults({
        id: generateSectionId(),
        type,
        order: state.page.sections.length,
        visible: true,
        props: clone(entry.defaultProps || {}),
        layout: {},
    });
    const idx = (typeof atIndex === 'number' && atIndex >= 0 && atIndex <= state.page.sections.length)
        ? atIndex : state.page.sections.length;
    state.page.sections.splice(idx, 0, section);
    state.page.sections.forEach((s, i) => (s.order = i));
    state.selectedSectionId = section.id;
    markDirty();
    refreshCanvas(true);
    if (canvasBridge) canvasBridge.highlight(section.id);
    renderProperties();
}

function moveSection(id, dir) {
    const idx = state.page.sections.findIndex((s) => s.id === id);
    const target = idx + dir;
    if (idx < 0 || target < 0 || target >= state.page.sections.length) return;
    const arr = state.page.sections;
    [arr[idx], arr[target]] = [arr[target], arr[idx]];
    arr.forEach((s, i) => (s.order = i));
    markDirty();
    refreshCanvas(true);
    if (canvasBridge) canvasBridge.highlight(id);
}

function duplicateSection(id) {
    const sec = state.page.sections.find((s) => s.id === id);
    if (!sec) return;
    const copy = clone(sec);
    copy.id = generateSectionId();
    const idx = state.page.sections.findIndex((s) => s.id === id);
    state.page.sections.splice(idx + 1, 0, copy);
    state.page.sections.forEach((s, i) => (s.order = i));
    state.selectedSectionId = copy.id;
    markDirty();
    refreshCanvas(true);
    if (canvasBridge) canvasBridge.highlight(copy.id);
    renderProperties();
}

function deleteSection(id) {
    if (!confirm('Delete this section?')) return;
    state.page.sections = state.page.sections.filter((s) => s.id !== id);
    state.page.sections.forEach((s, i) => (s.order = i));
    if (state.selectedSectionId === id) state.selectedSectionId = null;
    markDirty();
    refreshCanvas(true);
    renderProperties();
}

/* ── Save / Preview / Publish ────────────────────────────── */
/* Pasted images are placeholders in the article until their upload lands (see
   "Pasted images" in property-editor.js). Saving before then would store a
   placeholder instead of the image, so both save paths wait for zero. */
function blockedByPendingImageUploads() {
    const n = pendingPasteImageCount();
    if (!n) return false;
    setStatus('Wait — ' + n + ' pasted image' + (n === 1 ? ' is' : 's are') + ' still uploading');
    return true;
}

async function onSaveDraft() {
    if (blockedByPendingImageUploads()) return;
    const btn = document.getElementById('bld-save-btn');
    btn.disabled = true;
    setStatus('Saving…');
    try {
        const res = await BuilderAPI.updatePage(state.page.documentId, {
            title: state.page.title,
            sections: state.page.sections,
            metaTitle: state.page.metaTitle,
            metaDescription: state.page.metaDescription,
            changeSummary: 'Draft saved',
        });
        state.page.currentVersion = res?.data?.currentVersion || state.page.currentVersion + 1;
        state.dirty = false;
        setStatus('Saved · v' + state.page.currentVersion);
    } catch (err) {
        setStatus('Save failed');
        alert('Save failed: ' + err.message);
    } finally {
        btn.disabled = false;
    }
}

async function onPreview() {
    const btn = document.getElementById('bld-preview-btn');
    btn.disabled = true;
    try {
        const { token } = await BuilderAPI.createPreviewToken({
            slug: state.page.slug,
            sections: state.page.sections,
            title: state.page.title,
            metaTitle: state.page.metaTitle,
            metaDescription: state.page.metaDescription,
        });
        const url = '/builder/preview/' + encodeURIComponent(state.page.slug) + '?token=' + encodeURIComponent(token);
        const opened = window.open(url, '_blank', 'noopener');
        if (!opened) alert('Preview was blocked by your browser. Allow pop-ups for this site.');
    } catch (err) {
        alert('Preview failed: ' + err.message);
    } finally {
        btn.disabled = false;
    }
}

async function onPublish() {
    if (blockedByPendingImageUploads()) return;
    if (!confirm('Publish this page? It will be live at /' + state.page.slug)) return;
    const btn = document.getElementById('bld-publish-btn');
    btn.disabled = true;
    setStatus('Publishing…');
    try {
        // Save first to make sure the draft has the current sections
        await BuilderAPI.updatePage(state.page.documentId, {
            title: state.page.title,
            sections: state.page.sections,
            metaTitle: state.page.metaTitle,
            metaDescription: state.page.metaDescription,
            changeSummary: 'Saved before publish',
        });
        await BuilderAPI.publishPage(state.page.documentId);
        state.dirty = false;
        state.page.publishedAt = new Date().toISOString();
        setStatus('Published · v' + state.page.currentVersion);
        showPublishSuccess();
    } catch (err) {
        setStatus('Publish failed');
        alert('Publish failed: ' + err.message);
    } finally {
        btn.disabled = false;
    }
}

/* Post-publish confirmation: live URL + one-click crawler-snapshot rebuild
   (crawlers get the prerendered snapshot; it must be regenerated after publish). */
function showPublishSuccess() {
    const path = pathPrefixForSections(state.page.sections) + state.page.slug;
    const existing = document.getElementById('bld-publish-toast');
    if (existing) existing.remove();
    const toast = document.createElement('div');
    toast.id = 'bld-publish-toast';
    toast.className = 'bld-publish-toast';
    toast.innerHTML =
        '<div class="bld-toast-row">' +
            '<i class="fa-solid fa-circle-check" aria-hidden="true"></i>' +
            '<span>Published — live at <a href="' + path + '" target="_blank" rel="noopener"><code>icsdc.com' + path + '</code></a></span>' +
            '<button id="bld-toast-close" class="bld-toast-close" title="Dismiss"><i class="fa-solid fa-xmark"></i></button>' +
        '</div>' +
        '<div class="bld-toast-row bld-toast-sub">' +
            '<span>Crawlers use a static snapshot — rebuild it so search/AI bots see the new content.</span>' +
            '<button id="bld-toast-rebuild" class="admin-toggle-btn btn-show"><i class="fa-solid fa-bolt"></i> Rebuild snapshot</button>' +
        '</div>';
    document.body.appendChild(toast);
    document.getElementById('bld-toast-close').addEventListener('click', () => toast.remove());
    document.getElementById('bld-toast-rebuild').addEventListener('click', async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        b.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Building…';
        try {
            const res = await BuilderAPI.rebuildSnapshot(path);
            if (!res.ok) throw new Error('request failed');
            b.innerHTML = '<i class="fa-solid fa-check"></i> Build started';
        } catch (err) {
            b.disabled = false;
            b.innerHTML = '<i class="fa-solid fa-bolt"></i> Rebuild snapshot';
            alert('Could not start snapshot build: ' + err.message);
        }
    });
}

/* ── Routing helper (uses History API) ───────────────────── */
function navigateTo(url) {
    window.history.pushState({}, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
}

window.addEventListener('popstate', () => {
    if (isBuilderRoute()) mountBuilder();
});

// Initial mount when this module loads (after login completes)
if (isBuilderRoute() && document.getElementById('view-builder')) {
    mountBuilder();
}

// Re-mount when shown by admin.js (uses a custom event hook)
window.addEventListener('icsdc:show-builder', () => mountBuilder());
