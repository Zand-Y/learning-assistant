// 顶层只记录阅读位置，不接收课件正文或图片地址。
(() => {
  LA.readingControl = ({send, notify, rescan, log, records, prefs}) => {
    let model, request=0;
    const find = id => model?.items.find(item=>item.document?.id===id);
    const target = (r,action,value) => send({type:'readerCommand',docId:r.docId,id:r.id,action,value});
    // 文档自己监听可见性，保留 hidden 与用户主动暂停的区别。
    const blocked = () => LA.hasDialog() || model?.dialog || model?.header.conflict ||
      model?.items.some(item=>item.player && item.player.paused===false);
    const busy = () => document.hidden || blocked();
    function pauseAll() {
      request++;
      for (const item of model?.items || []) {
        const r=item.document;
        if (r?.running) target(r,'pause');
      }
    }
    async function control(id,action) {
      const item=find(id), r=item?.document;
      if (!r) return false;
      const token=++request;
      if (action!=='pause' && busy()) {
        log('WARNING','文档','请先暂停视频或处理页面弹窗');
        return;
      }
      if (action==='start') {
        for (const other of model.items) {
          if (other!==item && other.document?.running) await target(other.document,'pause');
        }
      }
      // 滚动外层 iframe 让阅读器进入视野，等待它自己的可见性回报。
      if (action!=='pause' && !r.visible && !(['start','restore'].includes(action) && prefs.keepPage)) {
        await send({type:'revealReader',path:r.path});
        for (let i=0;i<25 && token===request && !find(id)?.document.visible;i++) {
          await new Promise(resolve=>setTimeout(resolve,80));
        }
        if (token!==request || busy() || !find(id)?.document.visible) return false;
      }
      if (token!==request || !find(id)) return false;
      const value=action==='restore' ? item.history?.saved && {...item.history.saved,keepPage:prefs.keepPage} : {kind:item.kind,speed:prefs[LA.speedKey(item.kind)],keepPage:prefs.keepPage};
      if (action==='restore' && !value) return;
      const ok=await target(r,action,value);
      if (!ok) log('WARNING','文档','阅读器暂不可操作，请确认可见范围和加载状态');
      else if (action==='start' || action==='pause') log('INFO','文档',action==='start'?'开始滚屏':'暂停滚屏');
      notify();
      return ok;
    }
    function bind(data) {
      const old=model;
      model=data;
      for (const item of old?.items || []) {
        const d=item.document;
        if (!d) continue;
        const next=find(d.id);
        if (!next || old.header.chapter!==model.header.chapter) {
          if (d.running) target(d,'pause');
          continue;
        }
        if (d.revision>next.document.revision) Object.assign(next.document,d);
        if (d.atEnd && item.status!=='已完成' && next.status==='已完成') log('SUCCESS','文档','平台已确认阅读任务完成');
      }
      if (blocked()) pauseAll();
    }
    function handle(msg) {
      const d=msg.reading, item=find(d.id), r=item?.document;
      if (!r || r.docId!==msg.docId || r.frameId!==msg.frameId || r.revision>=d.revision) return;
      const reached=d.atEnd && !r.atEnd;
      Object.assign(r,d);
      item.pageLabels=d.labels;
      records.reading(item,r);
      if (d.running && blocked()) target(r,'pause');
      if (reached) {
        log('INFO','文档',item.required?'已到当前末尾，核对平台标记':'已到资料末尾');
        rescan();
      }
      notify();
    }
    function speed() {
      for (const item of model?.items || []) if(item.document?.running) target(item.document,'speed',prefs[LA.speedKey(item.kind)]);
    }
    return {bind,handle,control,pauseAll,speed,reset(){ pauseAll(); model=null; }};
  };
})();
