// =====================================================================
// BOOT GUARD (classic script): if the game module cannot start (opened from disk, old browser),
// say so in words from locales.json instead of leaving a blank screen.
// =====================================================================
(function () {
  'use strict';
  window.__pbStarted = false;
  function trouble(key) {
    var el = document.getElementById('trouble');
    if (!el || window.__pbStarted) return;
    el.textContent = window.T ? window.T(key) : key;
    el.hidden = false;
    document.body.classList.remove('is-booting');
  }
  window.__pbTrouble = trouble;
  var wait = location.protocol === 'file:' ? 2500 : 12000;
  window.setTimeout(function () { if (!window.__pbStarted) trouble(location.protocol === 'file:' ? 'fileWarning' : 'noWebgl'); }, wait);
})();
