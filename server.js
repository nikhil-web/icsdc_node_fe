require('dotenv').config();

const express = require('express');
const http    = require('http');
const { Server: SocketServer } = require('socket.io');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const { spawn } = require('child_process');

const app = express();

const publicPath = path.join(__dirname, 'public/ICSDC_Frontend');

// ── Built output (scripts/build.js) ───────────────────────
// build/ICSDC_Frontend mirrors public/ICSDC_Frontend containing minified CSS/JS
// plus HTML whose asset references carry ?v=<content-hash>. Declared here (not
// beside the static mounts further down) because sitePage() below is used by
// routes that are registered earlier in the file.
//
// Skipped in development so a stale build/ can never shadow live source edits —
// that failure mode is silent and costs real debugging time. npm run dev sets
// NODE_ENV=development for exactly this reason.
const BUILD_DIR = path.join(__dirname, 'build/ICSDC_Frontend');
const useMinified = process.env.NODE_ENV !== 'development' && fs.existsSync(BUILD_DIR);

/**
 * Resolve a site file, preferring the build.
 *
 * The page routes read HTML off disk themselves (sendPageWithSeo injects the
 * SEO head, sendFile for 404s) rather than going through express.static — so
 * without this they would serve the SOURCE HTML and none of the content-hashed
 * asset URLs the build produced. Memoised: the build is immutable while the
 * process runs, since scripts/build.js publishes by atomic rename and prestart
 * rebuilds before boot.
 */
const _siteFileCache = new Map();
function sitePage(...segments) {
    const rel = path.join(...segments);
    if (_siteFileCache.has(rel)) return _siteFileCache.get(rel);
    let resolved = path.join(publicPath, rel);
    if (useMinified) {
        const built = path.join(BUILD_DIR, rel);
        if (fs.existsSync(built)) resolved = built;
    }
    _siteFileCache.set(rel, resolved);
    return resolved;
}

const STRAPI_URL = process.env.STRAPI_URL || 'http://localhost:1337';
const STRAPI_TOKEN = process.env.STRAPI_TOKEN || '';
// STRAPI_URL is how THIS SERVER reaches Strapi (often http://localhost:1337 when
// Node and Strapi run as sibling services on the same box — fast + no public
// exposure needed for that hop). It must never be handed to a BROWSER: a remote
// admin's browser resolves "localhost" to their OWN machine, not the server, so
// any URL built from STRAPI_URL and sent in an API response 404s/refuses for
// everyone except someone who happens to run Strapi locally on their own port
// 1337 too. STRAPI_PUBLIC_URL is the address a browser can actually reach —
// falls back to STRAPI_URL for pure-local dev where they're the same host.
const STRAPI_PUBLIC_URL = process.env.STRAPI_PUBLIC_URL || STRAPI_URL;

/* Per-request fallback for the line above. STRAPI_PUBLIC_URL fixed the media
   picker/property-panel image URLs for anyone who set the env var (see
   a596f11 "Fix builder media URLs leaking the server's internal Strapi
   origin") — but that fix still DEPENDED on an operator remembering to set
   STRAPI_PUBLIC_URL in production's .env, and evidently nobody has: the
   picker on the live site is still building <img src="http://localhost:1337/...">,
   which resolves to the visiting ADMIN's own machine, not the server, so
   every thumbnail 404s there while working fine for whoever tested it
   locally (where localhost:1337 genuinely is reachable).

   This mirrors config.js's own hostname -> Strapi-host table — the one the
   PUBLIC site already trusts to pick the right Strapi origin per domain —
   using the incoming request's Host header as the equivalent of
   window.location.hostname server-side. An explicit STRAPI_PUBLIC_URL env
   var always wins over this guess: an operator who set it deliberately knows
   their deployment better than a hostname table can. Anything not in the
   table (localhost, an internal IP, a host we don't recognise) falls through
   to STRAPI_PUBLIC_URL exactly as before this function existed — zero change
   for local dev or any environment that already works today. */
function strapiPublicUrlForRequest(req) {
    if (process.env.STRAPI_PUBLIC_URL) return STRAPI_PUBLIC_URL;
    const host = String((req && req.hostname) || '').toLowerCase();
    if (host === 'icsdc.com' || host === 'www.icsdc.com' || host === 'dev.icsdc.com') {
        return 'https://admin.icsdc.com';
    }
    return STRAPI_PUBLIC_URL;
}

// ── Crawler prerendering (dynamic rendering) ──────────────
// Fully-rendered static snapshots (built by prerender.js) live in /prerendered and
// are served to known crawlers so non-JS bots get real content. Humans get the SPA.
const prerenderDir = path.join(publicPath, 'prerendered');
const BOT_UA_RE = /(ClaudeBot|anthropic-ai|Claude-Web|Claude-User|Claude-SearchBot|GPTBot|ChatGPT-User|OAI-SearchBot|PerplexityBot|CCBot|Google-Extended|Googlebot|Google-InspectionTool|Bingbot|Slurp|DuckDuckBot|Baiduspider|YandexBot|Applebot|Amazonbot|meta-externalagent|facebookexternalhit|Twitterbot|LinkedInBot|Slackbot|WhatsApp|TelegramBot|Discordbot|redditbot)/i;

// Map a request path → snapshot file. MUST match snapshotFile() in prerender.js.
function snapshotFileForPath(p) {
    if (!p || p === '/') return path.join(prerenderDir, 'home.html');
    p = p.replace(/\/$/, '');
    if (p.startsWith('/legal/')) return path.join(prerenderDir, 'legal', p.slice('/legal/'.length) + '.html');
    return path.join(prerenderDir, p.replace(/^\//, '') + '.html');
}

/* Paths that are currently live, mirroring sitemap.xml. Kept in memory by
   writeSitemapFile(), which already runs on boot, publish, delete and Page
   Registry toggle.

   The crawler middleware needs this because it runs BEFORE the page routes, and
   used to serve any snapshot whose file existed. Nothing ever deletes a snapshot
   file, so deleting a blog post left crawlers being served the full article with
   a 200 while humans got a 404 — and a search engine only drops a URL when IT
   sees the 404, so the dead page stayed indexed indefinitely. Same for a hidden
   page, a renamed slug, or a delete made straight from Strapi's own admin, which
   never touches this app at all. */
const livePaths = new Set();

// Tracks an in-progress admin-triggered prerender build.
const prerenderState = { running: false, startedAt: null, finishedAt: null, exitCode: null, log: '' };

// Allow large JSON bodies for builder pages (sections array can be sizeable).
app.use(express.json({ limit: '2mb' }));

// ── Page registry cache ───────────────────────────────────
// slug → isLive (boolean). Populated on startup, refreshed on every toggle.
const pageCache = new Map();

async function refreshPageCache() {
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/page-registries?pagination[pageSize]=200`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        if (!r.ok) return;
        const { data } = await r.json();
        pageCache.clear();
        (data || []).forEach(function (item) {
            const d = item.attributes || item;
            if (d.slug) pageCache.set(d.slug, d.isLive !== false);
        });
        console.log(`[page-cache] ${pageCache.size} entries loaded`);
    } catch (err) {
        console.error('[page-cache] refresh failed:', err.message);
    }
}

/* Proxy: /api/strapi/* → Strapi (token stays server-side).
   This route is PUBLIC and attaches the server's full-access token, so it must
   only do what the public site itself needs — otherwise anyone can use it as an
   authenticated Strapi client. Previously it forwarded every method and path:
   contact submissions and the users list were readable, and any collection
   (including page-schemas, which is injected into <head>) was writable.

   - Writes: only POST /api/contact-submissions (contact-us, contact popup,
     hero form, builder contact form — all via postAPI or a direct fetch).
   - Reads: GET/HEAD, except collections holding private data or server-only
     config. The admin panel reads those through its own authed /api/admin/*
     routes and server.js reads Strapi directly, so neither uses this proxy.
   - Drafts: the public site only ever renders published content; draft reads
     (builder preview, admin) go through server-side routes. */
const PROXY_WRITE_ALLOW = [
    { method: 'POST', re: /^\/api\/contact-submissions\/?$/ },
];
const PROXY_READ_DENY = [
    /^\/api\/contact-submissions(\/|$)/,
    /^\/api\/whatsapp-leads(\/|$)/,
    /^\/api\/chat-sessions(\/|$)/,
    /^\/api\/page-registries(\/|$)/,
    /^\/api\/page-schemas(\/|$)/,       // server.js injects it; editors' notes stay private
    /^\/api\/users(\/|$)/,
    /^\/api\/users-permissions(\/|$)/,
    /^\/api\/auth(\/|$)/,
    /^\/api\/connect(\/|$)/,
];
const PROXY_DRAFT_RE = /(^|&)(status=draft|publicationState=preview)(&|$)/i;

function proxyRequestAllowed(req) {
    let p = req.path;
    try { p = decodeURIComponent(p); } catch { return false; }
    p = p.replace(/\/{2,}/g, '/').toLowerCase();
    if (p.includes('..')) return false;
    if (req.method === 'GET' || req.method === 'HEAD') {
        if (PROXY_READ_DENY.some((re) => re.test(p))) return false;
        let q = req.url.includes('?') ? req.url.slice(req.url.indexOf('?') + 1) : '';
        try { q = decodeURIComponent(q); } catch { return false; }
        return !PROXY_DRAFT_RE.test(q);
    }
    return PROXY_WRITE_ALLOW.some((r) => r.method === req.method && r.re.test(p));
}

app.use('/api/strapi', async (req, res) => {
    if (!proxyRequestAllowed(req)) {
        return res.status(403).json({ data: null, error: { status: 403, name: 'ForbiddenError', message: 'Forbidden' } });
    }
    const target = `${STRAPI_URL}${req.url}`;
    try {
        const opts = {
            method: req.method,
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${STRAPI_TOKEN}`,
            },
        };
        if (req.method !== 'GET' && req.method !== 'HEAD') {
            opts.body = JSON.stringify(req.body);
        }
        const upstream = await fetch(target, opts);
        const contentType = upstream.headers.get('content-type') || '';
        const data = contentType.includes('application/json')
            ? await upstream.json()
            : { error: await upstream.text() };
        res.status(upstream.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Strapi proxy error', detail: err.message });
    }
});

// ── Admin auth middleware ─────────────────────────────────
async function requireAdminAuth(req, res, next) {
    const auth = req.headers.authorization;
    if (!auth || !auth.startsWith('Bearer ')) {
        return res.status(401).json({ error: 'Unauthorized' });
    }
    try {
        const r = await fetch(`${STRAPI_URL}/api/users/me`, {
            headers: { Authorization: auth },
        });
        if (!r.ok) return res.status(401).json({ error: 'Invalid or expired token' });
        req.adminUser = await r.json();
        next();
    } catch {
        res.status(502).json({ error: 'Auth check failed' });
    }
}

// ── Admin: login ──────────────────────────────────────────
app.post('/api/admin/login', async (req, res) => {
    try {
        const r = await fetch(`${STRAPI_URL}/api/auth/local`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                identifier: req.body.identifier,
                password: req.body.password,
            }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Login failed', detail: err.message });
    }
});

// ── Admin: contact submissions ────────────────────────────
// Strapi caps a page at 100 rows (maxLimit), so a single request silently
// stopped the Leads count at 100. Walk every page.
async function fetchAllContactSubmissions() {
    const headers = { Authorization: `Bearer ${STRAPI_TOKEN}` };
    const rows = [];
    for (let page = 1, pageCount = 1; page <= pageCount && page <= 200; page++) {
        const r = await fetch(
            `${STRAPI_URL}/api/contact-submissions?sort=createdAt:desc&pagination[page]=${page}&pagination[pageSize]=100`,
            { headers });
        if (!r.ok) throw new Error(`Strapi HTTP ${r.status} on page ${page}`);
        const json = await r.json();
        rows.push(...(json.data || []));
        pageCount = (json.meta && json.meta.pagination && json.meta.pagination.pageCount) || 1;
    }
    return rows;
}

app.get('/api/admin/submissions', requireAdminAuth, async (req, res) => {
    try {
        const data = await fetchAllContactSubmissions();
        res.json({ data, meta: { pagination: { page: 1, pageSize: data.length, pageCount: 1, total: data.length } } });
    } catch (err) {
        res.status(502).json({ error: 'Failed to fetch submissions', detail: err.message });
    }
});

