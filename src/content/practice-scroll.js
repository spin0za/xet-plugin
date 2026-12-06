(() => {
  const modules = (globalThis.__xetPlayerHelperModules ||= {});
  if (modules.practiceScroll) return;
  const PATH = /^\/p\/t_pc\/pc_evaluation\/practice_sheet\/[\w-]+\/?$/;
  const COLLECTION = /^\/p\/t_pc\/pc_evaluation\/question_collect\/answer\/[\w-]+\/?$/;
  const SELECTOR = ".practice-sheet .all-questions-container";
  const COLLECTION_SHEET = ".errbook-practice .practice-answer-page";
  const supported = path => PATH.test(path) || COLLECTION.test(path);
  function createPracticeScrollController() {
    let observer, frame = null, retry = null, scroller, card, route = "", installed = false, pending = false;
    let revision = 0, tries = 0;
    const uninstall = () => window.dispatchEvent(new Event("xet:practice-scroll-stop"));

    async function sync() {
      frame = null;
      if (!observer) return;
      const pathname = location.pathname;
      const collection = COLLECTION.test(pathname);
      const path = supported(pathname) ? pathname + location.search : "";
      const sheet = collection ? document.querySelector(COLLECTION_SHEET) : null;
      const next = collection ? sheet?.querySelector(".all-questions-container")
        : path ? document.querySelector(SELECTOR) : null;
      const nextCard = sheet?.querySelector(".collapsible-card");
      if (path !== route || next !== scroller || nextCard !== card) {
        revision++; route = path; scroller = next; card = nextCard; installed = false; tries = 0;
        clearTimeout(retry); retry = null;
        uninstall();
      }
      if (!scroller || (collection && !card) || installed || pending || retry !== null || tries >= 5 ||
          !scroller.querySelector(":scope > .question-wrapper[id^='practice-question-anchor-']")) return;
      const current = revision;
      pending = true;
      try {
        const result = await chrome.runtime.sendMessage({ type: "xet:practice-scroll", route });
        if (current === revision) installed = result?.ok === true;
      } catch { /* Readiness or extension reload; native behavior remains. */ }
      finally {
        pending = false;
        if (current !== revision) { uninstall(); wake(); }
        else if (!installed && ++tries <= 4) retry = setTimeout(() => { retry = null; wake(); }, 300);
      }
    }

    function wake() {
      if (observer && frame === null) frame = requestAnimationFrame(sync);
    }

    function start() {
      if (observer || window.top !== window) return;
      observer = new MutationObserver(() => {
        if (installed && scroller?.isConnected && (!card || card.isConnected) &&
            route === location.pathname + location.search) return;
        if (supported(location.pathname) || scroller) wake();
      });
      observer.observe(document.documentElement, { childList: true, subtree: true });
      window.addEventListener("popstate", wake);
      window.addEventListener("pageshow", wake);
      window.navigation?.addEventListener("currententrychange", wake);
      wake();
    }

    function stop() {
      if (!observer) return;
      observer.disconnect(); observer = null; revision++;
      window.removeEventListener("popstate", wake);
      window.removeEventListener("pageshow", wake);
      window.navigation?.removeEventListener("currententrychange", wake);
      if (frame !== null) cancelAnimationFrame(frame);
      clearTimeout(retry); retry = frame = null;
      scroller = card = null; route = ""; installed = false; tries = 0;
      uninstall();
    }
    return Object.freeze({ start, stop, wake });
  }
  modules.practiceScroll = Object.freeze({ createPracticeScrollController });
})();
