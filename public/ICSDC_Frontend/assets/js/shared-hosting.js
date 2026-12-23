/**
 * shared-hosting.js
 * ─────────────────
 * CMS-driven page: fetches content from Strapi and populates DOM.
 *
 * Sections handled:
 *   1.  SEO meta tags
 *   2.  Hero (eyebrow + visual badges)
 *   3.  4 Pillars (icon cards)
 *   4.  Who We Are (about section)
 *   5.  Features (12 icon cards)
 *   6.  Why Choose ICSDC (8 numbered items)
 *   7.  Next-Gen Tech (6 icon cards)
 *   8.  CTA Band #1
 *   9.  Testimonials
 *  10.  FAQ
 *  11.  CTA Band #2
 */

import {
    populateSEO,
    populateHero,
    populateIconCards,
    populateSectionHeader,
    populateCtaBand,
    hidePageLoader,
    markActiveNavLink,
    setText,
    setHTML,
    resolveIcon,
    getInitials,
    starSVG,
    initTestimonials,
    initFAQ,
    populatePillarsHeader,
    populatePricingPlansCloud
} from './utils/cms-helpers.js';

import { getSharedHostingPage } from './services/contentService.js';
import { inlineRichText } from './utils/cms-helpers.js';
import { uploadURL } from './services/strapiClient.js';

