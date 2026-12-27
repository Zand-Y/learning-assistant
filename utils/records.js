// 内容脚本与工作线程共用的纯函数。仅对课程、章节和附件标识取摘要，原文不落盘。
(() => {
  LA.recordKey = async identity => {
    const bytes = new TextEncoder().encode(identity);
    const digest = await crypto.subtle.digest('SHA-256',bytes);
    return 'study.v1.' + [...new Uint8Array(digest)].map(n=>n.toString(16).padStart(2,'0')).join('');
  };
  LA.identity = (header,item,index) => JSON.stringify([
    header.scope || header.course, header.section || header.chapter, item.kind,
    item.asset || [item.title,index]
  ]);
  const safe = n => Number.isFinite(n) && n >= 0 ? n : 0;
  // 发送的是该播放器实例自启动以来的绝对秒数。重复事件、重扫或重试只追加差额。
  LA.mergeRecord = (record = {}, sample) => {
    if (sample.kind === 'reading') {
      if (sample.at < record.at) return record;
      return {kind:'reading',at:sample.at,page:safe(sample.page),offset:Number.isFinite(sample.offset)?sample.offset:0,
        ratio:Math.min(1,safe(sample.ratio)),pages:safe(sample.pages)};
    }
    const prev = record.sessions || {};
    const before = safe(prev[sample.session]);
    const watched = Math.max(before,safe(sample.watched));
    const sessions = {...prev};
    delete sessions[sample.session];
    sessions[sample.session] = watched;
    const next = {...record,kind:'video',total:safe(record.total) + (watched - before),
      sessions:Object.fromEntries(Object.entries(sessions).slice(-24))};
    if (!record.at || sample.at >= record.at) {
      next.position = safe(sample.position);
      next.duration = safe(sample.duration) || safe(record.duration);
      next.at = sample.at;
    }
    return next;
  };
  LA.totalWatched = (player,record) => {
    const applied = record?.sessions?.[player.session] || 0;
    return (record?.total || 0) + Math.max(0,(player.watched || 0) - applied);
  };
})();
