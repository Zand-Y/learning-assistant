(() => {
  // 对连续 DOM 变动合并通知，不观察无关的播放进度条样式和动画。
  LA.observe = (notify, isTop) => {
    let timer = null;
    const schedule = () => {
      if (timer === null) timer = setTimeout(() => { timer = null; notify(); }, 260);
    };
    const relevant = 'dialog, [aria-modal="true"], [role="alertdialog"], [role="dialog"], ' + (isTop
      ? '.prev_title, .catalog_points_yi, .orangeNew, .icon_Completed, .posCatalog_select, .posCatalog_name, .posCatalog_title, iframe#iframe, #prevNextFocusNext, #prevNextFocusPrev'
      : 'iframe, video, object, embed, .ans-attach-ct, .videoContainer, .ans-job-icon, .ans-job-video, [aria-label*="任务点"], .pageNum');
    const matches = n => n.nodeType === 1 && (n.matches(relevant) || !!n.querySelector(relevant));
    const observer = new MutationObserver(changes => {
      for (const change of changes) {
        const target = change.target;
        if (change.type === 'attributes') {
          if (target.matches(relevant) || /ans-job|任务点|posCatalog|videoContainer|ans-attach-ct/.test(change.oldValue || '')) return schedule();
        } else if (target.parentElement?.closest(relevant) || target.closest?.(relevant) ||
          [...change.addedNodes, ...change.removedNodes].some(matches)) return schedule();
      }
    });
    observer.observe(document.documentElement, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeOldValue: true,
      attributeFilter: ['aria-label', 'jobid', 'title', 'class', 'src', 'id', 'data', 'type','open','role','aria-modal','aria-hidden','hidden','style']
    });
    const onLoad = e => { if (e.target?.matches?.(isTop ? 'iframe#iframe' : 'iframe')) schedule(); };
    document.addEventListener('load', onLoad, true);
    document.addEventListener('loadedmetadata', schedule, true);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener('load', onLoad, true);
      document.removeEventListener('loadedmetadata', schedule, true);
    };
  };
})();
