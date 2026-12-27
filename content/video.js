// 每个框架只管理自己的原生播放器。命令由工作线程定向到当前文档。
(() => {
  const names = ['loadedmetadata','durationchange','play','playing','pause','timeupdate','waiting',
    'seeking','seeked','ratechange','ended','error','emptied','stalled','canplay','loadstart'];
  const finite = n => Number.isFinite(n) && n >= 0 ? n : null;
  function attach(video, send) {
    const id = crypto.randomUUID();
    let session = crypto.randomUUID();
    const clock = LA.watchClock();
    const abort = new AbortController();
    let mode = video.error ? 'error' : video.ended ? 'ended' : video.paused ? 'idle' : 'playing';
    let watched = 0, lastSent = -Infinity, timeout, revision = 0, managed = false;
    let lastPosition = null, playRequest = 0;
    const snapshot = () => ({
      id, duration:finite(video.duration), position:finite(video.currentTime) ?? 0,
      watched, mode, revision, session, paused:video.paused,
      canRestore:!!(video.controls && video.seekable?.length && video.paused && !video.ended)
    });
    function report(event) {
      revision++;
      lastSent = performance.now();
      send({type:'mediaEvent', event, player:snapshot()});
    }
    function freeze() { clock.sample(0,0,1,false); }
    function fail(reason) {
      clearTimeout(timeout);
      timeout = null;
      freeze();
      playRequest++;
      managed = false;
      mode = reason;
      if (!video.paused) video.pause();
      report(reason);
    }
    function watchProgress() {
      if (!managed) return;
      // 对没有触发 waiting 的断流也设上限，只有媒体前进才延后检查。
      if (timeout && video.currentTime === lastPosition) return;
      clearTimeout(timeout);
      lastPosition = video.currentTime;
      timeout = setTimeout(() => {
        timeout = null;
        if (!managed || video.paused || video.ended) return;
        if (video.currentTime > lastPosition) watchProgress();
        else fail('timeout');
      }, LA.limits.videoStall);
    }
    function listen(event) {
      const type = event.type;
      if (type==='emptied' || type==='pause' || type==='ended') playRequest++;
      if (type === 'emptied') {
        session = crypto.randomUUID();
        clock.reset();
        watched = 0;
        mode = 'idle';
        managed = false;
      } else if (type === 'error') {
        fail('error');
        return;
      } else if (video.ended || type === 'ended') {
        mode = 'ended';
        managed = false;
      } else if (type === 'pause') {
        if (!['blocked','timeout','error','stopped','interaction'].includes(mode)) mode = 'paused';
        managed = false;
      } else if (type === 'play') {
        mode = 'loading';
      } else if (type === 'seeking' || video.seeking) {
        mode = 'seeking';
      } else if (type === 'waiting' || (type === 'stalled' && video.readyState < 3)) {
        if (!video.paused) mode = 'waiting';
      } else if (type === 'playing' || type === 'seeked' ||
                 (type==='timeupdate' && !video.paused && video.readyState>=3 &&
                  video.currentTime>lastPosition && ['waiting','loading'].includes(mode)) ||
                 (type === 'canplay' && mode === 'waiting')) {
        mode = video.paused ? 'paused' : video.readyState >= 3 ? 'playing' : 'waiting';
      }
      if (['loading','waiting','seeking','playing'].includes(mode)) watchProgress();
      else { clearTimeout(timeout); timeout = null; }
      const now = performance.now();
      const running = mode === 'playing' && !video.paused && !video.seeking && !video.error && video.readyState >= 2;
      watched = clock.sample(now, video.currentTime, video.playbackRate, running);
      if (type !== 'timeupdate' || now - lastSent >= 450) report(type);
    }
    for (const name of names) video.addEventListener(name, listen, {signal:abort.signal});
    function command(action, position) {
      if (!video.isConnected) return false;
      // 只响应用户点击的书签。自定义或受限播放器始终使用平台续播位置。
      if (action === 'resumePoint') {
        if (!snapshot().canRestore || !Number.isFinite(position) || position <= 0 ||
            position >= video.duration || LA.hasDialog()) return false;
        for (let i=0; i<video.seekable.length; i++) {
          if (position >= video.seekable.start(i) && position < video.seekable.end(i)) {
            freeze();
            video.currentTime = position;
            return true;
          }
        }
        return false;
      }
      if (action === 'play') {
        if (video.error || video.ended) return false;
        if (LA.hasDialog()) { fail('interaction'); return false; }
        // 前一次 play 在暂停后才拒绝时，不能把新一轮播放误判为受阻。
        const request=++playRequest;
        managed = true;
        if (!video.paused) { report('playing'); return true; }
        mode = 'loading';
        watchProgress();
        report('request');
        // 浏览器或平台可能要求先在原播放器内点击。不改静音、速率或播放位置。
        try {
          video.play().catch(() => {
            if (request===playRequest && managed && !abort.signal.aborted) fail(video.error ? 'error' : 'blocked');
          });
        } catch { fail('blocked'); }
      } else if (['pause','stop','interaction'].includes(action)) {
        playRequest++;
        mode = action === 'pause' ? 'paused' : action === 'stop' ? 'stopped' : action;
        clearTimeout(timeout);
        timeout = null;
        managed = false;
        freeze();
        video.pause();
        report(action);
      } else return false;
      return true;
    }
    function destroy() {
      abort.abort();
      clearTimeout(timeout);
      if (managed) video.pause();
      managed = false;
    }
    return {id, snapshot, command, destroy};
  }
  // 仅识别标准可见模态对话框，无需读取题目、表单或验证码。
  LA.hasDialog = () => [...document.querySelectorAll('dialog[open],[aria-modal="true"],[role="alertdialog"],[role="dialog"]')]
    .some(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.getAttribute('aria-hidden') !== 'true');

  LA.createMedia = send => {
    const entries = new Map();
    return {
      sync() {
        const allowed = location.pathname.startsWith('/ananas/modules/video/');
        const current = new Set(document.querySelectorAll(allowed ? 'video' : '.videoContainer video'));
        for (const [video, item] of entries) {
          if (!current.has(video)) { item.destroy(); entries.delete(video); }
        }
        for (const video of current) {
          if (!entries.has(video)) entries.set(video,attach(video,send));
        }
      },
      snapshot: el => entries.get(el)?.snapshot(),
      command: (id, action, position) => [...entries.values()].find(v => v.id === id)?.command(action,position) || false,
      destroy() { for (const item of entries.values()) item.destroy(); entries.clear(); }
    };
  };
})();
