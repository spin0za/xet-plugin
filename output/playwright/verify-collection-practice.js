async page => {
  const context = page.context();
  const worker = context.serviceWorkers().find(w => w.url().endsWith("/src/background.js"));
  if (!worker) throw Error("Load the real extension in a fresh isolated profile");
  const origin = "https://collection-fixture.pc.xiaoe-tech.com";
  const embed = "https://collection-embed.xiaoeknow.com";
  const base = "/p/t_pc/pc_evaluation/question_collect/";
  const query = "?collection_id=fixture";
  const directory = origin + base + "wb_course_fixture" + query;
  const answer = origin + base + "answer/wb_course_fixture" + query;
  const vue = await context.request.get("https://cdn.jsdelivr.net/npm/vue@2.7.16/dist/vue.min.js");
  if (!vue.ok()) throw Error("Could not load Vue for the isolated fixture");
  const vueCode = await vue.text();
  const fixture = await context.newPage();
  fixture.setDefaultTimeout(6000);
  await fixture.setViewportSize({ width: 1440, height: 900 });
  const assert = (ok, label) => { if (!ok) throw Error(label); };
  const ready = (attr, attached = true) => fixture.locator(`html[${attr}]`).waitFor({
    state: attached ? "attached" : "detached",
  });
  const style = (el, prop, pseudo = null) => el.evaluate((node, { prop, pseudo }) =>
    getComputedStyle(node, pseudo).getPropertyValue(prop), { prop, pseudo });
  const settings = values => worker.evaluate(values => chrome.storage.local.set(values), values);
  const errors = [];
  const writes = [];
  fixture.on("pageerror", e => errors.push(e.message));
  const shell = markup => '<!doctype html><meta charset="utf-8">' + markup;
  const header = (label, count, icon = false) => `<div class="node-container">
    ${icon ? '<div class="node-icon" data-v-fixture onclick="const list=this.parentNode.nextElementSibling;list.style.display=list.style.display ? \'\' : \'none\'"><img alt="" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\'/%3E"></div>' : ''}
    <div class="node-content"><div class="node-header"><div class="title">${label}</div>
    ${count ? `<div class="node-header__right"><div class="question-num">${count}题</div>
    <button class="practice-btn" onclick="location.href='${answer}'">开始练习</button></div>` : ''}
    </div></div></div>`;
  const catalog = ({ grouped, empty }) => shell(`<style>
    .collect-catalog-page,.collect-catalog-card{min-height:600px}
    .collect-catalog-content{display:flex;justify-content:center;padding:16px 0}
    .collect-catalog-container{width:1180px}
    .collect-catalog-card{background:white;padding:16px}
    .node-container,.node-content,.node-header,.node-header__right{display:flex;align-items:center}
    .node-header{justify-content:space-between;width:100%}.node-content{flex:1;height:28px}
    .node-container{padding-top:32px}.node-icon{display:flex;justify-content:center;align-items:center;width:20px;cursor:pointer}
    .tree-node .node-container .node-icon[data-v-fixture]::before,
    .tree-node .node-container .node-icon[data-v-fixture]::after{content:"";width:8px;height:28px;background:white}
  </style><main class="collect-catalog-page"><div class="collect-catalog-content"><div class="collect-catalog-container">
    <section class="collect-catalog-card"><header class="page-header">题目收藏</header>
    <div class="catalog-tab">${empty ? '<p class="empty-state">暂无收藏题目</p>' : `<div class="tree-wrapper">
      <div class="tree-node">${header("所有题目", 2)}<div class="children-wrapper" style="display:none"></div></div>
      <div class="tree-node" id="dead">${header("默认章", 0, true)}<div class="children-wrapper" style="display:none"></div></div>
      ${grouped ? `<div class="tree-node" id="group">${header("可展开的收藏章节", 0, true)}
        <div class="children-wrapper" style="display: none"><div class="tree-node">${header("有题的小节", 2, true)}</div></div>
      </div>` : ''}</div>`}</div></section></div></div></main>`);
  const sheet = shell(`<style>
    body { margin: 20px; }
    .practice-answer-page__body { display:flex;gap:24px;align-items:start; }
    .collapsible-card { width:240px; }
    .collapsible-card__header,.answer-card__content__info{display:flex}
    .answer-card__content__card__item{width:32px;height:32px;cursor:pointer}
    .answer-card__content__card__item.current{background:blue}
    .all-questions-container {width:800px;height:520px;overflow:auto;overflow-anchor:none}
    .question-wrapper{box-sizing:border-box;min-height:300px;}
    .question-content,.question-option-item {user-select:none}
    .xiaoe-iframe-outside{width:300px;height:380px}
    .question-option-item__content{display:inline-block}
    .question-content{font-family:Arial}
  </style><div id="mount"></div><script>${vueCode}</script><script>
    Vue.component('fixture-card', {
      props:['selected'],
      template:\`<aside class="collapsible-card"><header class="collapsible-card__header">答题卡</header>
        <div class="answer-card__content__card"><div v-for="(item,index) in entries" class="answer-card__content__card__item"
          :class="[item.status, {current:selected===index}]" @click="$emit('handleSwitchQuestion',item,index)">{{index+1}}</div></div>
        <div class="answer-card__content__info"><span class="info-item"><i class="info-item__block success"></i>正确</span>
        <span class="info-item"><i class="info-item__block error"></i>错误</span></div></aside>\`,
      data:()=>({entries:[{status:'success'},{status:'error',weight:[4,0],parentQuestionId:'parent',qid:'child'},
        {status:'default',weight:[6,0]}]})
    });
    window.vm = new Vue({ el:'#mount', data:{
      classifyId:'wb_course_fixture',collectionId:'fixture',taskId:'',isCollect:true,
      currentAnswerSheetIndex:0, currentQuestionNum:0, choiceClicks:0, activeChildIdMap:{}, expanded:0, secondGrowth:0
    }, template:\`<main class="errbook-practice"><div class="practice-answer-page">
      <div class="practice-answer-page__body">
        <fixture-card :selected="currentAnswerSheetIndex" @handleSwitchQuestion="jump"></fixture-card>
        <div class="all-questions-card"><section class="all-questions-container" ref="list">
          <article class="question-wrapper" v-for="n of 8" :key="n" :id="'practice-question-anchor-'+n">
            <div class="question-content"><strong v-if="n===1" style="font-family:monospace">Whole imported bold</strong>
              <template v-else>题目 {{n}} <strong>局部强调</strong></template></div>
            <div v-if="n===1" class="question-option-item" role="button" @click="choiceClicks++">
              <span class="question-option-item__content">Some long selectable option text</span>
            </div>
            <div v-if="n===1" class="question-block__answer"><div class="xiaoe-iframe-outside">
              <iframe class="xiaoe-iframe-video" title="解析视频" src="${embed}/page/?type=3"></iframe>
            </div></div>
            <div v-if="n===2" :style="{height:expanded+'px'}"></div>
            <div v-if="n===3" :style="{height:secondGrowth+'px'}"></div>
          </article></section></div></div></div></main>\`,
      methods:{ jump(item, index) {
        const n=Array.isArray(item.weight)?item.weight[0]:index;
        this.currentQuestionNum=n;this.currentAnswerSheetIndex=index;
        if(item.parentQuestionId)this.$set(this.activeChildIdMap,item.parentQuestionId,item.qid);
        this.$nextTick(()=>document.getElementById('practice-question-anchor-'+(n+1)).scrollIntoView({behavior:'smooth',block:'center'}));
      }}
    });
  </script>`);
  await context.route(origin + "/**", r => {
    if (r.request().method() !== "GET") {
      writes.push(r.request().method());
      return r.abort();
    }
    const url = new URL(r.request().url());
    const body = url.pathname.includes("/answer/") ? sheet
      : catalog({ grouped: url.searchParams.has("grouped"), empty: url.searchParams.has("empty") });
    return r.fulfill({ contentType: "text/html", body });
  });
  await context.route(embed + "/**", r => r.fulfill({ contentType: "text/html", body: shell(
    '<div class="xgplayer"><video></video><div class="xgplayer-poster"></div><div class="xg-top-bar">解析</div></div>') }));
  let stage = "directory";
  try {
    await settings({ disabledSites: [], siteAppearance: "dark", nightVideoBrightness: "extra" });
    await fixture.goto(directory);
    await fixture.bringToFront();
    await ready("data-xet-collection-catalog");
    await ready("data-xet-night-page");
    const card = fixture.locator(".collect-catalog-card");
    const start = fixture.getByRole("button", { name: "开始练习" });
    assert((await card.boundingBox()).height < 180, "Collection catalog still reserves 600 px");
    assert(await fixture.locator("#dead").isHidden(), "A dead default chapter still looks expandable");
    assert(await style(start, "background-color") === "rgb(18, 101, 223)", "Start is not the blue primary action");
    await fixture.goto(directory + "&grouped=1");
    await ready("data-xet-collection-catalog");
    const group = fixture.locator("#group > .node-container > .node-icon");
    assert(await style(group, "content", "::before") === "none", "Old white icon backing remains");
    const collapsed = await style(group, "transform", "::after");
    await group.click();
    await fixture.getByText("有题的小节").waitFor({ state: "visible" });
    assert(collapsed !== await style(group, "transform", "::after"), "Chevron did not follow the native disclosure");
    await group.click();
    await fixture.getByText("有题的小节").waitFor({ state: "hidden" });
    await fixture.setViewportSize({ width: 400, height: 800 });
    assert(await fixture.evaluate(() => document.documentElement.scrollWidth <= 400), "Catalog overflows at small widths");
    await fixture.setViewportSize({ width: 1440, height: 900 });
    await fixture.goto(directory + "&empty=1");
    await fixture.getByText("暂无收藏题目").waitFor();
    assert(await start.count() === 0, "Empty collection offers a practice action");
    await fixture.goto(directory);
    await start.click();
    stage = "answer bridge";
    await fixture.waitForURL(answer);
    await ready("data-xet-analysis-layout");
    await ready("data-xet-collection-catalog", false);
    await fixture.waitForFunction(() => window.__xetCollectionScroll);
    stage = "answer card and embedded video";
    const cells = fixture.locator(".answer-card__content__card__item");
    assert(await style(cells.first(), "height") === "44px" && await style(cells.first(), "outline-width") === "4px" &&
      await style(cells.nth(1), "background-color", "::after") === "rgb(255, 192, 151)",
    "The collection answer card did not inherit the V2 geometry/status palette");
    const video = fixture.locator(".xiaoe-iframe-outside");
    const box = await video.boundingBox();
    assert(box.width >= 650 && Math.abs(box.width / box.height - 16 / 9) < .015, "Video preview still uses the tall native frame");
    const inner = fixture.frameLocator("iframe");
    await inner.locator("html[data-xet-analysis-embed]").waitFor({ state: "attached" });
    assert(await style(inner.locator("video"), "transform") === "matrix(1.02, 0, 0, 1.02, 0, 0)", "Embed preview styling missing");
    assert(await style(inner.locator("video"), "filter") === "brightness(0.7)", "Night video brightness missing");
    stage = "typography and selection";
    const imported = fixture.locator(".question-content strong").first();
    await imported.locator("xpath=self::*[@data-xet-question-full-bold]").waitFor({ state: "attached" });
    assert(await style(imported, "font-family") === "Arial" && await style(imported, "font-weight") === "400" &&
      await style(fixture.locator(".question-content strong").nth(1), "font-weight") === "700", "Imported and local bold not distinguished");
    await ready("data-xet-text-selection");
    const option = await fixture.locator(".question-option-item__content").boundingBox();
    await fixture.mouse.move(option.x + 4, option.y + 7);
    await fixture.mouse.down();
    await fixture.mouse.move(option.x + option.width - 4, option.y + 8, { steps: 14 });
    await fixture.mouse.up();
    assert(await fixture.evaluate(() => window.getSelection().toString().length > 8 && vm.choiceClicks === 0),
      "Dragging option text did not select it, or submitted an answer");
    await fixture.locator(".question-option-item__content").click();
    assert(await fixture.evaluate(() => vm.choiceClicks === 1), "Normal option click was blocked");
    const centered = (n) => fixture.waitForFunction(n => {
      const row = document.getElementById("practice-question-anchor-" + n).getBoundingClientRect();
      const box = vm.$refs.list.getBoundingClientRect();
      return Math.abs((row.top + row.bottom - box.top - box.bottom) / 2) < 2;
    }, n);
    stage = "rapid grouped jumps";
    await cells.nth(2).click();
    await cells.nth(1).click();
    await centered(5);
    assert(await fixture.evaluate(() => vm.activeChildIdMap.parent === "child" && vm.currentAnswerSheetIndex === 1),
      "The grouped jump changed the native selection");
    stage = "position after earlier content grows";
    await fixture.evaluate(() => { vm.expanded = 330; });
    await centered(5);
    stage = "wheel cancels the pending correction";
    const list = fixture.locator(".all-questions-container");
    const listBox = await list.boundingBox();
    const oldTop = await list.evaluate(el => el.scrollTop);
    await fixture.mouse.move(listBox.x + 60, listBox.y + listBox.height / 2);
    await fixture.mouse.wheel(0, 240);
    try {
      await fixture.waitForFunction(old => vm.$refs.list.scrollTop > old + 50, oldTop);
    } catch (error) {
      const info = await fixture.evaluate(({ x, y }) => ({
        top: vm.$refs.list.scrollTop, max: vm.$refs.list.scrollHeight - vm.$refs.list.clientHeight,
        target: document.elementFromPoint(x, y)?.outerHTML.slice(0, 140), url: location.href,
      }), { x: listBox.x + 60, y: listBox.y + listBox.height / 2 });
      throw Error(`Wheel did not scroll from ${oldTop}: ${JSON.stringify(info)}`, { cause: error });
    }
    const manualTop = await list.evaluate(el => el.scrollTop);
    await fixture.evaluate(() => { vm.secondGrowth = 390; });
    await fixture.waitForFunction(() => document.getElementById("practice-question-anchor-3").offsetHeight > 300);
    await list.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert(Math.abs(await list.evaluate(el => el.scrollTop) - manualTop) < 2,
      "The extension pulled the user back after wheel input");
    stage = "light mode and site disable";
    await settings({ siteAppearance: "light" });
    await ready("data-xet-night-page", false);
    assert(await style(cells.nth(1), "background-color", "::after") === "rgb(147, 69, 0)", "Light answer card regression");
    await settings({ disabledSites: [origin] });
    await ready("data-xet-analysis-layout", false);
    await ready("data-xet-text-selection", false);
    await fixture.waitForFunction(() => !window.__xetCollectionScroll);
    assert(writes.length === 0 && errors.length === 0, `Unexpected fixture network writes or page errors: ${[...writes, ...errors]}`);
    return { ok: true, checks: ["compact directory and disclosure", "native start", "answer card and cross-origin 16:9 video",
      "typography and safe selection", "grouped jump and late growth", "wheel cancellation and disable cleanup"] };
  } catch (error) {
    throw new Error(stage + ": " + error.message + (errors.length ? " / " + errors.join("; ") : ""), { cause: error });
  } finally {
    await settings({ disabledSites: [], siteAppearance: "system" });
    await fixture.close();
  }
}
