/* Portfolio demo (static GitHub Pages copy): loaded first in every page.
 * - registers the service worker (sw.js) that answers the Shopify storefront endpoints the theme calls (cart, sections,
 *   search) — on the very first visit the page is reloaded once it controls the page, so the theme's first /cart.js works;
 * - payment is disabled: checkout buttons / links show a message instead;
 * - forms that would post to the store or an app (newsletter, contact) send nothing.
 */
(function () {
  var BASE = "__BASE__";
  var MSG = "Démo portfolio : paiement désactivé";
  if ("serviceWorker" in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    navigator.serviceWorker.register(BASE + "/sw.js", { scope: BASE + "/" }).catch(function () {});
    if (!hadController) {
      navigator.serviceWorker.addEventListener("controllerchange", function () {
        try {
          if (sessionStorage.getItem("ds-demo-reloaded")) return;
          sessionStorage.setItem("ds-demo-reloaded", "1");
        } catch (e) {}
        location.reload();
      });
    }
  }
  window.portfolioPaymentDisabled = function () {
    alert(MSG);
  };
  var CHECKOUT = /checkout|check out|buy it now|shop ?pay|paypal|g ?pay|apple ?pay|more payment options/i;
  document.addEventListener(
    "click",
    function (e) {
      var el = e.target && e.target.closest && e.target.closest("a, button, input[type=submit], [role=button], shopify-accelerated-checkout, .shopify-payment-button");
      if (!el) return;
      var href = el.getAttribute("href") || "";
      var name = el.getAttribute("name") || "";
      var cls = typeof el.className === "string" ? el.className : "";
      var text = (el.textContent || el.value || "").trim().slice(0, 60);
      var isCheckout =
        name === "checkout" || /\/checkout/.test(href) || /checkout|shopify-payment-button|accelerated-checkout/i.test(cls) ||
        el.tagName.toLowerCase() === "shopify-accelerated-checkout" || (el.tagName !== "A" && CHECKOUT.test(text) && text.length < 40);
      if (!isCheckout) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      alert(MSG);
    },
    true
  );
  document.addEventListener(
    "submit",
    function (e) {
      var f = e.target;
      if (!f || !f.getAttribute) return;
      var action = f.getAttribute("action") || "";
      var method = (f.getAttribute("method") || "get").toLowerCase();
      if (/\/cart(\/add)?\/?$/.test(action) || /\/search\/?$/.test(action)) {
        if (e.submitter && (e.submitter.name === "checkout" || /checkout/i.test(e.submitter.className || ""))) {
          e.preventDefault();
          alert(MSG);
        }
        return;
      }
      if (method === "post" || /^https?:/.test(action)) {
        e.preventDefault();
        e.stopImmediatePropagation();
        alert("Démo portfolio : l'envoi de formulaires est désactivé.");
      }
    },
    true
  );
})();
