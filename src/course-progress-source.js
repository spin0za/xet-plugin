(() => {
  // Runs in MAIN with the native catalog and read APIs. Page type is only an
  // entry guard; the mounted catalog decides whether this adapter applies.
  function installCourseProgress(expectedPath, expectedUrl) {
    const STATE = "__xetCourseProgress", STOP = "xet:course-progress-stop", REVISION = 11;
    const ROUTE = /^\/p\/t_pc\/course_pc_detail\/(camp_pro|video|audio|document|image_text|camp|member|column|big_column)\/([\w-]+)\/?$/;
    const COURSE = /^(?:course_|c_)[\w-]+$/;
    const match = location.pathname.match(ROUTE), url = new URL(location.href);
    let requested;
    try { requested = new URL(expectedUrl); } catch { return { ok: false, reason: "route" }; }
    if (!match || location.pathname !== expectedPath || requested.origin !== url.origin ||
        requested.pathname !== url.pathname || requested.search !== url.search) return { ok: false, reason: "route" };
    const rootElement = () => document.querySelector("#app") || document.querySelector(".camp_pro");
    const root = rootElement()?.__vue__;
    const contextKey = () => {
      const current = new URL(location.href), route = current.pathname.match(ROUTE);
      if (!route) return null;
      const family = ["video", "audio", "document", "image_text"].includes(route[1]) ? "content" : current.pathname;
      return JSON.stringify([family, ...["parent_pro_id", "pro_id", "product_id", "content_app_id", "community_id", "type", "resType", "sub_course_id"]
        .map(key => current.searchParams.get(key))]);
    };
    const context = contextKey();
    function declaredCourse() {
      const current = new URL(location.href), route = current.pathname.match(ROUTE);
      return current.searchParams.get("parent_pro_id") || current.searchParams.get("pro_id") ||
        current.searchParams.get("product_id") || (route?.[1] === "camp_pro" ? route[2] : null);
    }
    function descendants(v) {
      const result = [], queue = v ? [v] : [], seen = new Set();
      for (let i = 0; i < queue.length; i++) {
        const item = queue[i];
        if (!item || seen.has(item)) continue;
        seen.add(item); result.push(item); queue.push(...(item.$children || []));
      }
      return result;
    }
    const tree = descendants(root);
    const candidates = tree.filter(v => v.$options?.name === "CampProCatalog" && !v._isDestroyed);
    const matches = candidates.map(catalog => {
      const owner = tree.find(v => v.$refs?.CampProCatalog === catalog && typeof v.reload === "function");
      const outer = tree.find(v => v.$refs?.courseContentCatalog === owner && typeof v.onCatalogRefresh === "function");
      const info = owner?.courseInfo || outer?.courseInformation;
      if (!COURSE.test(catalog.courseId || "") || info && (info.resource_type !== 50 || info.resource_id !== catalog.courseId) ||
          declaredCourse() && declaredCourse() !== catalog.courseId || !info && !declaredCourse()) return null;
      return { catalog, owner, outer };
    }).filter(Boolean);
    if (matches.length !== 1) {
      window[STATE]?.stop();
      const otherCatalog = tree.some(v => ["MemberCatalog", "ColumnCatalog", "BigColumnCatalog", "CampCatalog"].includes(v.$options?.name) ||
        v.$options?.name === "CourseContentCatalog" && [5, 6, 8, 25].includes(v.courseInfo?.resource_type));
      return { ok: false, reason: !candidates.length && otherCatalog ? "unsupported-catalog" : "not-ready" };
    }
    const { catalog, owner, outer } = matches[0], course = catalog.courseId;
    if (catalog.isQuanzi) {
      window[STATE]?.stop();
      return { ok: false, reason: "unsupported-catalog" };
    }
    if (!catalog || !owner || !catalog.apiMap || typeof catalog.apiMap.getList !== "function" ||
        typeof catalog.apiMap.getLearnResource !== "function" || !Array.isArray(catalog.chapterList)) {
      return { ok: false, reason: "not-ready" };
    }
    const base = tree.find(v => v.$options?.name === "CourseBaseLayout");
    const permissions = () => JSON.stringify([catalog.appId, catalog.isPermission, catalog.isAvailable, catalog.isQuanzi, catalog.community_id,
      owner.isHasPermission, owner.isNeedMsgCollect, owner.courseInfo?.goods_status,
      outer?.isPermission, outer?.shouldCollect, outer?.isSubscribe, base?.userId,
      owner.courseInfo?.resource_type, owner.courseInfo?.resource_id]);
    const permissionKey = permissions();
    let state = window[STATE];
    const same = state?.active && state.adapterVersion === 2 && state.patchRevision === REVISION && state.owner === owner && state.catalog === catalog &&
      state.root === root && state.context === context;
    const verified = same && state.verifyPermissions();
    if (same && !verified && !state.nativeReloaded) return { ok: false, reason: "permissions-changed" };
    if (verified && owner.reload === state.reload) {
      state.path = expectedPath;
      state.syncNativeLocations();
      state.syncLessonJump();
      state.tickCountdowns();
      if (state.progressPending) void state.refresh("progress");
      return { ok: true };
    }
    state?.stop();
    const original = owner.reload;
    const live = () => state.active && contextKey() === context && rootElement()?.__vue__ === root && !catalog._isDestroyed &&
      catalog.courseId === course && owner.$refs?.CampProCatalog === catalog && (!declaredCourse() || declaredCourse() === course);
    let awaitingInitialAccess = (catalog.isPermission !== true || catalog.isAvailable !== true) &&
      (catalog.isFirstRequest === false || catalog.isListLoading === true || !catalog.chapterList.length);
    function verifyPermissions() {
      if (!live()) return false;
      const current = permissions();
      if (current === state.permissionKey) return true;
      // Native initial catalog loading can fill in these two flags after the
      // adapter mounts. Accept its loaded, granted directory once, but not an
      // account, owner permission, or later directory access change.
      if (!awaitingInitialAccess || catalog.isPermission !== true || catalog.isAvailable !== true ||
          catalog.isListLoading || !catalog.chapterList.length) return false;
      const initial = JSON.parse(state.permissionKey);
      initial[1] = initial[2] = true;
      if (JSON.stringify(initial) !== current) return false;
      awaitingInitialAccess = false;
      state.permissionKey = current;
      return true;
    }
    const safe = verifyPermissions;
    const mediaLesson = () => /\/(?:video|audio)\/[\w-]+\/?$/.test(location.pathname);
    const searching = () => Boolean(catalog.isSearchShow || outer?.isSearchActive);
    const set = (object, key, value) => {
      if (object[key] === value) return;
      if (typeof catalog.$set === "function") catalog.$set(object, key, value);
      else object[key] = value;
    };
    async function bounded(task) {
      let timer;
      try {
        return await Promise.race([task, new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error("timeout")), 15_000);
        })]);
      } finally { clearTimeout(timer); }
    }
    function data(result) {
      if (result?.code !== 0 || !result.data || typeof result.data !== "object") throw new Error("response");
      return result.data;
    }
    async function progress(signal) {
      const response = await fetch("/xe.course.business.e_course.learning_resource_progress.get/1.0.0", {
        method: "POST", credentials: "same-origin", redirect: "error", signal,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ app_id: catalog.appId, course_id: catalog.courseId }),
      });
      if (!response.ok) throw new Error("http");
      return data(await response.json());
    }
    function groups() {
      const result = [{ vm: catalog, rows: catalog.chapterList, pid: catalog.currentItemPid,
        size: catalog.catalogPageSize, order: catalog.order_status, sub: catalog.currentSubCourse,
        rights: Number(catalog.isOnlyShowWithRightsValue), field: "chapterList" }];
      for (const vm of descendants(catalog)) {
        if (!Array.isArray(vm.chapterChildren) || !vm.chapterChildren.length || !vm.chapterItem?.chapter_id) continue;
        result.push({ vm, rows: vm.chapterChildren, pid: vm.chapterItem.chapter_id,
          size: vm.catalogPageSize, order: vm.catalogOrder, sub: vm.subCourseId,
          rights: Number(vm.isOnlyShowWithRights), field: "chapterChildren" });
      }
      return result.filter(g => g.rows.length && Number.isInteger(g.size) && g.size > 0);
    }
    function groupLive(g) {
      const vm = g.vm;
      return !vm._isDestroyed && vm[g.field] === g.rows &&
        (vm === catalog ? vm.currentItemPid === g.pid && vm.order_status === g.order &&
          vm.currentSubCourse === g.sub && Number(vm.isOnlyShowWithRightsValue) === g.rights
          : vm.chapterItem?.chapter_id === g.pid && vm.catalogOrder === g.order &&
            vm.subCourseId === g.sub && Number(vm.isOnlyShowWithRights) === g.rights);
    }

    // Chapter opening is user-initiated. A native startup highlight, quiet
    // progress refresh, or return to the tab must never move the directory.
    let chapterJump = null;
    const cancelChapterJump = () => { chapterJump?.controller.abort(); chapterJump = null; };
    const expanded = id => Array.isArray(catalog.activeNames) && catalog.activeNames.includes(id);
    const completed = row => row?.study_status === 2;
    // Unlike the quiet refresh, chapter navigation starts after a native
    // click. Vue can populate the catalog's access props after installation.
    const chapterAvailable = vm => live() && !searching() && catalog.isPermission === true && catalog.isAvailable === true &&
      vm?.isPermission === true && vm.isAvailable === true;
    function chapterFor(el) {
      const wrapper = el?.closest(".chapter_item_box");
      if (!wrapper || !catalog.$el?.contains(wrapper)) return null;
      return descendants(catalog).find(v => v.$el === wrapper && v.chapterItem?.chapter_id && Array.isArray(v.chapterChildren));
    }
    function jumpLive(job) {
      const { vm, id } = job;
      return chapterJump === job && chapterAvailable(vm) && permissions() === job.permissions && document.visibilityState === "visible" &&
        location.href === job.url && vm.$el?.isConnected && !vm._isDestroyed && vm.chapterItem?.chapter_id === id &&
        vm.catalogOrder === job.order && vm.subCourseId === job.sub && vm.isOnlyShowWithRights === job.rights &&
        (!job.opened || expanded(id)) && performance.now() < job.deadline;
    }
    function nextPaint(signal) {
      return new Promise(resolve => {
        if (signal.aborted) { resolve(); return; }
        const frame = requestAnimationFrame(finish);
        function finish() {
          cancelAnimationFrame(frame); signal.removeEventListener("abort", finish); resolve();
        }
        signal.addEventListener("abort", finish, { once: true });
      });
    }
    async function waitForChapter(job, test) {
      while (jumpLive(job)) {
        const result = test();
        if (result) return result;
        await nextPaint(job.controller.signal);
      }
      return null;
    }
    async function loadChapterPage(vm, backwards) {
      const step = backwards ? vm.lastPageLoadFn : vm.nextPageLoadFn, load = vm.loadCourseCatalogInfo;
      if (typeof step !== "function" || typeof load !== "function") return false;
      const fields = ["catalogPage", "lastPageSize", "nextPageSize", "isLoading", "lastPageLoadStatus", "nextPageLoadStatus"];
      const before = fields.map(k => vm[k]), rows = vm.chapterChildren, length = rows.length;
      let pending;
      const capture = function(...args) {
        pending = Promise.resolve(load.apply(this, args));
        return pending;
      };
      try {
        // The native page step doesn't return the loader's promise. Capture
        // only this synchronous call; keep Vue's own paging and DOM updates.
        vm.loadCourseCatalogInfo = capture;
        try { step.call(vm); } finally { if (vm.loadCourseCatalogInfo === capture) vm.loadCourseCatalogInfo = load; }
        if (!pending) return false;
        await pending;
        return vm.chapterChildren.length > length;
      } catch {
        // A failed native read may leave its paging flags in "loading".
        // Only undo our step if no native rows were replaced or inserted.
        if (!vm._isDestroyed && vm.chapterChildren === rows && rows.length === length) fields.forEach((k, i) => { vm[k] = before[i]; });
        return false;
      }
    }
    async function jumpToCompleted(job) {
      const { vm, id } = job;
      if (!await waitForChapter(job, () => {
        if (!expanded(id)) return false;
        job.opened = true;
        return !vm.isLoading && (vm.chapterChildren.length > 0 || vm.listStatus === "none");
      })) return;
      let target;
      // A chapter can already be mounted around the native last-study page.
      // Use the existing pages, and ask for only missing pages of this chapter.
      for (let steps = 0; steps <= 8 && jumpLive(job); steps++) {
        const rows = vm.chapterChildren;
        if (!rows.length) return;
        const preferred = (mediaLesson() ? state.latestStudyResourceId : null) ?? catalog.lastStudyResourceId;
        target = rows.find(row => preferred && row.chapter_id === preferred && completed(row));
        if (target) break;
        const first = Number(vm.lastPageSize), last = Number(vm.nextPageSize), total = Number(vm.catalogListTotalSize);
        if (first === 1 && last >= total && total > 0 || rows.length >= Number(vm.chapterItem.section_num || Infinity)) {
          target = job.order === "desc" ? rows.find(completed) : rows.findLast(completed);
          break;
        }
        if (steps === 8 || vm.isLoading || !Number.isInteger(first) || !Number.isInteger(last) || !Number.isInteger(total) ||
            first < 1 || last < first || last > total || !(last < total || first > 1) ||
            !await loadChapterPage(vm, last === total)) return;
      }
      if (!target) return;
      const ready = await waitForChapter(job, () => {
        const list = vm.$refs?.infiniteList;
        const item = descendants(vm).find(child => child.sectionItem?.chapter_id === target.chapter_id)?.$el;
        if (!list?.clientHeight || !item?.getBoundingClientRect || !list.contains(item)) return false;
        if (!list.getBoundingClientRect().height || !item.getBoundingClientRect().height) return false;
        return { list, item };
      });
      if (!ready || !jumpLive(job)) return;
      const { list, item } = ready;
      const box = list.getBoundingClientRect(), scale = box.height / (list.offsetHeight || list.clientHeight);
      const desired = list.scrollTop + (item.getBoundingClientRect().top - box.top) / scale - list.clientTop - 8;
      list.scrollTo({ top: Math.max(0, Math.min(desired, list.scrollHeight - list.clientHeight)), behavior: "instant" });
      // Inner scrolling doesn't need to wait for the accordion's clip height.
      // Only the outer reveal waits until the row isn't clipped by the wrap.
      const reveal = await waitForChapter(job, () => {
        if (!list.isConnected || !item.isConnected) return null;
        const wrap = list.closest(".el-collapse-item__wrap")?.getBoundingClientRect();
        const row = item.getBoundingClientRect();
        return !wrap || row.top >= wrap.top - 1 && row.bottom <= wrap.bottom + 1;
      });
      if (reveal && jumpLive(job)) item.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "instant" });
    }
    function chapterClick(event) {
      const activation = event.type === "keyup" ? ["Enter", " "].includes(event.key) : event.button === 0;
      if (!event.isTrusted || !activation || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || !live() || searching()) return;
      const header = event.target.closest?.(".el-collapse-item__header");
      const vm = chapterFor(header);
      if (!vm) return;
      cancelChapterJump();
      const id = vm.chapterItem.chapter_id;
      if (expanded(id) || !chapterAvailable(vm)) return;
      const job = { vm, id, url: location.href, order: vm.catalogOrder, sub: vm.subCourseId, rights: vm.isOnlyShowWithRights,
        permissions: permissions(), opened: false, controller: new AbortController(), deadline: performance.now() + 12_000 };
      chapterJump = job;
      void (async () => {
        // The capture handler only observes intent; let the native click and
        // its Vue watcher perform the actual chapter opening first.
        try { await nextPaint(job.controller.signal); await jumpToCompleted(job); }
        catch { /* An unavailable catalog must continue to behave natively. */ }
        finally { if (chapterJump === job) cancelChapterJump(); }
      })();
    }
    function chapterWheel(event) {
      if (!event.isTrusted || !event.cancelable || event.defaultPrevented || event.deltaY >= 0 ||
          Math.abs(event.deltaX) >= Math.abs(event.deltaY) || event.ctrlKey || event.metaKey || event.shiftKey || !live()) return;
      const list = event.target.closest?.(".infinite-list");
      if (!list?.clientHeight || list.scrollTop > 1 || list.scrollHeight <= list.clientHeight + 1) return;
      const vm = chapterFor(list);
      if (!chapterAvailable(vm) || vm.$refs?.infiniteList !== list || !expanded(vm.chapterItem.chapter_id)) return;
      // A scroll-based native pager won't receive another scroll event at
      // exactly scrollTop=0. Load the earlier page before leaving the chapter.
      if (Number(vm.lastPageSize) > 1) {
        event.preventDefault();
        if (!vm.isLoading && vm.lastPageLoadStatus !== "loading") void loadChapterPage(vm, true);
        return;
      }
      let outer = document.scrollingElement;
      for (let el = list.parentElement; el && el !== outer; el = el.parentElement) {
        if (el.scrollTop > 1 && ["auto", "scroll", "overlay"].includes(getComputedStyle(el).overflowY)) { outer = el; break; }
      }
      if (!outer || outer.scrollTop <= 1) return;
      // Skip the accordion's programmatic-only overflow:hidden wrapper.
      // Prevent wheel chaining for this event only, so it isn't applied twice.
      event.preventDefault();
      const unit = event.deltaMode === 1 ? parseFloat(getComputedStyle(list).lineHeight) || 16 : event.deltaMode === 2 ? outer.clientHeight : 1;
      outer.scrollBy({ top: event.deltaY * unit, behavior: "instant" });
    }
    function chapterKeyIntent(event) {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ", "Escape"].includes(event.key)) cancelChapterJump();
    }
    function chapterVisibility() { if (document.visibilityState !== "visible") cancelChapterJump(); }

    // A user-selected lesson can open a new document (notably audio). Carry
    // just the intended row in the tab, then wait for the native catalog to
    // render it. Never use the playback/progress notification as intent.
    const lessonMark = "xet:catalog-lesson-click", lessonTTL = 30_000;
    let lessonMemory = null, lessonJump = null, playerClick = null;
    function readLessonMark() {
      try { return sessionStorage.getItem(lessonMark) || lessonMemory; } catch { return lessonMemory; }
    }
    function writeLessonMark(raw) {
      lessonMemory = raw;
      try { if (raw) sessionStorage.setItem(lessonMark, raw); else sessionStorage.removeItem(lessonMark); } catch { /* Same-document fallback. */ }
    }
    function cancelLessonJump(raw = readLessonMark()) {
      lessonJump?.abort(); lessonJump = null;
      if (raw && readLessonMark() === raw) writeLessonMark(null);
    }
    function markLesson(from, id) {
      cancelLessonJump();
      writeLessonMark(JSON.stringify({ course, from, id, expires: Date.now() + lessonTTL }));
    }
    function isNextPromptAction(target) {
      const next = /^(?:(?:立即)?(?:跳转(?:到|至)?|进入|播放|学习))?下(?:一)?(?:个)?(?:小节|节|课)(?:课程)?$/;
      const clean = value => value?.replace(/[\s：:。！!？?›»→]/g, "") || "";
      const label = el => clean(el?.getAttribute("aria-label") || el?.textContent);
      const button = target?.closest?.("button, a, [role='button']") || target;
      const action = label(button);
      if (next.test(action) || next.test(label(target?.parentElement))) return true;
      if (!/^(确定|确认|继续|立即(?:跳转|播放|进入)|跳转)$/.test(action)) return false;
      const prompt = /(?:跳转(?:到|至)?|进入|播放)下(?:一)?(?:个)?(?:小节|节|课)/;
      const dialog = button.closest("[role='dialog'], [role='alertdialog'], .el-message-box, .el-dialog, .ss-dialog, .ss-message-box");
      if (dialog && prompt.test(label(dialog))) return true;
      for (let el = button.parentElement, depth = 0; el && depth < 4; el = el.parentElement, depth++) {
        const text = label(el);
        if (text.length <= 150 && prompt.test(text)) return true;
      }
      return false;
    }
    function onLessonClick(event) {
      if (!live() || !event.isTrusted || event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
      playerClick = null;
      const row = event.target.closest?.(".section_item_box");
      const from = location.pathname.replace(/\/$/, "");
      if (!row || !catalog.$el?.contains(row)) {
        if (!mediaLesson() || !window.navigation) return;
        // A button can call the native router without exposing an href. A
        // navigation during this exact trusted event dispatch is explicit;
        // only a recognizable next-prompt action may also settle async.
        const click = { event, from, anchor: event.target.closest?.("a[href]"),
          until: isNextPromptAction(event.target) ? performance.now() + 5000 : 0 };
        playerClick = click;
        setTimeout(() => { if (playerClick === click) { click.event = null; if (!click.until) playerClick = null; } }, 0);
        return;
      }
      const vm = row.__vue__?.sectionItem && row.__vue__.$el === row ? row.__vue__ :
        descendants(catalog).find(child => child.$el === row && child.sectionItem);
      const id = vm?.sectionItem?.chapter_id;
      if (!/^[\w-]+$/.test(id || "")) return;
      if (!mediaLesson() || from.split("/").at(-1) !== id) markLesson(from, id);
      else cancelLessonJump();
    }
    function onPlayerNavigate(event) {
      const click = playerClick;
      if (!click || !event.isTrusted || !live() || click.from !== location.pathname.replace(/\/$/, "")) return;
      const duringClick = Boolean(click.event?.eventPhase);
      const byLink = click.anchor && event.userInitiated && event.sourceElement === click.anchor;
      if (!duringClick && !byLink && !(click.until > performance.now())) { playerClick = null; return; }
      if (event.navigationType !== "push" && event.navigationType !== "replace" || event.downloadRequest != null || event.formData) {
        playerClick = null; return;
      }
      const dest = new URL(event.destination.url), match = dest.pathname.match(ROUTE);
      if (dest.origin === location.origin && dest.pathname.replace(/\/$/, "") === click.from) return;
      playerClick = null;
      const destCourse = dest.searchParams.get("parent_pro_id") || dest.searchParams.get("pro_id") || dest.searchParams.get("product_id");
      if (dest.origin !== location.origin || !["audio", "video"].includes(match?.[1]) || match[2] === click.from.split("/").at(-1) ||
          destCourse && destCourse !== course) return;
      markLesson(click.from, match[2]);
    }
    function keepLessonVisible(box, row) {
      if (!box?.contains(row) || box.scrollHeight <= box.clientHeight + 1) return;
      const rect = box.getBoundingClientRect(), item = row.getBoundingClientRect();
      const scale = rect.height / box.offsetHeight;
      if (!scale) return;
      const top = rect.top + box.clientTop * scale, bottom = top + box.clientHeight * scale;
      const delta = item.top < top - 1 ? item.top - top : item.bottom > bottom + 1 ? item.bottom - bottom : 0;
      if (delta) box.scrollTo({ top: box.scrollTop + delta / scale, behavior: "instant" });
    }
    function syncLessonJump() {
      if (lessonJump || !live() || document.visibilityState !== "visible") return;
      const raw = readLessonMark();
      if (!raw) return;
      let mark;
      try { mark = JSON.parse(raw); } catch { /* Discard invalid session data. */ }
      const path = location.pathname.replace(/\/$/, "");
      const target = mark && mediaLesson() && path.split("/").at(-1) === mark.id;
      if (!mark || mark.course !== course || !(mark.expires > Date.now()) || !target && mark.from !== path) {
        cancelLessonJump(raw); return;
      }
      if (!target || mark.from === path) return;
      const controller = new AbortController(); lessonJump = controller;
      void (async () => {
        let previous;
        try {
          while (!controller.signal.aborted && live() && location.pathname.replace(/\/$/, "") === path && Date.now() < mark.expires) {
            await nextPaint(controller.signal);
            if (controller.signal.aborted || !live() || location.pathname.replace(/\/$/, "") !== path) break;
            const video = window.__xetVideoNavigation;
            if (catalog.isListLoading || searching() || document.visibilityState !== "visible" ||
                video?.active && (video.loading || video.hidden)) { previous = null; continue; }
            const row = descendants(catalog).find(vm => vm.sectionItem?.chapter_id === mark.id && !vm._isDestroyed)?.$el;
            const list = row?.closest(".infinite-list");
            const wrapper = list?.closest(".el-collapse-item__wrap");
            if (!row?.isConnected || !row.getBoundingClientRect().height || list && !list.clientHeight ||
                wrapper && wrapper.getBoundingClientRect().bottom + 1 < list.getBoundingClientRect().bottom) { previous = null; continue; }
            // Wait for the same rendered row over two frames, after native
            // mounting and the local video player's scroll restoration.
            if (previous !== row) { previous = row; continue; }
            keepLessonVisible(list, row);
            const outerBox = catalog.$refs?.catalogBox;
            if (outerBox !== list) keepLessonVisible(outerBox, row);
            break;
          }
        } catch { /* Navigation and playback remain native if the shape changes. */ }
        finally { if (lessonJump === controller) cancelLessonJump(raw); }
      })();
    }
    function lessonInput(event) { if (event.isTrusted) { playerClick = null; cancelLessonJump(); } }
    function lessonKey(event) {
      if (["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " ", "Escape"].includes(event.key)) lessonInput(event);
    }

    // Native media catalog loads also position both panes independently of
    // reloadSwitch. In particular a child emits scrollLocationToList even
    // when its own auto-position flag is false. Gate these two native helpers,
    // not scrollTop or the separate native previous-page scroll compensation.
    const locationGuards = new Map(), locationConstructors = new Map(), locationListeners = new Map();
    function ownsChapter(vm) {
      for (let parent = vm?.$parent; parent; parent = parent.$parent) if (parent === catalog) return vm;
      return null;
    }
    function stopLocationObserver(vm) {
      const observer = vm.scrollLocationObser;
      if (typeof observer?.disconnect !== "function") return;
      observer.disconnect();
      if (vm.scrollLocationObser === observer) vm.scrollLocationObser = null;
    }
    function guardNativeLocation(object, key, ownerOf) {
      const original = object?.[key];
      if (typeof original !== "function") return null;
      const wrapped = function(...args) {
        const vm = mediaLesson() && live() && ownerOf(this);
        if (vm) { stopLocationObserver(vm); return; }
        return original.apply(this, args);
      };
      object[key] = wrapped;
      return { original, wrapped, undo() { if (object[key] === wrapped) object[key] = original; } };
    }
    function syncNativeLocations() {
      if (!live() || !mediaLesson()) return;
      if (!locationGuards.has(catalog)) locationGuards.set(catalog, guardNativeLocation(catalog, "scrollLocationToList", () => catalog));
      const rootGuard = locationGuards.get(catalog);
      if (rootGuard) stopLocationObserver(catalog);
      const chapters = new Set(descendants(catalog).filter(vm => vm.chapterItem?.chapter_id &&
        Array.isArray(vm.chapterChildren) && !vm._isDestroyed));
      for (const [vm, guard] of locationGuards) if (vm !== catalog && !chapters.has(vm)) { guard?.undo(); locationGuards.delete(vm); }
      for (const [listener, record] of locationListeners) if (!chapters.has(record.vm)) { record.undo(); locationListeners.delete(listener); }
      for (const vm of chapters) {
        if (!locationGuards.has(vm)) locationGuards.set(vm, guardNativeLocation(vm, "scrollLocationToItem", ownsChapter));
        if (locationGuards.get(vm)) stopLocationObserver(vm);
        const methods = vm.constructor?.options?.methods;
        if (methods && !locationConstructors.has(methods)) {
          locationConstructors.set(methods, guardNativeLocation(methods, "scrollLocationToItem", ownsChapter));
        }
        // Vue 2's mounted child listener holds an invoker for the earlier
        // bound method. Update only that exact callback, not the event bus.
        const listener = vm.$listeners?.scrollLocationToList;
        if (rootGuard && (listener?.fns === rootGuard.original || listener?.fns === rootGuard.wrapped) && !locationListeners.has(listener)) {
          listener.fns = rootGuard.wrapped;
          locationListeners.set(listener, { vm, undo() { if (listener.fns === rootGuard.wrapped) listener.fns = rootGuard.original; } });
        }
      }
    }
    // Native descText is a cached Vue computed value: Date.now() alone cannot
    // invalidate it. Refresh just that section's label, not the catalog tree.
    const countdowns = new Map();
    function scheduledTime(value) {
      if (typeof value !== "string") return null;
      // The catalog supplies Beijing wall time, without a timezone. Explicit
      // fixed-offset epoch parsing also works on our Chrome 119 minimum (no
      // Temporal/polyfill or locale-dependent calendar arithmetic required).
      const stamp = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(value) ? value.replace(" ", "T") + "+08:00" :
        /^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:\d\d)$/i.test(value) ? value : "";
      const epoch = stamp ? Date.parse(stamp) : NaN;
      return Number.isFinite(epoch) ? epoch : null;
    }
    function updateLabel(v, watcher) {
      const previous = v.descText;
      watcher.update(); // Lazy computed watcher: mark dirty, do not rerender parents.
      if (previous !== v.descText) v.$forceUpdate();
    }
    function restoreCountdown(v, r) {
      if (v.getTimeDifference === r.format) v.getTimeDifference = r.original;
      if (!v._isDestroyed) updateLabel(v, r.watcher);
      countdowns.delete(v);
    }
    function tickCountdowns() {
      clearTimeout(state.countdownTimer);
      if (!live()) { state.stop(); return; }
      if (document.visibilityState !== "visible") return;
      const mounted = new Set(descendants(catalog));
      for (const [v, r] of countdowns) {
        if (!mounted.has(v) || v._isDestroyed || v._computedWatchers?.descText !== r.watcher) restoreCountdown(v, r);
      }
      let delay = 60_000;
      for (const v of mounted) {
        const row = v.sectionItem, watcher = v._computedWatchers?.descText;
        if (v._isDestroyed || row?.resource_type !== 4 || row.alive_status !== 0 || scheduledTime(row.alive_start_time) === null ||
            !watcher?.lazy || typeof watcher.update !== "function" || typeof v.$forceUpdate !== "function" ||
            typeof v.getTimeDifference !== "function") continue;
        if (!countdowns.has(v)) {
          const original = v.getTimeDifference;
          const format = function(from, until, ...args) {
            const item = this.sectionItem, epoch = scheduledTime(item?.alive_start_time);
            return original.call(this, from, state.active && live() && item?.resource_type === 4 &&
              item.alive_status === 0 && until === item.alive_start_time && epoch !== null ? new Date(epoch) : until, ...args);
          };
          countdowns.set(v, { original, format, watcher }); v.getTimeDifference = format;
        }
        updateLabel(v, watcher);
        // Align with the next displayed minute, but always derive remaining
        // time from the deadline. A throttled timer or OS sleep cannot drift.
        const left = scheduledTime(row.alive_start_time) - Date.now();
        if (left > 0) delay = Math.min(delay, left % 60_000 + 25);
        // Do not invent a live status when the scheduled time passes. Only
        // the read API may say that the broadcast actually started/ended.
      }
      state.countdownTimer = setTimeout(tickCountdowns, Math.max(250, delay));
    }
    function countdownVisible() { tickCountdowns(); }
    function refresh(reason = "visibility") {
      if (!safe()) return Promise.resolve();
      if (searching() || state.work) {
        if (reason === "progress") state.progressPending = true;
        return state.work || Promise.resolve();
      }
      state.progressPending = false;
      const epoch = state.epoch, sub = catalog.currentSubCourse, order = catalog.order_status,
        rights = catalog.isOnlyShowWithRightsValue;
      const controller = new AbortController(); state.controller = controller;
      const valid = () => safe() && !searching() && state.epoch === epoch && catalog.currentSubCourse === sub &&
        catalog.order_status === order && catalog.isOnlyShowWithRightsValue === rights;
      state.work = (async () => {
        let failures = 0;
        const jobs = [];
        for (const g of groups()) {
          const first = Number(g.vm.lastPageSize), last = Number(g.vm.nextPageSize);
          // Read only pages the user already loaded. Never crawl the course.
          if (!Number.isInteger(first) || !Number.isInteger(last) || first < 1 || last < first ||
              last - first > Math.ceil(g.rows.length / g.size)) continue;
          for (let page = first; page <= last; page++) jobs.push(async () => {
            const params = { app_id: catalog.appId, course_id: catalog.courseId, p_id: g.pid,
              page, page_size: g.size, order: g.order, sub_course_id: g.sub,
              resource_id: "", is_display_auth_sections: g.rights };
            if (catalog.community_id) params.community_id = catalog.community_id;
            const fresh = data(await bounded(catalog.apiMap.getList(params)));
            if (!Array.isArray(fresh.list)) throw new Error("list");
            if (!valid() || !groupLive(g)) return;
            const booleanField = value => typeof value === "boolean" || value === 0 || value === 1;
            if (g.vm === catalog && booleanField(fresh.available) &&
                (typeof catalog.isPermission === "boolean" && Boolean(fresh.available) !== catalog.isPermission ||
                 booleanField(fresh.subscribe) && typeof catalog.isAvailable === "boolean" &&
                 Boolean(fresh.available && fresh.subscribe) !== catalog.isAvailable)) {
              state.epoch++; state.progressPending = false; state.nativeReloaded = true;
              state.lastResult = { ok: true, failures: 0, reason: "permissions", native: true };
              // The server changed access even if the page has not noticed.
              // Reuse native catalog validation, never reload the reading pane.
              original.call(owner);
              return;
            }
            const byId = new Map(fresh.list.filter(q => typeof q?.chapter_id === "string").map(q => [q.chapter_id, q]));
            for (const row of g.rows) {
              const newer = byId.get(row.chapter_id);
              if (!newer) continue;
              for (const key of ["study_status", "learn_progress", "unlock_state"]) {
                const value = newer[key];
                if (typeof value !== "number" || !Number.isFinite(value)) continue;
                if (key === "study_status" && ![0, 1, 2].includes(value) ||
                    key === "learn_progress" && (value < 0 || value > 100) ||
                    key === "unlock_state" && ![0, 1].includes(value)) continue;
                set(row, key, value);
              }
              if (typeof newer.unlock_date === "string") set(row, "unlock_date", newer.unlock_date);
              if (row.resource_type === 4) {
                if ([0, 1, 2, 3].includes(newer.alive_status)) set(row, "alive_status", newer.alive_status);
                if (scheduledTime(newer.alive_start_time) !== null) set(row, "alive_start_time", newer.alive_start_time);
              }
            }
          });
        }
        if (tree.some(vm => vm.$options?.name === "ContinueStudy" && vm.campProCourseInfo?.course_id === course)) jobs.push(async () => {
          const fresh = await bounded(progress(controller.signal));
          if (!valid() || typeof fresh.progress !== "number" || !Number.isFinite(fresh.progress) ||
              fresh.progress < 0 || fresh.progress > 100) return;
          for (const vm of descendants(root)) {
            if (vm.$options?.name === "ContinueStudy" && vm.campProCourseInfo?.course_id === catalog.courseId) {
              set(vm, "progerss", fresh.progress); // Native component spells it this way.
            }
          }
        });
        jobs.push(async () => {
          const fresh = data(await bounded(catalog.apiMap.getLearnResource({ app_id: catalog.appId, course_id: catalog.courseId })));
          if (!valid() || typeof fresh.resource_id !== "string") return;
          state.latestStudyResourceId = fresh.resource_id;
          // In the player, lastStudyResourceId / lastStudyPId also name the
          // native scroll targets. Leave the current lesson's targets alone;
          // only a manually opened chapter consumes the newly read ID.
          if (mediaLesson()) return;
          const last = {};
          const lastKeys = ["resource_id", "resource_type", "jump_url", "last_learn_course_name", "sub_course_id"];
          for (const key of lastKeys) {
            if (["string", "number"].includes(typeof fresh[key])) last[key] = fresh[key];
          }
          // A fresh but identical object would still invalidate native Vue
          // descendants on every tab return. Keep its identity when unchanged.
          const previous = catalog.lastStudyData;
          if (!previous || lastKeys.some(key => previous[key] !== last[key])) set(catalog, "lastStudyData", last);
          set(catalog, "lastStudyResourceId", fresh.resource_id);
          const row = groups().flatMap(g => g.rows).find(q => q.chapter_id === fresh.resource_id);
          if (row && typeof row.p_id === "string") set(catalog, "lastStudyPId", row.p_id);
        });
        let next = 0;
        await Promise.all(Array.from({ length: Math.min(4, jobs.length) }, async () => {
          while (next < jobs.length && valid()) {
            const job = jobs[next++];
            try { await job(); } catch { failures++; }
          }
        }));
        if (valid()) state.lastResult = { ok: failures === 0, failures, reason };
      })();
      const work = state.work;
      void (async () => {
        try { await work; } finally {
          controller.abort();
          if (state.work === work) { state.work = null; state.controller = null; }
          if (state.progressPending && safe() && !searching()) void refresh("progress");
        }
      })();
      return work;
    }
    function reload(...args) {
      // CourseContentCatalog.reload is the parent's automatic entry. Native
      // sorting/search/manual operations call CampProCatalog itself instead.
      // A timeout flag cannot identify a deferred visibility callback: timer
      // throttling and intervening tasks can let it outlive that flag. Protect
      // this entry for the mounted course's whole lifetime, reusing the read
      // already started by capture, even if its result arrived before native.
      if (safe()) return state.visibilityWork || refresh();
      if (live() && permissions() !== state.permissionKey) state.nativeReloaded = true;
      state.epoch++;
      return original.apply(this, args);
    }
    function visible() {
      tickCountdowns();
      if (!safe() || document.visibilityState !== "visible") return;
      state.path = location.pathname;
      state.visibilityWork = refresh();
    }
    const restore = [];
    state = { active: true, adapterVersion: 2, patchRevision: REVISION, root, catalog, owner, reload, refresh, tickCountdowns, verifyPermissions, syncNativeLocations, syncLessonJump, path: expectedPath, course, context, permissionKey,
      epoch: 0, work: null, visibilityWork: null, progressPending: false, nativeReloaded: false,
      stop() {
        state.active = false; state.epoch++; state.controller?.abort(); clearTimeout(state.countdownTimer); state.visibilityWork = null;
        if (owner.reload === reload) owner.reload = original;
        document.removeEventListener("visibilitychange", visible, true);
        document.removeEventListener("resume", countdownVisible);
        window.removeEventListener("focus", countdownVisible);
        window.removeEventListener("pageshow", countdownVisible);
        window.removeEventListener(STOP, state.stop);
        for (const undo of restore.splice(0)) undo();
        for (const [v, r] of countdowns) restoreCountdown(v, r);
      } };
    window[STATE] = state; owner.reload = reload;
    syncNativeLocations();
    syncLessonJump();
    restore.push(() => {
      for (const record of locationListeners.values()) record.undo();
      for (const guard of [...locationGuards.values(), ...locationConstructors.values()]) guard?.undo();
      locationListeners.clear(); locationGuards.clear(); locationConstructors.clear();
    });
    const catalogElement = catalog.$el;
    document.addEventListener("click", chapterClick, true);
    document.addEventListener("keyup", chapterClick, true);
    catalogElement?.addEventListener("wheel", chapterWheel, { capture: true, passive: false });
    for (const type of ["pointerdown", "wheel", "touchmove"]) document.addEventListener(type, cancelChapterJump, { capture: true, passive: true });
    document.addEventListener("keydown", chapterKeyIntent, true);
    document.addEventListener("visibilitychange", chapterVisibility);
    document.addEventListener("click", onLessonClick, true);
    document.addEventListener("keydown", lessonKey, true);
    for (const type of ["pointerdown", "wheel", "touchmove"]) document.addEventListener(type, lessonInput, { capture: true, passive: true });
    document.addEventListener("visibilitychange", syncLessonJump);
    window.navigation?.addEventListener("navigate", onPlayerNavigate);
    window.navigation?.addEventListener("currententrychange", syncLessonJump);
    window.addEventListener("popstate", syncLessonJump);
    restore.push(() => {
      cancelChapterJump();
      playerClick = null;
      lessonJump?.abort(); lessonJump = null;
      document.removeEventListener("click", onLessonClick, true);
      document.removeEventListener("keydown", lessonKey, true);
      for (const type of ["pointerdown", "wheel", "touchmove"]) document.removeEventListener(type, lessonInput, true);
      document.removeEventListener("visibilitychange", syncLessonJump);
      window.navigation?.removeEventListener("navigate", onPlayerNavigate);
      window.navigation?.removeEventListener("currententrychange", syncLessonJump);
      window.removeEventListener("popstate", syncLessonJump);
      document.removeEventListener("click", chapterClick, true);
      document.removeEventListener("keyup", chapterClick, true);
      catalogElement?.removeEventListener("wheel", chapterWheel, true);
      for (const type of ["pointerdown", "wheel", "touchmove"]) document.removeEventListener(type, cancelChapterJump, true);
      document.removeEventListener("keydown", chapterKeyIntent, true);
      document.removeEventListener("visibilitychange", chapterVisibility);
    });
    // Native catalogRefresh changes this prop after document/image completion
    // and audio/video progress. Patch only its dedicated user watcher, not the
    // event bus, reporting methods, rendering watcher or manual catalog actions.
    // Production Vue deliberately erases watcher.expression. Identify the
    // native callback from the component's actual watch option instead.
    const option = catalog.$options?.watch?.reloadSwitch;
    const callbacks = (Array.isArray(option) ? option : [option]).map(value => {
      const handler = value && typeof value === "object" ? value.handler : value;
      return typeof handler === "string" ? catalog[handler] : handler;
    }).filter(value => typeof value === "function");
    const watchers = [...new Set([...(catalog._watchers || []), ...(catalog._scope?.effects || [])])]
      .filter(w => w.user && callbacks.includes(w.cb));
    if (watchers.length === 1) {
      const watcher = watchers[0], callback = watcher.cb;
      const quietProgress = function(...args) {
        if (safe()) return refresh("progress");
        if (live() && permissions() !== state.permissionKey) state.nativeReloaded = true;
        state.epoch++;
        return callback.apply(this, args);
      };
      watcher.cb = quietProgress;
      state.progressWatcherPatched = true;
      restore.push(() => { if (watcher.cb === quietProgress) watcher.cb = callback; });
    }
    if (typeof catalog.$watch === "function") restore.push(catalog.$watch(searching, active => {
      if (!active && state.progressPending && safe()) void refresh("progress");
    }));
    if (typeof catalog.$watch === "function") restore.push(catalog.$watch(() => groups().flatMap(g => g.rows)
      .map(row => [row.chapter_id, row.resource_type, row.alive_status, row.alive_start_time].join(":")).join("|"), () => {
      // Wait for newly loaded rows' section components to mount in Vue's
      // current flush. No polling delay and no replacement of native rows.
      void (async () => { await Promise.resolve(); if (state.active) { syncNativeLocations(); tickCountdowns(); } })();
    }));
    if (typeof catalog.$once === "function" && typeof catalog.$off === "function") {
      const detached = () => {
        if (!state.active) return;
        state.stop();
        // Wait only for Vue's current synchronous remount, not the poll's
        // five-second identity recheck, before connecting the replacement.
        void (async () => { await Promise.resolve(); window.dispatchEvent(new Event("xet:course-progress-remount")); })();
      };
      catalog.$once("hook:beforeDestroy", detached);
      restore.push(() => catalog.$off("hook:beforeDestroy", detached));
    }
    document.addEventListener("visibilitychange", visible, true);
    document.addEventListener("resume", countdownVisible);
    window.addEventListener("focus", countdownVisible);
    window.addEventListener("pageshow", countdownVisible);
    window.addEventListener(STOP, state.stop);
    tickCountdowns();
    return { ok: true };
  }

  async function resolve(message, sender, { siteAccess, readSettings }) {
    if (!Number.isInteger(sender.tab?.id) || sender.frameId !== 0 || typeof message.path !== "string" ||
        !/^\/p\/t_pc\/course_pc_detail\/(camp_pro|video|audio|document|image_text|camp|member|column|big_column)\/[\w-]+\/?$/.test(message.path)) return { ok: false };
    const site = siteAccess.siteInfo(sender.url), settings = await readSettings();
    // MessageSender.url may retain the document's initial URL after history
    // navigation. Authorize its origin, then verify the requested live route in
    // MAIN in the exact sender document, including its course identity.
    let url;
    try { url = new URL(message.url); } catch { return { ok: false }; }
    if (!site || url.origin !== site.origin || url.pathname !== message.path || settings.disabledSites.includes(site.origin) ||
        !(await siteAccess.isAuthorized(site.origin))) return { ok: false };
    const target = sender.documentId ? { tabId: sender.tab.id, documentIds: [sender.documentId] }
      : { tabId: sender.tab.id, frameIds: [0] };
    const [result] = await chrome.scripting.executeScript({ target, world: "MAIN", func: installCourseProgress, args: [message.path, url.href] });
    if (sender.documentId && result?.documentId !== sender.documentId) return { ok: false };
    return result?.result || { ok: false };
  }
  globalThis.XetCourseProgressSource = Object.freeze({ installCourseProgress, resolve });
})();
