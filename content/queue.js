// 队列和执行器共用同一套筛选。只显示当前正文中已识别的任务。
(() => {
  LA.inScope=(model,prefs)=>model.items.filter(i=>i.required || !model.stats.total || prefs.includeExtras);
  LA.queueView=(model,prefs,currentId,plan=LA.studyPlan(prefs),index=1)=>{
    const media=i=>i.player || i.document;
    const list=LA.inScope(model,prefs);
    const active=model.items.find(i=>currentId && media(i)?.id===currentId) ||
      model.items.find(i=>i.player?.paused===false || i.document?.running);
    const remaining=list.filter(i=>i.required ? i.status!=='已完成' :
      !(i.player?.mode==='ended' || i.document?.atEnd));
    const current=active || remaining[0];
    const next=remaining.find(i=>i!==current);
    const describe=i=>i ? i.kind+' · '+(i.title || '第 '+(model.items.indexOf(i)+1)+' 项') : '';
    const target=LA.nextInfo(model.header).next;
    const after=LA.limitReached(plan,index)?'本节核对后结束计划':target?'下一节 · '+target:'暂无已知任务';
    const unknown=model.dialog || model.header.conflict || model.stats.missing || model.stats.unknown ||
      model.stats.manual || model.header.remaining>model.stats.pending+model.stats.unknown;
    return {count:remaining.length,active:!!active,current:describe(current),
      next:unknown?'等待核对':describe(next) || after};
  };

  // 每门课只保留最后一次队列。匹配同一节才提示继续，实际任务由新扫描重建。
  LA.checkpoints=({storage,notify,warn})=>{
    let scope='',token=0,key='',section='',saved=null,chain=Promise.resolve(),signature='';
    const writer=crypto.randomUUID();
    const valid=s=>typeof s==='string' && /^study\.v1\.[0-9a-f]{64}$/.test(s);
    function schedule(work) {
      chain=chain.then(work).catch(()=>{signature='';warn();});
      return chain;
    }
    return {
      bind(h) {
        if (h.conflict || !h.scope || !h.section) {
          token++;
          scope=key=section=signature='';
          saved=null;
          return;
        }
        const source=JSON.stringify([h.scope,h.section]);
        if (scope===source) return chain;
        scope=source;
        const id=++token;
        key=section=signature='';
        saved=null;
        return schedule(async()=>{
          const [course,part]=await Promise.all([LA.recordKey(JSON.stringify(h.scope)),LA.recordKey(source)]);
          const name='queue.v1.'+course.slice(9);
          const previous=(await storage.get(name))[name];
          if (token!==id) return;
          key=name;
          section=part;
          if (previous?.section===part && Array.isArray(previous.seen) && previous.seen.length<=300 &&
              previous.seen.every(valid) && previous.at>Date.now()-30*86400000) {
            // 旧断点沿用升级前的连续跨节策略，不用新默认值重算已经访问的小节。
            saved={...previous,plan:LA.studyPlan(previous.plan || {})};
          }
          notify();
        });
      },
      peek:()=>saved,
      ready:()=>chain,
      save(seen,plan) {
        if (!scope) return;
        const id=token, copy=[...seen], snapshot=plan && LA.studyPlan(plan), text=JSON.stringify([copy,snapshot]);
        if (signature===text) return;
        signature=text;
        return schedule(async()=>{
          if (token!==id || !key) return;
          saved={writer,section,seen:copy,at:Date.now()};
          if (snapshot) saved.plan=snapshot;
          await storage.set({[key]:saved});
        });
      },
      clear() {
        const id=token, previous=saved, writing=!!signature;
        saved=null;
        signature='';
        return schedule(async()=>{
          if (id!==token || !key) return;
          saved=null;
          const old=(await storage.get(key))[key];
          // 另一标签可能已经接手续播，旧面板不能抹掉更新的断点。
          if (old?.section===section && (writing ? old.writer===writer : previous?.writer===old.writer &&
              previous?.at===old.at)) await storage.remove(key);
        });
      }
    };
  };
})();