// ── Admin: page registry ──────────────────────────────────
app.get('/api/admin/pages', requireAdminAuth, async (req, res) => {
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/page-registries?sort=displayName:asc&pagination[pageSize]=100`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to fetch pages', detail: err.message });
    }
});

// ── Admin: health ─────────────────────────────────────────
app.get('/api/admin/health', requireAdminAuth, async (req, res) => {
    let strapiStatus = 'ok';
    try {
        const r = await fetch(`${STRAPI_URL}/_health`);
        if (!r.ok) strapiStatus = 'down';
    } catch {
        strapiStatus = 'down';
    }
    res.json({ express: 'ok', strapi: strapiStatus });
});

// ── Admin: toggle page live status ───────────────────────
app.patch('/api/admin/pages/:id', requireAdminAuth, async (req, res) => {
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/page-registries/${req.params.id}`,
            {
                method: 'PUT',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${STRAPI_TOKEN}`,
                },
                body: JSON.stringify({ data: { isLive: req.body.isLive } }),
            }
        );
        const data = await r.json();
        if (r.ok) {
            // Keep cache in sync, THEN rewrite the static sitemap so the
            // hide/unhide takes effect for crawlers within seconds.
            refreshPageCache()
                .then(function () { return writeSitemapFile(req); })
                .catch(function (e) { console.warn('[sitemap] post-toggle regen failed:', e.message); });
        }
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to update page', detail: err.message });
    }
});

// ══════════════════════════════════════════════════════════
//  BUILDER PAGES — Admin API + Public Renderer
// ══════════════════════════════════════════════════════════

// Strapi helper — wraps fetch + bearer token
async function strapi(reqPath, opts = {}) {
    const target = `${STRAPI_URL}${reqPath}`;
    const headers = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${STRAPI_TOKEN}`,
        ...(opts.headers || {}),
    };
    return fetch(target, { ...opts, headers });
}

// ── Builder: list all pages (drafts + published) ─────────
app.get('/api/admin/builder/pages', requireAdminAuth, async (req, res) => {
    try {
        const r = await strapi(
            '/api/builder-pages?sort=updatedAt:desc&pagination[pageSize]=200&status=draft'
        );
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to fetch builder pages', detail: err.message });
    }
});

// ── Builder: get single page (returns draft if exists, else published) ──
app.get('/api/admin/builder/pages/:documentId', requireAdminAuth, async (req, res) => {
    try {
        const r = await strapi(
            `/api/builder-pages/${req.params.documentId}?status=draft`
        );
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to fetch builder page', detail: err.message });
    }
});

// ── Builder: create new page ─────────────────────────────
// Slugs that builder pages may never take: every static page file, legal,
// admin/api/assets plumbing. Builder pages publish at top-level /<slug>
// (2026-07-03), so collisions would shadow real pages.
function isReservedBuilderSlug(slug) {
    const s = String(slug || '').toLowerCase().replace(/^\/+|\/+$/g, '');
    if (!s || !/^[a-z0-9-]+$/.test(s)) return true;                 // invalid chars → reject
    // 'blogs' and 'knowledge-base' guard the nested /blogs/<slug> and
    // /knowledge-base/<slug> routes below — a top-level builder page at either
    // exact slug would otherwise be permanently unreachable (shadowed by the
    // explicit route, which Express matches first) rather than erroring at
    // creation time. 'blogs' was a pre-existing gap in this list, not new.
    const RESERVED = ['legal', 'admin', 'api', 'assets', 'builder', 'prerendered',
        'sitemap', 'robots', 'socket.io', 'index', 'home', '404', 'blogs', 'knowledge-base'];
    if (RESERVED.includes(s)) return true;
    try {
        if (fs.existsSync(path.join(publicPath, s + '.html'))) return true;   // static page exists
    } catch (_) {}
    return false;
}

app.post('/api/admin/builder/pages', requireAdminAuth, async (req, res) => {
    try {
        const { title, slug, sections, metaTitle, metaDescription, templateId } = req.body || {};
        if (!title || !slug) {
            return res.status(400).json({ error: 'title and slug are required' });
        }
        if (isReservedBuilderSlug(slug)) {
            return res.status(400).json({ error: 'This slug is reserved or already used by an existing site page. Choose another.' });
        }
        const r = await strapi('/api/builder-pages', {
            method: 'POST',
            body: JSON.stringify({
                data: {
                    title,
                    slug,
                    sections: Array.isArray(sections) ? sections : [],
                    metaTitle: metaTitle || title,
                    metaDescription: metaDescription || '',
                    templateId: templateId || null,
                    currentVersion: 1,
                    publishedVersion: 0,
                },
            }),
        });
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to create builder page', detail: err.message });
    }
});

// ── Builder: update (save draft) ─────────────────────────
app.put('/api/admin/builder/pages/:documentId', requireAdminAuth, async (req, res) => {
    try {
        const { title, sections, metaTitle, metaDescription, changeSummary } = req.body || {};
        const documentId = req.params.documentId;

        // Fetch current document to read currentVersion
        const cur = await strapi(`/api/builder-pages/${documentId}?status=draft`);
        const curData = await cur.json();
        const currentDoc = curData?.data || {};
        const nextVersion = (currentDoc.currentVersion || 1) + 1;

        // PUT update to Strapi
        const r = await strapi(`/api/builder-pages/${documentId}`, {
            method: 'PUT',
            body: JSON.stringify({
                data: {
                    title: title !== undefined ? title : currentDoc.title,
                    sections: Array.isArray(sections) ? sections : currentDoc.sections,
                    metaTitle: metaTitle !== undefined ? metaTitle : currentDoc.metaTitle,
                    metaDescription: metaDescription !== undefined ? metaDescription : currentDoc.metaDescription,
                    currentVersion: nextVersion,
                },
            }),
        });
        const data = await r.json();

        // Write version snapshot (best-effort — never block save if it fails)
        if (r.ok) {
            writeVersionSnapshot({
                documentId,
                versionNumber: nextVersion,
                sections: Array.isArray(sections) ? sections : currentDoc.sections || [],
                title: title || currentDoc.title || '',
                changeSummary: changeSummary || 'Draft saved',
                createdById: req.adminUser?.id || null,
            }).catch((err) => console.error('[builder] snapshot write failed:', err.message));
        }

        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to update builder page', detail: err.message });
    }
});

// ── Builder: publish page ────────────────────────────────
app.post('/api/admin/builder/pages/:documentId/publish', requireAdminAuth, async (req, res) => {
    try {
        const documentId = req.params.documentId;

        // Read current doc
        const cur = await strapi(`/api/builder-pages/${documentId}?status=draft`);
        const curData = await cur.json();
        const currentDoc = curData?.data;
        if (!currentDoc) return res.status(404).json({ error: 'Page not found' });

        // Strapi 5: trigger publish action
        const r = await strapi(`/api/builder-pages/${documentId}/actions/publish`, {
            method: 'POST',
            body: JSON.stringify({}),
        });
        // If the actions/publish endpoint is not available in this Strapi config,
        // fall back to PUT with publishedAt:
        let data;
        if (r.status === 404 || r.status === 405) {
            const fallback = await strapi(`/api/builder-pages/${documentId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    data: {
                        publishedAt: new Date().toISOString(),
                        publishedVersion: currentDoc.currentVersion || 1,
                    },
                }),
            });
            data = await fallback.json();
            res.status(fallback.status).json(data);
        } else {
            data = await r.json();
            // Also bump publishedVersion field
            await strapi(`/api/builder-pages/${documentId}`, {
                method: 'PUT',
                body: JSON.stringify({
                    data: { publishedVersion: currentDoc.currentVersion || 1 },
                }),
            }).catch(() => {});
            res.status(r.status).json(data);
        }

        bustBuilderMetaCache();   // new/updated meta must show at top-level URL immediately
        regenerateSitemapSoon('publish');   // a new post has to enter sitemap.xml now, not at next boot

        // Write a "published" snapshot
        writeVersionSnapshot({
            documentId,
            versionNumber: currentDoc.currentVersion || 1,
            sections: currentDoc.sections || [],
            title: currentDoc.title || '',
            changeSummary: 'Published',
            createdById: req.adminUser?.id || null,
        }).catch((err) => console.error('[builder] publish snapshot failed:', err.message));
    } catch (err) {
        res.status(502).json({ error: 'Failed to publish builder page', detail: err.message });
    }
});

/* Builder pages that exist as a fixture of the site, not as content someone
   happens to have made: editable in the builder like any other page, but never
   deletable and never renameable. The Help Center is one — it is the single
   landing page every Knowledge Base article and FAQ hangs off, and the KB grid,
   the /knowledge-base articles and any nav link all assume it stays put at a
   known slug. Losing it to a stray click in the page list would quietly break
   all of them, and "recreate it and remember to use the same slug" is not a
   recovery plan.

   Enforced server-side because that is the only place it can actually be
   enforced — the admin UI hides the delete button too (see builder-editor.js),
   but that is a courtesy, not the guarantee.

   'knowledgebase' (one word — distinct from the hyphenated /knowledge-base/
   article prefix, which is the ARTICLE route and stays as-is) is the slug the
   Strapi record now holds, so this page is an ordinary builder page served by
   /:page like any other — no special-case route needed to reach it.

   Named rather than inlined so the /help-center redirect below reads the same
   value — the two would silently disagree the next time this slug changes if
   each spelled it out separately. */
const HELP_CENTER_SLUG = 'knowledgebase';
const PROTECTED_BUILDER_SLUGS = [HELP_CENTER_SLUG];

function isProtectedBuilderSlug(slug) {
    return PROTECTED_BUILDER_SLUGS.includes(String(slug || '').toLowerCase());
}

// Expose the list so the admin UI marks the same pages this route refuses to
// delete, instead of keeping its own copy that can drift out of step.
app.get('/api/admin/builder/protected-slugs', requireAdminAuth, (req, res) => {
    res.json({ slugs: PROTECTED_BUILDER_SLUGS });
});

// ── Builder: delete page ─────────────────────────────────
app.delete('/api/admin/builder/pages/:documentId', requireAdminAuth, async (req, res) => {
    try {
        /* Resolve the slug before deleting — the route only receives a
           documentId, so there is no way to know what is about to be destroyed
           without asking first. A read failure here is deliberately fatal to
           the delete: if we cannot confirm the page is NOT protected, refusing
           is the safe direction. */
        let slug = null;
        try {
            const cur = await strapi(`/api/builder-pages/${req.params.documentId}?status=draft`);
            const curJson = await cur.json();
            slug = curJson?.data?.slug || null;
        } catch (_) {
            return res.status(502).json({ error: 'Could not verify the page before deleting it. Nothing was deleted.' });
        }

        if (isProtectedBuilderSlug(slug)) {
            return res.status(403).json({
                error: `"${slug}" is a protected page and cannot be deleted. You can still edit its content in the builder.`,
            });
        }

        const r = await strapi(`/api/builder-pages/${req.params.documentId}`, {
            method: 'DELETE',
        });
        bustBuilderMetaCache();   // top-level serving must reflect the delete immediately
        regenerateSitemapSoon('delete');   // and the deleted URL must leave sitemap.xml
        if (r.status === 204) return res.status(204).end();
        const data = await r.json();
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Failed to delete builder page', detail: err.message });
    }
});

// ── Builder: list versions for a page ────────────────────
app.get('/api/admin/builder/pages/:documentId/versions', requireAdminAuth, async (req, res) => {
    try {
        const knex = global.__builderKnex || null;
        if (!knex) return res.json({ data: [] });
        const rows = await knex('builder_page_versions')
            .where({ page_document_id: req.params.documentId })
            .orderBy('version_number', 'desc')
            .limit(50);
        res.json({ data: rows });
    } catch (err) {
        res.status(502).json({ error: 'Failed to fetch versions', detail: err.message });
    }
});

// ── Builder: rollback to a specific version ──────────────
app.post('/api/admin/builder/pages/:documentId/rollback', requireAdminAuth, async (req, res) => {
    try {
        const { versionNumber } = req.body || {};
        if (!versionNumber) return res.status(400).json({ error: 'versionNumber is required' });

        const knex = global.__builderKnex || null;
        if (!knex) return res.status(500).json({ error: 'Version store not initialised' });

        const snap = await knex('builder_page_versions')
            .where({ page_document_id: req.params.documentId, version_number: versionNumber })
            .first();
        if (!snap) return res.status(404).json({ error: 'Version not found' });

        // Restore as a new draft version
        const cur = await strapi(`/api/builder-pages/${req.params.documentId}?status=draft`);
        const curDoc = (await cur.json())?.data || {};
        const nextVersion = (curDoc.currentVersion || 1) + 1;

        const r = await strapi(`/api/builder-pages/${req.params.documentId}`, {
            method: 'PUT',
            body: JSON.stringify({
                data: {
                    title: snap.title_snapshot,
                    sections: snap.sections_snapshot,
                    currentVersion: nextVersion,
                },
            }),
        });
        const data = await r.json();

        writeVersionSnapshot({
            documentId: req.params.documentId,
            versionNumber: nextVersion,
            sections: snap.sections_snapshot,
            title: snap.title_snapshot,
            changeSummary: `Rolled back to version ${versionNumber}`,
            createdById: req.adminUser?.id || null,
        }).catch(() => {});

        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Rollback failed', detail: err.message });
    }
});

// ── Builder: preview tokens (in-memory; replace with Redis in Phase 3) ──
const previewTokens = new Map(); // token → { sections, title, expiresAt }
const PREVIEW_TTL_MS = 15 * 60 * 1000;

function cleanupExpiredTokens() {
    const now = Date.now();
    for (const [token, entry] of previewTokens) {
        if (entry.expiresAt < now) previewTokens.delete(token);
    }
}

// ── Admin: media library (Strapi upload proxy) ───────────────────────
// Builds URLs that go straight into a browser <img src> and can also be saved
// permanently into builder-page props (shared across every environment reading
// that content) — must use STRAPI_PUBLIC_URL (or the per-request resolution
// above), never the server-internal STRAPI_URL.
//
// publicUrl defaults to the global STRAPI_PUBLIC_URL so any caller that isn't
// updated to pass the per-request value keeps today's exact behaviour —
// nothing regresses just because this function gained a parameter.
function absolutifyMediaUrls(file, publicUrl = STRAPI_PUBLIC_URL) {
    if (!file || typeof file !== 'object') return file;
    // Strapi 5 sometimes wraps responses as { id, attributes: {...} }
    const target = file.attributes && typeof file.attributes === 'object' ? file.attributes : file;
    const base = publicUrl.replace(/\/$/, '');
    if (target.url && !/^https?:/i.test(target.url)) target.url = base + target.url;
    if (target.formats && typeof target.formats === 'object') {
        Object.keys(target.formats).forEach((k) => {
            const f = target.formats[k];
            if (f && f.url && !/^https?:/i.test(f.url)) f.url = base + f.url;
        });
    }
    return file;
}

// List uploaded files (supports ?search= and ?folder=)
app.get('/api/admin/builder/media', requireAdminAuth, async (req, res) => {
    try {
        const qs = new URLSearchParams();
        if (req.query.search) qs.set('_q', String(req.query.search));
        qs.set('sort', 'createdAt:desc');
        const r = await fetch(`${STRAPI_URL}/api/upload/files?${qs}`, {
            headers: { Authorization: `Bearer ${STRAPI_TOKEN}` },
        });
        const data = await r.json();
        const publicUrl = strapiPublicUrlForRequest(req);
        // Strapi /upload/files returns either an array or a paginated object
        if (Array.isArray(data)) data.forEach((f) => absolutifyMediaUrls(f, publicUrl));
        else if (data && Array.isArray(data.results)) data.results.forEach((f) => absolutifyMediaUrls(f, publicUrl));
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Media list failed', detail: err.message });
    }
});

// Upload file → Strapi /upload (multipart forwarding)
const multer = require('multer');
const uploadMW = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

app.post('/api/admin/builder/media', requireAdminAuth, uploadMW.single('file'), async (req, res) => {
    if (!req.file) return res.status(400).json({ error: 'file is required' });
    try {
        const fd = new FormData();
        // Wrap the multer buffer in a Blob so undici's FormData accepts it with a filename.
        const blob = new Blob([req.file.buffer], { type: req.file.mimetype || 'application/octet-stream' });
        fd.append('files', blob, req.file.originalname);

        const r = await fetch(`${STRAPI_URL}/api/upload`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${STRAPI_TOKEN}` },
            body: fd,
        });
        const text = await r.text();
        let data;
        try { data = JSON.parse(text); } catch { data = { raw: text }; }
        if (Array.isArray(data)) {
            const publicUrl = strapiPublicUrlForRequest(req);
            data.forEach((f) => absolutifyMediaUrls(f, publicUrl));
        }
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Upload failed', detail: err.message });
    }
});

/* Import a remote image into the Media Library by URL — the paste flow's path
   for images an article references by address (Google Docs, web pages), which
   the browser can't download itself across origins. Hotlinking them instead
   would break published articles later: Google Docs' image links are
   temporary. All of the download safety (SSRF, size, type) lives in
   lib/image-import.js; this route only adds auth, skips images that are already
   ours, and hands the bytes to Strapi exactly as the upload route above does.
   Responds with the same shape as that route, so the client treats both alike. */
const { fetchRemoteImage } = require('./lib/image-import');

