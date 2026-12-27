// 顶层只调度本章视频。任务是否完成永远取自原网页，不由本地计时决定。
(() => {
  const errors = new Set(['error','blocked','timeout','interaction']);
  const moving = p => p && !p.paused && ['playing','waiting','loading','seeking'].includes(p.mode);
  LA.controller = ({prefs, send, notify, rescan, log, history, inSequence=()=>false}) => {
    let model, owner = null, follow = false, pending = false, endTimer, generation = 0, endedId = null;
    const recent = new Map(), reached = new Set(), confirmed = new Set();
    const find = id => model?.items.find(i => i.player?.id === id);
    const target = (p, action) => send({type:'mediaCommand', docId:p.docId, playerId:p.id, action});
    const blocked = () => model?.dialog || LA.hasDialog() || model?.header.conflict;
    function cancel(action = 'stop') {
      clearTimeout(endTimer);
      endedId = null;
      follow = pending = false;
      generation++;
      const p = find(owner)?.player;
      owner = null;
      if (p && p.mode !== 'ended') target(p,action);
    }
    function warn(text) { log('WARNING','视频',text); notify(); }
    function interaction() {
      if (!owner) return;
      const p = find(owner)?.player;
      cancel('interaction');
      if (p) p.mode = 'interaction';
      warn('检测到页面对话框，请手动处理并重新开始');
    }
    function checkGoal(item) {
      const p = item.player;
      if (!p?.id) return;
      if (LA.progress(p,item.threshold,item.history?.value).reached && !reached.has(p.id)) {
        reached.add(p.id);
        log('INFO','计时','已达页面预计时长，正在核对任务标记');
        rescan();
      }
      if (item.status === '已完成' && !confirmed.has(p.id)) {
        confirmed.add(p.id);
        if (p.watched > 0 || owner === p.id) log('SUCCESS','视频','平台已确认当前视频任务完成');
      }
    }
    async function control(id, action, automatic = false) {
      const item = find(id), p = item?.player;
      if (!p || !p.docId) return false;
      if (action === 'resumePoint') {
        const point = item.history?.saved;
        if (!point || !p.canRestore || blocked() || Math.abs(point.duration-p.duration)>1) return false;
        const ok = await send({type:'mediaCommand',docId:p.docId,playerId:id,action,position:point.position});
        if (!ok) warn('无法恢复书签，请在原播放器中定位');
        return ok;
      }
      if (action !== 'play') {
        if (owner === id) { follow = pending = false; generation++; clearTimeout(endTimer); owner = null; }
        const ok = await target(p,action);
        if (!ok) warn('播放器已失联，请重新扫描');
        else log('INFO','视频',action === 'pause' ? '已请求暂停' : '已停止连续学习');
        notify();
        return ok;
      }
      if (pending || p.mode === 'ended' || p.mode === 'error') return false;
      if (blocked()) { warn('页面正在切换或需要确认，请先处理'); return false; }
      if (model.items.some(i => i.player?.id !== id && moving(i.player))) {
        warn('另一个视频仍在播放，请先暂停它');
        return false;
      }
      if (owner && owner !== id) cancel();
      pending = true;
      endedId = null;
      const token = ++generation;
      owner = id;
      follow = !inSequence() && prefs.continuous && item.required && !item.manual;
      const ok = await target(p,'play');
      if (token !== generation) return false;
      pending = false;
      if (!ok) {
        owner = null;
        follow = false;
        p.mode = 'blocked';
        warn('无法启动，请在网页播放器内手动点击播放');
      } else log('INFO','视频',automatic ? '已请求连续播放下一视频' : '已请求正常播放');
      notify();
      return ok;
    }
    function tryNext() {
      const item = find(owner);
      if (!item || endedId !== owner || item.player.mode !== 'ended' || !follow) return;
      if (!prefs.continuous || blocked() || model.stats.missing || model.stats.manual || model.stats.unknown) {
        cancel();
        warn('连续播放已停止，请检查任务和页面提示');
        return;
      }
      if (item.status !== '已完成') return;
      // 只在结束后的一轮新扫描确认完成时前进，不跨过文档或未知必做项。
      const index = model.items.indexOf(item);
      const next = model.items.slice(index + 1).find(i => i.required && i.status !== '已完成');
      cancel();
      if (!next) { log('SUCCESS','视频','本节后续没有待播放任务'); return; }
      if (next.kind !== '视频' || next.status !== '未完成' || !next.player?.id ||
          next.player.mode !== 'idle' || document.hidden) {
        warn('下一项需要手动处理，已停止连续播放');
        return;
      }
      control(next.player.id,'play',true);
    }
    function bind(data) {
      if (model && (model.header.chapter !== data.header.chapter || model.header.root !== data.header.root)) reset();
      if (owner && !data.items.some(i => i.player?.id === owner)) cancel();
      model = data;
      for (const map of [recent,reached,confirmed]) {
        for (const id of map.keys()) if (!find(id)) map.delete(id);
      }
      for (const item of data.items) {
        const p = item.player;
        if (!p?.id) continue;
        const update = recent.get(p.id);
        if (update && update.revision > p.revision) Object.assign(p,update);
        else recent.set(p.id,{...p});
        checkGoal(item);
      }
      if (blocked()) interaction();
      else tryNext();
    }
    function handle(msg) {
      const p = msg.player, item = find(p.id);
      if (!item || item.player.docId !== msg.docId || item.player.frameId !== msg.frameId ||
          p.revision <= item.player.revision) return;
      Object.assign(item.player,p);
      history?.video(item,msg.event);
      recent.set(p.id,p);
      if (msg.event === 'emptied') { reached.delete(p.id); confirmed.delete(p.id); }
      if (owner && owner !== p.id && msg.event === 'play') {
        cancel('pause');
        warn('已暂停助手控制的视频，避免同时播放');
      }
      if (owner === p.id && (errors.has(p.mode) || ['paused','idle','stopped'].includes(p.mode))) {
        follow = false;
        owner = null;
        clearTimeout(endTimer);
        log(errors.has(p.mode) ? 'WARNING' : 'INFO','视频',
          errors.has(p.mode) ? '播放受阻或需人工处理，连续播放已停止' : '播放已暂停或停止，不会自动恢复');
      }
      checkGoal(item);
      if (msg.event === 'ended' && p.mode === 'ended') {
        log('INFO','视频','自然播放结束，重新检查平台标记');
        rescan();
        if (owner === p.id) {
          endedId = p.id;
          clearTimeout(endTimer);
          if (follow) endTimer = setTimeout(() => {
            if (owner === p.id) { cancel(); warn('等待确认超时，请手动核对平台状态'); }
          },LA.limits.confirm);
          else owner = null;
        }
      }
      notify();
      return item.player;
    }
    function reset() {
      cancel();
      recent.clear();
      reached.clear();
      confirmed.clear();
      model = null;
    }
    return {bind, handle, control, reset, interaction,
      pauseOwned(){if (owner) cancel('pause');}, syncFollow() {
      const item = find(owner);
      // storage.onChanged 可能恰在 play() 的异步回执前后到达，此时仍可能显示 idle。
      follow = !!(!inSequence() && prefs.continuous && item?.required && !item.manual && item.player.mode !== 'ended');
      if (!follow) clearTimeout(endTimer);
    }};
  };
})();
