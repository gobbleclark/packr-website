/* /booked — personalize the confirmation, swap in the video when there is
   one, and fire Meta Schedule for bookings that arrive by Calendly's own
   redirect. Loaded after the Meta Pixel and tracking.js. Never throws. */
(function () {
  'use strict';

  var booked = window.__pkBooked || { params: {} };
  var p = booked.params || {};
  var VIEW_STORE = 'pk_booked_view';

  function load(key) {
    try { return sessionStorage.getItem(key); } catch (_) { return null; }
  }
  function store(key, value) {
    try { sessionStorage.setItem(key, value); return sessionStorage.getItem(key) === value; } catch (_) { return false; }
  }

  /* ---- Schedule, exactly once per booking ----
     Popup bookings already fired Schedule in tracking.js before sending the
     visitor here, so this page stays quiet for them. Only a booking that
     reached /booked straight from Calendly's redirect (it carries the
     booking's details and no src=popup) fires here, once: the flag keyed by
     the invitee survives reloads for the life of the tab. */
  try {
    var framed = window.top !== window;
    var fromPopup = p.src === 'popup';
    var fromCalendly = !!(p.invitee_uuid || p.event_type_uuid || p.event_start_time || p.invitee_email || p.assigned_to);
    var popupFired = false;
    try {
      var mark = JSON.parse(load((window.pkTrack && window.pkTrack.POPUP_FIRED) || 'pk_schedule_popup') || 'null');
      popupFired = !!(mark && Date.now() - mark.at < 60 * 60 * 1000);
    } catch (_) { /* no mark */ }

    if (!framed && !fromPopup && fromCalendly && !popupFired && window.pkTrack) {
      var key = 'pk_schedule_redirect:' + (p.invitee_uuid || p.event_start_time || p.invitee_email || 'booking');
      // Fire only if the flag can be kept: with storage blocked, a reload
      // could not be told apart from a new booking.
      if (!load(key) && store(key, String(Date.now()))) {
        window.pkTrack.metaSchedule();
        try {
          if (window.posthog) window.posthog.capture('demo_booked', { booking_source: 'calendly_redirect' });
          if (typeof window.clarity === 'function') window.clarity('event', 'demo_booked');
        } catch (_) { /* ignore */ }
      }
    }
  } catch (_) { /* never throw */ }

  /* ---- Personalize ----
     Name and time come from Calendly's redirect ("Pass event details"), or
     from tracking.js when the popup ever provides them. Kept for the tab so
     a reload still says hello. */
  var view = {};
  try {
    var first = p.invitee_first_name || (p.invitee_full_name || '').trim().split(/\s+/)[0] || '';
    if (first || p.event_start_time) {
      view = { first: first.slice(0, 60), start: p.event_start_time || '' };
      store(VIEW_STORE, JSON.stringify(view));
    } else {
      view = JSON.parse(load(VIEW_STORE) || '{}') || {};
    }
  } catch (_) { view = {}; }

  try {
    if (view.first) {
      var title = document.getElementById('bk-title');
      var em = document.createElement('em');
      em.textContent = view.first + '.';
      title.textContent = "You're all set, ";
      title.appendChild(em);
      document.title = "You're all set, " + view.first + ' | Packr';
    }
    if (view.start) {
      var when = new Date(view.start);
      if (!isNaN(when.getTime())) {
        var text = new Intl.DateTimeFormat(undefined, {
          weekday: 'long', month: 'long', day: 'numeric',
          hour: 'numeric', minute: '2-digit', timeZoneName: 'short'
        }).format(when);
        var line = document.getElementById('bk-when');
        line.textContent = text.replace(/, (\d{1,2}:\d{2})/, ' at $1');
        line.hidden = false;
      }
    }
  } catch (_) { /* generic copy stays */ }

  /* ---- Video ----
     <figure class="bk-video" data-video-src="…"> takes an MP4 URL or a
     YouTube / Vimeo / Loom embed URL. Empty keeps the placeholder. */
  try {
    var fig = document.querySelector('.bk-video');
    var src = fig && (fig.getAttribute('data-video-src') || '').trim();
    if (src && /^https:\/\//.test(src)) {
      var frame = fig.querySelector('.bk-video-frame');
      var media;
      if (/\.(mp4|webm|mov)(\?|$)/i.test(src)) {
        media = document.createElement('video');
        media.controls = true;
        media.preload = 'metadata';
        media.playsInline = true;
      } else {
        media = document.createElement('iframe');
        media.allow = 'autoplay; fullscreen; picture-in-picture';
        media.allowFullscreen = true;
        media.title = 'Watch this before the call';
      }
      media.src = src;
      frame.textContent = '';
      frame.appendChild(media);
      fig.classList.add('has-video');
    }
  } catch (_) { /* placeholder stays */ }
})();
