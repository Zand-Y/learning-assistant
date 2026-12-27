(() => {
  const s = LA.selectors;
  const all = (root, selector) => [...root.querySelectorAll(selector)];
  const clean = value => (value || '').replace(/\s+/g, ' ').trim().slice(0, 96);
  const title = el => clean(el?.getAttribute('title') || el?.textContent);
  const seconds = v => Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;

  const indexOfFrame = LA.indexOfFrame;
  LA.header = (doc = document) => {
    const active = title(doc.querySelector(s.active));
    // 仅读当前目录行。橙色数字表示剩余任务，绿色勾表示平台已确认本节。
    const row=doc.querySelector('.posCatalog_select.posCatalog_active');
    const badge=clean(row?.querySelector('.catalog_points_yi .orangeNew')?.textContent);
    const checked=!!row?.querySelector('.icon_Completed') && !badge;
    const remaining=/^\d+$/.test(badge) ? Number(badge) : checked ? 0 : null;
    const heading = title(doc.querySelector(s.heading));
    const catalog = all(doc, s.catalog).map(el => ({
      name: title(el), group: el.matches('.posCatalog_title'),
      id: el.closest('.posCatalog_select')?.id || '',
      current: !!el.closest('.posCatalog_active')
    }));
    // 实测页面的 document.title 是“学生学习页面”，不拿它冒充课名。
    // 仅接受标准 Course 微数据，兼容性分支需要在其他课程继续验证。
    const name = doc.querySelector('[itemtype$="/Course"] [itemprop="name"]');
    const body = doc.querySelector(s.body);
    // 仅选取标识课程和章节的三项，不保留链接或认证参数。
    const args = new URL(body?.src || doc.baseURI, doc.baseURI).searchParams;
    const course = args.get('courseid') || args.get('courseId');
    const section = args.get('knowledgeid') || args.get('knowledgeId');
    const index = body ? indexOfFrame(doc.defaultView, body.contentWindow) : -1;
    return {
      remaining, checked,
      scope: course ? [course,args.get('clazzid') || args.get('clazzId')] : null,
      section: section || doc.querySelector('.posCatalog_active')?.id || heading || active,
      activeId: doc.querySelector('.posCatalog_active')?.id || '',
      course: clean(name?.getAttribute('content')) || title(name),
      chapter: heading || active, conflict: !!(heading && active && heading !== active),
      catalog, previous: !!doc.querySelector(s.previous), next: !!doc.querySelector(s.next),
      root: index < 0 ? null : '0.' + index
    };
  };

  // 不解析 URL 参数。只根据公开的文件后缀和嵌入类型提供补充线索。
  function mediaKind(el) {
    if (el.matches(s.video)) return '视频';
    if (el.matches(s.pdf)) return 'PDF';
    const file = (el.getAttribute('src') || el.getAttribute('data') || '').split(/[?#]/)[0];
    const hint=el.getAttribute('title') || '';
    if (/\.pdf$/i.test(file) || /\.pdf$/i.test(hint)) return 'PDF';
    if (/\.pptx?$/i.test(file) || /\.pptx?$/i.test(hint)) return 'PPT';
    if (el.matches('iframe') && /网页阅读|阅读材料|阅读资料/.test(hint) && !/考试|测验|作业|答题/.test(hint)) return '网页';
    return '';
  }
  function role(el) {
    if (el.matches(s.reader)) return '阅读器';
    return mediaKind(el) || '嵌套框架';
  }
  function state(mark) {
    const label = mark?.getAttribute('aria-label');
    if (label === '任务点未完成') return '未完成';
    if (label === '任务点已完成' || label === '任务点完成') return '已完成';
    return mark ? '状态未知' : '未见标记';
  }
  function condition(block) {
    const text = block?.textContent || '';
    const match = text.match(/观看时长需\s*(?:≥|>=)\s*总时长的\s*(\d{1,3}(?:\.\d+)?)\s*%/);
    return match && +match[1] <= 100 ? +match[1] : null;
  }
  function taskTitle(el, block) {
    const prev = block?.previousElementSibling;
    const label = prev?.matches('ul,ol,h1,h2,h3,h4') ? title(prev) : '';
    return clean(el.getAttribute('title')) || label.replace(/[：:]$/, '');
  }

  LA.scan = (doc, path) => {
    const frames = [], items = [];
    const links = new Map();
    for (const el of all(doc, 'iframe')) {
      const src = el.getAttribute('src')?.trim();
      const index = indexOfFrame(doc.defaultView, el.contentWindow);
      const id = path + '.' + (index < 0 ? 'x' + frames.length : index);
      links.set(el, id);
      if ((!src || src === 'about:blank') && !el.hasAttribute('srcdoc') && !mediaKind(el)) continue;
      // 未获匹配的域名只报告类别，绝不扩大权限或请求其内容。
      let outside = false;
      try { outside = new URL(el.src, doc.baseURI).origin !== location.origin; } catch {}
      frames.push({path: id, kind: role(el), outside});
    }
    const marks = s.status + ', ' + s.videoJob;
    // 某些模板会把无障碍标签放到图标内部。同一图标只取最内层状态。
    const candidates = all(doc, 'video, iframe, embed, object, ' + marks)
      .filter(el => !el.matches(marks) || !el.querySelector(s.status));
    const groups = new Map();
    for (const el of candidates) {
      const key = el.closest(s.container) || el;
      if (!groups.has(key)) groups.set(key, {marks: [], media: []});
      const group = groups.get(key);
      if (el.matches(marks)) group.marks.push(el);
      if (mediaKind(el)) group.media.push(el);
    }
    // 同一个附件的图标和 iframe 通常是兄弟。只有能一对一关联才合并。
    // 若一个容器里有多个资源且指向不明，宁可保留未知任务，避免错误分配状态。
    const pairs = new Map(), used = new Set();
    for (const [block, group] of groups) {
      for (const mark of group.marks) {
        const matching = group.media.filter(el => !mark.closest(s.videoJob) || mediaKind(el) === '视频');
        if (group.marks.length === 1 && matching.length === 1) {
          pairs.set(matching[0], mark);
          used.add(mark);
        } else if (group.marks.length === 1 && !group.media.length &&
                   block.matches(s.container) && block.querySelectorAll('iframe').length === 1) {
          pairs.set(block.querySelector('iframe'), mark);
          used.add(mark);
        }
      }
    }
    for (const el of candidates) {
      const kind = mediaKind(el);
      const mark = pairs.get(el) || (el.matches(marks) && !used.has(el) ? el : null);
      if (!kind && !mark) continue;
      const block = el.closest(s.container);
      const player = el.matches('video') ? LA.media?.snapshot(el) || {
        duration: seconds(el.duration), position: seconds(el.currentTime)
      } : null;
      // 部分 PDF 任务只有附件编号和空图标。先收集证据，交给顶层与目录核对。
      const jobId=el.getAttribute('jobid')?.trim();
      const jobKey=jobId && !/^(0|null|undefined|false)$/i.test(jobId) ? jobId : null;
      // 章节正文可能只更新外层完成标记，图标的文字保留旧值。先采集证据，交给目录复核。
      const videoFinished=!!(jobKey && kind==='视频' && el.matches('iframe.ans-insertvideo-online') &&
        block?.matches('.ans-attach-ct.videoContainer.ans-job-finished') &&
        groups.get(block)?.media.length===1 && groups.get(block)?.marks.length===1 &&
        pairs.get(el)?.closest(s.videoJob) && state(mark)==='未完成');
      const pdfJob=!!(!mark && kind==='PDF' && el.matches('iframe.insertdoc-online-pdf') &&
        jobKey &&
        block && groups.get(block)?.media.length===1 && !groups.get(block).marks.length &&
        el.previousElementSibling?.matches('.ans-job-icon'));
      items.push({
        pdfJob, pdfFinished:pdfJob && block.matches('.ans-job-finished'),
        jobKey,videoFinished,
        asset: el.getAttribute('objectid') || el.getAttribute('jobid') || null,
        local: items.length, kind: kind || (mark.closest(s.videoJob) ? '视频' : '未知类型'),
        title: taskTitle(el, block), required: !!mark, status: state(mark),
        threshold: condition(block), target: links.get(el) || null,
        player, reader: el.matches(s.reader), manual: !kind && !mark.closest(s.videoJob)
      });
    }
    const counts = {
      attachment: all(doc, s.container).length, videoJob: all(doc, s.videoJob).length,
      status: all(doc, s.status).length, video: all(doc, 'video').length,
      videoFrame: all(doc, 'iframe.ans-insertvideo-online').length,
      pdf: all(doc, s.pdf).length, reader: all(doc, s.reader).length, pageLabels: all(doc, s.page).length,
      emptyIcons: all(doc, '.ans-job-icon').filter(e => !e.matches(marks)).length
    };
    const attention = !!doc.querySelector('iframe[src*="/modules/quiz/"],iframe[src*="/modules/work/"],iframe[src*="/modules/exam/"],iframe[title*="测验"],iframe[title*="作业"]');
    // 只取正文实际加载的小节号，父层标题可能先于 iframe 更新。
    const url=new URL(doc.baseURI);
    const section=url.pathname.startsWith('/mooc-ans/knowledge/cards') ?
      url.searchParams.get('knowledgeid') || url.searchParams.get('knowledgeId') : null;
    return {path, frames, items, counts, section, dialog:LA.hasDialog() || attention};
  };
})();