app.post('/api/admin/builder/media/import-url', requireAdminAuth, async (req, res) => {
    const url = String((req.body && req.body.url) || '').trim();
    if (!url || url.length > 2048) return res.status(400).json({ error: 'url is required' });

    // Already in our own media library → nothing to copy.
    const ownOrigins = [strapiPublicUrlForRequest(req), STRAPI_PUBLIC_URL, STRAPI_URL].map((u) => {
        try { return new URL(u).origin; } catch { return null; }
    });
    try {
        if (ownOrigins.includes(new URL(url).origin)) return res.json({ skipped: true, url });
    } catch {
        return res.status(400).json({ error: 'Not a valid URL' });
    }

    try {
        const img = await fetchRemoteImage(url);
        const fd = new FormData();
        fd.append('files', new Blob([img.buffer], { type: img.mime }), 'pasted-image.' + img.ext);
        const r = await fetch(`${STRAPI_URL}/api/upload`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${STRAPI_TOKEN}` },
            body: fd,
        });
        const text = await r.text();
        let data;
        try { data = JSON.parse(text); } catch { data = { raw: text }; }
        if (Array.isArray(data)) {
            const publicUrl = strapiPublicUrlForRequest(req);
            data.forEach((f) => absolutifyMediaUrls(f, publicUrl));
        }
        res.status(r.status).json(data);
    } catch (err) {
        res.status(err.status || 502).json({ error: 'Image import failed', detail: err.message });
    }
});

// Delete media file
app.delete('/api/admin/builder/media/:id', requireAdminAuth, async (req, res) => {
    try {
        const r = await fetch(`${STRAPI_URL}/api/upload/files/${encodeURIComponent(req.params.id)}`, {
            method: 'DELETE',
            headers: { Authorization: `Bearer ${STRAPI_TOKEN}` },
        });
        const data = await r.json().catch(() => ({}));
        res.status(r.status).json(data);
    } catch (err) {
        res.status(502).json({ error: 'Delete failed', detail: err.message });
    }
});

app.post('/api/admin/builder/preview-token', requireAdminAuth, (req, res) => {
    cleanupExpiredTokens();
    const { slug, sections, title, metaTitle, metaDescription } = req.body || {};
    if (!slug || !Array.isArray(sections)) {
        return res.status(400).json({ error: 'slug and sections are required' });
    }
    const token = 'pbk_' + crypto.randomBytes(16).toString('hex');
    previewTokens.set(token, {
        slug,
        sections,
        title: title || '',
        metaTitle: metaTitle || '',
        metaDescription: metaDescription || '',
        expiresAt: Date.now() + PREVIEW_TTL_MS,
    });
    res.json({ token, expiresInMs: PREVIEW_TTL_MS });
});

// Public preview endpoint — token IS the auth
app.get('/api/builder/preview/:slug', (req, res) => {
    cleanupExpiredTokens();
    const token = req.query.token;
    const entry = previewTokens.get(token);
    if (!entry || entry.expiresAt < Date.now() || entry.slug !== req.params.slug) {
        return res.status(401).json({ error: 'Preview token expired or invalid' });
    }
    res.json({
        data: {
            slug: entry.slug,
            title: entry.title,
            metaTitle: entry.metaTitle,
            metaDescription: entry.metaDescription,
            sections: entry.sections,
            _isPreview: true,
        },
    });
});

// ── Builder: public page renderer (must come BEFORE /:page catch-all) ──
// Since 2026-07-03 builder pages live at top-level /<slug>; legacy
// /builder/<slug> URLs 301 there. __canvas is the editor's WYSIWYG
// canvas shell (rendered via postMessage — see canvas-mode.js).
app.get('/builder/:slug', (req, res) => {
    if (req.params.slug === '__canvas') {
        return res.sendFile(sitePage('builder-template.html'));
    }
    res.redirect(301, '/' + encodeURIComponent(req.params.slug));
});

// Also serve preview URLs through the same template
app.get('/builder/preview/:slug', (req, res) => {
    res.sendFile(sitePage('builder-template.html'));
});

// ── Version snapshot writer (uses Strapi's knex via global) ──
async function writeVersionSnapshot({ documentId, versionNumber, sections, title, changeSummary, createdById }) {
    const knex = global.__builderKnex;
    if (!knex) return;
    try {
        await knex('builder_page_versions').insert({
            page_document_id: documentId,
            version_number: versionNumber,
            sections_snapshot: JSON.stringify(sections),
            title_snapshot: title,
            change_summary: changeSummary,
            created_by_id: createdById,
        });
    } catch (err) {
        // ON CONFLICT — silently skip if (documentId, version) already exists
        if (!/unique|duplicate/i.test(err.message)) throw err;
    }
}

// ── Lazy knex acquisition for the versions table ─────────
// We connect to the same Postgres DB Strapi uses, via DATABASE_URL.
// If the env var is not set (dev SQLite), version history is disabled silently.
(function initBuilderKnex() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
        console.log('[builder] DATABASE_URL not set — version history disabled');
        return;
    }
    try {
        const knex = require('knex')({
            client: 'pg',
            connection: dbUrl,
            pool: { min: 0, max: 4 },
        });
        global.__builderKnex = knex;
        console.log('[builder] knex connection established for versions table');
    } catch (err) {
        console.warn('[builder] knex unavailable — version history disabled:', err.message);
    }
})();

// ══════════════════════════════════════════════════════════
//  SITEMAP
// ══════════════════════════════════════════════════════════

const STATIC_PAGES = [
    // Home
    { path: '/',                            priority: 1.0, changefreq: 'daily'    },
    // Core hosting
    { path: '/cloud-hosting',               priority: 0.9, changefreq: 'daily'    },
    { path: '/cpanel-hosting',              priority: 0.9, changefreq: 'daily'    },
    { path: '/reseller-hosting',            priority: 0.9, changefreq: 'daily'    },
    { path: '/wordpress-hosting',           priority: 0.9, changefreq: 'daily'    },
    { path: '/shared-hosting',              priority: 0.9, changefreq: 'daily'    },
    { path: '/web-hosting',                 priority: 0.9, changefreq: 'daily'    },
    // VPS
    { path: '/vps-hosting',                 priority: 0.9, changefreq: 'daily'    },
    { path: '/linux-vps-hosting',           priority: 0.8, changefreq: 'daily'    },
    { path: '/windows-vps-hosting',         priority: 0.8, changefreq: 'daily'    },
    { path: '/managed-vps-hosting',         priority: 0.8, changefreq: 'daily'    },
    { path: '/vps-cpanel',                  priority: 0.8, changefreq: 'daily'    },
    { path: '/vps-hosting-trial',           priority: 0.7, changefreq: 'daily'    },
    // Dedicated
    { path: '/dedicated-server',            priority: 0.9, changefreq: 'daily'    },
    { path: '/bare-metal-server',           priority: 0.8, changefreq: 'daily'    },
    { path: '/linux-dedicated-server',      priority: 0.8, changefreq: 'daily'    },
    { path: '/windows-dedicated-server',    priority: 0.8, changefreq: 'daily'    },
    { path: '/managed-dedicated-server',    priority: 0.8, changefreq: 'daily'    },
    { path: '/gpu-dedicated-server',        priority: 0.8, changefreq: 'daily'    },
    { path: '/nvme-dedicated-servers',      priority: 0.7, changefreq: 'daily'    },
    // Cloud
    { path: '/managed-cloud-hosting',       priority: 0.8, changefreq: 'daily'    },
    { path: '/linux-cloud-hosting',         priority: 0.8, changefreq: 'daily'    },
    { path: '/windows-cloud-hosting',       priority: 0.8, changefreq: 'daily'    },
    { path: '/gpu-cloud-hosting',           priority: 0.8, changefreq: 'daily'    },
    { path: '/aws-cloud-hosting',           priority: 0.8, changefreq: 'daily'    },
    { path: '/azure-cloud-hosting',         priority: 0.8, changefreq: 'daily'    },
    { path: '/google-cloud-hosting',        priority: 0.8, changefreq: 'daily'    },
    { path: '/virtual-machine',             priority: 0.7, changefreq: 'daily'    },
    { path: '/cloud-storage',               priority: 0.7, changefreq: 'daily'    },
    // Email & Workspace
    { path: '/email-hosting',               priority: 0.8, changefreq: 'daily'    },
    { path: '/google-workspace',            priority: 0.8, changefreq: 'daily'    },
    { path: '/microsoft-365',               priority: 0.8, changefreq: 'daily'    },
    { path: '/zimbra-hosting',              priority: 0.7, changefreq: 'daily'    },
    // Domain & SSL
    { path: '/domain-registration',         priority: 0.8, changefreq: 'daily'    },
    { path: '/domain-transfer',             priority: 0.7, changefreq: 'daily'    },
    { path: '/ssl-certificate',             priority: 0.7, changefreq: 'daily'    },
    // Security
    { path: '/firewall-security',           priority: 0.7, changefreq: 'daily'    },
    { path: '/vapt',                        priority: 0.7, changefreq: 'daily'    },
    { path: '/pam-mfa',                     priority: 0.7, changefreq: 'daily'    },
    // Backup
    { path: '/acronis-backup',              priority: 0.7, changefreq: 'daily'    },
    { path: '/veeam-backup',               priority: 0.7, changefreq: 'daily'    },
    // Specialty
    { path: '/forex-vps',                   priority: 0.7, changefreq: 'daily'    },
    { path: '/tally-on-cloud',              priority: 0.7, changefreq: 'daily'    },
    // Info
    { path: '/about-us',                    priority: 0.6, changefreq: 'daily'   },
    { path: '/contact-us',                  priority: 0.8, changefreq: 'daily'   },
    { path: '/pricing',                     priority: 0.7, changefreq: 'daily'    },
    { path: '/blogs',                       priority: 0.6, changefreq: 'daily'    },
    // Legal
    { path: '/legal/terms-conditions',      priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/privacy-policy',        priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/refund-policy',         priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/msa',                   priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/aup',                   priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/sla',                   priority: 0.3, changefreq: 'yearly'  },
    { path: '/legal/cookie-policy',         priority: 0.3, changefreq: 'yearly'  },
];

// Derive a page-registry slug from a STATIC_PAGES path so we can consult pageCache.
// '/'                   → 'index'  (matches index.html — the homepage file)
// '/dedicated-server'   → 'dedicated-server'
// If no matching row exists in pageCache, isPageLive() defaults to include,
// so the homepage stays in the sitemap whether or not it has a registry row.
function slugFromPath(p) {
    if (!p || p === '/' || p === '') return 'index';
    return p.replace(/^\//, '').replace(/\/$/, '');
}

// Page-registry: include unless explicitly toggled to isLive=false.
// Pages absent from the cache default to visible (preserves current behaviour
// for any page not yet registered in Strapi).
function isPageLive(slug) {
    return pageCache.has(slug) ? pageCache.get(slug) !== false : true;
}

async function buildSitemapEntries(req) {
    // Always emit absolute https URLs for the canonical domain. req.protocol is
    // unreliable — it is http when Node runs behind a TLS-terminating proxy or on
    // localhost, which previously made regenerated sitemaps use http://. SITE_URL
    // (https://icsdc.com) wins when set; otherwise fall back to the canonical https URL.
    const baseUrl = process.env.SITE_URL || 'https://icsdc.com';
    const today = new Date().toISOString().split('T')[0];

    const entries = STATIC_PAGES
        // Homepage ('/') and legal pages are always included regardless of
        // Page Registry state. Every other static page passes through the
        // registry filter.
        .filter(function (p) {
            if (p.path === '/' || p.path.startsWith('/legal/')) return true;
            return isPageLive(slugFromPath(p.path));
        })
        .map(function (p) {
            return {
                loc:        baseUrl + p.path,
                lastmod:    today,
                changefreq: p.changefreq,
                priority:   p.priority,
                type:       'static',
            };
        });

    // Append published builder pages (also filtered by Page Registry)
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/builder-pages?` +
            `publicationState=live&fields[0]=slug&fields[1]=updatedAt&pagination[pageSize]=500`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        if (r.ok) {
            const { data } = await r.json();
            // Blog posts serve at /blogs/<slug>, Knowledge Base articles at
            // /knowledge-base/<slug>, every other builder page at /<slug> — the
            // sitemap must list the URL that actually 200s, not the one that
            // 301s, so resolve the split from the same source the routes use.
            // The two sets are mutually exclusive by construction: fetchKbPages()
            // drops any page that also has a blogHeader, so a page carrying both
            // can't land in kbSlugs and be listed at two URLs from here.
            const [blogSlugs, kbSlugs] = await Promise.all([
                fetchBlogPosts().then((posts) => new Set(posts.map((p) => p.slug))),
                fetchKbPages().then((pages) => new Set(pages.map((p) => p.slug))),
            ]);
            (data || []).forEach(function (item) {
                const d = item.attributes || item;
                if (!d.slug) return;
                if (!isPageLive(d.slug)) return;        // honour Page Registry hidden state
                const isBlog = blogSlugs.has(d.slug);
                const isKb = kbSlugs.has(d.slug);
                const prefix = isBlog ? '/blogs/' : isKb ? '/knowledge-base/' : '/';
                entries.push({
                    loc:        baseUrl + prefix + d.slug,
                    lastmod:    d.updatedAt ? d.updatedAt.split('T')[0] : today,
                    changefreq: 'daily',
                    priority:   0.7,
                    type:       isBlog ? 'blog' : (isKb ? 'kb' : 'builder'),
                });
            });
        }
    } catch (_) { /* builder pages unavailable — skip */ }

    return entries;
}

// ── Write public/sitemap.xml ──────────────────────────────
// Called on server boot, after Page Registry toggles, and from the manual
// "Regenerate" admin button. Express's static middleware then serves the
// file with proper Last-Modified / ETag headers (SEO win — free 304s).
/* Publishing or deleting a page changes what belongs in sitemap.xml, but nothing
   rewrote the file on those events — only boot, a Page Registry toggle, and the
   manual Admin → Regenerate button did. So a newly published blog post stayed out
   of the sitemap until someone restarted the server. Fire-and-forget: the caller
   has already answered the admin, and a sitemap write must never fail a publish. */
function regenerateSitemapSoon(reason) {
    writeSitemapFile(null).catch(function (e) {
        console.warn(`[sitemap] post-${reason} regen failed:`, e.message);
    });
}

async function writeSitemapFile(req) {
    try {
        const entries = await buildSitemapEntries(req);

        /* Same list, kept in memory for the crawler middleware (see livePaths).
           Rebuilt here because this already runs on boot, on publish, on delete
           and on a Page Registry toggle — every moment the live set can change. */
        livePaths.clear();
        entries.forEach(function (e) {
            try { livePaths.add(new URL(e.loc).pathname.replace(/\/$/, '') || '/'); }
            catch (_) { /* malformed loc — just leave it out of the live set */ }
        });

        const rows = entries.map(function (e) {
            return `  <url>\n    <loc>${e.loc}</loc>\n    <lastmod>${e.lastmod}</lastmod>\n    <changefreq>${e.changefreq}</changefreq>\n    <priority>${e.priority.toFixed(1)}</priority>\n  </url>`;
        }).join('\n');
        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows}\n</urlset>`;
        const file = path.join(publicPath, 'sitemap.xml');
        await fs.promises.writeFile(file, xml, 'utf8');
        console.log(`[sitemap] wrote ${entries.length} entries to ${file}`);
        return { count: entries.length, file };
    } catch (err) {
        console.error('[sitemap] write failed:', err.message);
        throw err;
    }
}

// Public: serve sitemap.xml
// Normal path: express.static(publicPath) (registered later) serves the real
// file at public/ICSDC_Frontend/sitemap.xml with Last-Modified + ETag for free.
// This route is a one-shot fallback that fires only if the file is missing
// (e.g. the moment between server boot and the first write).
app.get('/sitemap.xml', async function (req, res, next) {
    const file = path.join(publicPath, 'sitemap.xml');
    if (fs.existsSync(file)) return next();          // fall through to static middleware
    try {
        await writeSitemapFile(req);
        return res.sendFile(file);
    } catch (err) {
        return res.status(500).send('Error generating sitemap');
    }
});

// Admin: force-regenerate the static sitemap.xml file.
// Refreshes the page-registry cache first so any in-flight CMS edits are
// reflected, then rewrites the file.
app.post('/api/admin/sitemap/regenerate', requireAdminAuth, async function (req, res) {
    try {
        await refreshPageCache();
        const result = await writeSitemapFile(req);
        res.json({ ok: true, generatedAt: new Date().toISOString(), count: result.count });
    } catch (err) {
        res.status(500).json({ error: 'Failed to regenerate sitemap', detail: err.message });
    }
});

/* Admin: drop the cached per-page JSON-LD so a Strapi edit shows immediately.
   Schema is edited in Strapi, not here, so there is no publish hook to piggyback
   on — without this an editor waits out the 10-minute TTL before they can check
   their markup in View Source or Google's Rich Results Test. */
app.post('/api/admin/schema/refresh', requireAdminAuth, async function (req, res) {
    const pages = await invalidatePageSchemaCache();
    res.json({ ok: true, pages, refreshedAt: new Date().toISOString() });
});

// Admin: return sitemap data as JSON
app.get('/api/admin/sitemap', requireAdminAuth, async function (req, res) {
    try {
        const entries     = await buildSitemapEntries(req);
        const sitemapUrl  = (process.env.SITE_URL || 'https://icsdc.com') + '/sitemap.xml';
        res.json({
            entries,
            sitemapUrl,
            generatedAt: new Date().toISOString(),
            /* All three types, so static + builder + blog === total. Blog posts
               were counted in neither bucket, which made the admin stat cards
               silently under-report (54 of 57 on the current data). */
            counts: {
                total:   entries.length,
                static:  entries.filter(function (e) { return e.type === 'static';  }).length,
                builder: entries.filter(function (e) { return e.type === 'builder'; }).length,
                blog:    entries.filter(function (e) { return e.type === 'blog';    }).length,
                kb:      entries.filter(function (e) { return e.type === 'kb';      }).length,
            },
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to generate sitemap data' });
    }
});

// ══════════════════════════════════════════════════════════
//  ADMIN: PRERENDER / CRAWLER SNAPSHOTS
// ══════════════════════════════════════════════════════════
// List the live pages + each one's snapshot status (built timestamp / size).
app.get('/api/admin/prerender', requireAdminAuth, async function (req, res) {
    try {
        const entries = await buildSitemapEntries(req);
        /* Every sitemap entry, with no type filter. Builder pages used to be
           excluded here as "out of scope", but a build takes its page list from
           sitemap.xml — which contains them — so `Build all` has always built
           them. Filtering them out of this table only made the "X of Y built"
           count disagree with what the build actually does, and left those pages
           with no per-row Rebuild button. */
        const pages = entries
            .map(function (e) {
                let p; try { p = new URL(e.loc).pathname; } catch (_) { p = e.loc; }
                const file = snapshotFileForPath(p);
                let builtAt = null, bytes = null;
                try { const st = fs.statSync(file); builtAt = st.mtime.toISOString(); bytes = st.size; } catch (_) { /* not built */ }
                return { path: p, builtAt: builtAt, bytes: bytes };
            });
        res.json({
            running:    prerenderState.running,
            startedAt:  prerenderState.startedAt,
            finishedAt: prerenderState.finishedAt,
            exitCode:   prerenderState.exitCode,
            log:        prerenderState.log.slice(-4000),
            total:      pages.length,
            built:      pages.filter(function (x) { return x.builtAt; }).length,
            pages:      pages,
        });
    } catch (err) {
        res.status(500).json({ error: 'Failed to read prerender status', detail: err.message });
    }
});

// Trigger a prerender build (all live pages, or a single { path }). Spawns prerender.js.
app.post('/api/admin/prerender', requireAdminAuth, function (req, res) {
    if (prerenderState.running) return res.status(409).json({ error: 'A build is already running' });
    const target = req.body && req.body.path ? String(req.body.path) : '';
    // Only clean site paths — no dots/traversal (target ends up in a filesystem write in prerender.js)
    if (target && !/^\/?[a-z0-9-]+(\/[a-z0-9-]+)*$/i.test(target) && target !== '/') {
        return res.status(400).json({ error: 'Invalid path' });
    }
    const args = ['prerender.js'];
    if (target) args.push(target);

    prerenderState.running = true;
    prerenderState.startedAt = new Date().toISOString();
    prerenderState.finishedAt = null;
    prerenderState.exitCode = null;
    prerenderState.log = '';

    let child;
    try {
        child = spawn(process.execPath, args, { cwd: __dirname, env: process.env });
    } catch (e) {
        prerenderState.running = false;
        return res.status(500).json({ error: 'Failed to start build', detail: e.message });
    }
    child.stdout.on('data', function (d) { prerenderState.log += d.toString(); });
    child.stderr.on('data', function (d) { prerenderState.log += d.toString(); });
    child.on('close', function (code) {
        prerenderState.running = false;
        prerenderState.exitCode = code;
        prerenderState.finishedAt = new Date().toISOString();
    });
    child.on('error', function (e) {
        prerenderState.running = false;
        prerenderState.exitCode = -1;
        prerenderState.log += '\n[spawn error] ' + e.message;
        prerenderState.finishedAt = new Date().toISOString();
    });

    res.json({ ok: true, started: true, target: target || 'all' });
});

// ══════════════════════════════════════════════════════════
//  ADMIN: ROBOTS.TXT EDITOR
//  Reads/writes the flat robots.txt served by express.static.
//  Path is hardcoded (no traversal); both routes require admin auth.
// ══════════════════════════════════════════════════════════
const ROBOTS_PATH = path.join(publicPath, 'robots.txt');
const ROBOTS_DEFAULT = 'User-agent: *\nAllow: /\nDisallow: /admin/\n\nSitemap: ' +
    (process.env.SITE_URL || 'https://icsdc.com').replace(/\/+$/, '') + '/sitemap.xml\n';
const ROBOTS_MAX_BYTES = 64 * 1024; // 64KB guard

app.get('/api/admin/robots', requireAdminAuth, async function (req, res) {
    try {
        let content, exists = true;
        try {
            content = await fs.promises.readFile(ROBOTS_PATH, 'utf8');
        } catch (e) {
            if (e.code === 'ENOENT') { content = ROBOTS_DEFAULT; exists = false; }
            else throw e;
        }
        res.json({ content, exists, path: '/robots.txt' });
    } catch (err) {
        res.status(500).json({ error: 'Failed to read robots.txt', detail: err.message });
    }
});

app.post('/api/admin/robots', requireAdminAuth, async function (req, res) {
    try {
        var content = req.body && req.body.content;
        if (typeof content !== 'string') {
            return res.status(400).json({ error: 'Body must include a string "content" field' });
        }
        if (Buffer.byteLength(content, 'utf8') > ROBOTS_MAX_BYTES) {
            return res.status(413).json({ error: 'robots.txt is too large (max 64KB)' });
        }
        // Normalise to a single trailing newline.
        var normalized = content.replace(/\r\n/g, '\n').replace(/\n*$/, '') + '\n';
        await fs.promises.writeFile(ROBOTS_PATH, normalized, 'utf8');
        res.json({ ok: true, savedAt: new Date().toISOString(), bytes: Buffer.byteLength(normalized, 'utf8') });
    } catch (err) {
        res.status(500).json({ error: 'Failed to save robots.txt', detail: err.message });
    }
});

// ══════════════════════════════════════════════════════════
//  ADMIN SPA (existing)
// ══════════════════════════════════════════════════════════
const adminPath = path.join(__dirname, 'public/admin');
// Deliberately NOT cached like the public site: a stale copy of the builder's
// editor scripts is a real failure mode here (it silently blanks the WYSIWYG
// canvas — see the retry notice in canvas-bridge.js), and the admin is a handful
// of internal users, so there's no meaningful bandwidth win to trade for it.
// Revalidate every load; ETag still yields a cheap 304 when nothing changed.
app.use('/admin', express.static(adminPath, {
    setHeaders(res, filePath) {
        if (/\.(js|mjs|css|html?)$/i.test(filePath)) {
            res.setHeader('Cache-Control', 'no-cache');
        } else {
            res.setHeader('Cache-Control', 'public, max-age=2592000');
        }
    },
}));
app.get('/admin', (req, res) => res.sendFile(path.join(adminPath, 'index.html')));
app.get('/admin/*path', (req, res) => res.sendFile(path.join(adminPath, 'index.html')));

// ══════════════════════════════════════════════════════════
//  SERVER-SIDE SEO INJECTION
//  The page <body> is rendered client-side from Strapi, but search
//  engines / social scrapers / SEO tools that don't run JS need the
//  SEO <head> in the RAW HTML (View Source). This reads each page's
//  HTML, pulls its SEO from Strapi (cached), and injects a real
//  <title>, meta description, canonical, OpenGraph/Twitter tags, and
//  JSON-LD (Organization + WebSite + WebPage) before sending.
// ══════════════════════════════════════════════════════════
const SEO_SITE_URL = (process.env.SITE_URL || 'https://icsdc.com').replace(/\/+$/, '');
const SEO_OG_IMAGE = SEO_SITE_URL + '/assets/images/main_logo.png';
const SEO_ORG_NAME = 'ICSDC';
const SEO_ORG_ALT = 'Indian Cloud Services & Data Centre';

// clean slug → Strapi single-type. Default convention: `${slug}-page`.
const SEO_ENDPOINT_OVERRIDES = {
    home: 'home-page',
    'nvme-dedicated-servers': 'nvme-dedicated-server-page',
};
function seoEndpointForSlug(slug) {
    return SEO_ENDPOINT_OVERRIDES[slug] || `${slug}-page`;
}

const seoCache = new Map();              // slug → { value, expires }
const SEO_TTL = 10 * 60 * 1000;          // 10 min

/* The hero image is the LCP element on most pages, but it's rendered
   client-side from Strapi — so it isn't in the initial HTML and the browser
   can't start fetching it until main.js has run AND the API has answered.
   Lighthouse scores that as "Request is discoverable in initial document: no".
   Since this server already has the page's Strapi payload in hand, it can emit
   a <link rel=preload> for that exact image and cut a whole round-trip out of LCP.

   Preloading a DIFFERENT derivative than the <img> ends up requesting would
   download the image twice — worse than not preloading at all. The two client
   renderers disagree on their fallback chain (cms-helpers' populateHero goes
   large -> medium -> small; homepage-cms' mediaURL('large') goes large ->
   small), so the only pick guaranteed to match both is `large` itself. When
   there's no large derivative we simply skip the preload rather than gamble. */
/* ── Cookie consent: Google consent mode defaults ──────────────────────
   Injected right after <head> on every page we send (sendPageWithSeo +
   send404), i.e. BEFORE the Google Tag Manager snippet. Everything that sets
   non-essential cookies (GA4, Google Ads) starts "denied"; a choice saved by
   assets/js/cookie-consent.js (localStorage "icsdc-consent", version 1) is
   re-applied immediately so returning visitors aren't asked again.
   Keep CONSENT_VERSION in sync with cookie-consent.js. Non-Google tags added
   to the GTM container must be given consent checks in GTM itself. */
const CONSENT_DEFAULT_SNIPPET = `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}`
    + `gtag('consent','default',{ad_storage:'denied',ad_user_data:'denied',ad_personalization:'denied',analytics_storage:'denied',functionality_storage:'denied',personalization_storage:'denied',security_storage:'granted',wait_for_update:500});`
    + `(function(){try{var c=JSON.parse(localStorage.getItem('icsdc-consent'));if(!c||c.v!==1)return;var g=function(b){return b?'granted':'denied'};`
    + `gtag('consent','update',{functionality_storage:g(c.functional),personalization_storage:g(c.functional),analytics_storage:g(c.analytics),ad_storage:g(c.advertising),ad_user_data:g(c.advertising),ad_personalization:g(c.advertising)});}catch(e){}})();</script>`;

/* ── OpenAI ads pixel (requested 2026-12-23) ───────────────────────────
   The client's snippet, with one change: the SDK file is only downloaded once
   the visitor has allowed Advertising cookies — straight away for a saved
   "yes", or the moment they accept (cookie-consent.js fires "icsdc:consent").
   Until then oaiq() calls just queue, so nothing is sent. Pixel id and
   debug flag are exactly as given; set debug:false once it is verified. */
const OPENAI_PIXEL_SNIPPET = `<script>!function(w,d,s,u){if(w.oaiq)return;var q=function(){q.q.push(arguments)};q.q=[];w.oaiq=q;`
    + `var load=function(){if(w.__oaiqLoaded)return;w.__oaiqLoaded=1;var j=d.createElement(s);j.async=1;j.src=u;var f=d.getElementsByTagName(s)[0];f.parentNode.insertBefore(j,f);};`
    + `var ok=false;try{var c=JSON.parse(localStorage.getItem('icsdc-consent'));ok=!!(c&&c.v===1&&c.advertising);}catch(e){}`
    + `if(ok)load();else w.addEventListener('icsdc:consent',function(e){if(e.detail&&e.detail.advertising)load();});`
    + `}(window,document,"script","https://bzrcdn.openai.com/sdk/oaiq.min.js");oaiq("init",{pixelId:"P3CT4WqDDdAgA9jucqQvwy",debug:true});</script>`;

function injectConsentDefault(html) {
    if (html.includes("gtag('consent','default'")) return html;
    return html.replace(/<head\b[^>]*>/i, (m) => m + '\n    ' + CONSENT_DEFAULT_SNIPPET + '\n    ' + OPENAI_PIXEL_SNIPPET);
}

async function send404(res) {
    try {
        const html = await fs.promises.readFile(sitePage('404.html'), 'utf8');
        res.status(404).type('html').send(injectConsentDefault(html));
    } catch (e) {
        res.status(404).sendFile(sitePage('404.html'));
    }
}

/* Blog "Publish Date" / KB "Last Updated": ISO "2026-11-27" → "27 November 2026";
   anything else (older free-text dates) is returned trimmed, as typed.
   Keep in sync with formatPostDate() in assets/js/builder/builder-utils.js. */
const POST_DATE_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
    'August', 'September', 'October', 'November', 'December'];
function formatPostDate(v) {
    const s = String(v == null ? '' : v).trim();
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) return s;
    const month = Number(m[2]), day = Number(m[3]);
    if (month < 1 || month > 12 || day < 1 || day > 31) return s;
    return day + ' ' + POST_DATE_MONTHS[month - 1] + ' ' + m[1];
}

// Built-in artwork for the homepage sale banner (used when its image field is empty).
// Built-in artwork per sale-banner design (home-page.promoHero.theme); an image
// uploaded in Strapi overrides it. Keep in sync with PROMO_ART in homepage-cms.js.
const PROMO_ART = {
    'black-friday': { src: '/assets/images/black-friday-hero.webp', width: 801, height: 941, alt: 'Server racks with a glowing cloud and a 25% off tag' },
    // christmas: the <img> is only shown on phones/upright tablets (lazy); laptops/desktops
    // show the whole artwork as a CSS background. Each screen preloads only its own picture
    // (media queries must match the CHRISTMAS DESIGN block in promo-hero.css).
    christmas: {
        src: '/assets/images/christmas-banner-santa.webp', width: 782, height: 740, lazy: true,
        alt: 'Santa Claus with a sack of presents beside a lit Christmas tree in a server room',
        preloads: [
            ['/assets/images/christmas-banner-left.webp', '(min-width: 1024px), (min-width: 640px) and (orientation: landscape)'],
            ['/assets/images/christmas-banner-right.webp', '(min-width: 1024px), (min-width: 640px) and (orientation: landscape)'],
            ['/assets/images/christmas-banner-headline.webp', '(max-width: 639px), (max-width: 1023px) and (orientation: portrait)'],
        ],
    },
};
/* Writes the sale banner's Strapi text into the page, so visitors never see the
   default (Black Friday) wording from index.html while the live data loads.
   Same rules as populatePromoHero() in homepage-cms.js: empty field → hidden. */
function injectPromoText(html, promo) {
    const set = (id, inner) => {
        html = html.replace(new RegExp(`(<(\\w+)\\b[^>]*\\bid="${id}")([^>]*>)[\\s\\S]*?(</\\2>)`),
            (m, open, tag, rest, close) => open + (inner ? '' : ' hidden') + rest + inner + close);
    };
    const text = (v) => seoEsc(String(v || '').trim());
    set('bf-headline-top', text(promo.headlineTop));
    set('bf-headline-script', text(promo.headlineScript));
    set('bf-headline-bottom', text(promo.headlineBottom));
    set('bf-tagline', text(promo.tagline));
    set('bf-tagline-hl', text(promo.taglineHighlight));
    set('bf-offer-hl', text(promo.offerHighlight));
    set('bf-offer-text', text(promo.offerText));
    set('bf-offer-note', text(promo.offerNote));
    set('bf-desc', String(promo.description || '').trim()
        .replace(/<\/p>\s*<p\b[^>]*>/gi, '<br><br>').replace(/<\/?p\b[^>]*>/gi, ''));
    set('bf-cta-text', text(promo.cta && promo.cta.text));
    set('bf-fine', String(promo.finePrint || '').split('|').map(text).filter(Boolean)
        .map((t) => `<span>${t}</span>`).join(''));
    return html;
}
const promoTheme = (promo) => (promo && PROMO_ART[promo.theme] ? promo.theme : 'black-friday');

function heroPreloadUrl(data) {
    const media = data && data.heroImage && data.heroImage.image;
    if (!media) return null;
    const large = media.formats && media.formats.large;
    if (!large || !large.url) return null;
    let url = large.url;
    if (!/^https?:/i.test(url)) url = STRAPI_PUBLIC_URL.replace(/\/$/, '') + url;
    // Never preload a server-internal origin: the browser resolves "localhost"
    // to the visitor's own machine, so the preload would 404 AND still not match
    // the URL the client script builds from window.STRAPI_URL.
    if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/)/i.test(url)) return null;
    return url;
}

async function fetchSeo(slug) {
    const cached = seoCache.get(slug);
    if (cached && cached.expires > Date.now()) return cached.value;
    let value = null;
    try {
        const endpoint = seoEndpointForSlug(slug);
        const seoField = endpoint === 'home-page' ? 'SEO' : 'seo';
        // Homepage only: the sale banner (sections.promo-hero). Other page types
        // have no such field and Strapi would reject the populate with a 400.
        const promoPopulate = endpoint === 'home-page' ? '&populate[promoHero][populate]=*' : '';
        const r = await fetch(
            `${STRAPI_URL}/api/${endpoint}?populate[${seoField}]=*&populate[heroImage][populate][image]=true${promoPopulate}`, {
            headers: STRAPI_TOKEN ? { Authorization: `Bearer ${STRAPI_TOKEN}` } : {},
        });
        if (r.ok) {
            const json = await r.json();
            const data = json && json.data;
            const seo = data && (data.seo || data.SEO);
            if (seo) {
                value = {
                    title: seo.metaTitle || null,
                    description: seo.metaDescription || null,
                    canonicalUrl: seo.canonicalUrl || null,
                };
            }
            // Sale banner switched on → the page is sent with <html class="promo-on">
            // so the banner (not the normal hero) shows from the first paint, and
            // its artwork is preloaded instead of the normal hero image.
            const promo = data && data.promoHero;
            if (promo && promo.enabled) {
                value = Object.assign(value || {}, {
                    promoOn: true,
                    promoTheme: promoTheme(promo),
                    promoHasImage: !!promo.image,
                    promo,
                    promoImageUrl: heroPreloadUrl({ heroImage: { image: promo.image } }) || PROMO_ART[promoTheme(promo)].src,
                });
            } else {
                const heroUrl = heroPreloadUrl(data);
                if (heroUrl) value = Object.assign(value || {}, { heroImageUrl: heroUrl });
            }

            // Hero copy for server-side injection. These are plain scalar columns
            // on home-page, so they already arrive with the SEO request above — no
            // extra populate and no extra round-trip. Service pages keep their copy
            // inside a `hero` component that this query doesn't populate, so they
            // simply get no heroText and fall through to client rendering unchanged.
            if (data) {
                const heroText = {};
                for (const k of HERO_TEXT_FIELDS) {
                    if (typeof data[k] === 'string' && data[k].trim()) heroText[k] = data[k];
                }
                if (Object.keys(heroText).length) value = Object.assign(value || {}, { heroText });
            }
        }
    } catch (e) { /* Strapi down / no such page — fall back to static */ }
    seoCache.set(slug, { value, expires: Date.now() + SEO_TTL });
    return value;
}

/* ── Per-page JSON-LD schema (Strapi "Page Schema (JSON-LD)") ──────────
   Editors add extra schema.org blocks for a page in Strapi. They are emitted in
   their OWN <script type="application/ld+json" data-cms-schema> tag, next to the
   site's generated graph (Organization + WebSite + WebPage, plus BlogPosting on
   blog posts), rather than merged into it. Keyed by URL PATH, not slug: legacy
   pages, builder pages, blog posts and KB articles all reach sendPageWithSeo
   with a clean path, so one entry format covers every kind of page.

   Why a separate tag: crawlers are served prerendered snapshots, which are
   frozen at build time. A separate, marked tag can be swapped for the current
   CMS markup when a snapshot is served (see the bot middleware), so an editor's
   change reaches Google without rebuilding the snapshot. Merged into the
   generated graph, it could not be told apart from the generated nodes.

   Entries are read for the whole site in one paginated pass and cached. A page
   never blocks on Strapi once the cache is warm: an expired cache is served as
   is while a refresh runs in the background, and a failed refresh keeps the
   last good copy (retrying in SCHEMA_RETRY_MS) instead of caching "nothing" —
   a Strapi blip must not strip every page's schema, or get frozen into
   snapshots built during the outage. */
const SCHEMA_TTL = 10 * 60 * 1000;         // same refresh window as seoCache
const SCHEMA_RETRY_MS = 30 * 1000;         // after a failed refresh
const SCHEMA_FETCH_TIMEOUT_MS = 5000;      // per Strapi request
const SCHEMA_PAGE_SIZE = 100;              // Strapi's rest.maxLimit (config/api.ts)
const SCHEMA_MAX_BYTES = 50 * 1024;        // per page, UTF-8 bytes
const SCHEMA_EMPTY = new Map();
let schemaCache = { map: null, nextRefresh: 0 };
let schemaInflight = null;

/* Paths are compared normalised: leading slash, no trailing slash, lowercase.
   '/Cloud-Hosting/' and '/cloud-hosting' are the same page to an editor.
   MUST match normalisePath() in the Strapi page-schema lifecycles, which
   normalises on save so the unique constraint sees the same value. */
function schemaNormalisePath(p) {
    let s = String(p == null ? '' : p).trim().toLowerCase();
    if (!s) return '/';
    s = s.replace(/^https?:\/\/[^/]+/, '');        // tolerate a full URL being pasted
    s = s.replace(/[?#].*$/, '');                  // drop query / hash
    if (s.charAt(0) !== '/') s = '/' + s;
    s = s.replace(/\/{2,}/g, '/');
    if (s.length > 1) s = s.replace(/\/+$/, '');
    return s || '/';
}

/* One full read of the collection. Throws on any failure so the caller can
   keep the previous map; a 404 means the content type isn't deployed, which is
   a valid, empty state rather than an error. */
async function loadAllPageSchemas() {
    const map = new Map();
    for (let page = 1; ; page++) {
        const r = await fetch(
            `${STRAPI_URL}/api/page-schemas?populate=blocks` +
            `&pagination[page]=${page}&pagination[pageSize]=${SCHEMA_PAGE_SIZE}&sort=id:asc`, {
            headers: STRAPI_TOKEN ? { Authorization: `Bearer ${STRAPI_TOKEN}` } : {},
            signal: AbortSignal.timeout(SCHEMA_FETCH_TIMEOUT_MS),
        });
        if (r.status === 404) return map;
        if (!r.ok) throw new Error(`Strapi returned ${r.status}`);
        const json = await r.json();
        const rows = (json && Array.isArray(json.data)) ? json.data : [];
        for (const row of rows) {
            if (!row || !row.path) continue;
            const key = schemaNormalisePath(row.path);
            const blocks = Array.isArray(row.blocks) ? row.blocks : [];
            // Entries saved before Strapi normalised paths can collide here.
            // Keep both rather than letting one silently replace the other.
            if (map.has(key)) {
                console.warn(`[schema] two entries resolve to ${key} — their blocks are combined; merge them in Strapi`);
                map.set(key, map.get(key).concat(blocks));
            } else {
                map.set(key, blocks);
            }
        }
        const pageCount = (json && json.meta && json.meta.pagination && json.meta.pagination.pageCount) || 1;
        if (page >= pageCount || !rows.length) return map;
    }
}

// Single-flight refresh: concurrent callers share one request.
function refreshPageSchemas() {
    if (!schemaInflight) {
        schemaInflight = loadAllPageSchemas()
            .then((map) => {
                schemaCache = { map, nextRefresh: Date.now() + SCHEMA_TTL };
                return map;
            })
            .catch((e) => {
                console.warn('[schema] could not load page schemas:', e.message,
                    schemaCache.map ? '— keeping the last good copy' : '');
                schemaCache = { map: schemaCache.map, nextRefresh: Date.now() + SCHEMA_RETRY_MS };
                return schemaCache.map;
            })
            .finally(() => { schemaInflight = null; });
    }
    return schemaInflight;
}

async function fetchAllPageSchemas() {
    if (schemaCache.map) {
        // Stale-while-revalidate: never make a visitor wait on Strapi.
        if (Date.now() >= schemaCache.nextRefresh) refreshPageSchemas();
        return schemaCache.map;
    }
    // Nothing loaded yet (boot, or Strapi down since boot). Wait — bounded by the
    // fetch timeout — unless a recent attempt already failed.
    if (Date.now() < schemaCache.nextRefresh) return SCHEMA_EMPTY;
    return (await refreshPageSchemas()) || SCHEMA_EMPTY;
}

/* Lets an editor's save show up without waiting out the TTL. Refetches
   immediately and keeps the old copy if Strapi can't be reached. */
async function invalidatePageSchemaCache() {
    schemaCache = { map: schemaCache.map, nextRefresh: 0 };
    const map = await refreshPageSchemas();
    return map ? map.size : 0;
}

/* Comparable form of an @id: resolved against the page URL (so "#organization"
   counts), scheme and leading "www." dropped, no trailing slash before the
   fragment. Pasted markup rarely matches the generated @ids byte for byte. */
function schemaIdKey(id, canonical) {
    if (typeof id !== 'string' || !id.trim()) return '';
    let u;
    try { u = new URL(id.trim(), canonical); } catch { return id.trim().toLowerCase(); }
    const host = u.host.toLowerCase().replace(/^www\./, '');
    const pathname = u.pathname.length > 1 ? u.pathname.replace(/\/+$/, '') : '';
    return host + pathname + u.search + u.hash.toLowerCase();
}

function schemaTypes(node) {
    const t = node['@type'];
    return (Array.isArray(t) ? t : [t]).filter((x) => typeof x === 'string');
}

/* The site emits these nodes itself. A pasted one — with a matching @id, a
   slightly different @id, or none at all — would be a second, conflicting
   entity (exactly what GTM's injected "Corporation" block did), so they are
   dropped and the generated graph stays authoritative. Nested values (e.g. an
   Organization as a Review's author) are untouched; only top-level nodes count. */
function schemaReserved(canonical, isArticle) {
    const ids = [
        SEO_SITE_URL + '/#organization',
        SEO_SITE_URL + '/#website',
        canonical + '#webpage',
    ];
    const types = ['Organization', 'Corporation', 'WebSite', 'WebPage'];
    if (isArticle) {
        ids.push(canonical + '#article', canonical + '#breadcrumb');
        types.push('BlogPosting', 'Article', 'BreadcrumbList');
    }
    return {
        ids: new Set(ids.map((id) => schemaIdKey(id, canonical))),
        types: new Set(types),
    };
}

/* Turn stored entries into graph nodes, discarding anything unusable. This is
   the only thing between a CMS field and the page's <head>, so it is strict,
   logs what it drops, and never throws. */
function sanitizeSchemaBlocks(blocks, canonical, pathForLog, isArticle) {
    if (!Array.isArray(blocks) || !blocks.length) return [];
    const reserved = schemaReserved(canonical, isArticle);
    const out = [];
    let bytes = 0;

    for (const block of blocks) {
        if (!block || block.enabled === false) continue;
        const label = block.note || block.schemaType || '?';

        let parsed = block.jsonLd;
        if (typeof parsed === 'string') {
            if (!parsed.trim()) continue;
            try { parsed = JSON.parse(parsed); }
            catch (e) {
                console.warn(`[schema] ${pathForLog}: block "${label}" is not valid JSON — skipped`);
                continue;
            }
        }
        if (!parsed) continue;

        // One entry may hold a single node, an array of them, or a pasted
        // {"@context":…, "@graph":[…]} wrapper.
        let nodes = Array.isArray(parsed) ? parsed : [parsed];
        if (nodes.length === 1 && nodes[0] && Array.isArray(nodes[0]['@graph'])) nodes = nodes[0]['@graph'];

        for (const node of nodes) {
            if (!node || typeof node !== 'object' || Array.isArray(node)) {
                console.warn(`[schema] ${pathForLog}: block "${label}" is not a schema object — skipped`);
                continue;
            }
            const types = schemaTypes(node);
            if (!types.length) {
                console.warn(`[schema] ${pathForLog}: block "${label}" has no @type — skipped`);
                continue;
            }
            const copy = Object.assign({}, node);
            delete copy['@context'];               // emitted once, for the whole tag
            const idKey = schemaIdKey(copy['@id'], canonical);
            // "#organization" / "#website" name the site-wide nodes whatever page
            // they're resolved against, so match those on the fragment alone.
            if (idKey && (reserved.ids.has(idKey) || /#(organization|website)$/.test(idKey))) {
                console.warn(`[schema] ${pathForLog}: block "${label}" redefines the site's own @id ${copy['@id']} — skipped`);
                continue;
            }
            const owned = types.find((t) => reserved.types.has(t));
            if (owned) {
                console.warn(`[schema] ${pathForLog}: block "${label}" adds a second ${owned}, which the site already emits — skipped`);
                continue;
            }
            const size = Buffer.byteLength(JSON.stringify(copy), 'utf8');
            if (bytes + size > SCHEMA_MAX_BYTES) {
                console.warn(`[schema] ${pathForLog}: over ${SCHEMA_MAX_BYTES} bytes — remaining blocks skipped`);
                return out;
            }
            bytes += size;
            out.push(copy);
        }
    }
    return out;
}

