(() => {
  const icons = {
    fold: 'm6 15 6-6 6 6',
    refresh: 'M20 10A8 8 0 1 0 19 16M20 4v6h-6',
    video: 'M3 5h13v14H3zM16 10l5-3v10l-5-3',
    doc: 'M5 2h9l5 5v15H5zM14 2v6h5M9 12h6M9 16h4',
    help: 'M9 9a3 3 0 1 1 4 3q-1 .5-1 2m0 3v.2M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0'
  };
  const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="' + icons[key] + '"/></svg>';
  const time = seconds => !Number.isFinite(seconds) ? '时长未知' :
    Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
  const tabs = ['本节', '目录', '记录', '诊断', '日志'];
  const states = {IDLE: '已扫描', SCANNING: '扫描中', NEED_USER: '待核对', ERROR: '异常'};

  LA.panel = (prefs, actions) => {
    const host = document.createElement('div');
    host.id = 'learning-assistant-panel';
    const root = host.attachShadow({mode: 'open'});
    // 模板只包含扩展常量。所有网页字符串均通过 textContent 插入。
    root.innerHTML = `<style>` + LA.styles + `</style>
      <aside aria-label="学习助手">
        <header><span class="logo" aria-hidden="true"></span><b>学习助手</b><span class="version">v${LA.version}</span>
          <span id="state" role="status"></span><button id="toggle">` + icon('fold') + `</button>
        </header><nav aria-label="面板视图"></nav>
        <main tabindex="0"></main>
        <textarea hidden readonly aria-label="脱敏诊断文本"></textarea>
        <footer><button id="settings">设置</button><button id="copy">复制脱敏诊断</button>
          <button class="primary" id="refresh">` + icon('refresh') + `重新扫描</button></footer>
      </aside>`;
    const $ = selector => root.querySelector(selector);
    const main = $('main'), aside = $('aside'), toggle = $('#toggle');
    const dark = matchMedia('(prefers-color-scheme: dark)');
    $('.logo').style.backgroundImage = 'url("' + LA.logo + '")';
    let view = 0, center, model, state, logs = [], resetTimer, drag, place;
    function add(parent, tag, text, cls = '') {
      const node = document.createElement(tag);
      node.className = cls;
      node.textContent = text || '';
      parent.append(node);
      return node;
    }
    const note = (text, tone = 'muted') => add(main, 'div', text, 'note ' + tone);
    const views = [];
    const labels = {
      idle:'就绪', loading:'启动中', playing:'播放中', waiting:'缓冲中', seeking:'定位中',
      paused:'已暂停', stopped:'已停止', ended:'已结束', error:'视频错误，请检查网络或刷新',
      timeout:'等待超时，请检查网络', blocked:'请在原播放器中点击播放',
      interaction:'请先处理页面提示'
    };
    function controls(item, card) {
      const p = item.player;
      const block = add(card,'div','','controls');
      const info = add(block,'div','','between');
      const status = add(info,'b','','accent');
      const duration = add(info,'span','','clock');
      const positionLabel = add(block,'div','','position');
      const track = add(block,'div','','track');
      const fill = add(track,'div');
      const count = add(block,'div','','metrics');
      const total = add(block,'div','','total');
      const measured = add(add(block,'div','','track measured'),'div');
      const goal = add(block,'div','','goal');
      const previous = add(block,'div','','muted bookmark');
      const resume = add(block,'button','恢复上次位置','restore');
      resume.onclick = e => { if (e.isTrusted) actions.video(p.id,'resumePoint'); };
      const buttons = add(block,'div','','row');
      const start = add(buttons,'button','开始学习','primary');
      const stop = add(buttons,'button','停止运行','stop');
      start.onclick = e => {
        if (e.isTrusted) actions.video(p.id, start.dataset.action);
      };
      stop.onclick = e => { if (e.isTrusted) actions.video(p.id,'stop'); };
      views.push(() => {
        const saved = item.history?.saved;
        const progress = LA.progress(p,item.threshold,item.history?.value);
        const live = ['loading','playing','waiting','seeking'].includes(p.mode);
        const ended = p.mode === 'ended';
        status.textContent = labels[p.mode] || '就绪';
        const timeline=LA.timeline(p,saved);
        const pct=timeline.duration ? Math.min(100,Math.round(timeline.position*1000/timeline.duration)/10) : null;
        duration.textContent = time(timeline.position) + ' / ' + time(timeline.duration);
        positionLabel.textContent = timeline.source==='bookmark' ? '上次位置 '+pct+'% · 等待播放器' :
          timeline.source==='estimate' ? '播放位置约 '+pct+'% · 沿用上次总时长' :
          pct===null ? '播放位置 · 等待元数据' : '播放位置 '+pct+'%';
        fill.style.width = (pct || 0) + '%';
        count.textContent = '本次有效播放 ' + time(p.watched);
        total.textContent = '本地累计 ' + time(progress.watched) +
          (progress.percent === null ? '' : '　占总时长 ' + progress.percent + '%') +
          (progress.remaining && item.status!=='已完成' ? ' · 仅按本地记录还差 ' + time(progress.remaining) : '');
        measured.style.width = (progress.percent || 0) + '%';
        const bookmark = saved?.position > 0 && (!p.duration || Math.abs(saved.duration - p.duration)<1);
        previous.hidden = (!bookmark || timeline.source==='bookmark') && !item.history?.error;
        previous.textContent = item.history?.error ? '本地保存失败，请查看日志' :
          bookmark ? '上次停在 ' + time(saved.position) + ' / ' + time(saved.duration) : '';
        resume.hidden = !bookmark || !p.canRestore || live || saved.position >= p.duration ||
          Math.abs(saved.position-p.position)<0.5;
        goal.textContent = item.status === '已完成' ? '平台已确认完成' :
          progress.reached ? '已达预计时长 · ' + (item.required ? '等待平台确认' : '资料无任务标记') :
          ended && item.required ? '播放结束 · 等待平台确认' :
          progress.byPosition === 0 ? '已到目标位置，观看时长以平台为准' :
          progress.byPosition !== null ? '距 ' + item.threshold + '% 位置 ' + time(progress.byPosition) + ' · 按时间轴估算' :
          item.threshold ? '等待播放器确认时长' : '页面未给出时长比例';
        goal.className = 'goal ' + (item.status === '已完成' ? 'ok' : progress.reached ? 'accent' : 'muted');
        start.dataset.action = live ? 'pause' : 'play';
        start.textContent = live ? '暂停学习' : ended ? '播放结束' :
          actions.sequenceState().resumeId===p.id ? (actions.sequenceState().plan?.sectionLimit?'继续计划':'继续并跨节连播') :
          ['paused','timeout','interaction'].includes(p.mode) ? '继续学习' : '开始学习';
        start.disabled = ended || p.mode === 'error' || (!live && (model.dialog || model.header.conflict));
        stop.disabled = p.mode === 'idle' || p.mode === 'stopped';
      });
    }
    function documentControls(item,card) {
      const r=item.document;
      const block=add(card,'div','','controls reading');
      const row=add(block,'div','','between');
      const page=add(row,'b','','accent');
      const percent=add(row,'span','','clock');
      const fill=add(add(block,'div','','track'),'div');
      const hint=add(block,'div','','muted');
      const speed=add(block,'label','','between speed');
      const speedText=add(speed,'span');
      const slider=add(speed,'input');
      slider.type='range';
      const key=LA.speedKey(item.kind);
      slider.dataset.pref=key;
      slider.min='5'; slider.max=String(LA.speedLimit[key]); slider.step='5';
      slider.setAttribute('aria-label',item.kind+' 滚屏速度，像素每秒');
      slider.className='scrollSpeed';
      const adjust=()=>{speedText.textContent='滚速 '+slider.value+' px/s';};
      slider.oninput=adjust;
      slider.onchange=e=>{
        if (e.isTrusted) actions.save({[key]:LA.readSpeed(slider.value,key)});
      };
      const actionsRow=add(block,'div','','row');
      const prev=add(actionsRow,'button','上一页','step');
      const play=add(actionsRow,'button','','primary');
      const next=add(actionsRow,'button','下一页','step');
      const restore=add(block,'button','','restore');
      for (const [button,action] of [[prev,'prev'],[next,'next'],[restore,'restore'],[play,'start']]) {
        button.onclick=e=>{
          if (e.isTrusted) actions.reading(r.id, action==='start' && r.running ? 'pause' : action);
        };
      }
      views.push(()=>{
        if (root.activeElement!==slider) slider.value=String(prefs[slider.dataset.pref]);
        adjust();
        page.textContent=r.pages ? '第 '+r.page+' / '+r.pages+' 页' : '连续文档';
        const pct=r.atEnd ? 100 : Math.min(99,Math.floor(100*r.ratio));
        percent.textContent=r.ready ? '阅读位置 '+pct+'%' : '等待内容';
        fill.style.width=pct+'%';
        const conflict=model.items.some(i=>i.player?.paused===false);
        const locked=!!(conflict || model.dialog || model.header.conflict);
        hint.textContent=r.atEnd ? (item.required ?
            (item.status==='已完成'?'已到末页 · 平台已确认完成':'已到末页 · 等待平台确认') : '已到资料末尾 · 未见任务标记') :
          r.checking ? '等待后续页面加载…' :
          model.dialog || r.reason==='dialog' ? '请先处理页面弹窗' :
          conflict ? '请先暂停视频，再操作课件' :
          !r.ready ? '尚无可滚动内容，请等待加载或手动查看' :
          !r.visible && !r.running ? (prefs.keepPage?'可直接滚屏，外层页面保持原位':'点击后自动定位课件') :
          r.reason==='lazy' ? '书签页尚未加载，稍后重试' :
          r.running ? '自动滚屏中 · 手动操作即暂停' :
          r.reason==='paused' ? '已暂停' : '页数以当前加载内容为准';
        play.textContent=r.running ? '暂停滚屏' : r.atEnd ? '已到末尾' : r.reason==='paused' ? '继续滚屏' : '自动滚屏';
        play.disabled=!r.running && (locked || !r.ready || r.atEnd);
        prev.disabled=locked || !r.ready || r.atStart;
        next.disabled=locked || !r.ready || r.atEnd;
        const mark=item.history?.saved;
        restore.hidden=!mark || !(mark.ratio>0) || Math.abs(mark.ratio-r.ratio)<0.001;
        restore.disabled=locked || !r.ready;
        restore.textContent=mark?.page ? '恢复上次阅读 · 第 '+mark.page+' 页' :
          '恢复上次阅读 · '+Math.floor(100*(mark?.ratio||0))+'%';
        if (item.history?.error) hint.textContent='阅读位置保存失败，请检查扩展存储';
      });
    }
    const phaseNames={RECONNECT:'等网络',BACKGROUND:'等返回',VIDEO_PLAYING:'连播中',DOC_READING:'阅读中',BUFFERING:'缓冲中',WAIT_CONFIRM:'等确认',
      NEXT_TASK:'启动中',NEXT_CHAPTER:'切节中',FINISHED:'已结束',PAUSED:'已暂停',NEED_USER:'待处理',SCANNING:'核对中'};
    function refreshState() {
      if (!state) return;
      const flow=actions.sequenceState();
      const phase=flow.active || flow.paused || flow.phase==='FINISHED' ? flow.phase : null;
      const el=$('#state');
      const label=state==='ERROR' ? states.ERROR : phaseNames[phase] || states[state];
      if (el.textContent!==label) el.textContent=label;
      el.className=state==='ERROR' || flow.paused || (!phase && state==='NEED_USER') ? 'warn' :
        (flow.active && phase!=='VIDEO_PLAYING' && phase!=='DOC_READING' || !phase && state==='SCANNING') ? 'busy' : '';
    }
    function updateVideo() {
      refreshState();
      if (view === 0) for (const update of views) update();
      if (view === 2) center?.update(model,state);
      if (view === 4) paint();
    }
    function overview() {
      const {header: h, stats: d, items} = model;
      add(main, 'small', h.course || '课程名未识别');
      add(main, 'h2', h.chapter || '章节未识别');
      if (!h.root) return note('未找到正文 iframe#iframe。等待页面加载或检查页面版本。', 'warn');
      if (h.conflict) note(h.staleBody?'目录已切换，正在等待新小节正文。':'目录选中项与标题不一致，可能正在切换章节。', 'warn');
      if (model.dialog) note('检测到页面弹窗，请手动处理后继续。','warn');
      if (d.missing) note(d.missing + ' 个框架未返回有效结果，当前统计可能不完整。请查看诊断。', 'warn');
      if (h.remaining>d.pending+d.unknown) note('目录还有 '+h.remaining+' 个未完成任务，等待页面同步后再切节。','warn');
      const box = add(main, 'div', '', 'summary');
      const row = add(box, 'div', '', 'between');
      add(row, 'b', '已识别任务点');
      add(row, 'b', d.done + ' / ' + d.total + ' 已完成', 'accent');
      const track = add(box, 'div', '', 'track');
      add(track, 'div').style.width = (d.total ? d.done * 100 / d.total : 0) + '%';
      add(box, 'small', '未完成 ' + d.pending + '　状态未知 ' + d.unknown + '　资料候选 ' + d.resources);
      const queue=add(main,'div','','queue');
      const queueHead=add(queue,'div','','between');
      const nowLabel=add(queueHead,'b','当前任务');
      const count=add(queueHead,'small','','accent');
      const now=add(queue,'div','','queueTask');
      const next=add(queue,'div','','queueNext muted');
      add(queue,'small','请只打开一个章节页，避免多端登录提醒。','muted');
      const group=add(main,'div','','sequence');
      const settings=add(group,'div','','planBox');
      const planHead=add(settings,'div','','between');
      const rangeLabel=add(planHead,'b','学习计划');
      const range=add(planHead,'select');
      range.id='sectionLimit';
      range.setAttribute('aria-label','计划范围（含本节）');
      for (const [value,label] of LA.planOptions) add(range,'option',label).value=value;
      const second=add(settings,'div','','between');
      const autoLabel=add(second,'label','');
      const auto=add(autoLabel,'input');
      auto.type='checkbox';
      auto.id='autoRead';
      add(autoLabel,'span','文档自动滚屏');
      const hint=add(second,'span','','muted');
      function changePlan(e) {
        const flow=actions.sequenceState();
        if (!e.isTrusted || flow.active || flow.paused || flow.restorable) return updateVideo();
        actions.save(e.target===range ? {sectionLimit:Number(range.value)} : {autoRead:auto.checked});
      }
      range.onchange=auto.onchange=changePlan;
      const buttons=add(group,'div','','row');
      const sequence=add(buttons,'button','一键跨节连播','primary');
      sequence.id='sequence';
      const end=add(buttons,'button','停止','stop');
      end.id='sequenceStop';
      const summary=add(group,'small');
      summary.setAttribute('role','status');
      sequence.onclick=e=>{
        if (e.isTrusted) actions.sequence(actions.sequenceState().active?'pause':'start');
      };
      end.onclick=e=>{if(e.isTrusted) actions.sequence('stop');};
      views.push(()=>{
        const flow=actions.sequenceState();
        const plan=flow.plan || LA.studyPlan(prefs);
        const index=flow.index || 1,limit=plan.sectionLimit;
        const locked=!!(flow.active || flow.paused || flow.restorable);
        range.disabled=auto.disabled=locked;
        if (range.value!==String(limit)) range.value=String(limit);
        auto.checked=plan.autoRead;
        rangeLabel.textContent=locked?'第 '+index+(limit?' / '+limit:'')+' 节':'学习计划';
        hint.textContent=locked?'停止后可修改':limit===1?'本节结束即停':limit?'包含当前小节':'到课程末尾';
        const q=LA.queueView(model,prefs,flow.currentId,plan,index);
        nowLabel.textContent=q.active?'正在处理':flow.restorable?'上次队列':'本节队列';
        count.textContent='剩余 '+q.count+' 项';
        now.textContent=now.title=q.current || (h.remaining>0?'等待目录同步':'已无待处理项');
        next.textContent=next.title='接下来 · '+q.next;
        const action=limit?'计划':'跨节连播';
        sequence.textContent=flow.active?'暂停'+action:flow.paused || flow.restorable?'继续'+action:
          limit===1?'开始本节学习':limit?'开始 '+limit+' 节计划':'一键跨节连播';
        const local=$('#continuous');
        if (local) local.parentElement.hidden=flow.active || flow.paused;
        end.hidden=!flow.active && !flow.paused && (!flow.restorable || !!flow.guardMessage);
        summary.className=flow.phase==='FINISHED'?'finished':'';
        summary.textContent=flow.guardMessage || flow.summary || (flow.restorable?'已找回本节队列，点击继续后重新核对任务。':'') || ((prefs.advanceOnConfirm?'视频任务确认后接续':'视频播完后接续')+
          (plan.autoRead?(prefs.includeExtras?' · 包含配套资料':' · 按任务顺序'):' · 遇到文档暂停'));
      });
      const heading = add(main,'div','','between section');
      add(heading, 'b', '本节内容 · ' + items.length);
      if (items.some(i => i.player?.id)) {
        const label = add(heading,'label','仅本节视频连播','muted');
        const check = add(label,'input');
        check.type = 'checkbox';
        check.id = 'continuous';
        check.checked = prefs.continuous;
        check.onchange = e => {
          if (e.isTrusted) actions.save({continuous:check.checked});
          else check.checked = prefs.continuous;
        };
      }
      if (!items.length) note('当前可读区域没有识别到任务或资料。');
      items.forEach((item, i) => {
        const video = item.kind === '视频';
        const card = add(main,'div','','resource');
        const row = add(card, 'div', '', 'entry');
        add(row, 'div', '', 'symbol').innerHTML = icon(item.manual ? 'help' : video ? 'video' : 'doc');
        const body = add(row, 'div', '', 'body');
        add(body, 'b', item.title || item.kind + ' ' + (i + 1));
        const meta = [item.kind, item.required ? '任务点' : '资料候选'];
        if (item.fromCatalog) meta.push('目录核对');
        if (item.manual) meta.push('请手动核对');
        if (item.reader) meta.push('发现阅读器');
        if (item.pageLabels) meta.push('页码元素 ' + item.pageLabels);
        if (item.player) meta.push(item.player.id ? '播放器' : '播放器仅识别');
        if (video && item.threshold !== null) meta.push('页面要求 ≥ ' + item.threshold + '%');
        add(body, 'small', meta.join(' · '));
        add(row, 'span', item.status, 'status ' + (!item.required ? 'muted' : item.status === '已完成' ? 'ok' : 'warn'));
        if (item.player?.id) controls(item,card);
        if (item.document) documentControls(item,card);
      });
      updateVideo();
      if (d.resources) note('资料候选未见明确任务标记，不计入任务点。');
    }
    function directory() {
      const h = model.header;
      const bar=add(main,'div','','chapterBar');
      const controls=add(bar,'div','','row');
      const hint=add(bar,'small','手动切节不会启动播放。');
      hint.setAttribute('role','status');
      for (const [direction,label] of [['previous','上一节'],['next','下一节']]) {
        const btn=add(controls,'button',label);
        btn.disabled=!h[direction] || state==='SCANNING' || state==='ERROR' || !!h.conflict;
        btn.onclick=e=>{if(e.isTrusted) hint.textContent=actions.move(direction);};
      }
      add(main, 'b', '目录条目 · ' + h.catalog.length);
      if (!h.catalog.length) note('未找到章节目录。');
      const explicit = h.catalog.some(x => x.current);
      for (const c of h.catalog) {
        const current = c.current || (!explicit && c.name === h.chapter);
        add(main, 'div', c.name, 'line' + (c.group ? ' group' : '') + (current ? ' active' : ''));
      }
    }
    function diagnose() {
      const {header: h, frames} = model;
      add(main, 'b', '框架报告 · ' + frames.length);
      note('上一节' + (h.previous ? '已找到' : '未发现') + '　下一节' + (h.next ? '已找到' : '未发现'));
      if (!frames.length) note('本页未定位到课程正文。', 'warn');
      for (const f of frames) {
        const c = f.counts;
        add(main, 'h3', f.path + '　' + f.kind + ' · ' + f.result, c ? 'accent' : 'warn');
        if (c?.readerOnly) add(main, 'small', '跨域阅读器 · 页码元素 ' + c.pageLabels);
        else if (c) add(main, 'small', '附件 ' + c.attachment + ' · 状态标记 ' + c.status + ' · 空图标 ' + c.emptyIcons +
          ' · 播放器 ' + c.video + ' · 视频框架 ' + c.videoFrame + ' · PDF 线索 ' + c.pdf + ' · 页码元素 ' + c.pageLabels);
      }
      note('未响应时请等待加载后重扫。跨域或未匹配的路径无法读取。页码元素数量不代表总页数。');
    }
    function history() {
      add(main, 'h3', '最近日志 · 仅本页保留');
      for (const line of logs) add(main, 'div', line, 'log ' + (/WARNING|ERROR/.test(line) ? 'warn' : 'muted'));
    }
    function showCard(key) {
      const index = model?.items.findIndex(item=>item.history?.key===key);
      if (index == null || index<0 || !model.header.root || model.header.conflict || state==='ERROR') return;
      view = 0;
      paint();
      const card = main.querySelectorAll('.resource')[index];
      if (!card) return;
      card.tabIndex = -1;
      card.focus({preventScroll:true});
      main.scrollTop += card.getBoundingClientRect().top-main.getBoundingClientRect().top-8;
    }
    function paint() {
      const scroll = main.scrollTop;
      views.length = 0;
      for (const [i, btn] of [...$('nav').children].entries()) btn.setAttribute('aria-pressed', String(i === view));
      if (view===2) {
        if (!center) {
          main.replaceChildren();
          center = LA.recordsCenter(main,showCard);
        }
        center.update(model,state);
        return;
      }
      center?.destroy();
      center = null;
      main.replaceChildren();
      if (state === 'ERROR') note('通信异常，请刷新课程标签页。', 'warn');
      if (!model && view !== 4) note('正在收集各层框架的识别结果…');
      else [overview, directory, null, diagnose, history][view]();
      main.scrollTop = scroll;
    }
    tabs.forEach((name, i) => {
      add($('nav'), 'button', name).onclick = e => {
        if (i===2 && !e.isTrusted) return;
        view = i;
        main.scrollTop = 0;
        $('textarea').hidden = true;
        paint();
        if (i === 1) {
          const current = $('.active');
          if (current) main.scrollTop = current.offsetTop - main.offsetTop - $('.chapterBar').offsetHeight - 36;
        }
      };
    });
    const settings=$('#settings');
    settings.onclick=async e=>{
      if (!e.isTrusted) return;
      if (!await actions.settings()) {
        settings.textContent='请重载';
        settings.title='扩展通信异常，请重新加载并刷新课程页面';
      }
    };
    $('#refresh').onclick = () => actions.refresh();
    const copy = $('#copy');
    copy.onclick = async e => {
      if (!e.isTrusted) return;
      const text = actions.diagnostic();
      if (!text) return;
      const fallback = $('textarea');
      fallback.hidden = true;
      try {
        await navigator.clipboard.writeText(text);
        copy.textContent = '已复制';
      } catch {
        fallback.value = text;
        fallback.hidden = false;
        fallback.select();
        copy.textContent = '请手动复制';
      }
      clearTimeout(resetTimer);
      resetTimer = setTimeout(() => { copy.textContent = '复制脱敏诊断'; }, 2200);
    };
    toggle.onclick = () => actions.save({folded: !prefs.folded});
    function clamp(pos) {
      const rect = aside.getBoundingClientRect();
      const x = Math.max(8, Math.min(innerWidth - rect.width - 8, pos?.x ?? innerWidth - rect.width - 18));
      const y = Math.max(8, Math.min(innerHeight - rect.height - 8, pos?.y ?? 88));
      host.style.setProperty('left', x + 'px', 'important');
      host.style.setProperty('top', y + 'px', 'important');
      host.style.setProperty('right', 'auto', 'important');
      place = {x,y};
    }
    const grip = $('header');
    grip.onpointerdown = e => {
      if (e.button !== 0 || e.target.closest('button')) return;
      grip.setPointerCapture(e.pointerId);
      drag = {x: e.clientX - place.x, y: e.clientY - place.y};
    };
    grip.onpointermove = e => {
      if (drag) clamp({x: e.clientX - drag.x, y: e.clientY - drag.y});
    };
    grip.onlostpointercapture = () => { if (drag) actions.save({position: place}); drag = null; };
    function apply() {
      if ($('#continuous')) $('#continuous').checked = prefs.continuous;
      updateVideo();
      for (const slider of root.querySelectorAll('.scrollSpeed')) {
        slider.value=String(prefs[slider.dataset.pref]);
        slider.oninput();
      }
      aside.classList.toggle('dark', prefs.theme === 'dark' || (prefs.theme === 'auto' && dark.matches));
      aside.classList.toggle('fold', prefs.folded);
      toggle.setAttribute('aria-label', prefs.folded ? '展开' : '折叠');
      toggle.setAttribute('aria-expanded', String(!prefs.folded));
      clamp(prefs.position);
    }
    document.documentElement.append(host);
    const resize = new ResizeObserver(() => { if (!drag) clamp(prefs.position); });
    resize.observe(aside);
    window.addEventListener('resize', apply);
    dark.addEventListener('change', apply);
    apply();
    return {
      apply, updateVideo,
      render(data, status, lines) {
        model = data;
        state = status;
        logs = lines;
        refreshState();
        $('#refresh').disabled = state === 'SCANNING';
        copy.disabled = !model || state === 'SCANNING';
        paint();
      },
      destroy() {
        center?.destroy();
        resize.disconnect();
        window.removeEventListener('resize', apply);
        dark.removeEventListener('change', apply);
        clearTimeout(resetTimer);
        host.remove();
      }
    };
  };
})();
