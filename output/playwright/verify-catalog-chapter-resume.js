async page => {
  const context = page.context();
  const worker = context.serviceWorkers().find(w => w.url().endsWith('/src/background.js'));
  if (!worker) throw Error('Load the actual MV3 extension');
  const origin = 'https://chapter-resume.pc.xiaoe-tech.com';
  const fixture = await context.newPage(), errors = [], checks = [];
  fixture.setDefaultTimeout(7000);
  fixture.on('pageerror', e => errors.push(e.message));
  const assert = (ok, msg) => { if (!ok) throw Error(msg); };
  const open = id => fixture.locator(`#${id} .el-collapse-item__header`).click();
  const waitMove = (id, ordinal) => fixture.waitForFunction(({id,ordinal}) =>
    groups[id].positions.at(-1)?.ordinal === ordinal, {id,ordinal});
  let stage = 'setup';
  try {
    await worker.evaluate(() => chrome.storage.local.set({disabledSites:[],keepAliveEnabled:false}));
    await fixture.route(origin+'/**', async route => {
      await route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><style>
        body{margin:0;padding:120px 48px 1600px}.catalog_box{width:720px}.chapter_item_box{margin:12px 0}
        .el-collapse-item__header{cursor:pointer;line-height:40px;background:#eee;padding-left:12px}
        .el-collapse-item__wrap{overflow:hidden}.infinite-list{max-height:220px;overflow:auto;margin:0;padding:0}
        .section_item_box{height:39px;padding-left:12px;border-bottom:1px solid #ddd;display:grid;align-items:center}
        </style><div id=app><main class=catalog_box></main></div><script>
      const groups=window.groups={}, catalogEl=document.querySelector('.catalog_box');
      window.played=0;
      const flags=[['automatic',8,6,'asc'],['long',82,62,'asc'],['cancel',82,63,'asc'],['descending',82,70,'desc'],
        ['middle',82,36,'asc'],['failure',82,60,'asc'],['empty',6,0,'asc']];
      const eligible=id=>catalog.activeNames.includes(id);
      function nativeChapter(id,total,done,order){
        const el=document.createElement('section');el.id=id;el.className='chapter_item_box';
        el.innerHTML='<div class="el-collapse-item__header" role="button" tabindex="0">'+id+'</div><div class="el-collapse-item__wrap" hidden><ul class="infinite-list"></ul></div>';
        catalogEl.append(el);
        const list=el.querySelector('ul'),header=el.firstElementChild,wrap=el.lastElementChild;
        const ordinals=Array.from({length:total},(_,i)=>i+1);if(order==='desc')ordinals.reverse();
        const lowID=n=>id+'_section_'+n;
        const vm={chapterItem:{chapter_id:id,section_num:total},$el:el,$refs:{infiniteList:list},$children:[],chapterChildren:[],
            catalogOrder:order,subCourseId:'',isOnlyShowWithRights:false,isAvailable:true,isPermission:true,
            isLoading:false,lastPageLoadStatus:'more',nextPageLoadStatus:'more',catalogListTotalSize:0,lastPageSize:1,nextPageSize:1,catalogPage:1,catalogPageSize:50,
            reads:[],positions:[],defer:false,rejectPage:false};
        const scrollTo=list.scrollTo.bind(list);
        list.scrollTo=function(opt){scrollTo(opt);const row=[...list.children].find(x=>x.offsetTop>=list.offsetTop+list.scrollTop);vm.positions.push({scroll:list.scrollTop,ordinal:Number(row?.dataset?.ordinal)});};
        const render=()=>{
          for(const q of vm.chapterChildren){if(vm.$children.some(v=>v.sectionItem===q))continue;
            const e=document.createElement('li');e.className='section_item_box'; e.dataset.ordinal=q.ordinal;
            e.textContent=q.ordinal+' '+(q.study_status===2?'已学完':'');e.addEventListener('click',()=>window.played++);
            const child={$el:e,sectionItem:q,$children:[]};
            const before=vm.$children.find(v=>vm.chapterChildren.indexOf(v.sectionItem)>vm.chapterChildren.indexOf(q));
            list.insertBefore(e,before?.$el||null);vm.$children.splice(before?vm.$children.indexOf(before):vm.$children.length,0,child);
          }
        };
        vm.loadCourseCatalogInfo=async function(direction){
          if(this.isLoading)return;this.isLoading=true;const page=this.catalogPage;
          this.reads.push(page);
          if(this.defer&&page===2)await new Promise(r=>{this.release=r});
          if(this.rejectPage&&page===2)throw Error('offline');
          const rows=ordinals.slice((page-1)*50,page*50).map(ordinal=>({ordinal,chapter_id:lowID(ordinal),study_status:ordinal<=done?2:0}));
          if(direction==='last')this.chapterChildren.unshift(...rows);else this.chapterChildren.push(...rows);
          this.catalogListTotalSize=Math.ceil(total/50);this.isLoading=false;this.nextPageLoadStatus=this.lastPageLoadStatus='more';
          this.listStatus='done';setTimeout(render,30);
        };
        vm.nextPageLoadFn=function(){if(this.nextPageLoadStatus==='loading')return;this.nextPageLoadStatus='loading';if(++this.nextPageSize>this.catalogListTotalSize){this.nextPageSize=this.catalogListTotalSize;this.nextPageLoadStatus='more';return;}this.catalogPage=this.nextPageSize;this.loadCourseCatalogInfo();};
        vm.lastPageLoadFn=function(){if(this.lastPageLoadStatus==='loading')return;this.lastPageLoadStatus='loading';this.catalogPage=--this.lastPageSize;this.loadCourseCatalogInfo('last');};
        const toggle=()=>{if(eligible(id)){catalog.activeNames=catalog.activeNames.filter(x=>x!==id);wrap.hidden=true;}else{catalog.activeNames.push(id);wrap.hidden=false;
          if(vm.clipOpen)wrap.style.height='0px';
          if(!vm.chapterChildren.length)void vm.loadCourseCatalogInfo();}};
        header.addEventListener('click',toggle);header.addEventListener('keyup',e=>{if(e.key==='Enter')toggle();});
        groups[id]=vm;return {vm,toggle};
      }
      const chapters=flags.map(f=>nativeChapter(...f));
      window.catalog={$options:{name:'CampProCatalog'},$children:chapters.map(c=>c.vm),$el:catalogEl,courseId:'course_fixture',appId:'app_fixture',
        chapterList:chapters.map(c=>c.vm.chapterItem),activeNames:[],isFirstRequest:false,isPermission:false,isAvailable:false,lastStudyResourceId:'other_item',
        apiMap:{getList:async()=>({code:0,data:{list:[]}}),getLearnResource:async()=>({code:0,data:{resource_id:'other_item'}})}};
      const owner={$refs:{CampProCatalog:catalog},$children:[catalog],courseInfo:{resource_type:50,resource_id:'course_fixture'},reload(){}};
      document.querySelector('#app').__vue__={$children:[owner]};
      chapters[0].toggle();
      </script>`});
    });
    await fixture.goto(origin+'/p/t_pc/course_pc_detail/audio/a_fixture?product_id=course_fixture');
    await fixture.bringToFront();
    await fixture.waitForFunction(()=>window.__xetCourseProgress?.patchRevision===10);
    assert(await fixture.evaluate(()=>JSON.parse(__xetCourseProgress.permissionKey)[1]===false),'Did not model the live stale access snapshot');
    await fixture.evaluate(()=>{catalog.isPermission=catalog.isAvailable=catalog.isFirstRequest=true;groups.long.clipOpen=true;});
    stage='long chapter';
    await open('long'); await waitMove('long',62);
    assert(await fixture.evaluate(()=>groups.long.reads.join(',')==='1,2'&&groups.automatic.positions.length===0&&played===0),
      'Opening the long chapter must only load its missing page and must not click a lesson');
    assert(await fixture.evaluate(()=>groups.long.$refs.infiniteList.closest('.el-collapse-item__wrap').clientHeight===0),
      'Did not model the clipped wrapper');
    await fixture.evaluate(()=>{groups.long.clipOpen=false;groups.long.$refs.infiniteList.closest('.el-collapse-item__wrap').style.height='';});
    await fixture.waitForFunction(()=>{const row=document.querySelector('#long [data-ordinal="62"]'),clip=groups.long.$refs.infiniteList;
      return row.getBoundingClientRect().top>=clip.getBoundingClientRect().top && row.getBoundingClientRect().bottom<=innerHeight;});
    checks.push('82 lessons: current access can arrive after install, and a still-clipped accordion does not prevent inner alignment');
    stage='wheel handoff at the first row';
    await fixture.evaluate(()=>{
      const list=groups.long.$refs.infiniteList;list.style.overscrollBehaviorY='contain';list.scrollTop=100;window.scrollTo(0,104);
    });
    await fixture.locator('#long .infinite-list').hover();
    const outerBefore=await fixture.evaluate(()=>scrollY);
    assert(outerBefore>=100,'The outer document must be scrolled for this regression');
    await fixture.mouse.wheel(0,-65);
    await fixture.waitForFunction(()=>groups.long.$refs.infiniteList.scrollTop<100);
    assert(await fixture.evaluate(before=>scrollY===before,outerBefore),'Wheel must stay inside while the inner list can still scroll');
    await fixture.evaluate(()=>{groups.long.$refs.infiniteList.scrollTop=0;});
    await fixture.mouse.wheel(0,-75);
    await fixture.waitForFunction(before=>scrollY<before,outerBefore);
    assert(await fixture.evaluate(before=>groups.long.$refs.infiniteList.scrollTop===0&&scrollY===Math.max(0,before-75),outerBefore),
      'Wheel at the first lesson must continue up the outer page exactly once');
    checks.push('inner wheel travel is native; at the first lesson the same upward gesture moves the outer page');
    await open('long');
    await fixture.evaluate(()=>{catalog.lastStudyResourceId='long_section_56';});
    stage='native last completed marker';
    await open('long'); await waitMove('long',56);
    assert(await fixture.evaluate(()=>groups.long.reads.length===2),'Loaded pages were fetched again');
    await open('long');
    assert(await fixture.evaluate(()=>groups.long.positions.length===2),'Closing a chapter moved it');
    checks.push('completed last-study marker wins; reopening reuses loaded pages and collapse never moves');
    stage='wheel input';
    await fixture.evaluate(()=>{groups.cancel.defer=true;});
    await open('cancel'); await fixture.waitForFunction(()=>typeof groups.cancel.release==='function');
    await fixture.locator('#cancel .infinite-list').hover(); await fixture.mouse.wheel(0,110);
    await fixture.waitForFunction(()=>groups.cancel.$refs.infiniteList.scrollTop>0);
    await fixture.evaluate(()=>groups.cancel.release());
    await fixture.waitForFunction(()=>groups.cancel.$children.length===82);
    assert(await fixture.evaluate(()=>groups.cancel.positions.length===0),'A delayed completed jump fought the user wheel');
    checks.push('human scroll during native paging cancels the automatic move');
    stage='descending and keyboard';
    await fixture.locator('#descending .el-collapse-item__header').press('Enter');
    await waitMove('descending',70);
    checks.push('keyboard expansion and reversed catalog both use the actual last completed lesson');
    stage='native starting page two';
    await fixture.evaluate(()=>{const g=groups.middle;g.catalogPage=g.nextPageSize=g.lastPageSize=2;catalog.lastStudyResourceId='middle_section_60';});
    await open('middle'); await waitMove('middle',36);
    assert(await fixture.evaluate(()=>groups.middle.reads.join(',')==='2,1'),'Opening at the last-study page did not load the previous page');
    checks.push('an unfinished last-study marker is skipped and native preceding pages are supported');
    stage='page read failure';
    await fixture.evaluate(()=>{groups.failure.rejectPage=true;});
    await open('failure');
    await fixture.waitForFunction(()=>groups.failure.reads.length===2&&!groups.failure.isLoading);
    assert(await fixture.evaluate(()=>groups.failure.catalogPage===1&&groups.failure.nextPageSize===1&&
      groups.failure.nextPageLoadStatus==='more'&&groups.failure.positions.length===0),'Failed next page left the native catalog stuck or moved it');
    checks.push('failed read leaves positions unchanged and allows native retries');
    stage='no progress';
    await open('empty');await fixture.waitForFunction(()=>groups.empty.$children.length===6);
    assert(await fixture.evaluate(()=>groups.empty.positions.length===0&&played===0),'An unstarted chapter or a player was affected');
    stage='quiet progress then manual reopening';
    const before=await fixture.evaluate(()=>{
      const g=groups.middle;
      catalog.lastStudyResourceId='middle_section_36';
      catalog.apiMap.getList=async()=>({code:0,data:{list:[{chapter_id:'middle_section_40',study_status:2}]}});
      catalog.apiMap.getLearnResource=async()=>({code:0,data:{resource_id:'middle_section_40'}});
      return {outer:scrollY,inner:g.$refs.infiniteList.scrollTop,positions:g.positions.length};
    });
    await fixture.evaluate(()=>window.__xetCourseProgress.refresh('progress'));
    assert(await fixture.evaluate(({outer,inner,positions})=>{
      const g=groups.middle;
      return scrollY===outer&&g.$refs.infiniteList.scrollTop===inner&&g.positions.length===positions&&
        g.chapterChildren.find(q=>q.ordinal===40).study_status===2&&catalog.lastStudyResourceId==='middle_section_36'&&
        __xetCourseProgress.latestStudyResourceId==='middle_section_40';
    },before),'Background progress or its latest-study update moved an open chapter');
    await open('middle');
    assert(await fixture.evaluate(n=>groups.middle.positions.length===n,before.positions),'Manual collapse must not scroll');
    await open('middle'); await waitMove('middle',40);
    checks.push('quiet media completion does not move an open chapter; only manual reopening uses the new completed lesson');
    assert(!errors.length,errors.join('; '));
    return {passed:true,checks};
  } catch(error) {
    const state=await fixture.evaluate(()=>Object.fromEntries(Object.entries(window.groups||{}).map(([id,g])=>[id,{reads:g.reads,positions:g.positions,rows:g.$children.length}])));
    throw Error(`${stage}: ${error.message}; ${JSON.stringify({state,errors})}`);
  } finally {
    await fixture.close();
  }
}