/* Sanitised output is memoised per loaded `blocks` array, which is replaced on
   every refresh. So each block is checked — and a rejected block logged — once
   per load, not on every page view (a busy page with one bad block would
   otherwise repeat the same warning for every visitor and crawler). */
const schemaSanitizedCache = new WeakMap();

async function pageSchemaBlocks(cleanPath, canonical, isArticle) {
    try {
        const map = await fetchAllPageSchemas();
        const key = schemaNormalisePath(cleanPath);
        const blocks = map.get(key);
        if (!blocks || !blocks.length) return [];
        let perBlocks = schemaSanitizedCache.get(blocks);
        if (!perBlocks) { perBlocks = new Map(); schemaSanitizedCache.set(blocks, perBlocks); }
        const memoKey = canonical + '|' + (isArticle ? 1 : 0);
        if (!perBlocks.has(memoKey)) perBlocks.set(memoKey, sanitizeSchemaBlocks(blocks, canonical, key, !!isArticle));
        return perBlocks.get(memoKey);
    } catch (e) {
        console.warn('[schema] skipped for', cleanPath, '-', e.message);
        return [];
    }
}

/* `<` is escaped to its JSON < form so no stored value can close the
   <script> tag early — the one way CMS-authored JSON could inject markup. The
   escape is invisible to any JSON parser, including Google's. */
