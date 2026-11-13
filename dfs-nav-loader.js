/**
 * DFS Nav Loader v1.1
 * Fetches and injects the shared DFS nav (including mobile hamburger panel)
 * into any page.
 * Hosted at: https://corryc.github.io/dfs-assets/dfs-nav-loader.js
 *
 * Usage — add this ONE line to any page:
 * <script src="https://corryc.github.io/dfs-assets/dfs-nav-loader.js"></script>
 *
 * To update nav across ALL pages: edit dfs-nav.html on GitHub. Done.
 *
 * v1.1 fix (2026-07-09): v1.0 only injected the <nav> element itself,
 * never the sibling .mobile-nav hamburger panel, and never re-executed
 * the toggle <script> (scripts inserted via innerHTML do not run
 * automatically). Result: hamburger button appeared but did nothing.
 * v1.1 injects the mobile-nav panel and re-creates+appends the script
 * so it actually executes.
 */

(function() {
  // Google Analytics 4 (added 2026-11-13).
  // To switch tracking on for every page: paste the Measurement ID (looks like G-XXXXXXXXXX)
  // between the quotes below. Empty quotes = tracking off.
  var GA_ID = '';
  if (GA_ID) {
    var ga = document.createElement('script');
    ga.async = true;
    ga.src = 'https://www.googletagmanager.com/gtag/js?id=' + GA_ID;
    document.head.appendChild(ga);
    window.dataLayer = window.dataLayer || [];
    window.gtag = function() { window.dataLayer.push(arguments); };
    window.gtag('js', new Date());
    window.gtag('config', GA_ID);
    // A form enquiry = landing on the thank-you page. Mark "generate_lead" as a key event in GA4.
    if (location.pathname.indexOf('/thank-you') === 0) window.gtag('event', 'generate_lead');
    // Phone and WhatsApp taps, including links the nav and footer add later.
    document.addEventListener('click', function(e) {
      var a = e.target.closest && e.target.closest('a[href^="tel:"], a[href*="wa.me"]');
      if (a) window.gtag('event', a.href.indexOf('tel:') === 0 ? 'phone_click' : 'whatsapp_click');
    });
  }

  // Favicon injection (added 2026-07-21) - runs immediately, doesn't wait on nav fetch
  if (!document.querySelector('link[rel="icon"]')) {
    var iconLink = document.createElement('link');
    iconLink.rel = 'icon';
    iconLink.type = 'image/x-icon';
    iconLink.href = 'https://corryc.github.io/dfs-assets/favicon.ico';
    document.head.appendChild(iconLink);

    var pngLink = document.createElement('link');
    pngLink.rel = 'icon';
    pngLink.type = 'image/png';
    pngLink.setAttribute('sizes', '32x32');
    pngLink.href = 'https://corryc.github.io/dfs-assets/favicon-32.png';
    document.head.appendChild(pngLink);

    var appleLink = document.createElement('link');
    appleLink.rel = 'apple-touch-icon';
    appleLink.href = 'https://corryc.github.io/dfs-assets/apple-touch-icon.png';
    document.head.appendChild(appleLink);
  }

  fetch('https://corryc.github.io/dfs-assets/dfs-nav.html')
    .then(function(r) { return r.text(); })
    .then(function(html) {
      // Create a temp container to parse the HTML
      var temp = document.createElement('div');
      temp.innerHTML = html;

      var nav = temp.querySelector('nav.nav');
      var navStyles = temp.querySelector('style');
      var mobileNav = temp.querySelector('.mobile-nav');
      var scripts = temp.querySelectorAll('script');

      if (nav && document.body) {
        // Remove any existing nav / mobile panel already on the page
        var existingNav = document.querySelector('nav.nav');
        if (existingNav) existingNav.remove();
        var existingMobileNav = document.querySelector('.mobile-nav');
        if (existingMobileNav) existingMobileNav.remove();

        // Add styles first
        if (navStyles) {
          var styleEl = document.createElement('style');
          styleEl.textContent = navStyles.textContent;
          document.head.appendChild(styleEl);
        }

        // Prepend nav
        document.body.insertBefore(nav, document.body.firstChild);

        // Insert the mobile hamburger panel right after the nav
        if (mobileNav) {
          nav.insertAdjacentElement('afterend', mobileNav);
        }

        // Re-create and append any <script> tags so they actually execute
        // (scripts set via innerHTML are inert — this is required for the
        // hamburger open/close toggle to work)
        scripts.forEach(function(oldScript) {
          var newScript = document.createElement('script');
          if (oldScript.src) {
            newScript.src = oldScript.src;
          } else {
            newScript.textContent = oldScript.textContent;
          }
          document.body.appendChild(newScript);
        });
      }
    })
    .catch(function(e) {
      console.warn('DFS nav loader: could not load nav', e);
    });
})();
