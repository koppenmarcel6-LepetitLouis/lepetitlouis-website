(function () {
  'use strict';
  var measurementId = 'G-CLVP14X1G4';
  var consentKey = 'lpl_analytics_consent_v1';
  var configured = false;
  var consent = null;
  try { consent = localStorage.getItem(consentKey); } catch (e) {}
  window['ga-disable-' + measurementId] = consent !== 'granted';

  window.dataLayer = window.dataLayer || [];
  window.gtag = window.gtag || function () { window.dataLayer.push(arguments); };
  window.gtag('consent', 'default', {analytics_storage: consent === 'granted' ? 'granted' : 'denied'});

  function startAnalytics() {
    if (configured || consent !== 'granted') return;
    configured = true;
    // The homepage already loads the shared Google tag for Ads.
    if (!document.querySelector('script[src^="https://www.googletagmanager.com/gtag/js"]')) {
      var tag = document.createElement('script');
      tag.async = true;
      tag.src = 'https://www.googletagmanager.com/gtag/js?id=' + measurementId;
      document.head.appendChild(tag);
      window.gtag('js', new Date());
    }
    // Keep the existing Ads booking-start page view outside the Analytics group.
    window.gtag('config', measurementId, {
      groups: 'lplAnalytics',
      allow_google_signals: false,
      allow_ad_personalization_signals: false
    });
  }

  function saveConsent(value, dialog) {
    consent = value;
    try { localStorage.setItem(consentKey, value); } catch (e) {}
    window['ga-disable-' + measurementId] = value !== 'granted';
    window.gtag('consent', 'update', {analytics_storage: value});
    if (value === 'granted') startAnalytics();
    dialog.close();
  }

  document.addEventListener('DOMContentLoaded', function () {
    var dialog = document.createElement('dialog');
    dialog.setAttribute('aria-labelledby', 'lpl-analytics-title');
    dialog.style.cssText = 'max-width:min(28rem,90vw);margin:auto;padding:1.25rem;border:1px solid #6b3f2a;border-radius:.65rem;background:#fffaf5;color:#2c1a0e;font:16px/1.5 system-ui';
    dialog.innerHTML = '<strong id="lpl-analytics-title">Optionale Website-Statistik</strong><p>Mit deiner Zustimmung messen wir mit Google Analytics, woher Besuche kommen und welche Seiten genutzt werden. Die Website und das Terminformular funktionieren auch ohne Statistik. <a href="/datenschutz.html#website-statistik">Mehr erfahren</a>.</p><div style="display:flex;flex-wrap:wrap;gap:.5rem;margin-top:.75rem"><button type="button" value="denied">Ohne Statistik</button><button type="button" value="granted">Statistik erlauben</button></div>';
    dialog.querySelectorAll('button').forEach(function (button) {
      button.style.cssText = 'min-height:44px;padding:.4rem .8rem;cursor:pointer;font:inherit';
      button.addEventListener('click', function () {
        saveConsent(button.value, dialog);
      });
    });
    dialog.addEventListener('cancel', function (event) {
      event.preventDefault();
      saveConsent('denied', dialog);
    });
    document.body.appendChild(dialog);

    var settings = document.createElement('button');
    settings.type = 'button';
    settings.textContent = 'Statistik-Einstellungen';
    settings.style.cssText = 'font:inherit;margin:.5rem;padding:.4rem .7rem;cursor:pointer';
    settings.addEventListener('click', function () { dialog.showModal(); });
    (document.querySelector('footer') || document.body).appendChild(settings);

    if (consent === 'granted') startAnalytics();
    else if (consent !== 'denied' && !document.getElementById('lpl-consent-banner')) dialog.showModal();
    // On the homepage, let the existing Ads choice finish before asking about GA4.
    document.addEventListener('lpl:ads-consent-ready', function () {
      if (consent !== 'granted' && consent !== 'denied') dialog.showModal();
    });
    var adsBanner = document.getElementById('lpl-consent-banner');
    if (adsBanner && adsBanner.hidden && consent !== 'granted' && consent !== 'denied') dialog.showModal();
  });
})();
