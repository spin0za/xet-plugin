(() => {
  const modules = (globalThis.__xetPlayerHelperModules ||= {});
  if (modules.courseCatalogTab) return;
  const MEDIA = /^\/p\/t_pc\/course_pc_detail\/(?:video|audio)\/[\w-]+\/?$/;
  const WRAPPER = ".tabs-item__wrapper";
  const COURSE_TABS = `.content_switch_tab .tabs ${WRAPPER}, .course_base_layout .tabs ${WRAPPER}`;
  const ITEM = ".tabs-item";
  const SELECTED = ".current-tabs, [aria-selected='true']";
  const label = el => el.textContent.trim();

  function findTabs(wrapper) {
    const items = [...wrapper.children].filter(el => el.matches(ITEM));
    const details = items.find(el => ["详情", "课程详情"].includes(label(el)));
    const catalog = items.find(el => ["目录", "课程目录"].includes(label(el)));
    return details && catalog ? { details, catalog } : null;
  }

  function createCourseCatalogTabController() {
    let started = false, queued = false, lesson = "", manual = false, attempted = null, observer;
    function syncRoute() {
      const path = location.pathname;
      const next = MEDIA.test(path) ? path.replace(/\/$/, "") : "";
      if (next === lesson) return;
      lesson = next;
      manual = false;
      attempted = null;
      observer.disconnect();
      if (lesson) observer.observe(document.documentElement, {
        childList: true, subtree: true, attributes: true, characterData: true,
        attributeFilter: ["class", "aria-selected", "aria-disabled", "disabled", "hidden"],
      });
    }
    function update() {
      queued = false;
      if (!started) return;
      syncRoute();
      if (!lesson || manual) return;
      for (const wrapper of document.querySelectorAll(COURSE_TABS)) {
        const tabs = findTabs(wrapper);
        if (!tabs || !wrapper.getClientRects().length) continue;
        const { details, catalog } = tabs;
        if (catalog.matches(SELECTED)) { attempted = null; return; }
        // Only replace the site's default, not another native selection.
        if (!details.matches(SELECTED) || catalog === attempted || catalog.matches(":disabled, [aria-disabled='true'], [hidden]")) return;
        attempted = catalog;
        catalog.click();
        return;
      }
    }
    function schedule() {
      if (!started || queued) return;
      queued = true;
      queueMicrotask(update);
    }
    function onMutation(records) {
      if (manual) return;
      if (records.some(record => (record.target.nodeType === 1 ? record.target : record.target.parentElement)?.closest(WRAPPER) ||
        (record.attributeName === "hidden" && record.target.querySelector(WRAPPER)) ||
        [...record.addedNodes].some(node => node.nodeType === 1 && (node.matches(WRAPPER) || node.querySelector(WRAPPER))))) schedule();
    }
    function onTabIntent(event) {
      if (!event.isTrusted || event.type === "keydown" && !["Enter", " ", "ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
      syncRoute();
      if (!lesson) return;
      const item = event.target.closest?.(ITEM), wrapper = item?.parentElement;
      if (wrapper?.matches(COURSE_TABS) && findTabs(wrapper)) {
        manual = true;
        observer.disconnect();
      }
    }
    function start() {
      if (started || window.top !== window) return;
      started = true;
      observer = new MutationObserver(onMutation);
      document.addEventListener("click", onTabIntent, true);
      document.addEventListener("keydown", onTabIntent, true);
      window.navigation?.addEventListener("currententrychange", schedule);
      window.addEventListener("popstate", schedule);
      window.addEventListener("pageshow", schedule);
      update();
    }
    function stop() {
      if (!started) return;
      started = false;
      observer.disconnect();
      document.removeEventListener("click", onTabIntent, true);
      document.removeEventListener("keydown", onTabIntent, true);
      window.navigation?.removeEventListener("currententrychange", schedule);
      window.removeEventListener("popstate", schedule);
      window.removeEventListener("pageshow", schedule);
      lesson = "";
    }
    return Object.freeze({ start, stop });
  }
  modules.courseCatalogTab = Object.freeze({ createCourseCatalogTabController });
})();
