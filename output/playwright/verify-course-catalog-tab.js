async page => {
  const context = page.context(), origin = "https://catalog-tab.pc.xiaoe-tech.com";
  const worker = context.serviceWorkers().find(w => w.url().endsWith("/src/background.js"));
  if (!worker) throw Error("Load the extension in a fresh isolated MV3 profile");
  const fixture = await context.newPage(), errors = [];
  fixture.on("pageerror", error => errors.push(error.message));
  const base = "/p/t_pc/course_pc_detail/";
  const toggle = disabled => worker.evaluate(({ origin, disabled }) => chrome.storage.local.set({
    disabledSites: disabled ? [origin] : [], keepAliveEnabled: false,
  }), { origin, disabled });
  const selected = (tab, count) => fixture.waitForFunction(({ tab, count }) =>
    document.querySelector(`#native [data-tab='${tab}']`)?.classList.contains("current-tabs") &&
    document.querySelector(`#panel-${tab}`)?.hidden === false &&
    (count == null || window.autoClicks === count), { tab, count }, { timeout: 5000 });
  const html = `<!doctype html><html><body>
    <div id="app"><div class="course_base_layout">
      <div class="course-player-box"><video></video><button id="player-control">播放控件</button></div>
      <div class="content_switch_tab" id="native"></div>
    </div></div>
    <div id="unrelated" class="tabs"><div class="tabs-item__wrapper">
      <button class="tabs-item current-tabs">详情</button><button class="tabs-item">目录</button>
    </div></div>
    <script>
      window.autoClicks = 0;
      window.player = document.querySelector('video');
      window.switchTab = key => {
        for (const tab of document.querySelectorAll('#native .tabs-item')) {
          const active = tab.dataset.tab === key;
          tab.classList.toggle('current-tabs', active);
          tab.setAttribute('aria-selected', active);
          document.querySelector('#panel-' + tab.dataset.tab).hidden = !active;
        }
      };
      window.mountTabs = (initial = 'details', hasCatalog = true) => {
        const tabs = [['details','详情'], ...(hasCatalog ? [['catalog','目录']] : []), ['comments','评论']];
        document.querySelector('#native').innerHTML = '<div class="tabs"><div class="tabs-item__wrapper" role="tablist">' +
          tabs.map(([key, text]) => '<button class="tabs-item" role="tab" data-tab="' + key + '"><span>' + text + '</span></button>').join('') +
          '</div></div>' + tabs.map(([key]) => '<div role="tabpanel" id="panel-' + key + '" hidden></div>').join('');
        for (const button of document.querySelectorAll('#native .tabs-item')) {
          button.onclick = event => {
            if (!event.isTrusted) window.autoClicks++;
            window.switchTab(button.dataset.tab);
          };
        }
        window.switchTab(initial);
      };
    </script></body></html>`;
  const assert = (ok, label) => { if (!ok) throw Error(label); };
  try {
    await toggle(false);
    await fixture.route(`${origin}/**`, route => route.fulfill({ contentType: "text/html; charset=utf-8", body: html }));
    await fixture.goto(origin + base + "video/v_first");
    await fixture.evaluate(() => {
      document.querySelector("#player-control").focus();
      window.mountTabs();
    });
    await selected("catalog", 1);
    assert(await fixture.evaluate(() => document.activeElement.id === "player-control" && document.querySelector("video") === window.player &&
      document.querySelector("#unrelated .current-tabs").textContent === "详情" && window.scrollY === 0),
    "Defaults must not move focus, scroll, replace the player, or select unrelated tabs");

    await fixture.locator("#native [data-tab=comments] span").click();
    await selected("comments", 1);
    await fixture.locator("#native [data-tab=details]").press("Enter");
    await selected("details", 1);
    await fixture.evaluate(() => {
      history.replaceState({}, "", "?product_id=course_fixture#same");
      window.mountTabs();
    });
    await selected("details", 1);

    await fixture.evaluate(path => {
      history.pushState({}, "", path + "audio/a_lesson");
      window.switchTab("catalog");
    }, base);
    await selected("catalog", 1);
    // The same tab component can be reused: a route change can happen before
    // the site's new-lesson reset lands on its default tab.
    await fixture.evaluate(() => window.switchTab("details"));
    await selected("catalog", 2);
    await fixture.evaluate(path => {
      history.pushState({}, "", path + "video/v_next");
      window.mountTabs("details", false);
    }, base);
    await selected("details", 2);
    await fixture.evaluate(() => window.mountTabs());
    await selected("catalog", 3);

    await fixture.evaluate(path => {
      history.pushState({}, "", path + "document/d_outside_scope");
      window.mountTabs();
    }, base);
    await selected("details", 3);
    await toggle(true);
    await fixture.goto(origin + base + "audio/a_disabled");
    await fixture.evaluate(() => window.mountTabs());
    await selected("details", 0);
    await toggle(false);
    await selected("catalog", 1);
    assert(!errors.length, errors.join("; "));
    return { video: true, audio: true, nativePanel: true, delayedMount: true, delayedRouteReset: true,
      manualMouseAndKeyboard: true, sameLessonPreservesChoice: true, unrelatedTabsAndRoutes: true,
      focusedControlAndPlayerPreserved: true, siteDisableRespected: true };
  } finally {
    await toggle(false);
    await fixture.close();
  }
}