function jsonLdScriptBody(obj) {
    return JSON.stringify(obj).replace(/</g, '\\u003c');
}

// The CMS tag, or '' when the page has no extra blocks (so such pages emit
// exactly what they did before this feature existed).
function cmsSchemaTag(blocks) {
    if (!Array.isArray(blocks) || !blocks.length) return '';
    return `<script type="application/ld+json" data-cms-schema>` +
        jsonLdScriptBody({ '@context': 'https://schema.org', '@graph': blocks }) + `</script>`;
}

/* Snapshots are frozen at build time; this swaps whatever CMS schema they were
   built with for the current one. canonical / og:type are read back out of the
   snapshot's own <head>, which sendPageWithSeo wrote, so the reserved-@id check
   uses exactly the URL the page declares. */
// Tolerates the attribute as written here and as a browser serialises it
// (data-cms-schema=""), in case a snapshot ever keeps one.
const CMS_SCHEMA_TAG_RE = /<script\s+type=["']application\/ld\+json["']\s+data-cms-schema(?:=["']{2})?\s*>[\s\S]*?<\/script>\s*/gi;
async function refreshSnapshotSchema(html, cleanPath) {
    const stripped = html.replace(CMS_SCHEMA_TAG_RE, '');
    const canonM = stripped.match(/<link\s+rel=["']canonical["']\s+href=["']([^"']+)["']/i);
    const canonical = canonM ? seoUnesc(canonM[1]) : seoCanonical(cleanPath, null);
    const isArticle = /<meta\s+property=["']og:type["']\s+content=["']article["']/i.test(stripped);
    const tag = cmsSchemaTag(await pageSchemaBlocks(cleanPath, canonical, isArticle));
    return tag ? stripped.replace(/<\/head>/i, `    ${tag}\n</head>`) : stripped;
}

function seoEsc(s) {
    return String(s == null ? '' : s)
        .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
        .replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

// Inverse of seoEsc — turns markup scraped out of a page file back into plain
// text so it can be re-escaped exactly once. &amp; is decoded LAST so that an
// input like "&amp;lt;" yields "&lt;" rather than collapsing all the way to "<".
function seoUnesc(s) {
    return String(s == null ? '' : s)
        .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&apos;/g, "'")
        .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');
}

/* ── Server-side hero copy ─────────────────────────────────
   The homepage hero ships with empty [data-strapi] elements that only fill in
   after main.js runs AND the Strapi fetch resolves. Two consequences Lighthouse
   measures directly:
     - LCP: the largest text block does not exist in the initial HTML, so the
       paint waits on the whole JS + network chain (measured 9.1s simulated).
     - CLS: ~396px of copy appears at once and shoves the page down (0.437,
       reported against .hero-price-container, the element that gets pushed).
   This server already holds the page's Strapi payload for the SEO <head>, so it
   can write that same copy into the body for free.

   The three helpers below mirror homepage-cms.js `setText` EXACTLY — same
   RICH_HTML_RE, same inlineRichText transform — so when the client later writes
   the identical string it is a no-op and cannot introduce a second shift. */
const HERO_TEXT_FIELDS = ['mainHeading', 'subHeading', 'description', 'price', 'priceNote'];

// Mirrors RICH_HTML_RE in assets/js/utils/cms-helpers.js
const SEO_RICH_HTML_RE = /<\/?(p|a|strong|em|b|i|u|br|ul|ol|li|h[1-6]|blockquote|span)\b/i;

// Mirrors inlineRichText() in assets/js/utils/cms-helpers.js
function seoInlineRichText(html) {
    if (html == null) return html;
    return String(html)
        .replace(/<\/p>\s*<p[^>]*>/gi, '<br><br>')
        .replace(/^\s*<p[^>]*>/i, '')
        .replace(/<\/p>\s*$/i, '')
        .trim();
}

/* Fill empty <tag data-strapi="key"></tag> elements in place. Only ever writes
   into a tag that is genuinely empty, so hand-authored fallback copy on other
   pages is never clobbered. */
function injectHeroText(html, heroText) {
    if (!heroText) return html;
    for (const key of HERO_TEXT_FIELDS) {
        const raw = heroText[key];
        if (!raw) continue;
        const body = SEO_RICH_HTML_RE.test(raw) ? seoInlineRichText(raw) : seoEsc(raw);
        // (open tag with this data-strapi key)(immediately-closing same tag)
        const re = new RegExp(
            '(<([a-zA-Z][\\w-]*)\\b[^>]*\\bdata-strapi="' + key + '"[^>]*>)\\s*(</\\2>)'
        );
        html = html.replace(re, (m, open, _tag, close) => open + body + close);
    }
    return html;
}

function seoCanonical(cleanPath, seo) {
    if (seo && seo.canonicalUrl) {
        return /^https?:\/\//.test(seo.canonicalUrl)
            ? seo.canonicalUrl
            : SEO_SITE_URL + (seo.canonicalUrl.charAt(0) === '/' ? '' : '/') + seo.canonicalUrl;
    }
    return SEO_SITE_URL + (cleanPath === '/' ? '/' : cleanPath);
}

// `article` is optional and only ever set for blog posts (see blogSeoFor). Its
// nodes are APPENDED, so the graph every other page emits is byte-for-byte what
// it was before blog support was added.
// CMS-managed blocks are NOT part of this graph — see cmsSchemaTag().
function seoJsonLd(canonical, title, description, article) {
    const graph = [
        {
            '@type': 'Organization', '@id': SEO_SITE_URL + '/#organization',
            name: SEO_ORG_NAME, alternateName: SEO_ORG_ALT,
            url: SEO_SITE_URL, logo: SEO_OG_IMAGE,
        },
        {
            '@type': 'WebSite', '@id': SEO_SITE_URL + '/#website',
            url: SEO_SITE_URL, name: SEO_ORG_NAME,
            publisher: { '@id': SEO_SITE_URL + '/#organization' }, inLanguage: 'en',
        },
        {
            '@type': 'WebPage', '@id': canonical + '#webpage',
            url: canonical, name: title || SEO_ORG_NAME, description: description || '',
            isPartOf: { '@id': SEO_SITE_URL + '/#website' }, inLanguage: 'en',
        },
    ];

    if (article) {
        // BlogPosting (not WebPage) is what makes an article eligible for Google's
        // article treatment — headline, date and author are the required fields.
        const posting = {
            '@type': 'BlogPosting', '@id': canonical + '#article',
            headline: title || SEO_ORG_NAME,
            description: description || '',
            url: canonical,
            mainEntityOfPage: { '@id': canonical + '#webpage' },
            author: { '@type': 'Person', name: article.author || SEO_ORG_NAME },
            publisher: { '@id': SEO_SITE_URL + '/#organization' },
            isPartOf: { '@id': SEO_SITE_URL + '/#website' },
            inLanguage: 'en',
        };
        if (article.image) posting.image = [article.image];
        if (article.publishedTime) posting.datePublished = article.publishedTime;
        if (article.modifiedTime) posting.dateModified = article.modifiedTime;
        if (article.section) posting.articleSection = article.section;
        graph.push(posting);

        graph.push({
            '@type': 'BreadcrumbList', '@id': canonical + '#breadcrumb',
            itemListElement: [
                { '@type': 'ListItem', position: 1, name: 'Home', item: SEO_SITE_URL + '/' },
                { '@type': 'ListItem', position: 2, name: 'Blog', item: SEO_SITE_URL + '/blogs' },
                { '@type': 'ListItem', position: 3, name: title || SEO_ORG_NAME, item: canonical },
            ],
        });
    }

    return jsonLdScriptBody({ '@context': 'https://schema.org', '@graph': graph });
}

// Read a page HTML file, inject SEO <head>, and send it.
// ── Builder pages at top-level URLs (2026-07-03) ───────────
// Published builder pages are served at /<slug>. This helper resolves a slug
// to its SEO meta (or null if no published builder page exists). Cached 2 min.
const builderMetaCache = new Map();   // slug → { ts, val }
const BUILDER_META_TTL = 2 * 60 * 1000;

// Called by the builder publish/delete admin routes so top-level /<slug>
// serving reflects changes immediately (defined here; hoisted for earlier use).
function bustBuilderMetaCache() {
    builderMetaCache.clear();
    /* The blog listing is derived from the same builder-pages data, and it drives
       routing (isBlogSlug), the sitemap's /blogs/<slug> vs /<slug> split, and the
       index page. Leaving it on its own 2-minute TTL meant a just-published post
       404'd at /blogs/<slug> and was omitted from any sitemap regenerated inside
       that window — a 404 is something search engines will drop a URL over. */
    blogPostsCache = null;
    kbPagesCache = null;   // same reasoning, for /knowledge-base/<slug>
}

/* Prose-bearing prop keys, in the order they make a good description. Curated
   rather than "walk every string": section props also hold URLs, icon names,
   CSS variants and button labels, and a description built from those reads
   like debug output. */
const BUILDER_TEXT_KEYS = ['description', 'subtitle', 'excerpt', 'body', 'desc', 'answer', 'text'];
const BUILDER_HEADING_KEYS = ['title', 'name', 'question', 'heading'];

/* Pull headings and prose out of a builder page's sections, walking into
   repeater arrays (FAQ items, support channels, cards) so their questions and
   descriptions count as page content too. Depth- and size-capped: this feeds a
   <noscript> block, not an export, and a pathological page shouldn't be able
   to make a response enormous. */
function builderTextParts(sections) {
    const headings = [];
    const paragraphs = [];
    let budget = 120;                                  // total fields collected

    const walk = (obj, depth) => {
        if (!obj || typeof obj !== 'object' || depth > 4 || budget <= 0) return;
        if (Array.isArray(obj)) { obj.forEach((v) => walk(v, depth + 1)); return; }
        BUILDER_HEADING_KEYS.forEach((k) => {
            if (typeof obj[k] === 'string' && obj[k].trim() && budget-- > 0) headings.push(obj[k].trim());
        });
        BUILDER_TEXT_KEYS.forEach((k) => {
            if (typeof obj[k] === 'string' && obj[k].trim() && budget-- > 0) paragraphs.push(obj[k].trim());
        });
        Object.keys(obj).forEach((k) => {
            if (obj[k] && typeof obj[k] === 'object') walk(obj[k], depth + 1);
        });
    };
    (sections || []).forEach((s) => { if (s && s.visible !== false) walk(s.props || {}, 1); });
    return { headings, paragraphs };
}

/* Components may hold client-resolved placeholders in their copy — helpCenter's
   subtitle is literally "Search {count} guide{s} on hosting…", filled in by the
   browser once the article count is known. The server has no such number, and
   shipping the raw token into a meta description puts "Search {count} guide{s}"
   in a search result. Drop the tokens instead: {s} becomes a regular plural,
   anything else in braces disappears, and the leftover double space closes up.
   A curly-brace token is never meaningful prose, so this is safe generally
   rather than special-cased to one component. */
function stripPlaceholders(text) {
    return String(text || '')
        .replace(/\{s\}/gi, 's')
        .replace(/\{[a-z0-9_]+\}/gi, '')
        .replace(/\s{2,}/g, ' ')
        .trim();
}

/* Description of last resort for a builder page whose editor left
   metaDescription empty. Takes the first prose block long enough to actually
   read as a sentence — a 3-word button label technically matches a text key
   but makes a useless description. */
function builderDerivedDescription(parts) {
    for (const p of parts.paragraphs) {
        const text = stripPlaceholders(seoTextExcerpt(p, 170));
        if (text.length >= 40) return text.length > 155 ? seoTextExcerpt(text, 155) : text;
    }
    return '';
}

/* The page's own words in the raw HTML, for a crawler that arrives before a
   prerendered snapshot exists. Blog posts and KB articles already had this;
   every other builder page — the Help Center included — was serving bots a
   ~30-character shell reading "Loading… Login", which is not indexable
   content by any measure. Same <noscript> mechanism, same "invisible to
   anyone with JS, and identical content either way, so not cloaking" rule. */
function builderNoscript(title, parts) {
    if (!parts.headings.length && !parts.paragraphs.length) return '';
    const out = ['<article class="blog-noscript">'];
    if (title) out.push('<h1>' + seoEsc(title) + '</h1>');
    parts.headings.slice(0, 30).forEach((h) => {
        const t = stripPlaceholders(h);
        if (t) out.push('<h2>' + seoEsc(t) + '</h2>');
    });
    parts.paragraphs.slice(0, 40).forEach((p) => {
        const t = stripPlaceholders(seoTextExcerpt(p, 400));
        if (t) out.push('<p>' + seoEsc(t) + '</p>');
    });
    out.push('</article>');
    return '<noscript>' + out.join('\n') + '</noscript>';
}

async function fetchBuilderPageMeta(slug) {
    const hit = builderMetaCache.get(slug);
    if (hit && Date.now() - hit.ts < BUILDER_META_TTL) return hit.val;
    let val = null;
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/builder-pages?filters[slug][$eq]=${encodeURIComponent(slug)}` +
            `&fields[0]=title&fields[1]=metaTitle&fields[2]=metaDescription&fields[3]=sections&pagination[pageSize]=1`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        if (r.ok) {
            const json = await r.json();
            const d = (json.data && json.data[0]) || null;
            if (d) {
                const parts = builderTextParts(d.sections);
                val = {
                    title: d.metaTitle || d.title || slug,
                    /* Explicit metaDescription ONLY. blogSeoFor()/kbSeoFor() read
                       this field and fall back to their own excerpt before their
                       body text — folding the derived text in here would
                       out-rank a blog's hand-written excerpt with generic page
                       prose. The derived value is a separate field the generic
                       /:page branch opts into instead. */
                    description: d.metaDescription || '',
                    derivedDescription: builderDerivedDescription(parts),
                    noscriptHtml: builderNoscript(d.metaTitle || d.title || slug, parts),
                };
            }
        }
    } catch (_) { /* Strapi down → treat as no builder page */ }
    builderMetaCache.set(slug, { ts: Date.now(), val });
    return val;
}

// ── Blog listing (public, no auth) ──────────────────────────
// There's no dedicated Strapi "blog post" content type — a blog post is just
// a builder-page created from the "blog-post" template (a blogHeader section
// + a blogBody section, see templates.js/componentRegistry.js). So this scans
// every published builder-page's `sections` JSON for a blogHeader entry and
// pulls out only the listing fields (title/excerpt/cover/author/date) — never
// the article body, to keep this endpoint's payload small regardless of how
// long individual articles get. Cached like fetchBuilderPageMeta above.
let blogPostsCache = null;   // { ts, val }
const BLOG_POSTS_TTL = 2 * 60 * 1000;

async function fetchBlogPosts() {
    if (blogPostsCache && Date.now() - blogPostsCache.ts < BLOG_POSTS_TTL) return blogPostsCache.val;
    let posts = [];
    let ok = false;
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/builder-pages?publicationState=live` +
            `&fields[0]=slug&fields[1]=title&fields[2]=sections&fields[3]=publishedAt&fields[4]=updatedAt` +
            `&pagination[pageSize]=200`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        if (r.ok) {
            const json = await r.json();
            posts = (json.data || [])
                .map((row) => {
                    const d = row.attributes || row;
                    const header = (d.sections || []).find((s) => s.type === 'blogHeader');
                    if (!header || !d.slug) return null;
                    const p = header.props || {};
                    const bodySec = (d.sections || []).find((s) => s.type === 'blogBody');
                    return {
                        slug: d.slug,
                        title: p.title || d.title || d.slug,
                        excerpt: p.excerpt || '',
                        category: p.category || '',
                        // Media-picker selections are already absolutified by the admin
                        // proxy; template defaults are same-origin relative paths — both
                        // work as-is in an <img src>, so no URL rewriting needed here.
                        coverImage: p.coverImage || '',
                        coverAlt: p.coverAlt || p.title || '',
                        authorName: p.authorName || '',
                        authorRole: p.authorRole || '',
                        authorAvatar: p.authorAvatar || '',
                        // Picked with a date picker (ISO) → shown as "27 November 2026";
                        // older free-text dates pass through as typed. Never used for sorting.
                        publishDate: formatPostDate(p.publishDate),
                        readTime: p.readTime || '',
                        sortDate: d.publishedAt || d.updatedAt || null,
                        // ── Server-side only, never sent to the browser ──────
                        // `sections` is already on this response, so pulling the
                        // article HTML out costs no extra Strapi round-trip. It
                        // powers the <noscript> fallback that gives crawlers the
                        // real article when no prerendered snapshot exists.
                        // The public /api/blog-posts route strips both of these
                        // (see below) so that payload stays listing-sized.
                        bodyHtml: (bodySec && bodySec.props && bodySec.props.body) || '',
                        modifiedDate: d.updatedAt || d.publishedAt || null,
                    };
                })
                .filter(Boolean)
                .sort((a, b) => new Date(b.sortDate || 0) - new Date(a.sortDate || 0));
            ok = true;
        }
    } catch (_) { /* Strapi unreachable — handled below */ }

    if (ok) {
        blogPostsCache = { ts: Date.now(), val: posts };
        return posts;
    }

    /* Only successes are cached. Caching a failure the same way meant one
       transient Strapi blip pinned an empty list for 2 minutes — and because
       isBlogSlug() drives routing, /blogs/<slug> then returned a hard 404 for
       real published articles (search engines can drop a URL over that).
       Serve the last good list instead and retry on the next request. */
    if (blogPostsCache) return blogPostsCache.val;
    return [];
}

// Blog posts live at /blogs/<slug>; every other builder page stays at /<slug>.
// Since "is a blog post" just means "has a blogHeader section", the already-cached
// listing is the single source of truth for that split — routing, the legacy
// top-level redirect and the sitemap all consult this so they can't disagree.
async function isBlogSlug(slug) {
    const posts = await fetchBlogPosts();
    return posts.some((p) => p.slug === slug);
}

/* Strip the server-only fields fetchBlogPosts() carries (see there) so this
   endpoint keeps returning exactly the listing shape blogs.js has always seen —
   article bodies would balloon it as posts are added. */
function blogListingShape(post) {
    const { bodyHtml, modifiedDate, ...listing } = post;
    return listing;
}

app.get('/api/blog-posts', async (req, res) => {
    try {
        const posts = await fetchBlogPosts();
        res.json({ posts: posts.map(blogListingShape) });
    } catch (err) {
        res.status(502).json({ posts: [], error: 'Failed to load blog posts' });
    }
});

// ── Knowledge Base listing (public, no auth) ──────────────────
// Deliberately its own fetch + cache, not fetchBlogPosts() parameterised by
// header type: this touches nothing about the working blog code path, at the
// cost of the two functions looking alike. A shared "fetch pages with header
// type X" helper would be less code, but also more risk to refactor a path
// that already works and ships to production — not worth it for one more
// content kind. Same structure as fetchBlogPosts() on purpose, so the two stay
// easy to compare and either can be understood by reading the other.
//
// A Knowledge Base page is a builder-page whose sections contain a kbHeader —
// same "type it by section content" pattern blogs use, not a real Strapi
// content type (see kbHeader in componentRegistry.js). No article body field
// is pulled out here for the same reason fetchBlogPosts() doesn't either —
// see kbArticleNoscript() below, which reads it lazily from the same row.
let kbPagesCache = null;   // { ts, val }
const KB_PAGES_TTL = 2 * 60 * 1000;

/* Rough reading time for a Knowledge Base article, in whole minutes. 200 wpm is
   the standard prose estimate; the floor of 1 keeps a two-line article reading
   "1 min" rather than "0 min". Deliberately approximate — it is a reading cue,
   not a measurement. */
function readingMinutes(html) {
    const words = String(html || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean).length;
    return Math.max(1, Math.round(words / 200));
}

async function fetchKbPages() {
    if (kbPagesCache && Date.now() - kbPagesCache.ts < KB_PAGES_TTL) return kbPagesCache.val;
    let pages = [];
    let ok = false;
    try {
        const r = await fetch(
            `${STRAPI_URL}/api/builder-pages?publicationState=live` +
            `&fields[0]=slug&fields[1]=title&fields[2]=sections&fields[3]=publishedAt&fields[4]=updatedAt` +
            `&pagination[pageSize]=200`,
            { headers: { Authorization: `Bearer ${STRAPI_TOKEN}` } }
        );
        if (r.ok) {
            const json = await r.json();
            pages = (json.data || [])
                .map((row) => {
                    const d = row.attributes || row;
                    const sections = d.sections || [];
                    const header = sections.find((s) => s.type === 'kbHeader');
                    if (!header || !d.slug) return null;

                    /* A blog post wins when a page carries both headers. Nothing
                       stops an editor dropping a Knowledge Base Header onto a
                       blog post — the palette offers every component on every
                       page — and without this that page would serve at BOTH
                       /blogs/<slug> and /knowledge-base/<slug>, each declaring
                       ITSELF canonical, while the sitemap listed only the blog
                       URL. Excluding it here makes the split mutually exclusive
                       at the source, so routing, the sitemap, the canonical tag
                       and the /:page redirect agree by construction instead of
                       by four independent checks happening to pick the same
                       winner. Matches pathPrefixForSections()'s precedence in
                       builder-editor.js, which also puts blogHeader first. */
                    if (sections.some((s) => s.type === 'blogHeader')) return null;

                    const p = header.props || {};
                    /* Body text for the crawler fallback. blogBody is what the
                       kb-article template seeds, but richText is a legitimate
                       way to write an article and uses the same `body` prop key,
                       so take every body-bearing section — otherwise a KB page
                       written with richText silently gets an empty <noscript>
                       and an empty meta description. */
                    const bodyHtml = sections
                        .filter((s) => s.type === 'blogBody' || s.type === 'richText')
                        .map((s) => (s.props && s.props.body) || '')
                        .filter(Boolean)
                        .join('\n');
                    return {
                        slug: d.slug,
                        title: p.title || d.title || d.slug,
                        excerpt: p.excerpt || '',
                        category: p.category || '',
                        // Split here rather than in the browser so every consumer
                        // (Help Center chips, search, any future listing) gets the
                        // same normalised array instead of re-parsing the raw
                        // comma/newline string its own way.
                        tags: String(p.tags || '')
                            .split(/[\n,]/)
                            .map((t) => t.trim())
                            .filter(Boolean)
                            .slice(0, 20),
                        lastUpdated: formatPostDate(p.lastUpdated),
                        sortDate: d.publishedAt || d.updatedAt || null,
                        /* Reading time has to be computed HERE, before
                           kbListingShape() strips bodyHtml — the Help Center
                           shows it per article and the browser never receives
                           the body to work it out for itself. */
                        readMinutes: readingMinutes(bodyHtml),
                        // Server-side only — stripped by kbListingShape() below,
                        // same reasoning as fetchBlogPosts()'s bodyHtml.
                        bodyHtml,
                        modifiedDate: d.updatedAt || d.publishedAt || null,
                    };
                })
                .filter(Boolean)
                .sort((a, b) => new Date(b.sortDate || 0) - new Date(a.sortDate || 0));
            ok = true;
        }
    } catch (_) { /* Strapi unreachable — handled below */ }

    if (ok) {
        kbPagesCache = { ts: Date.now(), val: pages };
        return pages;
    }
    // Only successes are cached — same reasoning as fetchBlogPosts(): a cached
    // failure would pin isKbSlug() to "not found" for real published articles
    // through a transient Strapi blip, 404ing them until the TTL expired.
    if (kbPagesCache) return kbPagesCache.val;
    return [];
}

// Knowledge Base articles live at /knowledge-base/<slug>; every other builder
// page (including blog posts, checked separately) stays at its own URL.
async function isKbSlug(slug) {
    const pages = await fetchKbPages();
    return pages.some((p) => p.slug === slug);
}

function kbListingShape(page) {
    const { bodyHtml, modifiedDate, ...listing } = page;
    return listing;
}

app.get('/api/kb-pages', async (req, res) => {
    try {
        const pages = await fetchKbPages();
        res.json({ pages: pages.map(kbListingShape) });
    } catch (err) {
        res.status(502).json({ pages: [], error: 'Failed to load Knowledge Base pages' });
    }
});

// ── Blog SEO: crawler parity with the static pages ──────────
// A static page ships real copy inside its own .html file, so a crawler that gets
// no prerendered snapshot still finds content. Blog posts render from
// builder-template.html — an EMPTY shell — so with no snapshot a bot received a
// title and nothing else. That is why they were crawled but not indexed. The
// helpers below give every blog URL the three things a static page already has:
// a real description, a real og:image, and body copy present in the raw HTML.

// Absolutise a media URL for og:/JSON-LD use. Cover images chosen in the admin are
// already absolute (the media proxy does it); template defaults are same-origin
// paths — fine in an <img src>, useless in a meta tag a scraper reads out of context.
function seoAbsUrl(u) {
    if (!u) return '';
    if (/^https?:\/\//i.test(u)) return u;
    return SEO_SITE_URL + (u.charAt(0) === '/' ? '' : '/') + u;
}

/* CMS rich text is trusted — it is the same HTML the client renders into the page.
   But here it lands inside <noscript>, where a literal "</noscript>" would close
   the block early and spill raw markup into the document. Neutralise that one
   sequence; drop <script>/<iframe>, which have no purpose in a no-JS fallback. */
function seoNoscriptSafe(html) {
    return String(html || '')
        .replace(/<\/\s*noscript/gi, '&lt;/noscript')
        .replace(/<script\b[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe\b[\s\S]*?<\/iframe>/gi, '');
}

// Plain-text excerpt from article HTML — the last-resort description when the
// editor left both metaDescription and the header excerpt empty.
function seoTextExcerpt(html, max) {
    const text = String(html || '')
        .replace(/<[^>]*>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/\s+/g, ' ')
        .trim();
    if (!text) return '';
    if (text.length <= max) return text;
    const cut = text.slice(0, max);
    const lastSpace = cut.lastIndexOf(' ');
    return (lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trim() + '…';
}

// The article itself, in the raw HTML. Invisible to anyone with JS (the client
// renders the real thing over it); the entire content of the page to a crawler
// that has no snapshot. Same content either way, so this is not cloaking.
function blogArticleNoscript(post) {
    const parts = ['<article class="blog-noscript">'];
    parts.push('<h1>' + seoEsc(post.title) + '</h1>');
    if (post.excerpt) parts.push('<p>' + seoEsc(post.excerpt) + '</p>');
    if (post.authorName) {
        parts.push('<p>By ' + seoEsc(post.authorName) +
            (post.publishDate ? ' &middot; ' + seoEsc(post.publishDate) : '') + '</p>');
    }
    if (post.coverImage) {
        parts.push('<img src="' + seoEsc(seoAbsUrl(post.coverImage)) +
            '" alt="' + seoEsc(post.coverAlt || post.title) + '">');
    }
    if (post.bodyHtml) parts.push(seoNoscriptSafe(post.bodyHtml));
    parts.push('<p><a href="/blogs">All articles</a></p>');
    parts.push('</article>');
    return '<noscript>' + parts.join('\n') + '</noscript>';
}

// Same idea for the index. Without it a crawler with no snapshot found zero links
// to any article, leaving sitemap.xml as the only discovery path.
function blogIndexNoscript(posts) {
    if (!posts || !posts.length) return '';
    const items = posts.map(function (p) {
        return '<li><a href="/blogs/' + seoEsc(p.slug) + '">' + seoEsc(p.title) + '</a>' +
            (p.excerpt ? ' — ' + seoEsc(p.excerpt) : '') + '</li>';
    }).join('\n');
    return '<noscript><section class="blog-noscript"><h2>All articles</h2>\n<ul>' +
        items + '</ul></section></noscript>';
}

/* SEO override for one blog post. Precedence: the editor's explicit
   metaTitle/metaDescription on the builder page always wins, then the blogHeader
   fields the listing already exposes, then text pulled from the article body. */
async function blogSeoFor(slug) {
    const [meta, posts] = await Promise.all([fetchBuilderPageMeta(slug), fetchBlogPosts()]);
    const post = posts.find((p) => p.slug === slug);
    if (!post) return meta;   // not actually a blog post — behaviour unchanged

    const image = seoAbsUrl(post.coverImage) || SEO_OG_IMAGE;
    return {
        title: (meta && meta.title) || post.title,
        description: (meta && meta.description) || post.excerpt ||
            seoTextExcerpt(post.bodyHtml, 155),
        ogImage: image,
        article: {
            publishedTime: post.sortDate || null,
            modifiedTime: post.modifiedDate || post.sortDate || null,
            author: post.authorName || SEO_ORG_NAME,
            section: post.category || '',
            image,
        },
        noscriptHtml: blogArticleNoscript(post),
    };
}

// Same purpose as blogArticleNoscript() — real body text in the raw HTML for a
// crawler that arrives before a snapshot exists — trimmed to what a Knowledge
// Base page actually has: no cover image, no author byline.
function kbArticleNoscript(page) {
    const parts = ['<article class="blog-noscript">'];
    parts.push('<h1>' + seoEsc(page.title) + '</h1>');
    if (page.excerpt) parts.push('<p>' + seoEsc(page.excerpt) + '</p>');
    if (page.bodyHtml) parts.push(seoNoscriptSafe(page.bodyHtml));
    parts.push('</article>');
    return '<noscript>' + parts.join('\n') + '</noscript>';
}

/* SEO override for one Knowledge Base article. Same fallback shape as
   blogSeoFor(): explicit metaTitle/metaDescription first, then the kbHeader
   excerpt, then text pulled from the article body.

   No `article` object, deliberately: seoJsonLd()'s article branch emits
   schema.org BlogPosting + a breadcrumb through "Blog" — correct for a blog
   post, not accurate structured data for a documentation page. Leaving it
   unset here means a KB article gets the same plain WebPage JSON-LD any
   builder page gets, which is honest even though it is less rich than what
   blog posts show in search results. A schema.org type suited to
   documentation (TechArticle, HowTo, or a real breadcrumb once a Knowledge
   Base index page exists) is a reasonable follow-up, not required for the
   page to be indexable. */
async function kbSeoFor(slug) {
    const [meta, pages] = await Promise.all([fetchBuilderPageMeta(slug), fetchKbPages()]);
    const page = pages.find((p) => p.slug === slug);
    if (!page) return meta;   // not actually a KB article — behaviour unchanged

    return {
        title: (meta && meta.title) || page.title,
        description: (meta && meta.description) || page.excerpt ||
            seoTextExcerpt(page.bodyHtml, 155),
        noscriptHtml: kbArticleNoscript(page),
    };
}

async function sendPageWithSeo(req, res, filePath, slug, cleanPath, seoOverride) {
    let html;
    try {
        html = await fs.promises.readFile(filePath, 'utf8');
    } catch (e) {
        return send404(res);
    }

    const seo = seoOverride || await fetchSeo(slug);

    const curTitleM = html.match(/<title>([\s\S]*?)<\/title>/i);
    const curDescM = html.match(/<meta\s+name=["']description["']\s+content=["']([\s\S]*?)["']\s*\/?>/i);

    /* `title`/`description` must be PLAIN text here, because every use site below
       runs them through seoEsc(). Strapi values already are, but these fallbacks
       are scraped out of the page file's own markup and so are HTML-escaped
       already — without unescaping, a source title containing "&amp;" gets
       re-escaped to "&amp;amp;" and renders as a literal "&amp;". Only bites
       pages with no Strapi SEO entry (e.g. the legal pages, /blogs). */
    const title = (seo && seo.title) || (curTitleM && seoUnesc(curTitleM[1].trim())) || SEO_ORG_NAME;
    const description = (seo && seo.description) || (curDescM && seoUnesc(curDescM[1].trim())) || '';
    const canonical = seoCanonical(cleanPath, seo);

    /* Both optional and only ever set for blog posts (blogSeoFor). Absent → the
       site-wide logo and og:type=website, exactly as every page behaved before. */
    const ogImage = (seo && seo.ogImage) || SEO_OG_IMAGE;
    const article = (seo && seo.article) || null;

    /* CMS-managed schema for this page, matched on the clean path. Empty for
       every page that has no entry, so those pages emit no extra tag. */
    const schemaTag = cmsSchemaTag(await pageSchemaBlocks(cleanPath, canonical, !!article));

    const headTags = [
        // Preload first: it's only useful if the browser sees it early.
        // `media` matters: style.css hides .hero-right below the desktop tier (1024px), so on phones
        // and tablets this image is never painted. An unconditional preload still
        // downloads it at high priority there (measured: a 771 KB PNG fetched and
        // decoded while display:none), stealing bandwidth from the real mobile LCP.
        // Gating on the same breakpoint keeps the desktop LCP win without the
        // mobile cost. Keep this query in sync with the .hero-right rule in style.css.
        ...(seo && seo.heroImageUrl
            ? [`<link rel="preload" as="image" fetchpriority="high" media="(min-width: 1024px)" href="${seoEsc(seo.heroImageUrl)}">`]
            : []),
        // Sale banner artwork is shown at every width (it stacks under the text on phones).
        ...(!(seo && seo.promoOn && seo.promoImageUrl) ? []
            : (PROMO_ART[seo.promoTheme].preloads || [[seo.promoImageUrl]]).map(([href, media]) =>
                `<link rel="preload" as="image" fetchpriority="high" href="${seoEsc(href)}"${media ? ` media="${media}"` : ''}>`)),
        `<link rel="canonical" href="${seoEsc(canonical)}">`,
        `<meta property="og:type" content="${article ? 'article' : 'website'}">`,
        `<meta property="og:site_name" content="${SEO_ORG_NAME}">`,
        `<meta property="og:title" content="${seoEsc(title)}">`,
        `<meta property="og:description" content="${seoEsc(description)}">`,
        `<meta property="og:url" content="${seoEsc(canonical)}">`,
        `<meta property="og:image" content="${seoEsc(ogImage)}">`,
        ...(article ? [
            ...(article.publishedTime
                ? [`<meta property="article:published_time" content="${seoEsc(article.publishedTime)}">`] : []),
            ...(article.modifiedTime
                ? [`<meta property="article:modified_time" content="${seoEsc(article.modifiedTime)}">`] : []),
            ...(article.author
                ? [`<meta property="article:author" content="${seoEsc(article.author)}">`] : []),
            ...(article.section
                ? [`<meta property="article:section" content="${seoEsc(article.section)}">`] : []),
        ] : []),
        `<meta name="twitter:card" content="summary_large_image">`,
        `<meta name="twitter:title" content="${seoEsc(title)}">`,
        `<meta name="twitter:description" content="${seoEsc(description)}">`,
        `<meta name="twitter:image" content="${seoEsc(ogImage)}">`,
        // data-site-schema marks the generated graph so prerender.js can tell
        // it apart from JSON-LD injected at runtime by third parties (GTM).
        `<script type="application/ld+json" data-site-schema>${seoJsonLd(canonical, title, description, article)}</script>`,
        ...(schemaTag ? [schemaTag] : []),
    ].join('\n    ');

    // Replace <title>
    if (curTitleM) html = html.replace(curTitleM[0], `<title>${seoEsc(title)}</title>`);
    // Replace or insert meta description
    if (curDescM) {
        html = html.replace(curDescM[0], `<meta name="description" content="${seoEsc(description)}">`);
    } else if (description) {
        html = html.replace(/<\/head>/i, `    <meta name="description" content="${seoEsc(description)}">\n</head>`);
    }
    // Inject canonical + OG/Twitter + JSON-LD before </head>
    html = html.replace(/<\/head>/i, `    ${headTags}\n</head>`);


    // Consent mode defaults must run before Google Tag Manager.
    html = injectConsentDefault(html);

    // Sale banner on: mark <html> so CSS shows the banner and hides the normal hero
    // before any script runs (no flash of the old hero).
    // The design (theme) is a second class, e.g. promo-christmas; for a non-default
    // design without an uploaded image the built-in artwork is swapped in here so
    // the browser never downloads the Black Friday picture first.
    if (seo && seo.promoOn) {
        const cls = 'promo-on' + (seo.promoTheme !== 'black-friday' ? ' promo-' + seo.promoTheme : '');
        html = html.replace(/<html\b([^>]*)>/i, (m, attrs) =>
            /\bclass=/.test(attrs) ? m.replace(/class="/, 'class="' + cls + ' ') : `<html${attrs} class="${cls}">`);
        if (seo.promoTheme !== 'black-friday' && !seo.promoHasImage) {
            const art = PROMO_ART[seo.promoTheme];
            html = html.replace(/<img id="bf-img"[^>]*>/, `<img id="bf-img" src="${art.src}" width="${art.width}" height="${art.height}" alt="${seoEsc(art.alt)}"${art.lazy ? ' loading="lazy"' : ''}>`);
        }
    }

    if (seo && seo.promoOn && seo.promo) html = injectPromoText(html, seo.promo);

    // Write the hero copy into the body so the LCP text exists in the initial
    // HTML and the page does not reflow when the client hydrates.
    if (seo && seo.heroText) html = injectHeroText(html, seo.heroText);

    /* No-JS content fallback (blog pages only — see blogSeoFor / blogIndexNoscript).
       Appended just before </body> so it cannot disturb the shell's own markup, and
       wrapped in <noscript>, so for every real visitor it is inert: the browser does
       not parse it, does not fetch its images, and renders nothing. It exists purely
       so a crawler arriving before the snapshots are rebuilt still gets the article
       text and links instead of an empty page. */
    if (seo && seo.noscriptHtml) {
        html = html.replace(/<\/body>/i, `${seo.noscriptHtml}\n</body>`);
    }

    res.set('Content-Type', 'text/html; charset=utf-8');
    // Explicit, because "no Cache-Control" is not the same as "don't cache":
    // browsers fall back to heuristic freshness (a fraction of Last-Modified age)
    // and would serve a stale shell — with stale server-injected SEO tags and CMS
    // copy — after a content update. ETag still gives a cheap 304 when unchanged.
    res.set('Cache-Control', 'public, max-age=0, must-revalidate');
    res.send(html);
}

// Redirect .html URLs to clean URLs
app.use((req, res, next) => {
    if (req.path.endsWith('.html')) {
        const cleanUrl = req.path.replace('.html', '');
        return res.redirect(301, cleanUrl);
    }
    next();
});

// Serve prerendered snapshots to known crawlers (dynamic rendering). Humans fall
// through to the normal client-rendered app below. Content is identical → not cloaking.
app.use((req, res, next) => {
    if (req.method !== 'GET') return next();
    if (req.path.includes('.')) return next();                       // assets/files → let static handle
    res.set('Vary', 'User-Agent');                                   // response differs by UA → keep caches honest
    if (!BOT_UA_RE.test(req.headers['user-agent'] || '')) return next();

    /* Never serve a snapshot for a URL that is no longer live, however long the
       file lingers on disk. Falling through here means the crawler gets the same
       404 a human gets, which is the only thing that makes a search engine drop
       the URL. livePaths is empty until the first sitemap write finishes on boot
       — treat that as "not known yet" and keep the old behaviour rather than
       withholding every snapshot during startup. */
    const cleanPath = req.path.replace(/\/$/, '') || '/';
    if (livePaths.size && !livePaths.has(cleanPath)) return next();

    /* Read rather than res.sendFile, so the snapshot's frozen CMS schema can be
       swapped for the current one (refreshSnapshotSchema). Without this, a
       schema edit never reached a crawler until that page's snapshot was rebuilt
       — and Google's own testing tools are crawlers too. */
    const file = snapshotFileForPath(req.path);
    fs.promises.readFile(file, 'utf8').then(async (html) => {
        html = await refreshSnapshotSchema(html, cleanPath);
        res.set('X-Prerendered', '1');
        res.set('Content-Type', 'text/html; charset=utf-8');
        res.set('Cache-Control', 'public, max-age=0, must-revalidate');
        res.send(html);
    }, () => next())                                                  // no snapshot → normal SSR path
        .catch(next);
});

// ── Static asset caching ──────────────────────────────────
// Assets here are NOT content-hashed (style.css keeps its name across deploys),
// so an aggressive immutable max-age would strand users on stale CSS/JS after a
// release. Tiered instead:
//   images/fonts — 30d. Big win (Lighthouse flagged ~790 KiB of re-fetching) and
//                  low risk: these are replaced far less often, and a swapped
//                  image is usually uploaded under a new name anyway.
//   css/js       — 1d, so a deploy propagates within a day; ETag/Last-Modified
//                  still give instant 304s inside that window.
//   html         — must-revalidate. Never cache the shell: it carries the
//                  server-injected SEO head and CMS-driven copy.
const STATIC_ASSET_RE = /\.(png|jpe?g|webp|gif|svg|ico|avif|woff2?|ttf|otf|eot|mp4|webm)$/i;

function setStaticCacheHeaders(res, filePath) {
    if (STATIC_ASSET_RE.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=2592000');      // 30 days
    } else if (/\.(css|js|mjs)$/i.test(filePath)) {
        // Keyed on the ?v=<content-hash> that scripts/build.js writes into the
        // built HTML and into module import specifiers.
        //
        //  with ?v=  → the URL identifies THAT exact content, so it can never go
        //              stale: an edit changes the hash, which changes the URL.
        //              Cache hard; this is what satisfies Lighthouse's
        //              "efficient cache policy" audit.
        //  without   → an unhashed URL (dev, or a page served straight from
        //              public/). Caching it blind is how an edit ends up
        //              invisible for a day, so revalidate instead: ETag makes
        //              that a bodyless 304 when nothing changed.
        //
        // Versions are generated at build time ON PURPOSE. Hand-written ?v=N in
        // the source meant a diff on every file referencing the asset (~56 for
        // components.css) and had to be remembered on every edit. Do not go back
        // to that — if a version is missing, fix the build.
        const versioned = res.req && res.req.query && res.req.query.v;
        res.setHeader(
            'Cache-Control',
            versioned ? 'public, max-age=31536000, immutable' : 'public, max-age=0, must-revalidate'
        );
    } else if (/\.html?$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=0, must-revalidate');
    }
}

// ── Minified assets (scripts/build.js) ────────────────────
// BUILD_DIR / useMinified are declared near the top of this file, beside
// sitePage(), because the page routes need them earlier. Mounting the build
// first means its minified CSS/JS win; everything else (images, the prerendered
// snapshots) finds no match here and falls through to the source mount below,
// so the build never has to copy binary assets. If build/ is absent the mount
// is simply never registered and the site serves unminified sources — a missing
// or failed build degrades to "slower", never to "broken".
if (useMinified) {
    app.use(express.static(BUILD_DIR, { index: false, setHeaders: setStaticCacheHeaders }));
    console.log('[static] serving minified CSS/JS from build/ICSDC_Frontend');
} else {
    console.log(
        '[static] serving unminified sources' +
        (process.env.NODE_ENV === 'development' ? ' (development)' : ' — run `npm run build` to minify')
    );
}

// Serve static assets. index:false so "/" falls through to the SEO-injecting
// homepage route below instead of static auto-serving index.html.
app.use(express.static(publicPath, { index: false, setHeaders: setStaticCacheHeaders }));

// Homepage (SEO-injected)
app.get('/', (req, res) => {
    sendPageWithSeo(req, res, sitePage('index.html'), 'home', '/');
});

// Legal pages — serve from legal/ subdirectory (SEO-injected; no Strapi → static
// title + computed canonical + Organization/WebSite/WebPage JSON-LD)
app.get('/legal/:page', (req, res) => {
    const slug = req.params.page;
    sendPageWithSeo(req, res, sitePage('legal', `${slug}.html`), `legal-${slug}`, `/legal/${slug}`);
});

// /blog is a common thing to type by hand — send it to the real index.
app.get('/blog', (req, res) => res.redirect(301, '/blogs'));

/* The blog index. This would fall through to /:page and be served as a plain
   static page, which is what it was — and a crawler with no snapshot then found
   ZERO links to any article, leaving sitemap.xml as the only discovery path.
   Same registry gate and same SEO lookup as before; the only addition is the
   <noscript> article list. */
app.get('/blogs', async (req, res) => {
    if (pageCache.has('blogs') && !pageCache.get('blogs')) {
        return send404(res);
    }
    let noscriptHtml = '';
    try {
        noscriptHtml = blogIndexNoscript(await fetchBlogPosts());
    } catch (_) { /* Strapi down — serve the page without the fallback list */ }
    const seo = await fetchSeo('blogs');
    sendPageWithSeo(req, res, sitePage('blogs.html'), 'blogs', '/blogs',
        Object.assign({}, seo, { noscriptHtml }));
});

// Blog posts — /blogs/<slug>. They're builder pages under the hood, so this
// serves the same builder-template shell as /<slug> does, just at a nested URL.
// Anything that isn't actually a blog post 404s here rather than falling through,
// so a regular builder page has exactly one canonical URL (its top-level one).
app.get('/blogs/:slug', async (req, res) => {
    const slug = req.params.slug;
    if (!(await isBlogSlug(slug))) {
        return send404(res);
    }
    if (pageCache.has(slug) && !pageCache.get(slug)) {
        return send404(res);
    }
    // blogSeoFor > fetchBuilderPageMeta: same title, plus the description,
    // og:image, BlogPosting JSON-LD and no-JS article body a post needs to be
    // indexable. Falls back to the plain builder meta if the post can't be read.
    const bp = (await blogSeoFor(slug)) || (await fetchBuilderPageMeta(slug));
    sendPageWithSeo(req, res, sitePage('builder-template.html'), slug, `/blogs/${slug}`, bp);
});

// Bare /knowledge-base — the browse/search entry point a visitor naturally
// expects at the prefix's own root, one level up from any individual article.
// That's the Help Center page (HELP_CENTER_SLUG): redirected rather than
// rendered a second time at this URL, so there is exactly one canonical
// address for it — the same "one real location, everything else forwards to
// it" rule already used for the legacy top-level blog/KB redirects in
// /:page below. A GET here never collides with /knowledge-base/:slug right
// below: Express's :slug requires at least one character after the second
// slash, which a bare "/knowledge-base" request simply doesn't have.
app.get('/knowledge-base', (req, res) => res.redirect(301, `/${HELP_CENTER_SLUG}`));

/* /help-center is where this page lived before its slug moved to
   HELP_CENTER_SLUG. That URL is in sitemap.xml and has a prerendered snapshot,
   i.e. Google has been told it exists — so it must forward rather than 404, or
   an indexed page turns into a dead link and takes its ranking with it.
   Registered before /:page so it wins even while the Strapi record still holds
   the old slug (which would otherwise render the page here as well, leaving the
   same content live at two URLs). */
app.get('/help-center', (req, res) => res.redirect(301, `/${HELP_CENTER_SLUG}`));

// Knowledge Base articles — /knowledge-base/<slug>. Same shape as /blogs/:slug
// above (registered before the generic /:page catch-all, same registry gate,
// same "isn't actually one of these → 404 here rather than falling through"
// rule so a builder page keeps exactly one canonical URL).
app.get('/knowledge-base/:slug', async (req, res) => {
    const slug = req.params.slug;
    if (!(await isKbSlug(slug))) {
        return send404(res);
    }
    if (pageCache.has(slug) && !pageCache.get(slug)) {
        return send404(res);
    }
    const bp = (await kbSeoFor(slug)) || (await fetchBuilderPageMeta(slug));
    sendPageWithSeo(req, res, sitePage('builder-template.html'), slug, `/knowledge-base/${slug}`, bp);
});

// Dynamic routes — gate on page registry cache (SEO-injected)
app.get('/:page', async (req, res) => {
    const slug = req.params.page;

    // If the slug is registered and marked offline → 404 immediately
    if (pageCache.has(slug) && !pageCache.get(slug)) {
        return send404(res);
    }

    const filePath = sitePage(`${slug}.html`);

    // No static page file → maybe a published builder page lives at this slug
    if (!fs.existsSync(filePath)) {
        // Blog posts moved under /blogs/ — 301 the legacy top-level URL so any
        // existing link or index entry follows to the one canonical location.
        // Same for Knowledge Base articles under /knowledge-base/. Order is
        // safe: fetchKbPages() excludes anything with a blogHeader, so a page
        // carrying both headers is only ever a blog post to isKbSlug().
        if (await isBlogSlug(slug)) return res.redirect(301, `/blogs/${slug}`);
        if (await isKbSlug(slug)) return res.redirect(301, `/knowledge-base/${slug}`);

        const bp = await fetchBuilderPageMeta(slug);
        if (bp) {
            /* Fall back to the page's own words when the editor left
               metaDescription empty, and hand the crawler the <noscript> copy
               of the page. Composed here rather than inside
               fetchBuilderPageMeta so blogSeoFor()/kbSeoFor(), which read that
               function's `description` directly, keep their own excerpt
               precedence untouched. */
            const seo = Object.assign({}, bp, {
                description: bp.description || bp.derivedDescription || '',
            });
            return sendPageWithSeo(req, res, sitePage('builder-template.html'), slug, `/${slug}`, seo);
        }
    }

    sendPageWithSeo(req, res, filePath, slug, `/${slug}`);
});

// ══════════════════════════════════════════════════════════
//  LIVE CHAT — Socket.io + bot state machine
// ══════════════════════════════════════════════════════════

const BOT_STEPS = [
    { field: 'name',        type: 'text',     question: "Hi! 👋 Welcome to ICSDC. I'm here to help. What's your name?" },
    { field: 'phone',       type: 'tel',      question: null },   // dynamic — set at runtime
    { field: 'service',     type: 'chips',    question: 'Which service are you interested in?',
      options: ['Cloud Hosting', 'VPS Hosting', 'Dedicated Server', 'Email Hosting', 'Domain & SSL', 'Security', 'Other'] },
    { field: 'company',     type: 'text',     question: 'Your company name? (optional)', optional: true },
    { field: 'requirement', type: 'textarea', question: 'Tell us about your requirement:' },
    { field: 'budget',      type: 'chips',    question: 'Approximate monthly budget?',
      options: ['Under ₹5K', '₹5K–₹20K', '₹20K–₹50K', '₹50K+', 'Not sure'] },
];

// In-memory chat sessions  { sessionId → session }
const chatSessions = new Map();

function makeSession(sessionId) {
    return {
        sessionId,
        step: 0,
        status: 'bot',
        data: { name: '', phone: '', service: '', company: '', requirement: '', budget: '' },
        messages: [],
        visitorSocketId: null,
        adminSocketId:   null,
        createdAt:       new Date().toISOString(),
    };
}

function addMsg(session, role, text) {
    session.messages.push({ role, text, ts: new Date().toISOString() });
}

function currentStep(session) {
    return BOT_STEPS[session.step] || null;
}

function buildBotQuestion(step, data) {
    if (step.field === 'phone') {
        return { ...step, question: `Nice to meet you, ${data.name}! What's your phone number?` };
    }
    return step;
}

// ── Chat DB helpers (direct PostgreSQL via knex) ──────────
// Reuses global.__builderKnex which is initialised by initBuilderKnex() above.
// Falls back to a no-op if DATABASE_URL is not set (dev without pg).

async function initChatDb() {
    const knex = global.__builderKnex;
    if (!knex) { console.warn('[chat] DATABASE_URL not set — chat sessions will not persist across restarts'); return; }
    try {
        await knex.schema.createTableIfNotExists('app_chat_sessions', function (t) {
            t.text('session_id').primary();
            t.text('name');
            t.text('phone');
            t.text('service');
            t.text('company');
            t.text('requirement');
            t.text('budget');
            t.text('status').notNullable().defaultTo('bot');
            t.integer('step').notNullable().defaultTo(0);
            t.jsonb('messages').notNullable().defaultTo('[]');
            t.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
            t.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
        });
        console.log('[chat] app_chat_sessions table ready');
        // Table is named app_chat_sessions (not chat_sessions) so it does NOT
        // collide with the legacy Strapi chat-session collection's table.
    } catch (err) {
        console.warn('[chat] Could not create app_chat_sessions table:', err.message);
    }
}

async function upsertChatSession(session) {
    const knex = global.__builderKnex;
    if (!knex) return;
    try {
        await knex('app_chat_sessions')
            .insert({
                session_id:  session.sessionId,
                name:        session.data.name        || null,
                phone:       session.data.phone       || null,
                service:     session.data.service     || null,
                company:     session.data.company     || null,
                requirement: session.data.requirement || null,
                budget:      session.data.budget      || null,
                status:      session.status,
                step:        session.step,
                messages:    JSON.stringify(session.messages),
                created_at:  session.createdAt || new Date().toISOString(),
                updated_at:  new Date().toISOString(),
            })
            .onConflict('session_id')
            .merge(['name', 'phone', 'service', 'company', 'requirement', 'budget',
                    'status', 'step', 'messages', 'updated_at']);
    } catch (err) {
        console.error('[chat] DB upsert failed:', err.message);
    }
}

// Broadcast a summary of a session to all connected admins
function broadcastSessionToAdmins(io, session, event) {
    io.to('room:admins').emit(event, serializeSession(session));
}

function serializeSession(session) {
    return {
        sessionId:  session.sessionId,
        name:       session.data.name,
        phone:      session.data.phone,
        service:    session.data.service,
        company:    session.data.company,
        requirement:session.data.requirement,
        budget:     session.data.budget,
        status:     session.status,
        messages:   session.messages,
        createdAt:  session.createdAt || new Date().toISOString(),
        visitorOnline: !!session.visitorSocketId,
    };
}

// ── Restore sessions from PostgreSQL on startup ───────────
async function loadSessionsFromDB() {
    const knex = global.__builderKnex;
    if (!knex) return;
    try {
        const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
        const rows = await knex('app_chat_sessions')
            .where(function () {
                this.where('status', '!=', 'closed')
                    .orWhere('updated_at', '>', since);
            })
            .orderBy('created_at', 'desc')
            .limit(200);
        for (const row of rows) {
            if (chatSessions.has(row.session_id)) continue;
            const messages = Array.isArray(row.messages) ? row.messages : (JSON.parse(row.messages || '[]'));
            chatSessions.set(row.session_id, {
                sessionId:      row.session_id,
                step:           row.step || 0,
                status:         row.status || 'bot',
                data: {
                    name:        row.name        || '',
                    phone:       row.phone       || '',
                    service:     row.service     || '',
                    company:     row.company     || '',
                    requirement: row.requirement || '',
                    budget:      row.budget      || '',
                },
                messages,
                visitorSocketId: null,
                adminSocketId:   null,
                createdAt:       row.created_at ? row.created_at.toISOString() : new Date().toISOString(),
            });
        }
        console.log(`[chat] Restored ${chatSessions.size} session(s) from PostgreSQL`);
    } catch (err) {
        console.warn('[chat] Session restore failed:', err.message);
    }
}

// ── Socket.io setup ───────────────────────────────────────
function initSocketIO(io) {
    io.on('connection', function (socket) {

        // ── VISITOR EVENTS ────────────────────────────────
        socket.on('chat:init', function ({ sessionId }) {
            if (!sessionId) return;

            const isNew = !chatSessions.has(sessionId);
            let session = chatSessions.get(sessionId);
            if (!session) {
                session = makeSession(sessionId);
                chatSessions.set(sessionId, session);
            }
            session.visitorSocketId = socket.id;
            socket.join('session:' + sessionId);

            // Notify admins
            if (isNew) {
                broadcastSessionToAdmins(io, session, 'admin:session-new');
            } else {
                io.to('room:admins').emit('admin:visitor-status', { sessionId, online: true });
            }

            if (isNew) {
                // Brand-new session — ask the first bot question fresh
                const step = currentStep(session);
                if (step) {
                    const q = buildBotQuestion(step, session.data);
                    addMsg(session, 'bot', q.question);
                    socket.emit('chat:bot-message', q);
                }
            } else {
                // Reconnecting visitor — send full history so the widget can
                // re-render cleanly without duplicating any messages
                const step = currentStep(session);
                socket.emit('chat:restore', {
                    messages:    session.messages,
                    status:      session.status,
                    currentStep: step ? buildBotQuestion(step, session.data) : null,
                });
            }
        });

        socket.on('chat:message', async function ({ sessionId, text }) {
            if (!sessionId || !text) return;
            const session = chatSessions.get(sessionId);
            if (!session) return;

            // Defensive dedup: drop an identical visitor message arriving
            // within 1.5s of the previous one (covers double-emit cases).
            const last = session.messages[session.messages.length - 1];
            if (last && last.role === 'visitor' && last.text === text &&
                (Date.now() - new Date(last.ts).getTime()) < 1500) {
                return;
            }

            addMsg(session, 'visitor', text);

            if (session.status === 'live') {
                // Forward to admin
                if (session.adminSocketId) {
                    io.to(session.adminSocketId).emit('admin:visitor-message', { sessionId, text });
                }
                broadcastSessionToAdmins(io, session, 'admin:session-update');
                return;
            }

            // Bot mode — record answer and advance
            const step = currentStep(session);
            if (step) {
                session.data[step.field] = text;
                session.step += 1;
            }

            const nextStep = currentStep(session);
            if (nextStep) {
                const q = buildBotQuestion(nextStep, session.data);
                addMsg(session, 'bot', q.question);
                socket.emit('chat:bot-message', q);
            } else {
                // All steps complete — notify visitor but keep status 'bot' so admin can still take over
                const doneMsg = `Thanks ${session.data.name}! 🎉 Our team will reach out to you at ${session.data.phone} shortly. Feel free to wait if you'd like to chat with us now.`;
                addMsg(session, 'bot', doneMsg);
                socket.emit('chat:complete', { text: doneMsg });
                // status stays 'bot' — admin can take over anytime
                await upsertChatSession(session);
                broadcastSessionToAdmins(io, session, 'admin:session-update');
                return;
            }

            // Upsert progress every step so data isn't lost
            await upsertChatSession(session);
            broadcastSessionToAdmins(io, session,
                session.messages.length <= 3 ? 'admin:session-new' : 'admin:session-update');
        });

        // ── ADMIN EVENTS ──────────────────────────────────
        socket.on('admin:auth', async function ({ token }) {
            if (!token) return;
            try {
                const r = await fetch(`${STRAPI_URL}/api/users/me`, {
                    headers: { Authorization: `Bearer ${token}` },
                });
                if (!r.ok) { socket.emit('admin:auth-fail'); return; }
                socket.join('room:admins');
                socket.emit('admin:auth-ok');
                // Send current session list
                const sessions = [...chatSessions.values()].map(serializeSession)
                    .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
                socket.emit('admin:session-list', sessions);
            } catch { socket.emit('admin:auth-fail'); }
        });

        socket.on('admin:takeover', function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session) return;
            // Bug 3: prevent two admins from taking over the same session
            if (session.status === 'live' && session.adminSocketId && session.adminSocketId !== socket.id) {
                socket.emit('admin:takeover-fail', { reason: 'Another agent is already handling this chat.' });
                return;
            }
            session.status = 'live';
            session.adminSocketId = socket.id;
            socket.join('session:' + sessionId);
            // Notify visitor
            if (session.visitorSocketId) {
                io.to(session.visitorSocketId).emit('chat:agent-joined', {
                    text: "You're now connected with a support agent. 👤",
                });
            }
            broadcastSessionToAdmins(io, session, 'admin:session-update');
        });

        socket.on('admin:message', async function ({ sessionId, text }) {
            if (!sessionId || !text) return;
            const session = chatSessions.get(sessionId);
            if (!session) return;
            // Defensive dedup: drop an identical admin message arriving within
            // 1.5s of the previous one (covers double-click / cached optimistic
            // append re-emit / network retry). Doesn't block legitimate repeats.
            const last = session.messages[session.messages.length - 1];
            if (last && last.role === 'admin' && last.text === text &&
                (Date.now() - new Date(last.ts).getTime()) < 1500) {
                return;
            }
            addMsg(session, 'admin', text);
            if (session.visitorSocketId) {
                io.to(session.visitorSocketId).emit('chat:admin-message', { text });
            }
            await upsertChatSession(session);
            broadcastSessionToAdmins(io, session, 'admin:session-update');
        });

        socket.on('admin:close', async function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session) return;
            session.status = 'closed';
            if (session.visitorSocketId) {
                io.to(session.visitorSocketId).emit('chat:ended', {
                    text: 'This chat has been closed by our support team. We\'ll follow up soon!',
                });
            }
            session.adminSocketId   = null;
            await upsertChatSession(session);
            broadcastSessionToAdmins(io, session, 'admin:session-update');
        });

        // ── TYPING INDICATORS ─────────────────────────────
        socket.on('visitor:typing', function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session || !session.adminSocketId) return;
            io.to(session.adminSocketId).emit('visitor:typing', { sessionId });
        });

        socket.on('visitor:typing-stop', function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session || !session.adminSocketId) return;
            io.to(session.adminSocketId).emit('visitor:typing-stop', { sessionId });
        });

        socket.on('admin:typing', function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session || !session.visitorSocketId) return;
            io.to(session.visitorSocketId).emit('admin:typing');
        });

        socket.on('admin:typing-stop', function ({ sessionId }) {
            const session = chatSessions.get(sessionId);
            if (!session || !session.visitorSocketId) return;
            io.to(session.visitorSocketId).emit('admin:typing-stop');
        });

        // ── DISCONNECT ────────────────────────────────────
        socket.on('disconnect', function () {
            for (const session of chatSessions.values()) {

                if (session.visitorSocketId === socket.id) {
                    session.visitorSocketId = null;
                    io.to('room:admins').emit('admin:visitor-status', { sessionId: session.sessionId, online: false });
                    // Bug 2: clear any lingering typing indicator on the admin side
                    if (session.adminSocketId) {
                        io.to(session.adminSocketId).emit('visitor:typing-stop', { sessionId: session.sessionId });
                    }
                }

                if (session.adminSocketId === socket.id) {
                    session.adminSocketId = null;
                    // Bug 1: if admin drops during live chat, revert session so visitor is
                    // notified and the session re-appears as available in the admin list
                    if (session.status === 'live') {
                        session.status = 'bot';
                        if (session.visitorSocketId) {
                            io.to(session.visitorSocketId).emit('chat:admin-disconnected', {
                                text: "Our support agent disconnected. Someone will follow up with you shortly. 🙏",
                            });
                        }
                        broadcastSessionToAdmins(io, session, 'admin:session-update');
                    }
                }
            }
        });
    });
}

