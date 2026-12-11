/* Packr — shared site behavior.
   Nav scrolled state, Calendly popup interception, scroll reveal,
   and the parallax engine. Loaded with `defer` on every page. */
(() => {
  'use strict';

  const doc = document.documentElement;
  doc.classList.add('js');

  /* ---- Sticky nav scrolled state ---- */
  const nav = document.getElementById('nav');
  if (nav) {
    const onNavScroll = () => nav.classList.toggle('is-scrolled', window.scrollY > 8);
    window.addEventListener('scroll', onNavScroll, { passive: true });
    onNavScroll();
  }

  /* ---- Calendly modal ----
     Any calendly.com link opens Calendly in a modal instead of navigating.
     Calendly's booking page takes ~4 s to show its times, so the frame is
     built ahead of the click, hidden: when the visitor points at, focuses
     or touches a Calendly link, or once the page has sat idle a few
     seconds. The click then only shows it.
     The frame is ours (no Calendly widget.js), so a tap never waits on a
     third-party script and never falls through to a new window.
     Phones and in-app browsers (Facebook, Instagram, LinkedIn, TikTok…)
     skip the modal and the warm-up: the tap goes, in the same tab, to
     /schedule-demo, which shows Calendly inline on a light page. A modal
     iframe over the full site is what those webviews handle worst.
     The visit's ad UTM tags (kept by tracking.js) ride along in Calendly's
     `utm` option.
     A hidden frame still reports calendly.event_type_viewed; tracking.js
     asks pkCal.isHiddenFrame() and skips it, and the modal sends
     calendly_viewed itself when it first shows a frame that already
     reported. */
  const CAL_WARM_IDLE_MS = 4000;       // idle warm-up after load; 0 = intent only
  const CAL_STALE_MS = 15 * 60 * 1000; // rebuild a never-shown frame older than this

  const calendlyOptions = (url) => {
    const opts = { url };
    try {
      const utm = window.pkUtm && window.pkUtm.calendly(url);
      if (utm) opts.utm = utm;
    } catch (_) { /* open without tags */ }
    return opts;
  };
  const IN_APP_UA = /FBAN|FBAV|FB_IAB|FBIOS|Instagram|Messenger|LinkedInApp|Twitter|TikTok|musical_ly|Bytedance|Snapchat|Pinterest|Line\//i;
  const inAppBrowser = IN_APP_UA.test(navigator.userAgent || '');
  const phoneQuery = window.matchMedia('(max-width: 767px)');
  // true when Book a Demo should open the /schedule-demo page, not the modal
  const calPageMode = () => inAppBrowser || phoneQuery.matches;
  const onSchedulePage = /^\/schedule-demo(\.html)?$/.test(window.location.pathname);

  // /schedule-demo with the link's own params (the /lp pages put utm_* there)
  // and, from a landing page, which one: its bookings still end on /lp/thanks.
  const schedulePageUrl = (link) => {
    const to = new URL('/schedule-demo', window.location.href);
    try {
      new URL(link.href).searchParams.forEach((v, k) => to.searchParams.set(k, v));
    } catch (_) { /* no link params */ }
    const lp = document.body.getAttribute('data-lp');
    if (lp) to.searchParams.set('lp', lp);
    return to.pathname + to.search;
  };

  let calModal = null; // { root, frameHost, closeBtn }
  let calFrame = null; // { key, at, shown, viewed, viewedSent }
  let calReturnFocus = null;

  const buildCalModal = () => {
    if (calModal) return calModal;
    const root = document.createElement('div');
    root.className = 'pk-cal';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', 'Book a demo');
    root.setAttribute('aria-hidden', 'true');
    root.inert = true;
    root.innerHTML =
      '<div class="pk-cal-backdrop" data-cal-close></div>' +
      '<div class="pk-cal-panel">' +
        '<button type="button" class="pk-cal-close" data-cal-close aria-label="Close">' +
          '<svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true">' +
            '<path d="M1 1l12 12M13 1L1 13" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' +
          '</svg>' +
        '</button>' +
        '<div class="pk-cal-frame"></div>' +
      '</div>';
    document.body.appendChild(root);
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-cal-close]')) closeCal();
    });
    calModal = {
      root,
      frameHost: root.querySelector('.pk-cal-frame'),
      closeBtn: root.querySelector('.pk-cal-close'),
    };
    return calModal;
  };

  const calKey = (opts) => opts.url + '|' + JSON.stringify(opts.utm || null);

  /* The frame URL exactly as Calendly's own popup builds it (widget.js
     getQuery): embed params, then utm_* from this page's URL, then the
     link's own params, then the `utm` option. initPopupWidget sends
     embed_type=PopupText: Calendly then draws its page transparent around
     the card, which floats over the backdrop as it always has. */
  const CAL_HOST_PARAMS = ['utm_campaign', 'utm_source', 'utm_medium', 'utm_content', 'utm_term', 'salesforce_uuid'];
  const calFrameUrl = (opts) => {
    const link = new URL(opts.url, window.location.href);
    const params = { embed_domain: window.location.host, embed_type: 'PopupText', hide_gdpr_banner: '1' };
    const here = new URLSearchParams(window.location.search);
    CAL_HOST_PARAMS.forEach((k) => { if (here.get(k)) params[k] = here.get(k); });
    link.searchParams.forEach((v, k) => { params[k] = v; });
    Object.entries(opts.utm || {}).forEach(([k, v]) => {
      params[k.replace(/[A-Z]/g, (c) => '_' + c.toLowerCase())] = v;
    });
    link.search = new URLSearchParams(params).toString();
    return link.toString();
  };

  // Build (or keep) the hidden frame for this link.
  const warmCal = (url) => {
    const opts = calendlyOptions(url);
    const key = calKey(opts);
    const fresh = calFrame && calFrame.key === key &&
      (calFrame.shown || Date.now() - calFrame.at < CAL_STALE_MS);
    if (fresh) return true;
    const { frameHost } = buildCalModal();
    frameHost.innerHTML =
      '<div class="pk-cal-spinner" aria-hidden="true"><span></span><span></span><span></span></div>';
    calFrame = { key, at: Date.now(), shown: false, viewed: false, viewedSent: false };
    const iframe = document.createElement('iframe');
    iframe.src = calFrameUrl(opts);
    iframe.title = 'Book a demo — Calendly';
    iframe.addEventListener('load', () => {
      const spinner = frameHost.querySelector('.pk-cal-spinner');
      if (spinner) spinner.remove();
    });
    frameHost.appendChild(iframe);
    return true;
  };

  const calIframe = () => calModal && calModal.frameHost.querySelector('iframe');
  const calIsOpen = () => !!calModal && calModal.root.classList.contains('is-open');

  const sendCalViewed = () => {
    if (!calFrame || calFrame.viewedSent) return;
    calFrame.viewedSent = true;
    try { window.pkTrack && window.pkTrack.calendlyViewed && window.pkTrack.calendlyViewed(); }
    catch (_) { /* never break the modal */ }
  };

  const openCal = (link) => {
    warmCal(link.href);
    const { root, closeBtn } = calModal;
    calReturnFocus = link;
    calFrame.shown = true;
    root.inert = false;
    root.setAttribute('aria-hidden', 'false');
    root.classList.add('is-open');
    doc.classList.add('pk-cal-lock');
    closeBtn.focus({ preventScroll: true });
    if (calFrame.viewed) sendCalViewed();
    return true;
  };

  function closeCal() {
    if (!calIsOpen()) return;
    const { root } = calModal;
    root.classList.remove('is-open');
    root.setAttribute('aria-hidden', 'true');
    root.inert = true;
    doc.classList.remove('pk-cal-lock');
    if (calReturnFocus) calReturnFocus.focus({ preventScroll: true });
    calReturnFocus = null;
  }

  window.pkCal = {
    // true for a message from the frame while it waits hidden
    isHiddenFrame: (source) => {
      const frame = calIframe();
      return !!frame && frame.contentWindow === source && !calIsOpen();
    },
  };

  window.addEventListener('message', (e) => {
    const frame = calIframe();
    if (!frame || e.source !== frame.contentWindow || !calFrame) return;
    if (!e.data || e.data.event !== 'calendly.event_type_viewed') return;
    calFrame.viewed = true;
    // Shown already: tracking.js counted this message itself.
    if (calIsOpen()) calFrame.viewedSent = true;
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && calIsOpen()) closeCal();
  });

  document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href*="calendly.com"]');
    if (!link || link.hasAttribute('data-cal-direct')) return;
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // new tab on purpose
    e.preventDefault();
    if (calPageMode() && !onSchedulePage) window.location.assign(schedulePageUrl(link));
    else openCal(link);
  });

  // Intent: warm the frame for the link the visitor is about to click.
  const warmFromEvent = (e) => {
    if (calPageMode()) return;
    const link = e.target.closest && e.target.closest('a[href*="calendly.com"]');
    if (link) warmCal(link.href);
  };
  document.addEventListener('pointerover', warmFromEvent, { passive: true });
  document.addEventListener('focusin', warmFromEvent);
  document.addEventListener('touchstart', warmFromEvent, { passive: true });

  // Idle: warm the page's first Calendly link a few seconds after load,
  // unless the visitor asked to save data.
  const conn = navigator.connection;
  const saveData = !!(conn && (conn.saveData || /(^|-)2g$/.test(conn.effectiveType || '')));
  if (CAL_WARM_IDLE_MS > 0 && !saveData) {
    window.addEventListener('load', () => {
      setTimeout(() => {
        const go = () => {
          if (document.visibilityState !== 'visible' || calFrame || calPageMode()) return;
          const link = document.querySelector('a[href*="calendly.com"]');
          if (link) warmCal(link.href);
        };
        if ('requestIdleCallback' in window) requestIdleCallback(go, { timeout: 2000 });
        else go();
      }, CAL_WARM_IDLE_MS);
    });
  }

  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /* ---- Scroll reveal ---- */
  const revealEls = Array.from(document.querySelectorAll('[data-reveal]'));
  if (revealEls.length) {
    if (reducedMotion.matches || !('IntersectionObserver' in window)) {
      revealEls.forEach((el) => el.classList.add('is-revealed'));
    } else {
      const revealIO = new IntersectionObserver((entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target;
          const delay = el.getAttribute('data-reveal-delay');
          if (delay) el.style.setProperty('--reveal-delay', `${parseInt(delay, 10) || 0}ms`);
          el.classList.add('is-revealed');
          revealIO.unobserve(el);
        }
      }, { threshold: 0.12, rootMargin: '0px 0px -8%' });
      revealEls.forEach((el) => revealIO.observe(el));
    }
  }

  /* ---- Count-up numbers ----
     [data-count] elements tick from 0 to their target when scrolled
     into view. The element's markup already holds the final value, so
     no-JS and reduced-motion users just see the number. */
  const counters = Array.from(document.querySelectorAll('[data-count]'));
  if (counters.length && !reducedMotion.matches && 'IntersectionObserver' in window) {
    const runCount = (el) => {
      const target = parseFloat(el.getAttribute('data-count')) || 0;
      const suffix = el.getAttribute('data-suffix') || '';
      const dur = 1100;
      const t0 = performance.now();
      const tick = (now) => {
        const p = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - p, 3);
        el.textContent = Math.round(target * eased).toLocaleString('en-US') + suffix;
        if (p < 1) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    };
    const countIO = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        runCount(entry.target);
        countIO.unobserve(entry.target);
      }
    }, { threshold: 0.6 });
    counters.forEach((el) => countIO.observe(el));
  }

  /* ---- Results carousel ----
     Coverflow of stat/quote cards: active card centered, neighbors
     scaled/faded behind. Auto-rotates every 5s; paused on hover or
     focus, disabled entirely under prefers-reduced-motion. */
  const carousel = document.querySelector('[data-carousel]');
  if (carousel) {
    const stage = carousel.querySelector('.pk-carousel-stage');
    const cards = Array.from(stage.querySelectorAll('.pk-result-card'));
    const dotsWrap = carousel.querySelector('.pk-carousel-dots');
    const count = cards.length;
    let active = 0;
    let spacing = 380;

    const dots = cards.map((_, i) => {
      const dot = document.createElement('button');
      dot.type = 'button';
      dot.className = 'pk-carousel-dot';
      dot.setAttribute('aria-label', `Go to item ${i + 1} of ${count}`);
      dot.addEventListener('click', () => { goTo(i); restartAutoplay(); });
      dotsWrap.appendChild(dot);
      return dot;
    });

    const measure = () => {
      spacing = Math.min(400, Math.max(230, stage.clientWidth * 0.3));
    };

    const layout = () => {
      cards.forEach((card, i) => {
        let rel = i - active;
        if (rel > count / 2) rel -= count;
        if (rel < -count / 2) rel += count;
        const abs = Math.abs(rel);
        card.style.transform =
          `translate(-50%, -50%) translateX(${(rel * spacing).toFixed(1)}px) ` +
          `scale(${Math.max(0.72, 1 - abs * 0.09).toFixed(3)})`;
        card.style.opacity = abs === 0 ? '1' : abs === 1 ? '0.8' : abs === 2 ? '0.4' : '0';
        card.style.zIndex = String(20 - abs);
        card.style.pointerEvents = abs <= 2 ? 'auto' : 'none';
        card.classList.toggle('is-active', rel === 0);
        card.setAttribute('aria-hidden', rel === 0 ? 'false' : 'true');
      });
      dots.forEach((dot, i) => dot.classList.toggle('is-active', i === active));
    };

    const goTo = (i) => {
      active = ((i % count) + count) % count;
      layout();
    };

    cards.forEach((card, i) => card.addEventListener('click', () => {
      if (i !== active) { goTo(i); restartAutoplay(); }
    }));
    carousel.querySelector('[data-carousel-prev]')
      .addEventListener('click', () => { goTo(active - 1); restartAutoplay(); });
    carousel.querySelector('[data-carousel-next]')
      .addEventListener('click', () => { goTo(active + 1); restartAutoplay(); });

    let autoTimer = 0;
    const startAutoplay = () => {
      if (reducedMotion.matches || autoTimer) return;
      autoTimer = setInterval(() => goTo(active + 1), 5000);
    };
    const stopAutoplay = () => { clearInterval(autoTimer); autoTimer = 0; };
    const restartAutoplay = () => { stopAutoplay(); startAutoplay(); };
    carousel.addEventListener('pointerenter', stopAutoplay);
    carousel.addEventListener('pointerleave', startAutoplay);
    carousel.addEventListener('focusin', stopAutoplay);
    carousel.addEventListener('focusout', startAutoplay);
    reducedMotion.addEventListener('change', () => { stopAutoplay(); startAutoplay(); });

    window.addEventListener('resize', () => { measure(); layout(); });
    measure();
    layout();
    startAutoplay();
  }

  /* ---- Parallax engine ----
     data-parallax="0.12"    speed — positive lags the scroll,
                             negative counters it (depth cue)
     data-parallax-max="48"  offset clamp in px (default 40)

     Transform-only writes from a single rAF loop; only elements near
     the viewport are updated (IntersectionObserver-tracked). Disabled
     on reduced-motion, coarse pointers, and viewports < 768px. */
  const layers = Array.from(document.querySelectorAll('[data-parallax]')).map((el) => ({
    el,
    speed: parseFloat(el.getAttribute('data-parallax')) || 0,
    max: Math.abs(parseFloat(el.getAttribute('data-parallax-max'))) || 40,
    center: 0,
    active: false,
  }));

  if (!layers.length) return;

  const coarsePointer = window.matchMedia('(pointer: coarse)');

  // Document-space Y via the offsetParent chain — unaffected by the
  // transforms this engine writes, so re-measuring never feeds back.
  const documentY = (el) => {
    let y = 0;
    for (let n = el; n; n = n.offsetParent) y += n.offsetTop;
    return y;
  };

  const measure = () => {
    for (const layer of layers) {
      layer.center = documentY(layer.el) + layer.el.offsetHeight / 2;
    }
  };

  let ticking = false;
  const update = () => {
    ticking = false;
    const vpCenter = window.scrollY + window.innerHeight / 2;
    for (const layer of layers) {
      if (!layer.active) continue;
      let offset = (layer.center - vpCenter) * layer.speed;
      if (offset > layer.max) offset = layer.max;
      else if (offset < -layer.max) offset = -layer.max;
      // rotate() keeps each shot's CSS tilt composed with the drift
      layer.el.style.transform =
        `translate3d(0, ${offset.toFixed(1)}px, 0) rotate(var(--shot-tilt, 0deg))`;
    }
  };
  const requestUpdate = () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(update);
  };

  let visibilityIO = null;
  let enabled = false;

  const enable = () => {
    if (enabled) return;
    enabled = true;
    doc.classList.add('pk-parallax-on');
    measure();
    visibilityIO = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const layer = layers.find((l) => l.el === entry.target);
        if (layer) layer.active = entry.isIntersecting;
      }
      requestUpdate();
    }, { rootMargin: '20% 0px 20% 0px' });
    layers.forEach((layer) => visibilityIO.observe(layer.el));
    window.addEventListener('scroll', requestUpdate, { passive: true });
    requestUpdate();
  };

  const disable = () => {
    if (!enabled) return;
    enabled = false;
    doc.classList.remove('pk-parallax-on');
    if (visibilityIO) { visibilityIO.disconnect(); visibilityIO = null; }
    window.removeEventListener('scroll', requestUpdate);
    for (const layer of layers) {
      layer.active = false;
      layer.el.style.transform = '';
    }
  };

  const evaluate = () => {
    const wanted = !reducedMotion.matches && !coarsePointer.matches && window.innerWidth >= 768;
    if (wanted) enable(); else disable();
  };

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      evaluate();
      if (enabled) { measure(); requestUpdate(); }
    }, 150);
  });
  reducedMotion.addEventListener('change', evaluate);
  coarsePointer.addEventListener('change', evaluate);

  // Late layout shifts (fonts, lazy screenshots) move layer centers
  window.addEventListener('load', () => {
    if (enabled) { measure(); requestUpdate(); }
  });

  evaluate();
})();
