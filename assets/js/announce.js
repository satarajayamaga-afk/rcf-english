// THE ARRIVAL POPUP
//
// Shows one announcement over the page, once to each visitor, and then never
// again to that visitor. It is the only popup on the site.
//
// Read data/announcement.json before using it. In short: Google treats a
// popup that covers the content shortly after a visitor arrives from search
// as a mobile usability fault and can rank the page lower for it, and
// AdSense policy forbids an advertisement inside one. Everything else on
// this site announces itself in the corner card, which covers nothing. This
// exists for the rare thing worth paying that price for, and the build
// renders nothing at all once its date window has passed.
//
// What keeps the cost down: it waits until the page has settled, it is shown
// once per visitor rather than once per page, the build keeps it off any
// page that is not indexed, and it is dismissed by Escape, by the close
// button or by following the link.
//
// IT IS NOT MODAL, AND MUST NOT BECOME MODAL. A modal <dialog> owns the
// whole viewport: every click on the page, anywhere, reports the dialog as
// its target. Shown with showModal() this popup swallowed the first click a
// visitor made - on a link, a button, anything - closing itself and doing
// nothing else, which reads exactly like a broken link. Shown with show() it
// is a panel in the corner, and the page behind it stays live.
//
// The element is a real <dialog> with no "open" attribute, so with
// JavaScript off the browser itself never shows it.

const KEY = "rcf-announce-seen";
const DELAY = 2200; // longer than the corner card's: this one is larger

const box = document.getElementById("announce");
if (box) {
  const id = box.dataset.announceId || "";

  const seen = () => {
    try {
      const v = localStorage.getItem(KEY);
      return v ? JSON.parse(v) : [];
    } catch (e) {
      // Private windows and blocked site data both throw. A visitor there is
      // shown it once a visit, which is the harmless failure.
      return [];
    }
  };
  const remember = (value) => {
    try {
      const list = seen().filter((x) => x !== value).concat(value).slice(-10);
      localStorage.setItem(KEY, JSON.stringify(list));
    } catch (e) {
      /* nothing to do: see above */
    }
  };

  if (!id || seen().indexOf(id) !== -1) {
    // Nothing to show. Take it out of the page rather than leave a closed
    // dialog behind for the rest of the document to trip over.
    box.remove();
  } else {
    // Said now, synchronously, so that update-note.js - which the build
    // loads after this file - knows to stand down for this visit. Two things
    // asking for attention at once is worse than either on its own.
    document.documentElement.dataset.announce = "1";

    let opener = null;

    // Everything that dismisses the popup goes through the dialog's own
    // close, so there is one place that remembers it and one place that
    // gives the focus back.
    const dismiss = () => {
      if (box.open && typeof box.close === "function") { box.close(); return; }
      finish();
    };
    const finish = () => {
      remember(id);
      document.removeEventListener("keydown", esc);
      box.remove();
      if (opener && document.contains(opener)) opener.focus();
    };
    box.addEventListener("close", finish);

    const closeBtn = box.querySelector(".announce__close");
    if (closeBtn) closeBtn.addEventListener("click", dismiss);

    // Following the link counts as having seen it, or it would come back on
    // the very page it sent the reader to.
    const go = box.querySelector(".announce__go");
    if (go) go.addEventListener("click", () => remember(id));

    // Escape closes it. A non-modal dialog gets no help from the browser
    // here, so it is wired by hand for every browser, not only old ones.
    const esc = (e) => { if (e.key === "Escape" && box.open) { dismiss(); } };
    document.addEventListener("keydown", esc);

    window.setTimeout(() => {
      if (!document.body.contains(box)) return;
      opener = document.activeElement;
      if (typeof box.show === "function") {
        box.show();
      } else {
        // A browser without dialog support: show it as a plain panel rather
        // than not at all.
        box.setAttribute("open", "");
      }
      const first = box.querySelector(".announce__go, .announce__close");
      if (first) first.focus();
    }, DELAY);
  }
}