// ── Admin: unified leads aggregator ───────────────────────
// Merges contact submissions + chat sessions into one stream sorted by
// createdAt desc. (WhatsApp is not a source: the navbar widget only opens a
// wa.me chat and stores nothing — the old lead-capture form was removed
// 2026-05-25, and the empty `whatsapp-lead` Strapi collection is unused.)
// Each item carries a `source` discriminator so the admin UI can render a
// per-source badge and per-source action buttons.
app.get('/api/admin/leads', requireAdminAuth, async (req, res) => {
    try {
        let submissions = [];
        try { submissions = await fetchAllContactSubmissions(); }
        catch (e) { console.error('[leads] contact submissions:', e.message); }

        const contactRows = submissions.map((it) => {
            const d = it.attributes || it;
            return {
                id:        'contact-' + (it.id || d.id || ''),
                source:    'contact',
                name:      d.name || '',
                email:     d.email || null,
                phone:     d.phone || null,
                company:   d.company || null,
                subject:   d.subject || null,
                message:   d.message || '',
                status:    'new',
                createdAt: d.createdAt || new Date().toISOString(),
                raw:       d,
            };
        });

        const chatRows = [...chatSessions.values()].slice(0, 100).map((session) => {
            const s = serializeSession(session);
            return {
                id:         'chat-' + s.sessionId,
                source:     'chat',
                name:       s.name || 'Visitor',
                email:      null,
                phone:      s.phone || null,
                company:    s.company || null,
                subject:    s.service || null,
                message:    s.requirement || (s.messages && s.messages.length ? s.messages[s.messages.length - 1].text : ''),
                status:     s.status,
                sessionId:  s.sessionId,
                createdAt:  s.createdAt || new Date().toISOString(),
                raw:        s,
            };
        });

        const all = contactRows.concat(chatRows)
            .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

        const counts = {
            contact:  contactRows.length,
            chat:     chatRows.length,
            total:    all.length,
        };

        // This-week counts (last 7 days)
        const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
        const inWeek = (r) => new Date(r.createdAt).getTime() > weekAgo;
        const weekCounts = {
            contact:  contactRows.filter(inWeek).length,
            chat:     chatRows.filter(inWeek).length,
        };

        res.json({ data: all, counts, weekCounts });
    } catch (err) {
        res.status(500).json({ error: 'Failed to aggregate leads', detail: err.message });
    }
});

