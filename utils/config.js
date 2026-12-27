// 这些脚本按 manifest 的顺序在扩展的隔离世界加载，不往网页的 JS 环境写变量。
globalThis.LA = {
  version: globalThis.chrome?.runtime?.getManifest?.().version || '1.0.0',
  limits: {videoStall:45000, confirm:60000},
  courseURL: 'https://mooc1.chaoxing.com/mycourse/studentstudy',
  defaults: {enabled: true, debug: false, alerts:false, finishAlerts:false, sectionLimit:0, autoRead:true, continuous: false, advanceOnConfirm:true, includeExtras:false, keepPage:true, scrollSpeed:30, pdfSpeed:1200, theme: 'auto', folded: false, position: null},
  selectors: {
    body: 'iframe#iframe',
    heading: '.prev_title',
    active: '.posCatalog_active .posCatalog_name',
    catalog: '.posCatalog_select > .posCatalog_name, .posCatalog_select > .posCatalog_title',
    previous: '#prevNextFocusPrev',
    next: '#prevNextFocusNext',
    container: '.ans-attach-ct, .videoContainer',
    status: '[aria-label="任务点未完成"], [aria-label="任务点已完成"], [aria-label="任务点完成"]',
    videoJob: '.ans-job-video',
    video: 'iframe.ans-insertvideo-online, video',
    pdf: 'iframe.insertdoc-online-pdf, iframe#panView, embed[type="application/pdf"], object[type="application/pdf"]',
    reader: 'iframe#panView',
    page: '.pageNum'
  }
};

// PDF 独立保存速度。旧版的 scrollSpeed 只用于 PPT 和网页，原有设置保留。
LA.speedKey = kind => kind==='PDF' ? 'pdfSpeed' : 'scrollSpeed';
LA.speedLimit = {pdfSpeed:3000,scrollSpeed:120};
LA.readSpeed = (value,key='scrollSpeed') => {
  const n=Number(value);
  if (!Number.isFinite(n) || !n) return LA.defaults[key];
  return Math.max(5,Math.min(LA.speedLimit[key],5*Math.round(n/5)));
};

// 0 表示延续原有的跨节行为。队列保存这两个选项，避免刷新后改用新默认值。
LA.planOptions=[[0,'连续跨节'],[1,'仅本节'],[2,'连续 2 节'],[3,'连续 3 节'],[5,'连续 5 节'],[10,'连续 10 节']];
LA.studyPlan=(source={})=>({
  sectionLimit:LA.planOptions.some(([n])=>n===source.sectionLimit)?source.sectionLimit:
    source.sectionLimit==null?0:1,
  autoRead:source.autoRead===undefined || source.autoRead===true
});
LA.limitReached=(plan,index)=>plan.sectionLimit>0 && index>=plan.sectionLimit;
