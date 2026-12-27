// 只在「记录」打开时订阅。跨课程信息与别名在单独的封闭视图中展示。
(() => {
  const pad=n=>String(n).padStart(2,'0');
  const duration=value=>{
    if (value==null) return '—';
    const n=Math.max(0,Math.floor(value)||0),m=Math.floor(n/60);
    return (m>=60?Math.floor(m/60)+':'+pad(m%60):m)+':'+pad(n%60);
  };
  const aliasKey=id=>'alias.v1.'+id;
  const code=id=>id.slice(0,5).toUpperCase();
  const template=`<style>
    *{box-sizing:border-box}
    [hidden]{display:none!important}
    button,select,input{font:inherit;color:inherit;border:1px solid var(--line);border-radius:8px;padding:5px 8px;background:var(--paper);min-width:0}
    button,select,summary{cursor:pointer}
    button{color:var(--blue);font-weight:600;white-space:nowrap}
    :focus-visible{outline:2px solid var(--blue);outline-offset:1px}
    .row,.filters{display:flex;gap:6px;align-items:center}
    select,input,.fill{flex:1;min-width:0}
    form,.box{margin-top:10px}
    .box{padding:12px;border-radius:14px;background:var(--soft)}
    .stats,.bars{display:grid;text-align:center;font-variant-numeric:tabular-nums}
    .stats{grid-template-columns:repeat(3,1fr);margin:8px 0 14px}
    .stats b{display:block;font-size:15px;color:var(--blue);overflow-wrap:anywhere}
    small,.hint,.bars,.stats{font-size:12px;color:var(--muted)}
    .bars{grid-template-columns:repeat(7,1fr);gap:2px;font-size:11px}
    .bars span{display:flex;flex-direction:column;align-items:center;justify-content:end;min-height:84px}
    i{display:block;border-radius:4px;width:14px;background:var(--blue);opacity:.4;margin:3px auto}
    .bars span:last-child i{opacity:1}
    .bars span:last-child,.good{color:var(--blue);font-weight:600}
    .hint{margin:8px 0}
    .filters{margin:15px 0 6px;gap:2px}
    .filters button{font-size:12px;color:var(--muted);border:0;padding:4px 9px}
    .filters [aria-pressed=true],button:hover{background:var(--soft);color:var(--blue)}
    details{border-bottom:1px solid var(--line);padding:10px 0}
    summary{display:flex;gap:9px;align-items:center;list-style:none}
    summary::after{content:'›';color:var(--muted);font-size:18px}
    [open] summary::after{transform:rotate(90deg)}
    summary b,small{display:block;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    strong{background:var(--soft);color:var(--blue);font-size:11px;border-radius:10px;line-height:34px;width:34px;text-align:center}
    strong.doc{background:var(--base);color:var(--ok)}
    .detail{background:var(--base);color:var(--muted);padding:10px;margin-top:8px;border-radius:10px;font-size:12px;overflow-wrap:anywhere;line-height:1.8}
    .detail button{margin-top:6px}
    #more{margin-top:10px;width:100%}
    #error{color:var(--warn)}
  </style>
  <div id="loading" role="status">正在读取本机记录…</div>
  <button hidden id="retry">重新读取</button>
  <section hidden>
    <div class="row"><select aria-label="记录范围"></select><button id="edit">设置别名</button></div>
    <form class="row" hidden><input aria-label="本机课程别名" placeholder="清空后恢复默认名称" maxlength="24" autocomplete="off"><button>保存</button><button type="button" id="cancel">取消</button></form>
    <div id="error" role="status"></div>
    <div class="box"><div class="row"><b class="fill">有效播放时长</b><small>仅视频 · 本机</small></div>
      <div class="stats"><div>今日<b>—</b></div><div>近 7 天<b>—</b></div><div>累计<b>—</b></div></div>
      <div class="bars" aria-label="最近七天的有效播放时长"></div>
    </div>
    <div class="hint">— 表示尚未采集。升级前的时长只计入累计。</div>
    <div class="filters"><b class="fill">最近记录</b><button value="all">全部</button><button value="video">视频</button><button value="reading">文档</button></div>
    <div id="list"></div><button id="more">加载更多</button>
    <div class="hint" id="legacy"></div>
    <div class="hint">记录保存在此浏览器配置中，切换学习通账号后可能共用。书签位置不代表任务已完成。</div>
  </section>`;
  LA.recordsCenter=(main,showCard)=>{
    const host=document.createElement('div');
    main.append(host);
    const root=host.attachShadow({mode:'closed'});
    root.innerHTML=template;
    const $=selector=>root.querySelector(selector);
    const select=$('select'),form=$('form'),list=$('#list'),input=$('input');
    const add=(parent,tag,text,cls='')=>{
      const el=document.createElement(tag);
      el.textContent=text;
      el.className=cls;
      parent.append(el);
      return el;
    };
    const records=new Map(),aliases=new Map(),chapters=new Map(),matches=new Map();
    let model,state,activity,scope='',current='',selected='',manual=false,filter='all',limit=10;
    let ready=false,disposed=false,pending=[],signature='',lastDay='',scheduled=false;
    function schedule() {
      if (!ready || scheduled || disposed) return;
      scheduled=true;
      queueMicrotask(()=>{
        scheduled=false;
        if (!disposed) render();
      });
    }
    function apply(key,value) {
      if (key===LA.activityKey) activity=value;
      else if (LA.isRecordKey(key)) {
        if (['reading','video'].includes(value?.kind))
          records.set(key,{...value,key,link:LA.cleanLink(value.link)});
        else records.delete(key);
      } else if (key.startsWith('alias.v1.') && LA.isDigest(key.slice(9))) {
        if (typeof value==='string') aliases.set(key.slice(9),value.slice(0,24));
        else aliases.delete(key.slice(9));
      } else return;
      schedule();
    }
    function changed(changes,area) {
      if (area!=='local') return;
      for (const [key,change] of Object.entries(changes)) {
        if (ready) apply(key,change.newValue);
        else pending.push([key,change.newValue]);
      }
    }
    async function load() {
      $('#retry').hidden=true;
      $('#loading').textContent='正在读取本机记录…';
      pending=[];
      try {
        const data=await chrome.storage.local.get(null);
        if (disposed) return;
        for (const pair of Object.entries(data)) apply(...pair);
        for (const pair of pending) apply(...pair);
        pending=[];
        ready=true;
        $('#loading').hidden=true;
        $('section').hidden=false;
        schedule();
      } catch {
        $('#loading').textContent='读取失败，请重试。原书签未改动。';
        $('#retry').hidden=false;
      }
    }
    function closeEdit() {
      form.hidden=true;
      input.value='';
      $('#error').textContent='';
    }
    $('#retry').onclick=load;
    $('#edit').onclick=()=>{
      form.hidden=false;
      input.value=aliases.get(selected)||'';
      input.focus();
    };
    $('#cancel').onclick=closeEdit;
    form.onsubmit=async e=>{
      e.preventDefault();
      const id=selected,name=input.value.trim();
      if (!e.isTrusted || !LA.isDigest(id)) return;
      try {
        if (name) await chrome.storage.local.set({[aliasKey(id)]:name});
        else await chrome.storage.local.remove(aliasKey(id));
        if (id===selected) closeEdit();
      } catch { $('#error').textContent='别名保存失败，请重试。'; }
    };
    select.onchange=()=>{
      selected=select.value;
      manual=true;
      limit=10;
      closeEdit();
      schedule();
    };
    for (const button of root.querySelectorAll('.filters button')) button.onclick=()=>{
      filter=button.value;
      limit=10;
      schedule();
    };
    $('#more').onclick=()=>{limit+=10;schedule();};
    function nameOf(id) {
      if (!id) return '未关联课程';
      const name=aliases.get(id) || (id===current && model?.header.course) || '课程 '+code(id);
      return id===current?'当前 · '+name:name;
    }
    function displayRow(row) {
      const item=matches.get(row.key),link=row.link,video=row.kind==='video';
      const section=link && chapters.get(link.part);
      const fallback=link?(section||'小节 '+code(link.part))+' · '+link.format+' '+link.slot:'旧版书签';
      const title=item?.title||fallback;
      const pos=video?duration(row.position)+' / '+(row.duration?duration(row.duration):'未知时长'):
        row.page?'第 '+row.page+(row.pages?' / '+row.pages:'')+' 页':'阅读位置 '+Math.round((row.ratio||0)*100)+'%';
      const date=new Date(row.at);
      const details=add(list,'details','');
      details.dataset.key=row.key;
      const summary=add(details,'summary','');
      add(summary,'strong',video?'视频':link?.format||'文档',video?'':'doc');
      const body=add(summary,'div','','fill');
      add(body,'b',title);
      add(body,'small',(selected?'':nameOf(link?.course)+' · ')+pos+' · '+(LA.localDay(row.at)===lastDay?
        pad(date.getHours())+':'+pad(date.getMinutes()):LA.localDay(row.at).slice(5)));
      const detail=add(details,'div','','detail');
      add(detail,'b',title);
      add(detail,'div','上次保存 · '+date.toLocaleString('zh-CN',{hour12:false}));
      add(detail,'div','本机书签 · '+pos);
      if (video) {
        add(detail,'div','累计有效播放 · '+duration(row.total));
        if (Number.isFinite(item?.player?.position)) add(detail,'div','当前播放器 · '+duration(item.player.position));
      } else if (row.page) add(detail,'div','阅读位置 · '+Math.round(row.ratio*100)+'%');
      const confirmed=state==='IDLE' && item?.required && item.status==='已完成';
      add(detail,'div',confirmed?'页面已确认完成':'待页面核对',confirmed?'good':'');
      if (item) add(detail,'button','查看本节内容').onclick=e=>{if(e.isTrusted) showCard(row.key);};
    }
    function render() {
      const scroll=main.scrollTop;
      lastDay=LA.localDay(Date.now());
      const all=[...records.values()];
      const ids=new Set([current,...all.map(r=>r.link?.course)].filter(Boolean));
      if (selected && !ids.has(selected)) {selected='';closeEdit();}
      const options=[...ids].map(id=>[id,nameOf(id)]);
      options.push(['','本机全部课程']);
      const next=JSON.stringify(options);
      if (next!==signature) {
        signature=next;
        select.replaceChildren();
        for (const [value,label] of options) add(select,'option',label).value=value;
      }
      select.value=selected;
      $('#edit').hidden=!selected;
      $('#edit').textContent=aliases.has(selected)?'修改别名':'设置别名';
      const {today,week,total,days,rows}=LA.activitySummary(all,activity,selected,filter);
      const values=[today,activity?.since?week:null,total];
      root.querySelectorAll('.stats b').forEach((b,i)=>b.textContent=duration(values[i]));
      const bars=$('.bars');
      bars.replaceChildren();
      const max=Math.max(1,...days.map(d=>d.seconds||0));
      days.forEach(({day,seconds},i)=>{
        const label=seconds==null?'—':seconds===0?'0':seconds<60?'<1分':seconds>=3600?
          +(seconds/3600).toFixed(1)+'时':Math.floor(seconds/60)+'分';
        const bar=add(bars,'span',label);
        bar.title=day+' · '+(seconds==null?'未采集':duration(seconds));
        bar.setAttribute('aria-label',bar.title);
        add(bar,'i','').style.height=(seconds?Math.max(3,Math.round(46*seconds/max)):0)+'px';
        add(bar,'div',i===6?'今天':'周'+'日一二三四五六'[new Date(day+'T12:00').getDay()]);
      });
      for (const b of root.querySelectorAll('.filters button')) b.setAttribute('aria-pressed',String(filter===b.value));
      const open=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.key));
      const focus=root.activeElement;
      const focusKey=focus?.closest('details')?.dataset.key;
      list.replaceChildren();
      if (!rows.length) add(list,'div',filter==='all'?'暂无记录。播放视频或移动阅读位置后，书签会显示在这里。':'此范围下暂无此类书签。','hint');
      rows.slice(0,limit).forEach(displayRow);
      for (const el of list.querySelectorAll('details')) {
        el.open=open.has(el.dataset.key);
        if (el.dataset.key===focusKey) el.querySelector(focus.localName)?.focus({preventScroll:true});
      }
      $('#more').hidden=rows.length<=limit;
      const count=all.filter(r=>!r.link).length;
      $('#legacy').textContent=count?count+' 条未关联记录仅在「本机全部课程」中显示。重访原小节时会尝试关联。':'';
      main.scrollTop=scroll;
    }
    let catalogKey='',generation=0;
    async function updateCourse(header) {
      const token=++generation;
      const id=await LA.courseKey(header.scope)||'';
      if (disposed || generation!==token) return;
      current=id;
      if (!manual) selected=current;
      chapters.clear();
      schedule();
      if (!id) return;
      const names=await Promise.all(header.catalog.filter(c=>!c.group && /^cur\d+$/.test(c.id))
        .map(async c=>[await LA.partKey(header.scope,c.id.slice(3)),c.name]));
      if (disposed || generation!==token) return;
      for (const [key,name] of names) chapters.set(key,name);
      schedule();
    }
    function update(data,status) {
      if (!data) return;
      if (state!==status) {
        state=status;
        matches.clear();
        schedule();
      }
      const h=data.header;
      if (model!==data) {
        const key=JSON.stringify([h.scope,h.catalog]);
        if (key!==catalogKey) {
          catalogKey=key;
          const nextScope=JSON.stringify(h.scope);
          if (scope!==nextScope) {scope=nextScope;manual=false;closeEdit();}
          updateCourse(h).catch(()=>{current='';selected='';schedule();});
        }
        model=data;
        matches.clear();
        schedule();
      }
      if (state!=='ERROR' && !h.conflict && h.root) for (const item of data.items) {
        const key=item.history?.key;
        if (key && matches.get(key)!==item) {matches.set(key,item);schedule();}
      }
    }
    chrome.storage.onChanged.addListener(changed);
    load();
    const timer=setInterval(()=>{if (lastDay!==LA.localDay(Date.now())) schedule();},30000);
    return {update,destroy(){
      disposed=true;
      clearInterval(timer);
      chrome.storage.onChanged.removeListener(changed);
      host.remove();
    }};
  };
})();
