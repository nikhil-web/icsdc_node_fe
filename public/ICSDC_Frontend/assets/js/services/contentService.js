// ══════════════════════════════════════════════════════════
//  contentService.js
//  All page-level data fetchers.
//  Each function maps to exactly one Strapi endpoint.
//  Usage: import { getHomepage, getTestimonials, ... } from './contentService.js'
// ══════════════════════════════════════════════════════════

import { fetchAPI } from "./strapiClient.js";

// ──────────────────────────────────────────────────────────
//  SINGLE TYPES
// ──────────────────────────────────────────────────────────

/**
 * Navigation with nested menus → sections → items
 * Matches the existing nav render engine in main.js exactly.
 */
export function getNavigation() {
    return fetchAPI(
        "/api/navigation?" +
        "&populate[navLogo][populate]=*" +
        "&populate[LoginButton][populate]=*" +
        "&populate[ctaButton][populate]=*" +
        "&populate[whatsappWidget][populate]=*" +
        "&populate[menus][populate][sections][populate]=items&populate[menus][populate]=items"
    );
}

export function getFooter() {
    return fetchAPI(
        "/api/footer?" +
        "populate[commonFooter][populate][socialLinks]=*" +
        "&populate[commonFooter][populate][linkGroups][populate][links]=*" +
        "&populate[commonFooter][populate][logo]=true"
    );
}