(async function () {
    'use strict';

    markActiveNavLink();

    /* Small label above a heading: shown only when Strapi has text for it. */
    function showLabel(sectionSelector, text) {
        var el = document.querySelector(sectionSelector + ' .cloud-section-label');
        var label = (text || '').trim();
        if (!el) return;
        el.textContent = label;
        el.style.display = label ? '' : 'none';
    }

    function numberedCard(item) {
        var desc = inlineRichText(item.description || '');
        return '<div class="cloud-why-item">' +
            '<div class="cloud-why-num">' + (item.number || '') + '</div>' +
            '<h3>' + (item.title || '') + '</h3>' +
            (desc ? '<p>' + desc + '</p>' : '') +
            '</div>';
    }

    try {
        var res = await getSharedHostingPage();
        var page = res.data;

        /* 1. SEO */
        populateSEO(page.seo);

        /* 2. Hero */
        populateHero('.hero-section', {
            eyebrow: page.heroEyebrow,
            eyebrowSelector: '.cloud-eyebrow',
            title: page.heroTitle,
            subtitle: page.heroSubtitle,
            description: page.heroDescription,
            ctaPrimary: page.heroCtaPrimary,
            ctaSecondary: page.heroCtaSecondary,
            heroImage: page.heroImage
        });

        /* 3. Pillars (4 icon cards) */
        populatePillarsHeader('.why-us .why-grid', page.pillarsTitle, page.pillarsSubtitle);
        populateIconCards('.why-us .why-grid', page.pillars, 'why-card');

        /* 3b. Pricing plans */
        var plansSection = document.querySelector('#sh-plans');
        if (plansSection && page.plans && page.plans.length) {
            setText(plansSection, '.title', page.plansTitle || '');
            setHTML(plansSection, '.subtitle', page.plansSubtitle || '');
            populatePricingPlansCloud('#sh-plans .cloud-pricing-grid', page.plans);
            plansSection.hidden = false;
        }

        /* 4. Who We Are (about section) */
        var aboutSection = document.querySelector('#about');
        if (aboutSection) {
            if (page.aboutImage) {
                var imgEl = aboutSection.querySelector('.who-we-are-image img');
                if (imgEl) {
                    var aboutImgUrl = uploadURL(page.aboutImage);
                    if (aboutImgUrl) imgEl.src = aboutImgUrl;
                }
            }
            showLabel('#about', page.aboutLabel);
            if (page.aboutTitle) setText(aboutSection, '.title', page.aboutTitle);
            if (page.aboutDescription) setHTML(aboutSection, '.who-we-are-paragraph', page.aboutDescription);

            if (page.aboutItems && page.aboutItems.length) {
                var aboutGrid = aboutSection.querySelector('.cloud-why-grid');
                if (aboutGrid) {
                    aboutGrid.innerHTML = page.aboutItems.map(numberedCard).join('');
                }
            }
        }

        /* 5. Features (12 icon cards) */
        showLabel('#features', page.featuresLabel);
        populateSectionHeader('#features', page.featuresLabel, page.featuresTitle, page.featuresSubtitle);
        populateIconCards('#features .cloud-power-grid', page.features, 'cloud-power-card');

        /* 6. Why Choose ICSDC (8 numbered items) */
        var whySection = document.querySelector('#why-us');
        if (whySection) {
            showLabel('#why-us', page.whyLabel);
            if (page.whyTitle) setText(whySection, '.title', page.whyTitle);
            if (page.whySubtitle) setHTML(whySection, '.subtitle', page.whySubtitle);

            if (page.whyReasons && page.whyReasons.length) {
                var whyGrid = whySection.querySelector('.cloud-why-grid');
                if (whyGrid) {
                    whyGrid.innerHTML = page.whyReasons.map(numberedCard).join('');
                }
            }
        }

        /* 7. Next-Gen Tech (6 icon cards) */
        showLabel('#tech', page.techLabel);
        populateSectionHeader('#tech', page.techLabel, page.techTitle, page.techSubtitle);
        populateIconCards('#tech .cloud-use-grid', page.techCards, 'cloud-use-card');

        /* 7b. When Should You Use Shared Hosting */
        var whenSection = document.querySelector('#when-use');
        if (whenSection) {
            if (page.whenUseTitle) setText(whenSection, '.title', page.whenUseTitle);

            if (page.whenUseCards && page.whenUseCards.length) {
                var whenGrid = whenSection.querySelector('.sh-when-grid');
                if (whenGrid) {
                    var sorted = page.whenUseCards.slice().sort(function (a, b) {
                        return (a.number || '').localeCompare(b.number || '');
                    });
                    whenGrid.innerHTML = sorted.map(function (card) {
                        return '<div class="sh-when-card">' +
                            '<div class="sh-when-header">' +
                            '<span class="sh-when-num">' + (card.number || '') + '</span>' +
                            '</div>' +
                            '<h3>' + (card.title || '') + '</h3>' +
                            '<p>' + inlineRichText(card.description || '') + '</p>' +
                            '</div>';
                    }).join('');
                }
            }

            if (page.whenUsePerfectFor) {
                var tagsWrap = whenSection.querySelector('.sh-when-tags');
                if (tagsWrap) {
                    tagsWrap.innerHTML = page.whenUsePerfectFor.split(',').map(function (tag) {
                        return '<span>' + tag.trim() + '</span>';
                    }).join('');
                }
            }
        }

        /* 8. CTA Band #1 */
        populateCtaBand('.cloud-cta-band:not(.cloud-cta-dark)', page.ctaBand1);

        /* 9. Testimonials */
        initTestimonials(page.testimonials);

        /* 10. FAQ */
        if (page.faqTitle) setText(document, '#sh-faq-heading', page.faqTitle);
        initFAQ(page.faq);

        /* 11. CTA Band #2 */
        populateCtaBand('.cloud-cta-dark', page.ctaBand2);

    } catch (err) {
        console.error('[shared-hosting] CMS load failed:', err);
    }

    hidePageLoader();

    /* ───────────────────────────────────────────────────────
       TESTIMONIALS CAROUSEL
    ─────────────────────────────────────────────────────── */
    function buildTestiCard(t, index) {
        var initials = getInitials(t.name);
        var stars = '';
        for (var s = 0; s < (t.rating || 5); s++) { stars += starSVG(); }

        return '<article class="testi-card" role="listitem" data-testi-index="' + index + '" aria-label="Testimonial from ' + t.name + '">' +
            '<div class="testi-left">' +
            '<div class="testi-avatar" aria-hidden="true">' +
            '<span class="testi-avatar-initials">' + initials + '</span>' +
            '</div>' +
            '<div class="testi-client-info">' +
            '<p class="testi-name">' + t.name + '</p>' +
            '<p class="testi-job">' + (t.title || '') + '</p>' +
            '<p class="testi-company">' + (t.company || '') + '</p>' +
            '</div>' +
            '<div role="img" class="testi-rating" aria-label="Rating: ' + (t.rating || 5) + ' out of 5 stars">' + stars + '</div>' +
            '</div>' +
            '<div class="testi-right">' +
            '<blockquote class="testi-quote">' + t.quote + '</blockquote>' +
            '</div>' +
            '</article>';
    }




})();
