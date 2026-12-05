async page => {
  const context = page.context(), origin = 'https://catalog-click.pc.xiaoe-tech.com';
  const worker = context.serviceWorkers().find(w => w.url().endsWith('/src/background.js'));
  if (!worker) throw Error('Load the actual extension in an isolated MV3 browser');
  const vue = await (await fetch('https://cdn.jsdelivr.net/npm/vue@2.6.14/dist/vue.min.js')).text();
  const fixture = await context.newPage(), errors = [], checks = [];
  fixture.on('pageerror', e => errors.push(e.message));
  fixture.setDefaultTimeout(6500);
  const base = '/p/t_pc/course_pc_detail/', query = '?product_id=course_fixture';
  const assert = (ok, label) => { if (!ok) throw Error(label); };
  const visit = async (kind, id) => {
    await fixture.goto(origin + base + kind + '/' + id + query);
    await fixture.waitForFunction(() => window.__xetCourseProgress?.active && document.querySelector('.infinite-list'));
  };
  async function visible(id) {
    await fixture.waitForFunction(id => {
      const list = document.querySelector('.infinite-list'), row = document.getElementById(id);
      const bounds = list?.getBoundingClientRect(), item = row?.getBoundingClientRect();
      return item && bounds && item.top >= bounds.top - 1 && item.bottom <= bounds.bottom + 1 && list.scrollTop > 0;
    }, id);
  }
  try {
    await worker.evaluate(() => chrome.storage.local.set({ disabledSites: [], keepAliveEnabled: false }));
    await fixture.route(`${origin}/**`, async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/vue.js') return route.fulfill({ contentType: 'text/javascript', body: vue });
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><style>
        body{margin:0;padding:40px 20px 1200px} .catalog_box{width:650px;height:420px;overflow:auto}
        .infinite-list{height:280px;overflow:auto;scroll-behavior:smooth} .section_item_box{height:44px;display:block}
        </style><script src=/vue.js></script><div id=app></div><script>
        const base=${JSON.stringify(base)}, query=${JSON.stringify(query)};
        window.delay=100; window.localVideo=false; window.nativeMoves=0;
        const rows=Array.from({length:32},(_,i)=>{
          const ordinal=i+96, resource_type=ordinal%2===0?2:3;
          return {chapter_id:(resource_type===2?'a_':'v_')+ordinal,ordinal,resource_type,study_status:ordinal<113?2:0};
        });
        const Row={props:['sectionItem'],render(h){const r=this.sectionItem, href=base+(r.resource_type===2?'audio':'video')+'/'+r.chapter_id+query;
          return h('a',{class:'section_item_box',attrs:{href,id:r.chapter_id},on:{click(e){
            if(!window.localVideo||r.resource_type!==3||e.ctrlKey||e.metaKey)return;
            e.preventDefault(); window.__xetVideoNavigation={active:true,loading:true};
            history.pushState({},'',href); cat.ready=false;
            setTimeout(async()=>{cat.generation++;cat.ready=true;await Vue.nextTick();
              requestAnimationFrame(()=>{window.__xetVideoNavigation.loading=false});},window.delay);
          }}},[h('span',String(r.ordinal))]);}};
        const Chapter={data(){return {chapterItem:{chapter_id:'listening'},chapterChildren:rows}},methods:{
          scrollLocationToItem(){window.nativeMoves++;this.$refs.infiniteList.scrollTop=80;}},render(h){
          return h('section',{class:'chapter_item_box'},[h('div',{class:'el-collapse-item__wrap'},[h('div',{class:'infinite-list',ref:'infiniteList'},
            this.chapterChildren.map(row=>h(Row,{key:row.chapter_id,props:{sectionItem:row}})))])]);}};
        const Catalog={name:'CampProCatalog',data(){return {courseId:'course_fixture',appId:'fixture',chapterList:[{chapter_id:'listening'}],
          isPermission:true,isAvailable:true,ready:true,generation:0,apiMap:{getList:async()=>({code:0,data:{list:[]}}),
          getLearnResource:async()=>({code:0,data:{resource_id:'a_112'}})}}},methods:{
          scrollLocationToList(){window.nativeMoves++;this.$refs.catalogBox.scrollTop=90;}},render(h){
          return h('div',{class:'catalog_box',ref:'catalogBox'},this.ready?[h(Chapter,{key:this.generation,ref:'chapter'})]:[]);}};
        const Owner={name:'CourseContentCatalog',computed:{courseInfo(){return{resource_type:50,resource_id:'course_fixture'}}},
          methods:{reload(){}},render(h){return h(Catalog,{ref:'CampProCatalog'})}};
        const app=new Vue({render:h=>h('div',{attrs:{id:'app'}},[h(Owner,{ref:'owner'})])}).$mount('#app');
        window.cat=app.$refs.owner.$refs.CampProCatalog;
        </script>` });
    });
    await fixture.bringToFront();
    await visit('camp_pro', 'course_fixture');
    await fixture.locator('#a_120 span').click();
    await fixture.waitForURL('**/audio/a_120?*');
    await visible('a_120');
    assert(await fixture.evaluate(() => scrollY === 0 && !sessionStorage.getItem('xet:catalog-lesson-click')),
      'Audio arrival must not move the document or retain the one-shot click');
    checks.push('full audio navigation reveals the exact unstudied lesson in the second page');

    await fixture.locator('#v_123').click();
    await fixture.waitForURL('**/video/v_123?*');
    await visible('v_123');
    const quiet = await fixture.evaluate(async () => {
      const list = document.querySelector('.infinite-list'), before = list.scrollTop;
      cat.scrollLocationToList(); cat.$refs.chapter.scrollLocationToItem();
      await __xetCourseProgress.refresh('progress');
      return { before, after: list.scrollTop, nativeMoves: window.nativeMoves };
    });
    assert(quiet.before === quiet.after && quiet.nativeMoves === 0, 'The completed status or late native callback moved the catalog');
    checks.push('audio-to-video navigation reveals the selected row, and subsequent progress remains quiet');

    await fixture.evaluate(() => { window.localVideo = true; });
    await fixture.locator('#v_125').press('Enter');
    await fixture.waitForURL('**/video/v_125?*');
    await visible('v_125');
    checks.push('keyboard-driven same-document video switch waits for the replaced catalog');

    await fixture.locator('#v_121').evaluate(el => el.click());
    await fixture.waitForURL('**/video/v_121?*');
    await fixture.waitForFunction(() => cat.ready && !window.__xetVideoNavigation.loading);
    assert(await fixture.evaluate(() => document.querySelector('.infinite-list').scrollTop === 0),
      'Programmatic navigation must not be treated as a click');

    await fixture.evaluate(() => { window.delay = 600; });
    await fixture.locator('#v_119').click();
    await fixture.waitForURL('**/video/v_119?*');
    await fixture.mouse.wheel(0, 100);
    await fixture.waitForFunction(() => cat.ready && !window.__xetVideoNavigation.loading);
    await fixture.evaluate(async () => { for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame); });
    assert(await fixture.evaluate(() => document.querySelector('.infinite-list').scrollTop === 0 &&
      !sessionStorage.getItem('xet:catalog-lesson-click')), 'A pending reveal must yield to manual scroll');
    checks.push('programmatic switches and interrupted navigation do not jump');
    assert(!errors.length, errors.join('; '));
    return { passed: true, checks };
  } finally {
    await fixture.close();
  }
}
