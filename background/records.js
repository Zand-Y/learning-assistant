// 记录和日汇总共用一条串行写入队列。无需工作线程常驻。
(() => {
  const activity=LA.activityKey;
  let queue=Promise.resolve();
  function enqueue(work,reply) {
    queue=queue.then(work).then(()=>reply?.(true)).catch(()=>reply?.(false));
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if (!msg || sender.id!==chrome.runtime.id || sender.frameId!==0 ||
        !sender.url?.startsWith(LA.courseURL)) return;
    const local=chrome.storage.local;
    if (msg.type==='registerCourse') {
      // registerCourse 的响应由标签协调器发送。
      enqueue(async()=>{
        const now=Date.now();
        const old=(await local.get(activity))[activity];
        const next=LA.addActivity(old,now,0,null,now);
        if (!old || old.since!==next.since || Object.keys(old.days||{}).length!==Object.keys(next.days).length)
          await local.set({[activity]:next});
      });
      return;
    }
    const {key,sample}=msg;
    if (!LA.isRecordKey(key)) return;
    const link=LA.cleanLink(msg.link);
    if (msg.type==='linkRecord' && link) {
      enqueue(async()=>{
        const old=(await local.get(key))[key];
        if (!old || old.link) return;
        await local.set({[key]:{...old,link}});
      },reply);
      return true;
    }
    if (msg.type!=='saveRecord' || !sample || !Number.isFinite(sample.at) ||
        !(sample.kind==='reading' || (sample.kind==='video' && /^[a-f0-9-]{36}$/.test(sample.session)))) return;
    enqueue(async()=>{
      const data=await local.get([key,activity]),old=data[key];
      const value=LA.mergeRecord(old,sample);
      const meta=LA.cleanLink(old?.link)||link;
      if (meta) value.link=meta;
      const patch={[key]:value};
      if (sample.kind==='video') {
        const delta=value.total-(old?.total||0);
        if (delta>0) patch[activity]=LA.addActivity(data[activity],sample.at,delta,meta?.course);
      }
      await local.set(patch);
    },reply);
    return true;
  });
})();