// ── Admin REST endpoints for chat ─────────────────────────
app.get('/api/admin/chat/sessions', requireAdminAuth, function (req, res) {
    const sessions = [...chatSessions.values()]
        .map(serializeSession)
        .sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
    res.json({ data: sessions });
});

app.get('/api/admin/chat/sessions/:sessionId', requireAdminAuth, function (req, res) {
    const session = chatSessions.get(req.params.sessionId);
    if (!session) return res.status(404).json({ error: 'Session not found' });
    res.json({ data: serializeSession(session) });
});

// ══════════════════════════════════════════════════════════
//  BOOT
// ══════════════════════════════════════════════════════════
const PORT   = process.env.PORT || 3000;
const server = http.createServer(app);
const io     = new SocketServer(server, { cors: { origin: '*' } });
initSocketIO(io);

// Bug 5: purge old closed sessions from memory every hour
setInterval(function () {
    const cutoff = Date.now() - 24 * 60 * 60 * 1000;
    let purged = 0;
    for (const [sid, sess] of chatSessions) {
        if (sess.status === 'closed' && new Date(sess.createdAt).getTime() < cutoff) {
            chatSessions.delete(sid);
            purged++;
        }
    }
    if (purged) console.log(`[chat] Purged ${purged} stale closed session(s) from memory`);
}, 60 * 60 * 1000);

