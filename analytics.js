/* Packr — site analytics: PostHog, Vercel Web Analytics, Microsoft Clarity, Apollo.io.

   PostHog site analytics. Loaded in every page's <head>, before
   tracking.js, so window.posthog exists (as a queueing stub) for anything
   later on the page; the real library loads async and replays the queue.

   Reports to the same PostHog project as the app (app.packr.io). The cookie
   is set on .packr.io, so a visitor who later signs up keeps one identity
   from ad click to app.

   What it records: pageviews and page leaves (with utm_*, fbclid, referrer),
   autocaptured clicks, heatmaps and session replay (when they're on in the
   project's settings), and the booking funnel events tracking.js sends.

   Only on packr.io. Anywhere else (local preview, Vercel previews) the stub
   is set up but the library never loads, so nothing is sent and the queued
   calls stay inspectable in window.posthog. */
(function () {
  'use strict';
  try {
    var KEY = 'phc_yB8FProx8XCoJ9YmBCP8hFK4tQYxhsE5MdgWf4jNPvC6';
    var HOST = 'https://us.i.posthog.com';
    var live = /(^|\.)packr\.io$/.test(window.location.hostname);

    /* PostHog's standard loader stub: methods queue their calls until
       array.js arrives and replays them. */
    var ph = window.posthog = window.posthog || [];
    if (ph.__SV) return;
    ph._i = [];
    ph.init = function (key, config, name) {
      function stub(target, method) {
        var parts = method.split('.');
        if (parts.length === 2) { target = target[parts[0]]; method = parts[1]; }
        target[method] = function () {
          target.push([method].concat(Array.prototype.slice.call(arguments, 0)));
        };
      }
      if (live) {
        var s = document.createElement('script');
        s.type = 'text/javascript';
        s.crossOrigin = 'anonymous';
        s.async = true;
        s.src = config.api_host.replace('.i.posthog.com', '-assets.i.posthog.com') + '/static/array.js';
        var first = document.getElementsByTagName('script')[0];
        first.parentNode.insertBefore(s, first);
      }
      var target = ph;
      if (name !== undefined) target = ph[name] = []; else name = 'posthog';
      target.people = target.people || [];
      ('capture identify alias people.set people.set_once set_config register register_once ' +
       'register_for_session unregister opt_out_capturing has_opted_out_capturing ' +
       'opt_in_capturing reset isFeatureEnabled onFeatureFlags getFeatureFlag ' +
       'getFeatureFlagPayload reloadFeatureFlags group getActiveMatchingSurveys ' +
       'getSurveys onSessionId').split(' ').forEach(function (m) { stub(target, m); });
      ph._i.push([key, config, name]);
    };
    ph.__SV = 1;

    ph.init(KEY, {
      api_host: HOST,
      // A static site: every page is a real page load, so the default
      // pageview per load is exactly right. Page leaves give time on page.
      capture_pageview: true,
      capture_pageleave: true,
      // Anonymous visitors are counted without creating person profiles
      // (cheaper, and enough for traffic and funnels).
      person_profiles: 'identified_only',
      // Replay never records what's typed into a field. The Calendly
      // widget is a cross-origin iframe, so replay can't see inside it.
      session_recording: { maskAllInputs: true }
    });
  } catch (_) { /* analytics must never break a page */ }
})();

/* Vercel Web Analytics — cookieless visitor, page and referrer counts in the
   Vercel dashboard's Analytics tab. The script is served by Vercel itself at
   /_vercel/insights/script.js once Web Analytics is enabled for the project
   (until then it 404s, harmlessly). */
(function () {
  'use strict';
  try {
    if (!/(^|\.)packr\.io$/.test(window.location.hostname)) return;
    window.va = window.va || function () { (window.vaq = window.vaq || []).push(arguments); };
    var s = document.createElement('script');
    s.defer = true;
    s.src = '/_vercel/insights/script.js';
    document.head.appendChild(s);
  } catch (_) { /* never break a page */ }
})();

/* Microsoft Clarity — session recordings and heatmaps at clarity.microsoft.com.
   CLARITY_ID is the project's ID (Settings → Setup in Clarity); empty keeps
   Clarity off. tracking.js tags each session with its utm_* and funnel
   events, so recordings can be filtered to one campaign or to bookers. */
(function () {
  'use strict';
  try {
    var CLARITY_ID = 'zpw1ix2ljf';
    // The queueing stub always exists, so tracking.js can call it anywhere.
    window.clarity = window.clarity || function () { (window.clarity.q = window.clarity.q || []).push(arguments); };
    if (!CLARITY_ID || !/(^|\.)packr\.io$/.test(window.location.hostname)) return;
    var s = document.createElement('script');
    s.async = true;
    s.src = 'https://www.clarity.ms/tag/' + CLARITY_ID;
    var first = document.getElementsByTagName('script')[0];
    first.parentNode.insertBefore(s, first);
  } catch (_) { /* never break a page */ }
})();

/* Apollo.io website visitor tracking — shows which companies visit the site
   (Apollo → Website Visitors). Apollo's own snippet, unchanged apart from
   the guards: the loader is async + defer so it never blocks rendering, and
   window.__pkApolloInit makes sure it runs once per page load even if this
   file were somehow evaluated twice. Only on packr.io, like the tools above,
   so local and preview visits don't show up as company visits. */
(function () {
  'use strict';
  try {
    if (!/(^|\.)packr\.io$/.test(window.location.hostname)) return;
    if (window.__pkApolloInit) return;
    window.__pkApolloInit = true;
    function initApollo(){var n=Math.random().toString(36).substring(7),o=document.createElement("script");
    o.src="https://assets.apollo.io/micro/website-tracker/tracker.iife.js?nocache="+n,o.async=!0,o.defer=!0,
    o.onload=function(){window.trackingFunctions.onLoad({appId:"6a8b3924468ca700205e7493"})},
    document.head.appendChild(o)}initApollo();
  } catch (_) { /* never break a page */ }
})();
