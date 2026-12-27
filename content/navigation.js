// 连续学习由顶层页统一调度。只在用户启动后检查当前任务，不请求平台接口。
(() => {
  const restricted = text => /考试|测验|作业|答题|测试题|随堂练习|身份验证|人脸识别/.test(text || '');
  const media = item => item.player || item.document;
  const done = item => item.player?.mode==='ended' || item.document?.atEnd;
  const nameKey = h => JSON.stringify([h.scope || h.course,h.activeId || h.section,h.chapter]);
  // 目录提供稳定小节 ID 时，同名小节也须核对 ID，避免接到错误的正文。
  const fingerprint = (h,byId) => LA.recordKey(JSON.stringify([h.scope || h.course,h.chapter,byId?h.activeId:null]));
  const route = (action,value) => chrome.runtime.sendMessage({type:'route',action,value}).catch(()=>null);
  LA.nextInfo = header => {
    const list=header.catalog.filter(c=>!c.group);
    const at=list.findIndex(c=>c.current);
    return {last:at>=0 && at===list.length-1,next:at>=0 ? list[at+1]?.name : null,nextId:at>=0 ? list[at+1]?.id : null};
  };
  LA.sequencePlan = (model,prefs,index=1) => {
    const {items,stats,header}=model;
    if (model.dialog || restricted(header.chapter)) return {stop:'请先手动处理页面提示或测验'};
    if (stats.manual || stats.unknown || items.some(i=>restricted(i.title))) return {stop:'存在需手动核对的内容'};
    if (!header.root || !header.chapter || !model.bodyId || header.conflict || stats.missing ||
        (!items.length && !header.checked))
      return {wait:'等待正文和任务加载'};
    // 纯资料节按顺序阅读。混合章节默认只选必做项，避免配套资料阻塞连播。
    const list=LA.inScope(model,prefs);
    for (const item of list) {
      if (item.required && item.status==='已完成' && item.player?.paused!==false && !item.document?.running) continue;
      if (done(item)) {
        if (item.required) return {wait:'等待平台确认',confirm:true};
        continue;
      }
      // 手动模式保留文档在原队列中的位置，不恢复书签、不滚屏、不越过任务。
      if (prefs.autoRead===false && (item.document || ['PDF','PPT','网页'].includes(item.kind)))
        return {manualRead:true};
      if (!media(item)?.id || item.document && !item.document.ready)
        return {wait:'等待播放器或课件就绪'};
      if (item.document?.checking) return {wait:'等待页面加载稳定'};
      return {item};
    }
    if (header.remaining>0) return {wait:'目录仍有 '+header.remaining+' 个任务未完成，等待平台更新',confirm:true};
    if (stats.done!==stats.total) return {wait:'等待平台确认',confirm:true};
    // 达到本次范围仍需完整核对本节，无须访问或检查范围外的下一节。
    if (LA.limitReached(prefs,index)) return {end:true,limited:true};
    const {last,next,nextId}=LA.nextInfo(header);
    if (restricted(next)) return {stop:'下一节包含测验或作业，请手动处理'};
    if (last && !header.next) return {end:true};
    if (!header.next) return {stop:'未找到下一节，请核对课程目录'};
    if (nextId && nextId===header.activeId) return {stop:'下一节指向本节，请核对目录'};
    return {advance:true,next,nextId,last};
  };
  function chapterButton(direction) {
    const el=document.querySelector(LA.selectors[direction]);
    if (!el || el.closest('a[target]:not([target="_self"]),[disabled],[aria-disabled="true"],.disabled,[hidden]') ||
        !el.getClientRects().length || getComputedStyle(el).visibility==='hidden') return null;
    const label=[el.innerText,el.title,el.getAttribute('aria-label')].join(' ');
    const wrong=direction==='next'?'上一节':'下一节';
    if (restricted(label) || label.includes(wrong) || /提交|结课|退出/.test(label)) return null;
    return el;
  }

  const nextButton=()=>chapterButton('next');

  // 手动切节只借用页面已有的可见按钮。重复点击不会建立接续票据。
  LA.manualNavigation=({getModel,getFlow,blocked,beforeMove})=>{
    let pending=null,until=0;
    return direction=>{
      if (!['previous','next'].includes(direction)) return '未识别方向';
      const model=getModel(),flow=getFlow();
      if (flow.active || flow.paused || flow.restorable) return '请先在本节停止学习计划';
      if (!model || blocked() || document.hidden || model.dialog || LA.hasDialog()) return '请先返回课程并核对页面';
      if (model.items.some(i=>i.player?.paused===false || i.document?.running)) return '请先暂停视频或文档滚屏';
      const h=model.header,live=LA.header();
      if (!model.bodyId || !h.chapter || live.conflict || h.conflict || nameKey(h)!==nameKey(live) ||
          h.section!==live.section || h.root!==live.root) return '章节正在切换，请稍后重试';
      if (pending===model.bodyId && Date.now()<until) return '正在等待新小节加载';
      const rows=live.catalog.filter(c=>!c.group);
      const at=rows.findIndex(c=>c.current);
      const target=at>=0 && rows[at+(direction==='next'?1:-1)];
      if (restricted(h.chapter) || restricted(target?.name)) return '遇到测验或作业，请在原页面手动处理';
      const button=chapterButton(direction);
      if (!button || !live[direction] || (target?.id && target.id===live.activeId))
        return '该方向暂不可用，请核对课程目录';
      pending=model.bodyId;
      until=Date.now()+5000;
      beforeMove();
      button.click();
      return '已请求切节，等待页面更新';
    };
  };

  LA.sequence = ({prefs,playback,reading,log,notify,rescan,scanning,authorize,checkpoint,attention,finished}) => {
    let model,run,timer,binding=0,summary='',paused=false,sectionCount=0;
    let phase='IDLE',resume=null;
    const evaluate=r=>LA.sequencePlan(model,{...prefs,...r.plan},sectionCount+1);
    function status(text,code='SCANNING',level='INFO') {
      if (text===summary && phase===code) return;
      summary=text;
      phase=code;
      log(level,'连续学习',text,code);
      if (code==='NEED_USER') attention?.(text);
      notify();
    }
    function stop(message='已停止连续学习',pause=true,leaving=false,code=pause?'NEED_USER':'IDLE') {
      request++;
      acquiring=false;
      const old=run;
      clearTimeout(timer);
      run=null;
      paused=pause && !leaving;
      resume=paused && old && !old.transition ? {key:old.key,seen:old.seen,plan:old.plan,body:model?.bodyId} : null;
      if (old?.transition && !leaving) route('clear');
      if (old?.current && !leaving) {
        if (old.current.video) {
          const p=model?.items.find(i=>i.player?.id===old.current.id)?.player;
          if (resume && code==='PAUSED' && p) {
            resume.player={id:p.id,session:p.session,docId:p.docId,frameId:p.frameId,
              paused:p.paused && p.mode==='paused',revision:p.revision};
          }
          // 保留超时、播放拒绝等故障状态，避免二次暂停覆盖原因。
          if (p && (!p.paused || !old.current.started && ['idle','loading'].includes(p.mode))) {
            playback.control(old.current.id,'pause');
          }
        } else reading.pauseAll();
      }
      if (!leaving && !pause && (old || resume || checkpoint?.peek())) checkpoint?.clear();
      if (!leaving) status(message,code,code==='NEED_USER'?'WARNING':code==='FINISHED'?'SUCCESS':'INFO');
    }
    function tickSoon(ms=250) {
      clearTimeout(timer);
      const owner=run;
      if (owner && owner.hiddenAt==null) timer=setTimeout(()=>step(owner).catch(()=>{
        if (owner===run) stop('页面发生变化，请重新核对');
      }),ms);
    }
    const blocked=()=>document.hidden || LA.hasDialog() || model?.dialog;
    // 前两轮快速复核，随后拉长间隔。只重扫实际页面，不重复点击或重发播放指令。
    function retryScan(r) {
      if (scanning() || Date.now()-r.lastScan<Math.min(6000,1000*2**(r.retries||0))) return;
      r.retries=(r.retries||0)+1;
      r.lastScan=Date.now();
      rescan();
    }
    function wait(r,text,ms=15000) {
      if (r.waitText!==text) {r.waitText=text; r.retries=0; r.until=Date.now()+ms;}
      if (Date.now()>=r.until) return stop(text+'超时，请核对页面');
      status(text,ms===LA.limits.confirm?'WAIT_CONFIRM':'SCANNING');
      retryScan(r);
      tickSoon();
    }
    function finish(limited=false) {
      const {done,total}=model.stats;
      const label=limited?'计划结束':'已到课程末尾';
      stop(label+' · 本次核对 '+(sectionCount+1)+' 节'+
        (total?' · 本节任务 '+done+'/'+total:' · 本节无必做任务'),false,false,'FINISHED');
      finished?.();
    }
    async function advance(r,plan) {
      const h=model.header;
      const button=nextButton();
      if (!button) return plan.last ? finish() : stop('下一节暂不可用，请手动核对');
      const mark=await LA.recordKey(nameKey(h));
      if (r!==run) return;
      if (r.seen.includes(mark) || r.seen.length>=300) return stop('检测到重复章节或达到本次上限');
      const byId=!!(h.activeId && plan.nextId && /^cur\d+$/.test(plan.nextId));
      const expected=plan.next ? await fingerprint({...h,chapter:plan.next,activeId:plan.nextId},byId) : null;
      if (r!==run) return;
      const transition={expected,byId,seen:[...r.seen,mark],body:model.bodyId,until:Date.now()+20000};
      r.transition=transition;
      // 跨整页跳转只接续预期的课程和标题，标签内切换还须等正文文档更新。
      if (expected && h.scope) await route('put',{expected,byId,seen:transition.seen,plan:r.plan});
      if (r!==run) { await route('clear'); return; }
      const live=LA.header(), next=LA.nextInfo(live);
      if (r.offlineUntil || globalThis.navigator?.onLine===false || blocked() || scanning() || live.remaining!==h.remaining || nextButton()!==button || nameKey(live)!==r.key ||
          next.next!==plan.next || next.nextId!==plan.nextId ||
          !evaluate(r).advance) {
        await route('clear');
        r.transition=null;
        return tickSoon();
      }
      status('正在进入下一节','NEXT_CHAPTER');
      button.click();
      tickSoon();
    }
    async function landing(r) {
      const t=r.transition;
      if (Date.now()>t.until) return stop('下一节未正常加载，已停止重复跳转');
      if (!model?.bodyId || model.header.conflict || !model.header.chapter ||
          t.body===model.bodyId || nameKey(model.header)===r.key || scanning()) {
        retryScan(r);
        return tickSoon();
      }
      const h=model.header;
      const key=nameKey(h);
      const [actual,mark]=await Promise.all([fingerprint(h,t.byId),LA.recordKey(key)]);
      if (run!==r) return;
      if (t.expected && actual!==t.expected || t.seen.includes(mark) ||
          r.scope && r.scope!==JSON.stringify(h.scope)) return stop('章节与预期不符或重复，已暂停');
      if (nameKey(LA.header())!==key) return tickSoon();
      route('clear');
      r.key=key;
      r.scope=JSON.stringify(h.scope);
      r.seen=t.seen;
      r.retries=0;
      checkpoint?.save(r.seen,r.plan);
      sectionCount=t.seen.length;
      r.transition=null;
      r.checked=null;
      r.waitText='';
      status('正在核对新小节');
      rescan();
      tickSoon(800);
    }
    // 后台保留队列，不改变页面的可见性，不替平台恢复被暂停的视频。
    function park() {
      if (!run || run.hiddenAt!=null) return;
      run.hiddenAt=Date.now();
      clearTimeout(timer);
      status('等待返回课程，视频播放由原播放器决定','BACKGROUND');
    }
    function visible() {
      const r=run;
      if (!r || document.hidden || r.hiddenAt==null) return;
      const elapsed=Date.now()-r.hiddenAt;
      r.hiddenAt=null;
      r.lastScan=Date.now();
      if (r.until) r.until+=elapsed;
      if (r.current) {
        if (r.current.until) r.current.until+=elapsed;
        if (r.current.pauseUntil) r.current.pauseUntil+=elapsed;
        if (!r.current.video) {
          r.current.returned=true;
          r.current.progressAt=Date.now();
        }
      }
      r.scanSince=null;
      r.checked=null;
      status('已返回课程，正在核对任务');
      rescan();
      tickSoon(800);
    }
    function offline() {
      if (!run || run.offlineUntil) return;
      run.offlineUntil=Date.now()+20000;
      status('网络中断，等待重新连接（最多 20 秒）','RECONNECT');
      tickSoon(500);
    }
    function online() {
      const r=run;
      if (!r?.offlineUntil || globalThis.navigator?.onLine===false) return;
      if (Date.now()>r.offlineUntil) return stop('网络已断开，恢复后请点击继续');
      const elapsed=20000-(r.offlineUntil-Date.now());
      if (r.transition) r.transition.until+=elapsed;
      if (r.until) r.until+=elapsed;
      if (r.current) {
        r.current.until=Date.now()+6000;
        r.current.progressAt=Date.now();
      }
      r.offlineUntil=null;
      r.lastScan=Date.now();
      r.scanSince=null;
      r.checked=null;
      status('网络已恢复，正在复核当前任务');
      rescan();
      tickSoon(800);
    }
    async function step(r) {
      if (!r || run!==r) return;
      if (document.hidden) return park();
      if (r.hiddenAt!=null) return visible();
      if (blocked()) return stop('已暂停，请处理页面提示');
      if (r.offlineUntil) {
        if (Date.now()>=r.offlineUntil) return stop('网络已断开，恢复后请点击继续');
        return tickSoon(500);
      }
      if (globalThis.navigator?.onLine===false) return offline();
      if (r.transition) return landing(r);
      if (!model || nameKey(model.header)!==r.key)
        return stop('当前章节已改变，请重新开始');
      const c=r.current;
      if (c) {
        const item=model.items.find(i=>media(i)?.id===c.id);
        if (!item) return stop('当前学习内容已变更，请重新核对');
        const m=media(item);
        // 只信任当前任务的明确完成标记。先收到原播放器暂停状态，再放行下一项。
        if (c.handoff && !m.paused && !done(item)) {
          if (Date.now()>c.pauseUntil) return stop('未确认视频暂停，请核对播放器');
          return tickSoon();
        }
        if (!c.handoff && !c.ended && !done(item)) {
          if (c.video && ['error','blocked','timeout','interaction'].includes(m.mode)) {
            return stop({error:'视频加载失败，请检查网络或刷新页面',blocked:'浏览器拒绝自动播放，请点击原播放器',
              timeout:'视频已停滞 45 秒，请检查网络后继续',interaction:'请先处理页面提示'}[m.mode]);
          }
          if (c.video && prefs.advanceOnConfirm && item.required && !item.manual &&
              item.status==='已完成' && m.mode==='playing' && !m.paused &&
              !model.stats.missing && !model.header.conflict && !scanning() &&
              nameKey(LA.header())===r.key) {
            c.handoff=true;
            c.pauseUntil=Date.now()+5000;
            status('平台已确认视频任务，正在暂停并接续','NEXT_TASK');
            const ok=await playback.control(c.id,'pause');
            if (run!==r) return;
            if (!ok) return stop('暂停视频失败，请核对播放器');
            return tickSoon(100);
          }
          if (!c.video && c.returned) {
            if (scanning()) return tickSoon();
            c.returned=false;
            if (!m.running && m.reason==='hidden' && !m.checking && m.ready &&
                !model.header.conflict && nameKey(LA.header())===r.key) {
              c.started=false;
              c.until=Date.now()+6000;
              const ok=await reading.control(c.id,'start');
              if (run!==r) return;
              if (!ok) return stop('课件暂未就绪，请确认阅读器可见');
              return tickSoon();
            }
          }
          if (c.video ? !m.paused : m.running) {
            c.started=true;
            if (c.video) {
              // 目录和任务图标可能异步变化。低频复核，避免漏掉一次 DOM 通知后等到片尾。
              if (prefs.advanceOnConfirm && item.required && item.status!=='已完成' &&
                  Date.now()-r.lastScan>15000 && !scanning()) {
                r.lastScan=Date.now();
                rescan();
              }
              const loading=['loading','waiting','seeking'].includes(m.mode);
              status(loading?'等待视频缓冲或定位':'连续学习中 · 正在播放视频',loading?'BUFFERING':'VIDEO_PLAYING');
            } else {
              if (c.ratio!==m.ratio) {c.ratio=m.ratio;c.progressAt=Date.now();}
              if (Date.now()-c.progressAt>15000) return stop('课件位置已停滞 15 秒，请检查阅读器后继续');
              status('连续学习中 · 正在阅读课件','DOC_READING');
            }
          } else if (c.started || Date.now()>c.until) {
            const message=c.video?'已暂停，恢复当前视频可接回学习计划':'课件已暂停，请点击继续';
            return stop(c.started?message:'启动超时，请在原页面确认能否播放或滚动',true,false,c.started?'PAUSED':'NEED_USER');
          }
          return tickSoon();
        }
        r.current=null;
        if (item.required) r.awaiting={id:c.id,kind:item.kind,jobKey:item.jobKey,asset:item.asset};
        r.checked=null;
        status(c.handoff?'视频已暂停，正在核对下一项':'内容结束，正在核对任务标记','WAIT_CONFIRM');
        rescan();
        return tickSoon(800);
      }
      if (scanning()) {
        r.scanSince ??= Date.now();
        if (Date.now()-r.scanSince>15000) return stop('页面持续变动，暂时无法确认任务，请重新扫描');
        if (r.until && Date.now()>r.until && r.waitText) return stop(r.waitText+'超时，请核对页面');
        return tickSoon();
      }
      r.scanSince=null;
      if (nameKey(LA.header())!==r.key) return stop('当前章节已改变，请重新开始');
      // 有些播放器在 ended 之后立即复位。等原任务确认，不能再次启动它。
      if (r.awaiting) {
        const prior=r.awaiting;
        const ended=model.items.find(i=>media(i)?.id===prior.id ||
          (prior.jobKey && prior.asset && i.jobKey===prior.jobKey && i.asset===prior.asset && i.kind===prior.kind));
        if (!ended || !ended.required || ended.status!=='已完成')
          return wait(r,'等待平台确认',LA.limits.confirm);
        r.awaiting=null;
      }
      const plan=evaluate(r);
      if (plan.manualRead) return stop('已暂停，请手动阅读文档，读完后点击继续',true,false,'PAUSED');
      if (plan.stop) return stop(plan.stop);
      if (plan.wait) return wait(r,plan.wait,plan.confirm?LA.limits.confirm:15000);
      if (!plan.item) {
        // 在切节前再收齐一轮报告，避免使用懒加载前的任务列表。
        if (r.checked===null) {r.waitText='';r.checked=binding; rescan();return tickSoon(850);}
        if (binding===r.checked) return wait(r,'等待任务复核');
        if (model.items.some(i=>i.player?.paused===false || i.document?.running)) return stop('当前仍有内容在播放或滚动');
        return plan.end ? finish(plan.limited) : advance(r,plan);
      }
      const item=plan.item, m=media(item);
      if (model.items.some(i=>i!==item && (i.player?.paused===false || i.document?.running)))
        return stop('请先暂停其他正在播放或滚动的内容');
      const video=!!item.player;
      if (r.resumePoint && !video && item.history?.loaded===false && !item.history.error)
        return wait(r,'等待读取本机书签');
      r.waitText='';
      if (r.resumePoint && !video && !m.running && m.atStart && item.history?.saved?.ratio>0 &&
          item.history.saved.ratio<1) {
        r.resumePoint=false;
        const moved=await reading.control(m.id,'restore');
        if (run!==r) return;
        if (moved) return tickSoon(450);
      }
      r.resumePoint=false;
      r.current={id:m.id,video,until:Date.now()+6000,started:false};
      status(video?'正在启动视频':prefs.keepPage?'正在启动课件滚屏':'正在定位课件','NEXT_TASK');
      const ok=video ? await playback.control(m.id,'play') : await reading.control(m.id,'start');
      if (run!==r) return;
      if (!ok) return stop(video?'无法播放，请检查原播放器':'课件无法启动，请检查阅读器');
      tickSoon(120);
    }
    let request=0,acquiring=false;
    function start(ticket,adopt) {
      if (run || acquiring || (!model && !ticket)) return;
      if (!authorize) return begin(ticket,adopt);
      const id=++request, chapter=model && nameKey(model.header);
      acquiring=true;
      status('正在核对播放标签页');
      authorize().catch(()=>false).then(ok=>{
        if (id!==request) return;
        acquiring=false;
        if (!ok) return status('其他标签正在学习，请先在原标签暂停','NEED_USER','WARNING');
        if (!ticket && (!model || nameKey(model.header)!==chapter)) return status('小节已变化，请重新开始');
        if (adopt && !model.items.some(i=>i.player?.id===adopt.id && !i.player.paused)) return;
        begin(ticket,adopt);
      });
    }
    function begin(ticket,adopt) {
      if (run || (!model && !ticket)) return;
      const key=ticket?null:nameKey(model.header);
      const saved=!ticket && !resume && checkpoint?.peek();
      const previous=ticket || (resume?.key===key ? resume : saved);
      const seen=previous?.seen || [];
      const plan=LA.studyPlan(previous?.plan || prefs);
      if (!ticket) checkpoint?.save(seen,plan);
      resume=null;
      paused=false;
      sectionCount=seen.length;
      run={seen,plan,key,resumePoint:!!saved,scope:ticket?null:JSON.stringify(model.header.scope),
        current:adopt?{id:adopt.id,video:true,started:true}:null,checked:null,lastScan:Date.now(),transition:ticket?{...ticket,until:ticket.expires}:null};
      playback.syncFollow();
      if (adopt) status('视频已继续，已恢复学习计划','VIDEO_PLAYING');
      else status(ticket?'正在恢复下一节':'正在核对学习顺序');
      tickSoon(0);
    }
    // 原生播放键和视频卡片共用该入口。只有同一文档、同一视频先暂停后真实播放，
    // 才接回之前的队列。这里永远不调用 play()，不因定时器、网络恢复或切回标签而启动。
    function mediaEvent(event,p) {
      if (run?.current?.video && run.current.id===p.id) {
        if (event==='ended' && p.mode==='ended') run.current.ended=true;
        if (event==='playing' && !p.paused) run.current.started=true;
        return;
      }
      const v=resume?.player;
      if (run || !paused || !v || v.id!==p.id || v.session!==p.session || v.docId!==p.docId ||
          v.frameId!==p.frameId || p.revision<=v.revision) return;
      v.revision=p.revision;
      if (p.paused && p.mode==='paused') {v.paused=true;return;}
      if (!v.paused || event!=='playing' || p.mode!=='playing' || p.paused || blocked() ||
          model.header.conflict || model.bodyId!==resume.body || nameKey(model.header)!==resume.key ||
          nameKey(LA.header())!==resume.key || globalThis.navigator?.onLine===false) return;
      if (model.items.some(i=>i.player?.id!==p.id && (i.player?.paused===false || i.document?.running))) return;
      start(null,p);
    }
    return {
      mediaEvent,
      bind(data){
        model=data;
        binding++;
        if (!run && resume && !data.header.conflict && data.bodyId &&
            (nameKey(data.header)!==resume.key || resume.body!==data.bodyId)) {
          resume=null;
          paused=false;
          status('小节已更换，可开始新计划','IDLE');
        }
      },
      restore(ticket){if(ticket && !run && !document.hidden) start(ticket);},
      active:()=>!!run || acquiring,
      state:()=>{
        const previous=run || resume || checkpoint?.peek();
        return {active:!!run || acquiring,paused,summary,phase,resumeId:resume?.player?.id,
          plan:previous?.plan || LA.studyPlan(prefs),index:(previous?.seen.length || 0)+1,
          currentId:run?.current?.id,restorable:!run && !acquiring && !paused && !!previous};
      },
      control(action){
        if (action==='start') start();
        else if (action==='pause') stop('连续学习已暂停',true,false,'PAUSED');
        else stop('已停止连续学习',false);
      },
      interrupt(){if(run || acquiring) stop('连续学习已暂停',true,false,'PAUSED');},
      offline,online,
      blocked(){if(run || acquiring) stop('请先手动处理页面提示或测验');},
      hidden:park,visible,
      destroy(leaving){stop('',false,leaving);model=null;summary='';phase='IDLE';}
    };
  };
  LA.takeRoute=()=>route('take');
})();
