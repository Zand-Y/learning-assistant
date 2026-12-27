// 只记录正在使用助手的标签与文档编号。工作线程重启后会重新询问原页面。
(() => {
  const key='assistant.owner', pagesKey='assistant.courseTabs';
  // 仅记录已加载课程脚本的标签号。不需要读取标签网址，也不干预网站导航。
  async function singleCourse(tabId) {
    const ids=(await chrome.storage.session.get(pagesKey))[pagesKey] || [];
    const others=await Promise.all(ids.filter(id=>id!==tabId).map(async id=>{
      try {
        const present=await chrome.tabs.sendMessage(id,{type:'courseConflict'},{frameId:0});
        return present===true ? id : null;
      } catch {
        // 原页已经离开。失联且仍存在的旧播放实例还会由 acquire 单独复核。
        return null;
      }
    }));
    const live=others.filter(id=>id!==null);
    await chrome.storage.session.set({[pagesKey]:[...live,tabId]});
    return live.length===0;
  }
  let serial=Promise.resolve();
  const enqueue=work=>{
    const result=serial.then(work);
    serial=result.catch(()=>{});
    return result;
  };
  const owner=async()=> (await chrome.storage.session.get(key))[key];
  async function acquire(tabId,doc) {
    const old=await owner();
    if (old && (old.tabId!==tabId || old.doc!==doc)) {
      try {
        const active=await chrome.tabs.sendMessage(old.tabId,{type:'ownerProbe'},{documentId:old.doc});
        if (active!==false) return false;
      } catch {
        // 刷新或关闭后的旧文档已无法应答。若仍可达且只是暂时断开，保守拒绝。
        try {
          const tab=await chrome.tabs.get(old.tabId);
          if (old.tabId!==tabId && !tab.discarded) {
            const live=await chrome.tabs.sendMessage(old.tabId,{type:'ownerProbe'},{frameId:0}).catch(()=>false);
            if (live) return false;
          }
        } catch {}
      }
    }
    await chrome.storage.session.set({[key]:{tabId,doc}});
    return true;
  }
  const messages={
    finished:'本次连续学习计划已结束，返回课程可查看总结。',
    interaction:'页面需要人工确认，请返回课程处理。',
    network:'网络恢复等待超时，请检查连接后继续。',
    playback:'播放受阻或内容加载超时，请返回课程检查。',
    check:'任务状态需要核对，请返回课程查看提示。'
  };
  async function signal(tabId,reason) {
    if (!Object.hasOwn(messages,reason)) return false;
    const complete=reason==='finished';
    const badge={tabId,text:complete?'✓':'!'};
    await chrome.action.setBadgeBackgroundColor({tabId,color:complete?'#08785E':'#B45309'});
    await chrome.action.setBadgeText(badge);
    const setting=complete?'finishAlerts':'alerts';
    if (!chrome.notifications || !(await chrome.storage.local.get(setting))[setting]) return true;
    const stamp=(complete?'finishNotice.':'notice.')+tabId, now=Date.now();
    if (now-((await chrome.storage.session.get(stamp))[stamp]||0)<60000) return true;
    await chrome.notifications.create('learning-'+tabId,{
      type:'basic',title:complete?'学习助手 · 计划结束':'学习助手 · 需要处理',message:messages[reason],
      iconUrl:chrome.runtime.getURL('icons/icon-128.png')
    });
    await chrome.storage.session.set({[stamp]:now});
    return true;
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if (sender.id!==chrome.runtime.id || sender.frameId!==0 || !sender.tab || !sender.documentId ||
        !sender.url?.startsWith(LA.courseURL) || !['registerCourse','acquire','attention','clearAttention'].includes(msg?.type)) return;
    const tabId=sender.tab.id;
    enqueue(async()=>{
      if (msg.type==='registerCourse' || msg.type==='acquire') {
        if (!await singleCourse(tabId)) return false;
        return msg.type==='registerCourse' || acquire(tabId,sender.documentId);
      }
      if (msg.type==='attention') return signal(tabId,msg.reason);
      await chrome.action.setBadgeText({tabId,text:''});
      if (chrome.notifications) await chrome.notifications.clear('learning-'+tabId);
      return true;
    }).then(reply,()=>reply(false));
    return true;
  });
  chrome.tabs.onRemoved.addListener(tabId=>enqueue(async()=>{
    const ids=(await chrome.storage.session.get(pagesKey))[pagesKey] || [];
    if (ids.includes(tabId)) await chrome.storage.session.set({[pagesKey]:ids.filter(id=>id!==tabId)});
    if ((await owner())?.tabId===tabId) await chrome.storage.session.remove(key);
    await chrome.storage.session.remove('notice.'+tabId);
    await chrome.storage.session.remove('finishNotice.'+tabId);
  }));
})();
