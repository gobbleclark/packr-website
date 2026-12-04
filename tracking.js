/* Packr ad conversions — one place that fires LinkedIn and Meta together.
   Loaded on every page after the LinkedIn Insight Tag and the Meta Pixel.
   Nothing here may ever throw: an ad blocker that removes lintrk or fbq
   must never break a page or a booking.

   window.pkTrack.lead()     Meta "Lead" (no LinkedIn conversion exists for it)
   window.pkTrack.schedule() Meta "Schedule" + LinkedIn conversion 31295218

   Each returns the Meta eventID (or null), for the Conversions API later. */
(function () {
  'use strict';
  if (typeof window === 'undefined' || window.pkTrack) return;

  var LINKEDIN_BOOKED_CONVERSION = 31295218;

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

  window.pkTrack = { lead: trackLead, schedule: trackSchedule };

  /* A Calendly booking (popup or inline embed) is both the demo request and
     the "call booked" moment (the site has no separate demo form), so it
     fires Lead and Schedule. Count each booking once per page, keyed by its event URI when Calendly
     sends one. lp.js listens for the same message to redirect to /lp/thanks. */
  var counted = {};
  window.addEventListener('message', function (e) {
    try {
      if (!e.origin || e.origin.indexOf('calendly.com') === -1) return;
      if (!e.data || e.data.event !== 'calendly.event_scheduled') return;
      var p = e.data.payload;
      var key = (p && p.event && p.event.uri) || 'booking';
      if (counted[key]) return;
      counted[key] = true;
      trackLead();
      trackSchedule();
    } catch (_) { /* never throw */ }
  });
})();
