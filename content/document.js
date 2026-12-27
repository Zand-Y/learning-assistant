// 阅读器内部运行。只操作当前文档的滚动容器，不改父页面和任务标记。
(() => {
  const clamp = (n,max=1) => Math.max(0,Math.min(max,Number(n)||0));
  // 以视口上部作为阅读基线；到达物理末尾时显示最后一个已加载页。
  LA.pageIndex = (tops,top,height,atBottom) => {
    if (!tops.length) return -1;
    if (atBottom) return tops.length-1;
    let low=0, high=tops.length;
    while (low<high) {
      const mid=(low+high)>>1;
      if (tops[mid] <= top+height*0.25) low=mid+1;
      else high=mid;
    }
    return Math.max(0,low-1);
  };
  // 页码在视口上部四分之一处判定，因此页首可能还在可视区顶部以下。
  LA.readTarget = (mark,tops,extent,fullHeight) => {
    if (!mark.page) return clamp(mark.ratio)*extent;
    const i=mark.page-1;
    if (!Number.isInteger(i) || i<0 || i>=tops.length) return null;
    const span=(tops[i+1]??fullHeight)-tops[i];
    return clamp(tops[i]+(mark.offset||0)*span,extent);
  };
  function locate() {
    const labels=[...document.querySelectorAll(LA.selectors.page)];
    const pages=[...new Set(labels.map(el=>el.closest('li,[data-page-number]') || el))];
    if (!pages.length) pages.push(...document.querySelectorAll('[data-page-number]'));
    const content=pages[0] || document.querySelector('article,main,[role="document"]') || document.body;
    // 优先选择包围页节点、确实可滚动的最近祖先，找不到再使用整页滚动元素。
    const scrollable = node => node.clientHeight>0 && node.scrollHeight>node.clientHeight+1 &&
      /^(auto|scroll|overlay)$/.test(getComputedStyle(node).overflowY);
    let root=content;
    while (root && root!==document.body && !scrollable(root)) root=root.parentElement;
    if (!root || root===document.body) root=document.scrollingElement || document.documentElement;
    if (root===document.scrollingElement && root.scrollHeight <= root.clientHeight+1 && !pages.length) {
      root = [...document.querySelectorAll('main,section,article,div')].slice(0,400)
        .filter(scrollable).sort((a,b)=>b.clientHeight-a.clientHeight)[0] || root;
    }
    return {labels:labels.length,pages,root,content};
  }
  LA.documentReader = (emit,structureChanged) => {
    const id=crypto.randomUUID(), abort=new AbortController(), signal=abort.signal;
    let root, content, pages=[], tops=[], labels=0, frame, checkTimer, layoutTimer, sendTimer;
    let keepPage=false, frameTimer;
    let speedKey="scrollSpeed", speed=LA.defaults.scrollSpeed, running=false, last=0, residue=0, settled=false, visible=false;
    let revision=0, changed=false, reason='', lastMax=-1, lastEmit=0, lastTop=0, stopped=false;
    const height=()=>root.clientHeight;
    const max=()=>Math.max(0,root.scrollHeight-height());
    const top=()=>clamp(root.scrollTop,max());
    const bottom=()=>max()>0 && max()-top()<1.5;
    const blocked=()=>!![...document.querySelectorAll('dialog[open],[role="dialog"],[aria-modal="true"],[role="alertdialog"]')]
      .find(el=>el.getClientRects().length && getComputedStyle(el).visibility!=='hidden' && el.getAttribute('aria-hidden')!=='true');
    function snapshot() {
      const y=top(), extent=max();
      const idx=LA.pageIndex(tops,y,height(),bottom());
      const span=(tops[idx+1] ?? root.scrollHeight)-(tops[idx] || 0);
      return {id,revision,running,reason,visible,changed,labels,
        ready:height()>0 && extent>0, page:idx+1,pages:tops.length,
        ratio:extent ? y/extent : 0, offset:idx<0 ? 0 : (y-tops[idx])/Math.max(1,span),
        atStart:y<1, atEnd:settled && bottom(), checking:bottom() && !settled,
        nested:root!==document.scrollingElement};
    }
    function publish() {
      if (stopped) return;
      clearTimeout(sendTimer);
      sendTimer=null;
      lastEmit=performance.now();
      revision++;
      emit(snapshot());
    }
    function pause(why='paused') {
      cancelAnimationFrame(frame);
      clearTimeout(frameTimer);
      running=false;
      reason=why;
      publish();
    }
    // 到达当前底部后留出懒加载窗口。增高会取消此次确认并重新计算。
    function checkEnd() {
      const extent=max();
      if (!bottom() || lastMax!==extent) {
        clearTimeout(checkTimer);
        checkTimer=null;
        settled=false;
        lastMax=extent;
      }
      if (!bottom() || checkTimer || settled) return;
      checkTimer=setTimeout(()=>{
        checkTimer=null;
        if (!bottom() || extent!==max()) { layout(); return; }
        settled=true;
        pause('end');
      },1500);
    }
    function onScroll() {
      if (Math.abs(top()-lastTop)>=0.5) { changed=true; lastTop=top(); }
      checkEnd();
      if (performance.now()-lastEmit>240) publish();
      else if (!sendTimer) sendTimer=setTimeout(publish,250);
    }
    function scheduleLayout() {
      if (!layoutTimer) layoutTimer=setTimeout(()=>{layoutTimer=null;layout();},100);
    }
    const resize=new ResizeObserver(scheduleLayout);
    const intersection=new IntersectionObserver(entries=>{
      visible=entries.some(e=>e.isIntersecting);
      if (!visible && running && !keepPage) pause('hidden');
      else publish();
    });
    const observer=new MutationObserver(scheduleLayout);
    function layout() {
      if (stopped) return;
      const found=locate();
      const oldLabels=labels;
      if (root!==found.root || content!==found.content) {
        root?.removeEventListener('scroll',onScroll);
        root=found.root;
        content=found.content;
        root.addEventListener('scroll',onScroll,{passive:true,signal});
        resize.disconnect();
        for (const e of new Set([root,document.body,content,content.parentElement])) if(e) resize.observe(e);
        intersection.disconnect();
        intersection.observe(root===document.scrollingElement ? document.body : root);
        lastTop=top();
      }
      labels=found.labels;
      pages=found.pages;
      const origin=root===document.scrollingElement ? 0 : root.getBoundingClientRect().top+root.clientTop;
      const y=top();
      tops=pages.map(e=>e.getBoundingClientRect().top-origin+y);
      if (tops.some((y,i)=>i>0 && y<=tops[i-1])) tops=[]; // 幻灯片重叠时不猜页号。
      checkEnd();
      if (oldLabels!==labels && revision) structureChanged();
      if (revision) publish();
    }
    function tick(now) {
      if (!running || stopped) return;
      if (document.hidden || (!visible && !keepPage) || !root.isConnected || !height()) return pause('hidden');
      if (blocked()) return pause('dialog');
      const delta=Math.min(100,Math.max(0,now-last));
      last=now;
      residue+=speed*delta/1000;
      if (residue>=1) {
        const step=Math.floor(residue);
        residue-=step;
        root.scrollTop=Math.min(max(),top()+step);
        if (keepPage && !visible) onScroll();
        else checkEnd();
      }
      if (running) scheduleTick();
    }
    function scheduleTick() {
      // 外层保持原位时，跨域框架可能收不到动画帧。只在当前标签前台推动真实滚动条。
      if (keepPage) frameTimer=setTimeout(()=>tick(performance.now()),40);
      else frame=requestAnimationFrame(tick);
    }
    function command(action,value) {
      if (action==='pause') { pause(); return true; }
      if (action==='speed') { speed=LA.readSpeed(value,speedKey); return true; }
      if (document.hidden || blocked()) { pause('dialog'); return false; }
      if (action==='start') keepPage=!!value?.keepPage;
      if (!visible && !(action==='start' && keepPage) && !(action==='restore' && value?.keepPage)) { pause('hidden'); return false; }
      if (!max()) { pause('empty'); return false; }
      if (action==='start') {
        if (bottom()) { checkEnd(); publish(); return false; }
        if (running) return true;
        speedKey=LA.speedKey(value?.kind);
        speed=LA.readSpeed(value?.speed ?? value,speedKey);
        running=true;
        last=performance.now();
        reason='';
        residue=0;
        publish();
        scheduleTick();
        return true;
      }
      const idx=LA.pageIndex(tops,top(),height(),bottom());
      let y;
      if (action==='restore' && value) {
        y=LA.readTarget(value,tops,max(),root.scrollHeight);
        if (y===null) { pause('lazy');return false; }
      } else if (action==='next' || action==='prev') {
        const direction=action==='next'?1:-1;
        if (idx<0) y=top()+direction*height()*0.9;
        else y=tops[idx+direction] ?? (direction>0 ? max() : 0);
        if (direction<0 && y>=top()-1) y=tops.slice(0,idx).reverse().find(t=>t<top()-1) ?? 0;
      } else return false;
      pause('paused');
      root.scrollTop=clamp(y,max());
      onScroll();
      publish();
      return true;
    }
    layout();
    observer.observe(document.body,{subtree:true,childList:true,attributes:true,
      attributeFilter:['height','width','style','class','hidden','open','src']});
    window.addEventListener('scroll',onScroll,{signal,passive:true});
    document.addEventListener('load',scheduleLayout,{signal,capture:true});
    document.addEventListener('visibilitychange',()=>{ if(document.hidden && running) pause('hidden'); },{signal});
    const manual=()=>{ if(running) pause('paused'); };
    for (const type of ['wheel','touchstart','pointerdown','keydown']) {
      document.addEventListener(type,manual,{capture:true,passive:true,signal});
    }
    return {id,snapshot,command,destroy(){
      stopped=true;
      abort.abort();
      cancelAnimationFrame(frame);
      clearTimeout(frameTimer);
      clearTimeout(checkTimer);
      clearTimeout(layoutTimer);
      clearTimeout(sendTimer);
      resize.disconnect();
      intersection.disconnect();
      observer.disconnect();
    }};
  };
})();
