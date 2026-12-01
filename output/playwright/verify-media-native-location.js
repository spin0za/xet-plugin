async page => {
  const context = page.context();
  const worker = context.serviceWorkers().find(w => w.url().endsWith('/src/background.js'));
  if (!worker) throw Error('Load the actual MV3 extension');
  const vue = await (await fetch('https://cdn.jsdelivr.net/npm/vue@2.6.14/dist/vue.min.js')).text();
  const origin = 'https://native-location.pc.xiaoe-tech.com', checks = [];
  const assert = (ok, msg) => { if (!ok) throw Error(msg); };
  for (const kind of ['audio', 'video', 'document']) {
    const fixture = await context.newPage(), errors = [];
    const toggle = disabled => worker.evaluate(({ origin, disabled }) => chrome.storage.local.set({
      disabledSites: disabled ? [origin] : [], keepAliveEnabled: false,
    }), { origin, disabled });
    fixture.setDefaultTimeout(6000);
    fixture.on('pageerror', error => errors.push(error.message));
    try {
      await toggle(false);
      await fixture.route(`${origin}/**`, async route => {
        if (new URL(route.request().url()).pathname === '/vue.js') {
          await route.fulfill({ contentType: 'text/javascript', body: vue }); return;
        }
        await route.fulfill({ contentType: 'text/html; charset=utf-8', body: `<!doctype html><style>
          body{margin:0;padding:420px 20px 1400px}.catalog_box{height:320px;overflow:auto}.infinite-list{height:180px;overflow:auto}
          .outer-pad{height:900px}.inner-pad{height:700px}
          </style><script src=/vue.js></script><div id=app></div><script>
          window.audit={root:0,child:0,disconnects:0,prepend:0,otherListener:0};
          const Chapter=Vue.extend({props:['initialLoad'],data(){return {chapterItem:{chapter_id:'group'},chapterChildren:[]}},
            methods:{scrollLocationToItem(){this.$nextTick(()=>{audit.child++;this.$refs.infiniteList.scrollTop=404})},
              scrollLastPage(){audit.prepend++;this.$refs.infiniteList.scrollTop+=24},
              nativeLoad(){this.scrollLocationToItem();this.$emit('scrollLocationToList');this.$emit('unrelated')}},
            mounted(){if(this.initialLoad)this.nativeLoad()},
            render(h){return h('div',{class:'chapter_item_box'},[h('div',{class:'infinite-list',ref:'infiniteList'},[h('div',{class:'inner-pad'})])])}});
          const C=Vue.extend({name:'CampProCatalog',data(){return{courseId:'course_fixture',appId:'app_fixture',chapterList:[],generation:0,
            isPermission:true,isAvailable:true,apiMap:{getList:async()=>({code:0,data:{list:[]}}),getLearnResource:async()=>({code:0,data:{resource_id:'same'}})}}},
            methods:{scrollLocationToList(){this.$nextTick(()=>{audit.root++;this.$refs.catalogBox.scrollTop=200})},other(){audit.otherListener++}},
            created(){this.scrollLocationObser={disconnect(){audit.disconnects++}}},
            render(h){return h('div',{class:'catalog_box',ref:'catalogBox'},[h(Chapter,{key:this.generation,ref:'chapter',
              on:{scrollLocationToList:this.scrollLocationToList,unrelated:this.other},props:{initialLoad:this.generation>0}}),h('div',{class:'outer-pad'})])}});
          const Owner={name:'CourseContentCatalog',computed:{courseInfo(){return{resource_type:50,resource_id:'course_fixture'}}},
            methods:{reload(){}},render(h){return h(C,{ref:'CampProCatalog'})}};
          const app=new Vue({render:h=>h('div',{attrs:{id:'app'}},[h(Owner,{ref:'owner'})])}).$mount('#app');
          window.cat=app.$refs.owner.$refs.CampProCatalog;
          window.positions=()=>[window.scrollY,cat.$refs.catalogBox.scrollTop,cat.$refs.chapter.$refs.infiniteList.scrollTop];
        </script>` });
      });
      await fixture.goto(`${origin}/p/t_pc/course_pc_detail/${kind}/lesson?product_id=course_fixture`);
      await fixture.bringToFront();
      await fixture.waitForFunction(() => window.__xetCourseProgress?.active);
      const snapshot = await fixture.evaluate(async () => {
        window.scrollTo(0, 370); cat.$refs.catalogBox.scrollTop = 105; cat.$refs.chapter.$refs.infiniteList.scrollTop = 120;
        const before = positions();
        // The native chapter event holds the bound parent callback captured
        // at mount. Invoke it in addition to the parent's direct helper.
        await Promise.resolve();
        cat.$refs.chapter.nativeLoad(); cat.scrollLocationToList();
        await Vue.nextTick();
        return { before, after: positions(), audit: { ...audit } };
      });
      if (kind === 'document') {
        assert(snapshot.audit.root === 2 && snapshot.audit.child === 1 && snapshot.after.join() === '370,200,404',
          'Standalone non-media behavior should stay native: ' + JSON.stringify(snapshot));
      } else {
        assert(snapshot.after.join() === snapshot.before.join() && snapshot.audit.root === 0 && snapshot.audit.child === 0 &&
          snapshot.audit.disconnects === 1 && snapshot.audit.otherListener === 1,
          `${kind}: direct or previously bound native positioning moved an established catalog: ${JSON.stringify(snapshot)}`);
        const remount = await fixture.evaluate(async () => {
          cat.$refs.chapter.scrollLastPage(); const prepended = positions()[2];
          cat.generation++; await Vue.nextTick(); await Vue.nextTick();
          return { prepended, after: positions(), audit: { ...audit } };
        });
        assert(remount.prepended === 144 && remount.after[1] === 105 && remount.audit.root === 0 && remount.audit.child === 0 && remount.audit.otherListener === 2,
          'Native prepend should work, but a replacement chapter must not auto-scroll at mount: ' + JSON.stringify(remount));
        await toggle(true);
        await fixture.waitForFunction(() => !window.__xetCourseProgress.active);
        const restored = await fixture.evaluate(async () => {
          cat.$refs.chapter.nativeLoad(); await Vue.nextTick(); return { audit, after: positions() };
        });
        assert(restored.audit.root === 1 && restored.audit.child === 1 && restored.after.slice(1).join() === '200,404',
          'Disabling the extension must restore native positioning: ' + JSON.stringify(restored));
      }
      assert(!errors.length, errors.join('; '));
      checks.push(kind);
    } finally {
      await fixture.close(); await toggle(false);
    }
  }
  return { passed: true, checks };
}
