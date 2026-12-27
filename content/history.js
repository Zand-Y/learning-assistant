// 顶层维护对当前资源的引用。只把数值快照及不可读的记录键交给工作线程。
(() => {
  LA.history = ({send,notify,log}) => {
    const entries = new Map();
    function error(entry) {
      if (entry.error) return;
      entry.error = true;
      log('ERROR','记录','本地记录读写失败，请检查扩展存储');
      notify();
    }
    function flush(entry) {
      clearTimeout(entry.timer);
      entry.timer = null;
      if (!entry.key || !entry.pending) return;
      const sample = entry.pending;
      entry.pending = null;
      send({type:'saveRecord',key:entry.key,link:entry.link,sample}).then(ok => {
        if (!ok) error(entry);
      });
    }
    function queue(entry,sample,final) {
      const signature = JSON.stringify(sample);
      if (entry.signature !== signature) {
        entry.pending = {...sample,at:Date.now()};
        entry.signature = signature;
      }
      if (final) flush(entry);
      else if (!entry.timer && entry.pending) entry.timer = setTimeout(()=>flush(entry),1200);
    }
    function video(item,event) {
      const p = item.player, entry = item.history;
      if (!entry || !p?.session || !p.duration || p.mode === 'seeking') return;
      // 加载时的 0 和平台预定位均不能覆盖上一次保存的书签。
      if (!p.watched && event!=='ended') return;
      queue(entry,{kind:'video',session:p.session,position:p.position,duration:p.duration,watched:p.watched},
        ['paused','stopped','ended','error','timeout','interaction'].includes(p.mode) || event === 'seeked');
    }
    function reading(item,r) {
      if (!item.history || !r?.changed || !r.ready) return;
      queue(item.history,{kind:'reading',page:r.page,pages:r.pages,offset:r.offset,ratio:r.ratio},!r.running);
    }
    async function load(entry,identity,linkPromise) {
      try {
        [entry.key,entry.link]=await Promise.all([LA.recordKey(identity),linkPromise]);
        const data = (await chrome.storage.local.get(entry.key))[entry.key];
        entry.value ??= data;
        entry.saved = data;
        if (data && !data.link && entry.link)
          send({type:'linkRecord',key:entry.key,link:entry.link}).then(ok=>{
            if (!ok) log('WARNING','记录','旧书签暂时无法关联到当前课程');
          });
        entry.loaded = true;
        if (entry.pending) flush(entry);
        notify();
      } catch { error(entry); }
    }
    function bind(model) {
      const active = new Set(), seen = new Map();
      model.items.forEach((item,i) => {
        if (!(item.player?.id || item.document) || model.header.conflict) return;
        const base = LA.identity(model.header,item,i);
        const duplicate = seen.get(base) || 0;
        seen.set(base,duplicate+1);
        const identity = base + '/' + duplicate;
        let entry = entries.get(identity);
        if (!entry) {
          entry = {loaded:false};
          entries.set(identity,entry);
          load(entry,identity,LA.recordLink(model.header,item,i));
        }
        active.add(identity);
        item.history = entry;
        video(item,'scan');
      });
      for (const [id,entry] of entries) {
        if (!active.has(id)) { flush(entry); entries.delete(id); }
      }
    }
    function changed(changes) {
      for (const entry of entries.values()) {
        if (entry.key && changes[entry.key]) {
          entry.value = changes[entry.key].newValue;
          notify();
        }
      }
    }
    function flushAll() { for (const entry of entries.values()) flush(entry); }
    return {bind,video,reading,changed,flushAll,reset(){flushAll(); entries.clear();}};
  };
})();
