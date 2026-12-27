(() => {
  const isTop = window === top;
  if (isTop && !location.href.startsWith(LA.courseURL)) return;
  if (LA.started) return;
  LA.started = true;

  let startRevision=0;
  const send = async data => {
    try {
      if (isTop && ((data.type==='mediaCommand' && data.action==='play') ||
                    (data.type==='readerCommand' && data.action==='start'))) {
        const revision=++startRevision;
        if (!sequence.active() && !await reserve()) return false;
        if (revision!==startRevision || !panel || document.hidden || !navigator.onLine ||
            LA.hasDialog() || model?.dialog || model?.header.conflict) return false;
      }
      return !!(await chrome.runtime.sendMessage(data));
    }
    catch { return false; } // 扩展刚重载，旧标签的上下文已失效。
  };
  let disconnect;
  function stopObserving() { disconnect?.(); disconnect = null; LA.media?.destroy(); }

  if (!isTop) {
    LA.media = LA.createMedia(send);
    // 子框架默认休眠。只有匹配顶层发出的正文路径才开始读取 DOM。
    const dirty = () => send({type: 'changed'});
    chrome.runtime.onMessage.addListener((msg, sender, reply) => {
      if (sender.id !== chrome.runtime.id) return;
      if (msg.type === 'revealReader') {
        // 仅由直接父窗口滚动具体附件，避免在顶层对准整个超高的正文框架。
        const path=LA.path();
        if (!disconnect || !path || msg.path?.split('.').slice(0,-1).join('.')!==path) return;
        const index=Number(msg.path.split('.').at(-1));
        const frame=[...document.querySelectorAll('iframe')].find(el=>el.contentWindow===window[index]);
        if (frame) frame.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
        reply(!!frame);
        return;
      }
      if (msg.type === 'mediaCommand') {
        reply(Boolean(disconnect && LA.media.command(msg.playerId,msg.action,msg.position)));
        return;
      }
      if (msg.type === 'sleep') { stopObserving(); reply(true); return; }
      if (msg.type !== 'probe') return;
      reply(true);
      const path = LA.path();
      if (!msg.root || !path || !(path === msg.root || path.startsWith(msg.root + '.'))) {
        stopObserving();
        return;
      }
      try {
        disconnect ??= LA.observe(dirty, false);
        LA.media.sync();
        const data = LA.scan(document, path);
        send({type: 'report', round: msg.round, data});
      } catch {
        send({type: 'report', round: msg.round, data: {path, error: true}});
      }
    });
    window.addEventListener('pagehide', stopObserving);
    window.addEventListener('pageshow', dirty);
    dirty();
    return;
  }

  const prefs = {...LA.defaults};
  const log = LA.logger(prefs);
  let panel, round, header, model, state = 'IDLE', finishTimer, nextTimer, busy = false;
  let changed = false, previousSummary = '', suspended = false;
  const reports = new Map(), readerUpdates = new Map(), playerUpdates = new Map();
  let grace=false, probeRetries=0;
  function entry(level, module, description,phase=state) {
    log.add(level,module,phase,description);
    if (level==='WARNING' && module==='视频' && !guardMessage &&
        /播放受阻|无法启动|等待确认超时|对话框|播放器已失联/.test(description)) attention(description);
  }
  function draw() { panel?.render(model, state, log.lines); }
  const records = LA.history({send,notify:()=>panel?.updateVideo(),log:entry});
  const reading = LA.readingControl({send,notify:()=>panel?.updateVideo(),rescan:schedule,log:entry,records,prefs});
  const playback = LA.controller({
    prefs, send, history:records, inSequence:()=>sequence.active(), notify:() => panel?.updateVideo(), rescan:schedule, log:entry
  });
  const checkpoint=LA.checkpoints({storage:chrome.storage.local,notify:()=>panel?.updateVideo(),
    warn:()=>entry('WARNING','队列','本机队列读写失败，当前播放不受影响')});
  let holdingUntil=0,guardMessage='',conflictVersion=0;
  const multiPage='检测到多个学习通章节页。请只保留一个，按页面提示处理后再手动继续。';
  function conflict() {
    conflictVersion++;
    startRevision++;
    holdingUntil=0;
    if (guardMessage!==multiPage) entry('WARNING','标签页',multiPage);
    guardMessage=multiPage;
    sequence.interrupt();
    playback.pauseOwned();
    reading.pauseAll();
    records.flushAll();
    panel?.updateVideo();
  }
  const running=()=>sequence.active() || Date.now()<holdingUntil ||
    !!model?.items.some(i=>i.player?.paused===false || i.document?.running);
  async function reserve() {
    const version=conflictVersion;
    const ok=await send({type:'acquire'});
    if (version!==conflictVersion) return false;
    if (ok) {
      holdingUntil=Date.now()+1500;
      guardMessage='';
      send({type:'clearAttention'});
    } else guardMessage='未取得播放控制。请只保留一个学习通章节页，再手动继续。';
    panel?.updateVideo();
    return ok;
  }
  function attention(message) {
    if (/其他标签/.test(message)) return;
    const reason=/弹窗|对话框|页面提示|测验|作业|验证/.test(message)?'interaction':
      /网络已断开/.test(message)?'network':/播放|视频|加载/.test(message)?'playback':'check';
    send({type:'attention',reason});
  }
  const sequence=LA.sequence({prefs,playback,reading,checkpoint,attention,
    finished:()=>send({type:'attention',reason:'finished'}),
    authorize:async()=>{await checkpoint.ready();return reserve();},
    log:entry,notify:()=>panel?.updateVideo(),
    rescan:schedule,scanning:()=>busy || !!nextTimer});
  function finish(id, failed = false) {
    if (!panel || id !== round) return;
    const next=LA.aggregate(header, reports);
    // 520ms 是初次收集窗口。慢框架可延长一次；期间保留旧实例和实时事件。
    if (!failed && !grace && !next.dialog && header.root && next.stats.missing &&
        (sequence.active() || model?.items.some(i=>i.player?.paused===false || i.document?.running))) {
      grace=true;
      entry('DEBUG','框架','等待迟到的正文或媒体报告');
      finishTimer=setTimeout(()=>finish(id),2000);
      return;
    }
    // 个别框架可能漏回一轮消息。保留正在运行的实例，最多再发起两轮独立扫描。
    if (next.stats.missing && !next.dialog && !next.header.conflict && sequence.active() &&
        model?.bodyId && (!next.bodyId || next.bodyId===model.bodyId) && probeRetries<2 &&
        model.items.some(i=>i.player?.paused===false || i.document?.running)) {
      probeRetries++;
      entry('WARNING','框架','当前小节报告不全，重新核对 '+probeRetries+'/2');
      return scan();
    }
    probeRetries=0;
    clearTimeout(finishTimer);
    busy = false;
    for (const {player} of next.items) {
      if (!player?.id) continue;
      const update=playerUpdates.get(player.id);
      if (update?.docId===player.docId && update?.frameId===player.frameId &&
          update?.player.revision>player.revision) Object.assign(player,update.player);
    }
    model=next;
    if (model.bodyId && !model.header.conflict) checkpoint.bind(model.header);
    records.bind(model);
    playback.bind(model);
    reading.bind(model);
    sequence.bind(model);
    const d = model.stats;
    state = failed ? 'ERROR' : !header.root || header.conflict || d.missing || d.manual || d.unknown ? 'NEED_USER' : 'IDLE';
    const summary = JSON.stringify([header.chapter, state, d, model.frames.length]);
    if (failed) entry('ERROR', '通信', '扩展通信失败，请刷新课程页');
    else if (summary !== previousSummary) {
      entry(state === 'IDLE' ? 'SUCCESS' : 'WARNING', '扫描',
        '识别到 ' + d.total + ' 个任务点、' + d.resources + ' 份候选资料，未响应或异常框架 ' + d.missing + ' 个');
    }
    previousSummary = summary;
    entry('DEBUG', '框架', '本轮收到 ' + reports.size + ' 个框架报告');
    draw();
    if (changed) schedule();
  }
  function scan(manual = false) {
    if (!panel) return;
    clearTimeout(nextTimer);
    nextTimer = null;
    clearTimeout(finishTimer);
    round = crypto.randomUUID(); // 刷新和换章节时都不会复用上一次扫描编号。
    const id = round;
    busy = true;
    grace = false;
    changed = false;
    reports.clear();
    readerUpdates.clear();
    playerUpdates.clear();
    header = LA.header();
    state = 'SCANNING';
    if (manual) {
      previousSummary = '';
      entry('INFO', '扫描', '手动重新扫描');
    }
    if (model?.header.chapter !== header.chapter || model?.header.root !== header.root ||
        model?.header.activeId!==header.activeId) {
      playback.reset();
      reading.reset();
      model = null;
    }
    draw();
    finishTimer = setTimeout(() => finish(id), 520);
    send({type: 'probe', round, root: header.root}).then(ok => {
      if (!ok && round === id) {
        clearTimeout(finishTimer);
        finish(id, true);
      }
    });
  }
  function schedule() {
    if (!panel) return;
    if (busy) { changed = true; return; }
    if (!nextTimer) nextTimer = setTimeout(() => { nextTimer = null; scan(); }, 150);
  }
  chrome.runtime.onMessage.addListener((msg, sender, reply) => {
    if (sender.id !== chrome.runtime.id) return;
    if (msg.type==='courseConflict') {
      reply(!suspended);
      if (panel && !suspended) conflict();
      return;
    }
    if (msg.type==='ownerProbe') { reply(!!panel && running()); return; }
    reply(true);
    if (!panel) return;
    if (msg.type === 'mediaEvent') {
      const last=playerUpdates.get(msg.player.id);
      if (!last || msg.player.revision>last.player.revision) playerUpdates.set(msg.player.id,msg);
      if (msg.event==='play') reading.pauseAll();
      const accepted=playback.handle(msg);
      if (accepted && !guardMessage) sequence.mediaEvent(msg.event,accepted);
      return;
    }
    if (msg.type === 'readerEvent') {
      // 首次可见性回报可能早于汇总，先按文档及版本号合并，避免沿用初始值。
      if (msg.round===round) {
        const last=readerUpdates.get(msg.docId);
        if (!last || last.revision<msg.reading.revision) readerUpdates.set(msg.docId,msg.reading);
        const pending=reports.get(msg.path);
        if (pending?.docId===msg.docId && pending.reading?.id===msg.reading.id &&
            pending.reading.revision<msg.reading.revision) pending.reading=msg.reading;
      }
      reading.handle(msg);
      return;
    }
    if (msg.type === 'changed') schedule();
    if (msg.type !== 'report' || msg.round !== round) return;
    // 同源阅读器还会回传通用扫描，专用快照优先于同一文档的通用结果。
    const early=readerUpdates.get(msg.docId);
    if (early && early.id===msg.data.reading?.id && early.revision>msg.data.reading.revision) msg.data.reading=early;
    const prior=reports.get(msg.data.path);
    if (prior?.reading && prior.docId===msg.docId && !msg.data.reading) return;
    reports.set(msg.data.path, {...msg.data, tabId: msg.tabId, frameId: msg.frameId, docId: msg.docId});
    // panView 可能经过重定向。只授权本轮正文下被父框架标为阅读器的窗口。
    for (const frame of msg.data.frames || []) {
      if (header.root && ['阅读器','PDF','PPT','网页'].includes(frame.kind) && frame.path.startsWith(header.root + '.')) {
        send({type: 'readerProbe', round, path: frame.path, kind:frame.kind});
      }
    }
    // 慢框架可补报，已经过期的轮次在上方被拦截。
    if (!busy || grace && !LA.aggregate(header,reports).stats.missing) finish(round);
  });
  function cancelStart() {
    startRevision++;
    holdingUntil=0;
    guardMessage='';
    send({type:'clearAttention'});
  }
  function disable() {
    startRevision++;
    clearTimeout(finishTimer);
    clearTimeout(nextTimer);
    nextTimer = round = null;
    busy = changed = false;
    probeRetries=0;
    sequence.destroy(suspended);
    records.reset();
    playback.reset();
    reading.reset();
    stopObserving();
    if (panel) {
      panel.destroy();
      send({type: 'sleep'});
    }
    panel = model = header = null;
    reports.clear();
    readerUpdates.clear();
    playerUpdates.clear();
    log.lines.length = 0;
    previousSummary = '';
  }
  const move=LA.manualNavigation({
    getModel:()=>model,getFlow:()=>sequence.state(),
    blocked:()=>busy || !!nextTimer || !!guardMessage || state==='ERROR' || running(),
    beforeMove:()=>{
      cancelStart();
      records.flushAll();
      playback.reset();
      schedule();
    }
  });
  function sync() {
    if (suspended || !prefs.enabled) return disable();
    if (panel) { panel.apply(); return; }
    panel = LA.panel(prefs, {
      refresh: () => scan(true),
      move,settings:()=>send({type:'openSettings'}),
      sequence: action=>{
        if (action!=='start') cancelStart();
        sequence.control(action);
      },
      sequenceState: ()=>({...sequence.state(),guardMessage}),
      video: (id, action) => {
        cancelStart();
        const flow=sequence.state();
        if (action==='stop' && (flow.active || flow.paused)) sequence.control('stop');
        else sequence.interrupt();
        return playback.control(id,action);
      },
      reading: (id, action) => {cancelStart();sequence.interrupt();return reading.control(id,action);},
      diagnostic: () => model ? LA.diagnostic(model, log.lines) : '',
      save: async patch => {
        Object.assign(prefs, patch);
        if ('continuous' in patch) playback.syncFollow();
        if ('scrollSpeed' in patch || 'pdfSpeed' in patch) reading.speed();
        panel?.apply();
        try { await chrome.storage.local.set(patch); }
        catch { entry('ERROR', '设置', '保存失败，请刷新页面'); draw(); }
      }
    });
    disconnect = LA.observe(() => {
      if (LA.hasDialog()) { sequence.blocked(); playback.interaction(); reading.pauseAll(); }
      schedule();
    }, true);
    state = 'IDLE';
    entry('INFO', '面板', '识别已启动，等待手动播放');
    scan();
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local') return;
    records.changed(changes);
    if (!Object.keys(changes).some(key => Object.hasOwn(LA.defaults,key))) return;
    const previousFollow = prefs.continuous;
    for (const key of Object.keys(LA.defaults)) {
      if (changes[key]) prefs[key] = changes[key].newValue ?? LA.defaults[key];
    }
    if (previousFollow !== prefs.continuous) playback.syncFollow();
    if (changes.scrollSpeed || changes.pdfSpeed) reading.speed();
    sync();
  });
  async function start() {
    try { Object.assign(prefs, await chrome.storage.local.get(LA.defaults)); }
    catch { entry('ERROR', '设置', '读取失败，暂用默认设置'); }
    sync();
    const version=conflictVersion;
    const [single,ticket]=await Promise.all([
      chrome.runtime.sendMessage({type:'registerCourse'}).catch(()=>null),LA.takeRoute()
    ]);
    if (!panel || suspended || version!==conflictVersion) return;
    if (single===false) return conflict();
    if (single!==true) {
      guardMessage='无法核对课程标签，请检查扩展是否已加载。';
      panel.updateVideo();
      return;
    }
    sequence.restore(ticket);
  }
  window.addEventListener('online',()=>sequence.online());
  window.addEventListener('offline',()=>{sequence.offline();records.flushAll();});
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) { sequence.hidden(); records.flushAll(); }
    else sequence.visible();
  });
  window.addEventListener('pagehide', () => { suspended = true; disable(); });
  window.addEventListener('pageshow', e => { if (e.persisted) { suspended = false; start(); } });
  start();
})();
