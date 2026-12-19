/* Packr ad conversions — one place that fires LinkedIn and Meta together.
   Loaded on every page after the LinkedIn Insight Tag and the Meta Pixel.
   Nothing here may ever throw: an ad blocker that removes lintrk or fbq
   must never break a page or a booking.

   window.pkTrack.lead()          Meta "Lead" (no LinkedIn conversion exists for it)
   window.pkTrack.schedule()      Meta "Schedule" + LinkedIn conversion 31295218
   window.pkTrack.metaSchedule()  Meta "Schedule" only (the /booked fallback)
   window.pkUtm.calendly(url)     the visit's UTM tags in Calendly's embed shape

   It also sends the booking funnel to PostHog and Clarity (analytics.js):
     demo_cta_clicked    a Calendly link clicked (label + page section)
     signup_cta_clicked  an app.packr.io/start link clicked
     calendly_viewed     the Calendly scheduler showed its calendar
     calendly_time_picked  a date and time chosen
     demo_booked         the booking went through
   Every PostHog event carries the visit's utm_* tags, and hero_variant
   (the homepage headline seen this session); Clarity sessions are tagged
   with them.

   Each track call returns the Meta eventID (or null), for the Conversions API later. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.pkTrack) return;

  var LINKEDIN_BOOKED_CONVERSION = 31295218;

  /* sessionStorage keys shared with booked.js.
     POPUP_FIRED: set when the Calendly handler below fires Schedule, so /booked
     never fires it a second time for the same booking (see booked.js). */
  var POPUP_FIRED = 'pk_schedule_popup';
  var UTM_STORE = 'pk_utm';

  function store(key, value) {
    try { sessionStorage.setItem(key, value); } catch (_) { /* storage blocked */ }
  }
  function load(key) {
    try { return sessionStorage.getItem(key); } catch (_) { return null; }
  }

  function newEventId() {
    try {
      if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
      }
    } catch (_) { /* fall through */ }
    return 'ev-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
  }

  function meta(event, params, eventID) {
    try {
      if (typeof window.fbq === 'function') window.fbq('track', event, params, { eventID: eventID });
    } catch (_) { /* blocked or broken — ignore */ }
  }

  /* Funnel event to PostHog (send_instantly so it leaves before a redirect)
     and to Clarity, where it marks the session for filtering recordings. */
  /* The homepage headline this visitor saw (v1–v5 | default), set by
     index.html's <head> script; absent when the session never saw Home. */
  function heroVariant() {
    var v = load('pk_hero_variant');
    return /^(v[1-5]|default)$/.test(v || '') ? v : null;
  }

  function ph(event, props, now) {
    try {
      if (window.posthog && typeof window.posthog.capture === 'function') {
        props = props || {};
        var hv = heroVariant();
        if (hv && !props.hero_variant) props.hero_variant = hv;
        window.posthog.capture(event, props, now ? { send_instantly: true } : undefined);
      }
    } catch (_) { /* blocked or broken — ignore */ }
    try {
      if (typeof window.clarity === 'function') window.clarity('event', event);
    } catch (_) { /* blocked or broken — ignore */ }
  }

  function linkedin(conversionId) {
    try {
      if (typeof window.lintrk === 'function') window.lintrk('track', { conversion_id: conversionId });
    } catch (_) { /* blocked or broken — ignore */ }
  }

  function trackLead() {
    var eventID = null;
    try {
      eventID = newEventId();
      meta('Lead', { content_name: 'Demo Request' }, eventID);
    } catch (_) { /* never throw */ }
    return eventID;
  }

  function trackSchedule() {
    var eventID = null;
    try {
      eventID = newEventId();
      linkedin(LINKEDIN_BOOKED_CONVERSION);
      meta('Schedule', {}, eventID);
    } catch (_) { /* never throw */ }
    return eventID;
  }

  function trackMetaSchedule() {
    var eventID = null;
    try {
      eventID = newEventId();
      meta('Schedule', {}, eventID);
    } catch (_) { /* never throw */ }
    return eventID;
  }

  window.pkTrack = {
    lead: trackLead,
    schedule: trackSchedule,
    metaSchedule: trackMetaSchedule,
    POPUP_FIRED: POPUP_FIRED
  };

  /* ---- UTM tags for the visit ----
     An ad lands with utm_* on the URL; keep them for the tab's session so they
     survive clicking around the site, and hand them to Calendly so each
     booking records the campaign and ad it came from. A later landing with
     its own utm_* replaces them; a URL without any keeps what's stored. */
  var UTM_KEYS = [
    ['utm_source', 'utmSource'],
    ['utm_medium', 'utmMedium'],
    ['utm_campaign', 'utmCampaign'],
    ['utm_content', 'utmContent'],
    ['utm_term', 'utmTerm']
  ];
  var utm = {};
  try {
    var params = new URLSearchParams(window.location.search);
    UTM_KEYS.forEach(function (k) {
      var v = params.get(k[0]);
      if (v) utm[k[0]] = v.slice(0, 200);
    });
    if (Object.keys(utm).length) store(UTM_STORE, JSON.stringify(utm));
    else utm = JSON.parse(load(UTM_STORE) || '{}') || {};
  } catch (_) { utm = {}; }

  /* Calendly's embed `utm` option ({ utmSource, … }), or null when the visit
     has no tags — then Calendly opens exactly as before. Tags already on the
     link itself (the /lp pages put them there) are left to the link. */
  function calendlyUtm(url) {
    var out = {};
    var onLink = null;
    try { onLink = new URL(url, window.location.href).searchParams; } catch (_) { /* no link params */ }
    UTM_KEYS.forEach(function (k) {
      if (utm[k[0]] && !(onLink && onLink.has(k[0]))) out[k[1]] = utm[k[0]];
    });
    return Object.keys(out).length ? out : null;
  }

  window.pkUtm = { calendly: calendlyUtm };

  /* The visit's tags ride on every PostHog event for this session, so a
     booking three pages after the ad landing still credits that ad. */
  try {
    if (Object.keys(utm).length && window.posthog && window.posthog.register_for_session) {
      window.posthog.register_for_session(utm);
    }
  } catch (_) { /* ignore */ }
  try {
    if (typeof window.clarity === 'function') {
      Object.keys(utm).forEach(function (k) { window.clarity('set', k, utm[k]); });
    }
  } catch (_) { /* ignore */ }

  /* ---- CTA clicks (PostHog) ----
     Capture phase, so it runs before site.js swaps the link for the popup. */
  function ctaWhere(a) {
    try {
      var sec = a.closest('section[id], header, nav, footer, [data-lp-section]');
      if (!sec) return '';
      return sec.id || sec.getAttribute('data-lp-section') || sec.tagName.toLowerCase();
    } catch (_) { return ''; }
  }
  document.addEventListener('click', function (e) {
    try {
      var a = e.target && e.target.closest && e.target.closest('a[href]');
      if (!a) return;
      var toDemo = a.href.indexOf('calendly.com') !== -1 ||
        (a.host === window.location.host && /^\/demo(\.html)?$/.test(a.pathname));
      var kind = toDemo ? 'demo_cta_clicked'
        : a.href.indexOf('app.packr.io/start') !== -1 ? 'signup_cta_clicked' : '';
      if (!kind) return;
      ph(kind, {
        cta_label: (a.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        cta_section: ctaWhere(a)
      });
    } catch (_) { /* never throw */ }
  }, true);

  /* ---- Calendly steps (PostHog) ----
     Calendly reports each step of its scheduler by postMessage; booking
     itself is handled (and sent as demo_booked) below. */
  var CALENDLY_STEPS = {
    'calendly.event_type_viewed': 'calendly_viewed',
    'calendly.date_and_time_selected': 'calendly_time_picked'
  };
  /* site.js builds the Calendly modal's frame before the click, hidden, and
     that frame reports "viewed" as soon as it loads. Skip it here; site.js
     calls pkTrack.calendlyViewed() when the modal first shows it. */
  window.pkTrack.calendlyViewed = function () { ph('calendly_viewed'); };
  window.addEventListener('message', function (e) {
    try {
      if (!e.origin || e.origin.indexOf('calendly.com') === -1 || !e.data) return;
      var step = CALENDLY_STEPS[e.data.event];
      if (step === 'calendly_viewed' && window.pkCal &&
          window.pkCal.isHiddenFrame(e.source)) return;
      if (step) ph(step);
    } catch (_) { /* never throw */ }
  });

  /* ---- Booking → conversions → /booked ----
     A Calendly booking (popup or inline embed) is both the demo request and
     the "call booked" moment (the site has no separate demo form), so it
     fires Lead and Schedule. This handler is the single place Schedule fires
     for popup bookings: it fires, marks the tab, then sends the visitor to
     /booked, which sees the mark and fires nothing but its PageView.
     Count each booking once per page, keyed by its event URI when Calendly
     sends one. The /lp pages keep their own redirect to /lp/thanks (lp.js),
     which LinkedIn's "URL contains /lp/thanks" conversion relies on. */
  var counted = {};
  var redirecting = false;

  function pick(obj, path) {
    try {
      var v = path.split('.').reduce(function (o, k) { return o == null ? o : o[k]; }, obj);
      return typeof v === 'string' ? v : '';
    } catch (_) { return ''; }
  }

  function bookedUrl(p) {
    var q = new URLSearchParams();
    q.set('src', 'popup');
    // Calendly's message usually carries only URIs; use a name or time if it
    // ever sends them, under the same names Calendly's own redirect uses.
    var first = pick(p, 'invitee.first_name') || pick(p, 'invitee.name').split(' ')[0];
    var start = pick(p, 'event.start_time');
    if (first) q.set('invitee_first_name', first.slice(0, 60));
    if (start) q.set('event_start_time', start.slice(0, 40));
    return '/booked?' + q.toString();
  }

  window.addEventListener('message', function (e) {
    try {
      if (!e.origin || e.origin.indexOf('calendly.com') === -1) return;
      if (!e.data || e.data.event !== 'calendly.event_scheduled') return;
      var p = e.data.payload;
      var key = (p && p.event && p.event.uri) || 'booking';
      if (counted[key]) return;
      counted[key] = true;
      ph('demo_booked', {
        booking_source: document.body.hasAttribute('data-lp') ? 'landing_page'
          : /^\/demo(\.html)?$/.test(window.location.pathname) ? 'demo_page' : 'popup',
        calendly_event_uri: pick(p, 'event.uri'),
        calendly_invitee_uri: pick(p, 'invitee.uri')
      }, true);
      // /demo fires Lead when its form is sent; don't count that visitor twice.
      if (!load('pk_lead_fired')) trackLead();
      var eventID = trackSchedule();
      store(POPUP_FIRED, JSON.stringify({ at: Date.now(), eventID: eventID }));

      if (redirecting || document.body.hasAttribute('data-lp')) return;
      if (/^\/booked(\.html)?$/.test(window.location.pathname)) return;
      redirecting = true;
      // A short pause lets the Pixel and LinkedIn requests leave before we navigate.
      var to = bookedUrl(p);
      setTimeout(function () { window.location.assign(to); }, 1500);
    } catch (_) { /* never throw */ }
  });
})();
