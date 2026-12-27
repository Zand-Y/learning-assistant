(() => {
  // 从本轮正文根开始沿引用向下走。乱序报告可合并，游离旧框架不会混入新章节。
  LA.aggregate = (header, reports) => {
    const items = [], frames = [], seen = new Set();
    let dialog = false;
    function visit(edge, owner) {
      if (seen.has(edge.path)) return;
      seen.add(edge.path);
      const report = reports.get(edge.path);
      const result = report?.error ? '扫描异常' : report ? '已响应' :
        edge.outside ? '跨域未匹配' : '未响应或路径未匹配';
      frames.push({path: edge.path, kind: edge.kind, result, counts: report?.counts});
      if (!report || report.error) return;
      dialog ||= !!report.dialog;
      if (owner && report.counts.pageLabels) owner.pageLabels = report.counts.pageLabels;
      if (owner && report.reading) {
        owner.document = {...report.reading,path:edge.path,docId:report.docId,frameId:report.frameId};
        owner.reader = true;
      }
      const children = new Map(report.frames.map(f => [f.path, f]));
      let merged = false;
      for (const raw of report.items) {
        const item = raw.player ? {...raw, player:{...raw.player, docId:report.docId, frameId:report.frameId}} : raw;
        let record;
        // 阅读器嵌套及播放器是已有资源的证据，不额外制造任务点。
        if (owner && !merged && !item.required && (owner.kind === item.kind ||
            (item.reader && ['PPT','网页'].includes(owner.kind)))) {
          if (item.player) owner.player = item.player;
          if (item.reader) owner.reader = true;
          if (!owner.title) owner.title = item.title;
          merged = true;
          record = owner;
        } else {
          record = {...item, key: [report.tabId, report.frameId, report.docId, item.local].join(':')};
          items.push(record);
        }
        if (children.has(item.target)) visit(children.get(item.target), record);
      }
      for (const child of children.values()) visit(child, owner);
    }
    const root=reports.get(header.root);
    const selected=/^cur(\d+)$/.exec(header.activeId || '')?.[1];
    if (root?.section && selected && selected!==root.section) {
      // 新目录和旧正文不得混用，尤其不能把旧视频记录绑定到新章节。
      header={...header,conflict:true,staleBody:true};
    }
    if (root?.section && !header.conflict) header={...header,section:root.section};
    if (header.root) visit({path: header.root, kind: '课程正文'}, null);
    if (header.staleBody) items.length=0;
    // 只有缺口与带任务编号的 PDF 一一对应时才补全。滚到底、本地书签均不代表完成。
    if (!header.conflict) {
      const candidates=items.filter(i=>i.pdfJob && !i.required && i.kind==='PDF');
      const unresolved=candidates.filter(i=>!i.pdfFinished);
      const pending=items.filter(i=>i.required && i.status!=='已完成');
      const stale=pending.filter(i=>i.kind==='视频' && i.status==='未完成' && i.videoFinished && i.jobKey);
      // 文字与附件冲突时，要求正文完整、编号唯一，目录剩余数精确等于其他待办。
      // 橙色 0 是过渡状态，不能当作完成勾。无法核实时保留原状态。
      if (stale.length && !dialog && frames.every(f=>f.result==='已响应') &&
          pending.every(i=>i.status==='未完成' && !i.manual) &&
          stale.every(v=>items.filter(i=>i.jobKey===v.jobKey).length===1) &&
          (header.checked && header.remaining===0 ||
           Number.isInteger(header.remaining) && header.remaining>0 &&
           header.remaining===pending.length-stale.length+unresolved.length)) {
        for (const video of stale) {
          video.status='已完成';
          video.fromCatalog=true;
        }
      }
      const explicit=pending.filter(i=>i.status!=='已完成').length;
      const matched=Number.isInteger(header.remaining) && header.remaining-explicit===unresolved.length;
      for (const pdf of candidates) {
        if (pdf.pdfFinished || header.checked || matched) {
          pdf.required=true;
          pdf.status=pdf.pdfFinished || header.checked ? '已完成' : '未完成';
          pdf.fromCatalog=!pdf.pdfFinished;
        }
      }
    }
    // 同名课件可能是不同任务，仅对编号和附件均一致的必做项去重。
    const jobsById=new Map();
    for (let index=0;index<items.length;index++) {
      const item=items[index];
      if (!item.required || !item.jobKey || !item.asset) continue;
      const key=JSON.stringify([item.kind,item.jobKey,item.asset]);
      const previous=jobsById.get(key);
      if (previous===undefined) {jobsById.set(key,index);continue;}
      const other=items[previous];
      if (item.status!==other.status || item.manual || other.manual) {
        other.manual=true;
        continue;
      }
      const live=i=>i.player?.paused===false || i.document?.running;
      if (live(item) && live(other)) {other.manual=true;continue;}
      if (live(item) || (!live(other) && !(other.player || other.document))) items[previous]=item;
      items.splice(index--,1);
    }
    const jobs = items.filter(i => i.required);
    const done = jobs.filter(i => i.status === '已完成').length;
    const pending = jobs.filter(i => i.status === '未完成').length;
    const missing = frames.filter(f => f.result !== '已响应').length;
    const stats = {
      total: jobs.length, done, pending, unknown: jobs.length - done - pending,
      resources: items.length - jobs.length, missing,
      manual: jobs.filter(i => i.manual).length
    };
    return {header, items, frames, stats, dialog, bodyId: reports.get(header.root)?.docId};
  };
})();