// ──────────────────────────────────────────────────────────
//  DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Dedicated Server page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getDedicatedServerPage() {
    return fetchAPI(
        "/api/dedicated-server-page" +
        "?populate[seo]=*" +
        "&populate[hero][populate][ctaPrimary]=*" +
        "&populate[hero][populate][ctaSecondary]=*" +
        "&populate[hero][populate][serverRack]=*" +
        "&populate[featureHighlights]=*" +
        "&populate[pricingPlans][populate]=features" +
        "&populate[pillars]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[shieldVisual]=*" +
        "&populate[securityCards]=*" +
        "&populate[serviceButtons]=*" +
        "&populate[servicesImage2][populate][image]=true" +
        "&populate[comparisonRows]=*" +
        "&populate[performanceChecklist]=*" +
        "&populate[performanceCtaPrimary]=*" +
        "&populate[performanceCtaSecondary]=*" +
        "&populate[performanceStats]=*" +
        "&populate[locationPins]=*" +
        "&populate[locationTags]=*" +
        "&populate[whenCards]=*" +
        "&populate[useCaseCards]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  ZIMBRA HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Zimbra Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getZimbraHostingPage() {
    return fetchAPI(
        "/api/zimbra-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[featureBadges]=*" +
        "&populate[whyCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[migrationSteps]=*" +
        "&populate[collabCards]=*" +
        "&populate[collabImage][populate][image]=true" +
        "&populate[comparisonRows]=*" +
        "&populate[comparisonCtaPrimary]=*" +
        "&populate[comparisonCtaSecondary]=*" +
        "&populate[whyZimbraCards]=*" +
        "&populate[whyZimbraImage][populate][image]=true" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  VPS HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire VPS Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getVpsHostingPage() {
    return fetchAPI(
        "/api/vps-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[infraCards]=*" +
        "&populate[pricingPlans][populate]=features" +
        "&populate[vpsTypes]=*" +
        "&populate[speedStats]=*" +
        "&populate[speedFeatures]=*" +
        "&populate[mgmtCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[diffCards]=*" +
        "&populate[globalCtaPrimary]=*" +
        "&populate[globalCtaSecondary]=*" +
        "&populate[locations]=*" +
        "&populate[useCases]=*" +
        "&populate[controlPanels]=*" +

        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[panelsImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Cloud Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getCloudHostingPage() {
    return fetchAPI(
        "/api/cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[pricingPlans][populate]=features" +
        "&populate[powerFeatures]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[frameworks]=*" +
        "&populate[choiceCards]=*" +
        "&populate[portalSteps]=*" +
        "&populate[whyReasons]=*" +
        "&populate[useCases]=*" +
        "&populate[workloadFeatures]=*" +
        "&populate[workloadStats]=*" +
        "&populate[dashboardFeatures]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[ctaBand3][populate][ctaPrimary]=*" +
        "&populate[ctaBand3][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  LINUX VPS HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Linux VPS Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getLinuxVpsHostingPage() {
    return fetchAPI(
        "/api/linux-vps-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[powerFeatures]=*" +
        "&populate[osOptions]=*" +
        "&populate[controlPanels]=*" +
        "&populate[whyVpsCards]=*" +
        "&populate[whyChooseCards]=*" +
        "&populate[useCases]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  GOOGLE WORKSPACE PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Google Workspace page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getSharedHostingPage() {
    return fetchAPI(
        "/api/shared-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage]=true" +
        "&populate[aboutItems]=*" +
        "&populate[features]=*" +
        "&populate[whyReasons]=*" +
        "&populate[techCards]=*" +
        "&populate[whenUseCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  EMAIL HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Email Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getEmailHostingPage() {
    return fetchAPI(
        "/api/email-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=features" +
        "&populate[aboutCta]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[features]=*" +
        "&populate[experienceImage][populate][image]=true" +
        "&populate[solutions]=*" +
        "&populate[handshakeImage][populate][image]=true" +
        "&populate[useCases]=*" +
        "&populate[whenImage][populate][image]=true" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  DOMAIN REGISTRATION PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Domain Registration page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getDomainRegistrationPage() {
    return fetchAPI(
        "/api/domain-registration-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[tldCards]=*" +
        "&populate[features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards]=*" +
        "&populate[tips]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[whyChooseCards]=*" +
        "&populate[whyImage][populate][image]=true" +
        "&populate[privacyImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true"
    );
}

// ──────────────────────────────────────────────────────────
//  ACRONIS BACKUP PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Acronis Backup page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getAcronisBackupPage() {
    return fetchAPI(
        "/api/acronis-backup-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[whyImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[aboutPoints]=*" +
        "&populate[aboutFeatures]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  AWS CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire AWS Cloud Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getAwsCloudHostingPage() {
    return fetchAPI(
        "/api/aws-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[aboutImage]=true" +
        "&populate[aboutItems]=*" +
        "&populate[aboutLink]=*" +
        "&populate[strengths]=*" +
        "&populate[services]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[comparisonRows]=*" +
        "&populate[dedicatedImage][populate][image]=true" +
        "&populate[whyChooseImage][populate][image]=true" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  AZURE CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Azure Cloud Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getAzureCloudHostingPage() {
    return fetchAPI(
        "/api/azure-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[aboutImage]=true" +
        "&populate[aboutItems]=*" +
        "&populate[advantages]=*" +
        "&populate[comparisonRows]=*" +
        "&populate[whyCards]=*" +
        "&populate[processSteps]=*" +
        "&populate[processImage][populate][image]=true" +
        "&populate[techBadges]=*" +
        "&populate[securityFeatures]=*" +
        "&populate[securityImage][populate][image]=true" +
        "&populate[plans][populate][features]=*" +
        "&populate[pricingCtaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  WINDOWS CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Windows Cloud Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getWindowsCloudHostingPage() {
    return fetchAPI(
        "/api/windows-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[relatedCards]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[features]=*" +
        "&populate[whyCards]=*" +
        "&populate[advancedCards]=*" +
        "&populate[useCaseItems]=*" +
        "&populate[appCards]=*" +

        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  WINDOWS DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Windows Dedicated Server page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getWindowsDedicatedServerPage() {
    return fetchAPI(
        "/api/windows-dedicated-server-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[pricingCtaPrimary]=*" +
        "&populate[pricingCtaSecondary]=*" +
        "&populate[aboutItems]=*" +
        "&populate[features]=*" +
        "&populate[comparisonRows]=*" +
        "&populate[comparisonCtaPrimary]=*" +
        "&populate[comparisonCtaSecondary]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards]=*" +
        "&populate[readyCards]=*" +
        "&populate[useCases]=*" +

        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  WINDOWS VPS HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Windows VPS Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getWindowsVpsHostingPage() {
    return fetchAPI(
        "/api/windows-vps-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[features]=*" +
        "&populate[securityCards]=*" +
        "&populate[whyChooseCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[advancedCards]=*" +
        "&populate[useCases]=*" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  LINUX DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Linux Dedicated Server page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getLinuxDedicatedServerPage() {
    return fetchAPI(
        "/api/linux-dedicated-server-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[whatImage][populate][image]=true" +
        "&populate[pricingPlans][populate]=features" +
        "&populate[whyCards]=*" +
        "&populate[comparisonRows]=*" +
        "&populate[specsItems]=*" +
        "&populate[supportCards]=*" +
        "&populate[innovationCards]=*" +
        "&populate[useCases]=*" +

        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  HOMEPAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Homepage content in a single API call.
 * Uses explicit deep populate matching the actual home-page schema.
 *
 * Field names match src/api/home-page/content-types/home-page/schema.json
 * Component schemas verified from /src/components/**
 */
export function getHomepagePage() {
    return fetchAPI(
        "/api/home-page" +
        "?populate[SEO]=*" +
        "&populate[promoHero][populate]=*" +
        "&populate[CallToActionPrimary]=*" +
        "&populate[callToActionSecondary]=*" +
        "&populate[whyChooseUs]=*" +
        "&populate[whoWeAre][populate][featureCards]=*" +
        "&populate[LessCloudComplexity][populate][image]=true" +
        "&populate[CloudSolutionsEngineered]=*" +
        "&populate[IndustryLeadingExcellenceValidated][populate][image]=true" +
        "&populate[BeyondBestPracticeOurISOStandards][populate][image]=true" +
        "&populate[BestCloudServices][populate][featureCards]=*" +
        "&populate[Footer][populate][socialLinks]=*" +
        "&populate[Footer][populate][linkGroups][populate][links]=*" +
        "&populate[Footer][populate][logo]=true" +
        "&populate[faq][populate]=*" +
        "&populate[testimonials][populate]=*" +
        "&populate[globalLocations]=*" +
        "&populate[techPartners][populate][logo]=true" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[trustedPartners][populate][logo]=true" +
        "&populate[whyBusinessNeedsCloud][populate][image]=true" +
        "&populate[whyBusinessNeedsCloud][populate][items]=*" +
        "&populate[partnerStats]=*" +
        "&populate[partnerCards]=*" +
        "&populate[partnerCtaPrimary]=*" +
        "&populate[partnerCtaSecondary]=*" +
        "&populate[industries][populate][features]=*" +
        "&populate[industries][populate][cta]=*" +
        "&populate[complianceBadges]=*" +
        "&populate[securityCards]=*" +
        "&populate[securityHighlights]=*" +
        "&populate[securityCtaPrimary]=*" +
        "&populate[securityCtaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  DOMAIN TRANSFER PAGE
// ──────────────────────────────────────────────────────────
export function getDomainTransferPage() {
    return fetchAPI(
        "/api/domain-transfer-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[benefits]=*" +
        "&populate[whyRegisterCards]=*" +
        "&populate[highlightCards]=*" +
        "&populate[tips]=*" +
        "&populate[whySwitchCards]=*" +
        "&populate[relatedCards]=*" +
        "&populate[whatYouGetCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  GOOGLE WORKSPACE PAGE
// ──────────────────────────────────────────────────────────
export function getGoogleWorkspacePage() {
    return fetchAPI(
        "/api/google-workspace-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards]=*" +
        "&populate[steps]=*" +
        "&populate[scaleImage][populate][image]=true" +
        "&populate[upgradeImage][populate][image]=true" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  WORDPRESS HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire WordPress Hosting page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getWordpressHostingPage() {
    return fetchAPI(
        "/api/wordpress-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[pillars]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[performanceCards]=*" +
        "&populate[packedCards]=*" +
        "&populate[relatedCards]=*" +
        "&populate[managedFeatures]=*" +
        "&populate[whyChooseCards]=*" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  AGGREGATE FETCH
//  Fetches all page data in parallel — call once on page load.
// ──────────────────────────────────────────────────────────
export function getLinuxCloudHostingPage() {
    return fetchAPI(
        "/api/linux-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[relatedCards]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=*" +
        "&populate[powerFeatures]=*" +
        "&populate[whyLinuxCards]=*" +
        "&populate[useCases]=*" +
        "&populate[workloadFeatures]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  NVME DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getNvmeDedicatedServerPage() {
    return fetchAPI(
        "/api/nvme-dedicated-server-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=features" +
        "&populate[infraFeatures]=*" +
        "&populate[whyNvmeCards]=*" +
        "&populate[useCases]=*" +
        "&populate[whenCards]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  CPANEL HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getCpanelHostingPage() {
    return fetchAPI(
        "/api/cpanel-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=features" +
        "&populate[features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[aboutCards]=*" +
        "&populate[whyCards]=*" +
        "&populate[whoCards]=*" +
        "&populate[builtinFeatures]=*" +
        "&populate[supportImage][populate][image]=true" +
        "&populate[supportCards]=*" +
        "&populate[whenCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  MANAGED CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getManagedCloudHostingPage() {
    return fetchAPI(
        "/api/managed-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=features" +
        "&populate[features]=*" +
        "&populate[whyManagedCards]=*" +
        "&populate[servicesCards]=*" +
        "&populate[howItWorksSteps]=*" +
        "&populate[useCases]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[migrationImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  GOOGLE CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getGoogleCloudHostingPage() {
    return fetchAPI(
        "/api/google-cloud-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars]=*" +
        "&populate[plans][populate]=features" +
        "&populate[whyGoogleCards]=*" +
        "&populate[servicesCards]=*" +
        "&populate[useCases]=*" +
        "&populate[migrationSteps]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[testimonials][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  MANAGED VPS HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getManagedVpsHostingPage() {
    return fetchAPI(
        "/api/managed-vps-hosting-page" +
        "?populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[advantages][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[whatYouGetCards][populate]=*" +
        "&populate[useCaseCards][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  VPS HOSTING TRIAL PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getVpsHostingTrialPage() {
    return fetchAPI(
        "/api/vps-hosting-trial-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[whenCards][populate]=*" +
        "&populate[moreServicesCards]=*" +
        "&populate[howSteps][populate]=*" +
        "&populate[specs][populate]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  GPU CLOUD HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getGpuCloudHostingPage() {
    return fetchAPI(
        "/api/gpu-cloud-hosting-page?" +
        "populate[seo]=*" +
        "&populate[relatedCards]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features][populate]=*" +
        "&populate[builtinFeatures][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[deployCards][populate]=*" +
        "&populate[portfolioImage][populate][image]=true" +
        "&populate[gpuPortfolio][populate]=*" +
        "&populate[toolsCards][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  RESELLER HOSTING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getResellerHostingPage() {
    return fetchAPI(
        "/api/reseller-hosting-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[features][populate]=*" +
        "&populate[whatYouGetCards][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[toolsCards][populate]=*" +
        "&populate[supportCards][populate]=*" +
        "&populate[relatedCards]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  GPU DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getGpuDedicatedServerPage() {
    return fetchAPI(
        "/api/gpu-dedicated-server-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features][populate]=*" +
        "&populate[usecases][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[models][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  MICROSOFT 365 PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getMicrosoft365Page() {
    return fetchAPI(
        "/api/microsoft-365-page?" +
        "populate[seo]=*" +
        "&populate[whenPoints]=*" +
        "&populate[relatedCards]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[features][populate]=*" +
        "&populate[backupFeatures][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[toolsCards][populate]=*" +
        "&populate[whenImage][populate][image]=true"
    );
}

// ──────────────────────────────────────────────────────────
//  BARE METAL SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
// export function getBareMetalServerPage() {
//     return fetchAPI(
//         "/api/bare-metal-server-page?" +
//         "populate[seo]=*" +
//         "&populate[heroCtaPrimary]=*" +
//         "&populate[heroCtaSecondary]=*" +
//         "&populate[pillars][populate]=*" +
//         "&populate[serverConfigs][populate]=*" +
//         "&populate[managedFeatures][populate]=*" +
//         "&populate[ctaBand1][populate][ctaPrimary]=*" +
//         "&populate[ctaBand1][populate][ctaSecondary]=*" +
//         "&populate[whyCards][populate]=*" +
//         "&populate[whoCards][populate]=*" +
//         "&populate[faq][populate]=*" +
//         "&populate[heroImage][populate][image]=true" +
//         "&populate[testimonials][populate]=*" +
//         "&populate[ctaBand2][populate][ctaPrimary]=*" +
//         "&populate[ctaBand2][populate][ctaSecondary]=*"
//     );
// }

// ──────────────────────────────────────────────────────────
//  CLOUD STORAGE PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getCloudStoragePage() {
    return fetchAPI(
        "/api/cloud-storage-page?" +
        "populate[seo]=*" +
        "&populate[relatedCards]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[features][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  BARE METAL SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getBareMetalServerPage() {
    return fetchAPI(
        "/api/bare-metal-server-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[strategicCards][populate]=*" +
        "&populate[serverConfigs][populate]=*" +
        "&populate[managedFeatures][populate]=*" +
        "&populate[compareCtaPrimary]=*" +
        "&populate[compareCtaSecondary]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  VEEAM BACKUP PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getVeeamBackupPage() {
    return fetchAPI(
        "/api/veeam-backup-page?" +
        "populate[plans][populate][features]=*" +
        "&populate[proactiveCards][populate]=*" +
        "&populate[relatedCards]=*" +
        "&populate[proactiveImage][populate][image]=true&" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[features][populate]=*" +
        "&populate[compareRows][populate]=*" +
        "&populate[stats][populate]=*" +
        "&populate[steps][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  FIREWALL SECURITY PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getFirewallSecurityPage() {
    return fetchAPI(
        "/api/firewall-security-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[strengthCards][populate]=*" +
        "&populate[adaptsCards][populate]=*" +
        "&populate[envCards][populate]=*" +
        "&populate[pricingPlans][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[servicesCards][populate]=*" +
        "&populate[useCasesCards][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  VIRTUAL MACHINE PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getVirtualMachinePage() {
    return fetchAPI(
        "/api/virtual-machine-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[vmPlans][populate]=*" +
        "&populate[features][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[blockStorageCta]=*" +
        "&populate[blockStorageImage][populate][image]=true" +
        "&populate[useCases][populate]=*" +
        "&populate[whenCards][populate]=*" +
        "&populate[whyOverImage][populate][image]=true" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  FOREX VPS PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────
export function getForexVpsPage() {
    return fetchAPI(
        "/api/forex-vps-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[features][populate]=*" +
        "&populate[whyChooseCards][populate]=*" +
        "&populate[setupSteps]=*" +
        "&populate[tradingApps]=*" +
        "&populate[useCasesCards][populate]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[plans]=*"
    );
}

// ----------------------------------------------------------
//  VAPT PAGE (Single Type � full page data)
// ----------------------------------------------------------
export function getVaptPage() {
    return fetchAPI(
        "/api/vapt-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[pricingPlans][populate]=features" +
        "&populate[whyCards][populate]=*" +
        "&populate[whyChooseCards][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[offeringsCards][populate]=*" +
        "&populate[steps][populate]=*" +
        "&populate[whenPoints][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ----------------------------------------------------------
//  TALLY ON CLOUD PAGE (Single Type full page data)
// ----------------------------------------------------------
export function getTallyOnCloudPage() {
    return fetchAPI(
        "/api/tally-on-cloud-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[improvements][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[compareRows][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[whoCanCards][populate]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ----------------------------------------------------------
//  VPS CPANEL PAGE (Single Type � full page data)
// ----------------------------------------------------------
export function getVpsCpanelPage() {
    return fetchAPI(
        "/api/vps-cpanel-page?" +
        "populate[seo]=*" +
        "&populate[cpanelFeaturesCta]=*" +
        "&populate[cpanelFeaturesList][populate]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[advantages][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ----------------------------------------------------------
//  WEB HOSTING PAGE (Single Type — full page data)
// ----------------------------------------------------------
export function getWebHostingPage() {
    return fetchAPI(
        "/api/web-hosting-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[plans][populate][features]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[featuresCards][populate]=*" +
        "&populate[safetyCards][populate]=*" +
        "&populate[compareRows]=true" +
        "&populate[whyCards][populate]=*" +
        "&populate[succeedCards][populate]=*" +
        "&populate[helpCards][populate]=*" +
        "&populate[compareRows2]=true" +
        "&populate[pamPromoCta]=*" +
        "&populate[backupPromoCta]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  MANAGED DEDICATED SERVER PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Managed Dedicated Server page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getManagedDedicatedServerPage() {
    return fetchAPI(
        "/api/managed-dedicated-server-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[pricingPlans][populate][features]=*" +
        "&populate[standoutCards][populate]=*" +
        "&populate[baremetalPromoCta]=*" +
        "&populate[cloudPromoCta]=*" +
        "&populate[whoCards][populate]=*" +
        "&populate[compareRows][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[aboutImage][populate][image]=true" +
        "&populate[osImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*"
    );
}

// ----------------------------------------------------------
//  PAM MFA PAGE (Single Type — full page data)
// ----------------------------------------------------------
export function getPamMfaPage() {
    return fetchAPI(
        "/api/pam-mfa-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[controlCards][populate]=*" +
        "&populate[mattersSteps][populate]=*" +
        "&populate[ctaBand2][populate][ctaPrimary]=*" +
        "&populate[ctaBand2][populate][ctaSecondary]=*" +
        "&populate[steps][populate]=*" +
        "&populate[whyChooseCards][populate]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*" +
        "&populate[ctaBand3][populate][ctaPrimary]=*" +
        "&populate[ctaBand3][populate][ctaSecondary]=*"
    );
}

// ----------------------------------------------------------
//  ABOUT US PAGE (Single Type — full page data)
// ----------------------------------------------------------

/**
 * Fetches the entire About Us page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getAboutUsPage() {
    return fetchAPI(
        "/api/about-us-page?" +
        "populate[seo]=*" +
        "&populate[specializationsCards]=*" +
        "&populate[whatWeDoCards]=*" +
        "&populate[partnersCards][populate][logo]=true" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[ctaBand][populate][ctaPrimary]=*" +
        "&populate[ctaBand][populate][ctaSecondary]=*"
    );
}

// ----------------------------------------------------------
//  SSL CERTIFICATE PAGE (Single Type — full page data)
// ----------------------------------------------------------
export function getSslCertificatePage() {
    return fetchAPI(
        "/api/ssl-certificate-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[pillars][populate]=*" +
        "&populate[pricingPlans][populate]=*" +
        "&populate[offersCards][populate]=*" +
        "&populate[sslTypes][populate]=*" +
        "&populate[typesGlanceCards][populate]=*" +
        "&populate[powerCards][populate]=*" +
        "&populate[whyCards][populate]=*" +
        "&populate[ctaBand1][populate][ctaPrimary]=*" +
        "&populate[ctaBand1][populate][ctaSecondary]=*" +
        "&populate[heroImage][populate][image]=true" +
        "&populate[testimonials][populate]=*" +
        "&populate[faq][populate]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  CONTACT US PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Contact Us page content in a single API call.
 * Uses explicit deep populate for all nested components.
 */
export function getContactUsPage() {
    return fetchAPI(
        "/api/contact-us-page?" +
        "populate[seo]=*" +
        "&populate[heroCtaPrimary]=*" +
        "&populate[heroCtaSecondary]=*" +
        "&populate[helpCards]=*" +
        "&populate[steps]=*"
    );
}

// ──────────────────────────────────────────────────────────
//  PRICING PAGE (Single Type — full page data)
// ──────────────────────────────────────────────────────────

/**
 * Fetches the entire Pricing page content in a single API call.
 * Deep-populates all nested components: sections → tables → columns/rows → cells.
 */
export function getPricingPage() {
    return fetchAPI(
        "/api/pricing-page" +
        "?populate[seo]=*" +
        "&populate[heroBadges]=*" +
        // New schema: columns + rows + cells
        "&populate[sections][populate][tables][populate][columns]=*" +
        "&populate[sections][populate][tables][populate][rows][populate][cells]=*" +
        // Legacy schema: plans (c1Label–c4Label are scalar, returned automatically)
        // "&populate[sections][populate][tables][populate][plans]=*" +
        "&populate[ctaBand][populate][ctaPrimary]=*" +
        "&populate[ctaBand][populate][ctaSecondary]=*"
    );
}

/**
 * Fetches the /blogs index page's editable chrome: SEO meta, the section
 * headings, category cards, the "I need help with" sidebar links, and the CTA
 * band. The post list itself is NOT here — that comes from GET /api/blog-posts
 * (server.js), which aggregates published builder-pages, not this single-type.
 *
 * The heading fields (featuredLabel/archiveTitle/categoriesTitle/helpTitle/
 * searchPlaceholder/emptyTitle/emptyText) are plain scalars, so Strapi returns
 * them automatically — only components need an explicit populate.
 */
export function getBlogIndexPage() {
    return fetchAPI(
        "/api/blog-index-page" +
        "?populate[seo]=*" +
        "&populate[categories]=*" +
        "&populate[helpLinks]=*" +
        "&populate[ctaBand][populate][ctaPrimary]=*" +
        "&populate[ctaBand][populate][ctaSecondary]=*"
    );
}