(async function boot() {
    await initChatDb();          // create chat_sessions table if it doesn't exist
    await loadSessionsFromDB();  // restore persisted sessions before accepting connections
    server.listen(PORT, function () {
        console.log(`Server running at http://localhost:${PORT}`);
        console.log('[socket.io] Live chat ready');
        // Refresh page-registry cache, then write the static sitemap. The
        // sitemap is gated on the cache being populated so hidden pages are
        // excluded from the very first version on disk.
        refreshPageCache()
            .then(function () { return writeSitemapFile(null); })
            .catch(function (e) { console.warn('[sitemap] boot write failed:', e.message); });
        reportSnapshotCoverage();
    });
}());

/* Snapshots are generated files (git-ignored since 2026-08-19) and the bot
   middleware falls through SILENTLY when one is missing — which is exactly how
   every snapshot went missing after a deploy without anyone noticing. Say so at
   boot instead: crawlers still get the SEO <head> and the no-JS fallbacks, but
   they are seeing less than they should until this is rebuilt. */
function reportSnapshotCoverage() {
    fs.promises.readdir(prerenderDir, { recursive: true })
        .then(function (files) {
            const n = files.filter(function (f) { return String(f).endsWith('.html'); }).length;
            if (n === 0) throw new Error('directory is empty');
            console.log(`[prerender] ${n} crawler snapshot(s) on disk`);
        })
        .catch(function () {
            console.warn(
                '[prerender] NO crawler snapshots on disk — bots fall back to the ' +
                'live page. Rebuild with `npm run prerender` (or Admin → Prerender → ' +
                'Build all), and install scripts/prerender-daily.sh in cron to keep them fresh.'
            );
        });
}
