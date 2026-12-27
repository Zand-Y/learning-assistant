// 记实际经过的播放秒数。进度条位置仅用于验证媒体在向前走，不用于补记历史。
(() => {
  LA.watchClock = () => {
    let seconds = 0, last = null;
    return {
      sample(now, position, rate, running) {
        if (running && rate > 0 && Number.isFinite(position)) {
          if (last && last.rate === rate) {
            const wall = (now - last.now) / 1000;
            const media = (position - last.position) / rate;
            // 排除睡眠唤醒、跳变、回跳及缺少采样的长间隔。倍速不会放大实际时长。
            if (wall > 0 && wall <= 2.5 && media > 0 && media <= wall + 0.35) {
              seconds += Math.min(wall, media);
            }
          }
          last = {now, position, rate};
        } else last = null;
        return seconds;
      },
      reset() { seconds = 0; last = null; }
    };
  };
  // 预加载关闭时，页面可能先提供续播点，稍后才提供总时长。
  // 仅作为展示依据，绝不把旧书签传给计时、达标或切节逻辑。
  LA.timeline = (p,saved) => {
    const known=Number.isFinite(p.duration) && p.duration>0;
    const position=Number.isFinite(p.position) && p.position>0 ? p.position : 0;
    if (known) return {position,duration:p.duration,source:'live'};
    if (Number.isFinite(saved?.duration) && saved.duration>0 && position<=saved.duration) {
      if (position>0) return {position,duration:saved.duration,source:'estimate'};
      if (p.mode==='idle' && saved.position>0 && saved.position<=saved.duration)
        return {position:saved.position,duration:saved.duration,source:'bookmark'};
    }
    return {position,duration:null,source:'loading'};
  };
  LA.progress = (p, threshold, record) => {
    const duration = Number.isFinite(p.duration) && p.duration > 0 ? p.duration : null;
    const watched = LA.totalWatched(p, record);
    const goal = duration && threshold > 0 && threshold <= 100 ? duration * threshold / 100 : null;
    return {
      watched,
      positionPercent:duration ? Math.min(100,Math.round((p.position || 0)*1000/duration)/10) : null,
      byPosition:goal ? Math.max(0,Math.ceil(goal-(p.position || 0))) : null,
      percent: duration ? Math.min(100, Math.floor(100 * watched / duration)) : null,
      remaining: goal ? Math.max(0, Math.ceil(goal - watched)) : null,
      reached: !!goal && watched >= goal
    };
  };
})();
