(async () => {
  const $=id=>document.getElementById(id);
  const message=text=>$('status').textContent=text;
  $('version').textContent='v'+chrome.runtime.getManifest().version;
  $('reload').onclick=e=>{if(e.isTrusted) chrome.runtime.reload();};
  const buttons=document.querySelectorAll('nav button');
  for(const tab of buttons) tab.onclick=()=>{
    for(const b of buttons) {
      b.setAttribute('aria-pressed',String(b===tab));
      $(b.getAttribute('aria-controls')).hidden=b!==tab;
    }
  };
  const duration=n=>{
    if (n==null) return '—';
    const m=Math.floor(n/60);
    return (m>=60?Math.floor(m/60)+' 时 '+m%60+' 分':m+' 分 '+Math.floor(n%60)+' 秒');
  };
  function stats(activity) {
    const summary=LA.activitySummary([],activity,null);
    $('today').textContent=duration(summary.today);
    $('week').textContent=duration(activity?.since?summary.week:null);
  }
  const range=$('sectionLimit');
  for (const [n,label] of LA.planOptions) range.add(new Option(label,String(n)));
  function explain() {
    const n=Number(range.value);
    $('explain').textContent=(n===1?'仅处理当前小节。':n?'从当前小节算起，最多核对 '+n+' 节。':'按目录接续至课程末尾。')+
      ($('autoRead').checked?'':'遇到待阅读文档会暂停。')+'范围与滚屏开关从新计划起生效。';
  }
  const local=chrome.storage.local;
  const prefs=await local.get({...LA.defaults,[LA.activityKey]:null});
  stats(prefs[LA.activityKey]);
  const toggles=['enabled','debug','continuous','advanceOnConfirm','includeExtras','keepPage','autoRead'];
  function render() {
    for (const key of toggles) $(key).checked=prefs[key];
    range.value=String(LA.studyPlan(prefs).sectionLimit);
    $('theme').value=prefs.theme;
    for (const key of ['pdfSpeed','scrollSpeed']) $(key).value=LA.readSpeed(prefs[key],key);
    explain();
  }
  render();
  async function save(patch) {
    try {
      await local.set(patch);
      Object.assign(prefs,patch);
      message('设置已保存到本机。');
      return true;
    } catch {
      render();
      message('保存失败，请重新打开扩展。');
      return false;
    }
  }
  for (const key of [...toggles,'sectionLimit','theme','pdfSpeed','scrollSpeed']) {
    const input=$(key);
    input.onchange=()=>{
      let value=input.value;
      if (toggles.includes(key)) value=input.checked;
      else if (key==='sectionLimit') value=Number(value);
      else if (key!=='theme') {
        value=LA.readSpeed(value,key);
        input.value=value;
      }
      explain();
      save({[key]:value});
    };
  }
  $('reset').onclick=()=>save({position:null,folded:false});
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local') return;
    if (changes[LA.activityKey]) stats(changes[LA.activityKey].newValue);
    for (const key of ['sectionLimit','autoRead']) if (changes[key]) {
      prefs[key]=changes[key].newValue??LA.defaults[key];
      if(key==='autoRead') $(key).checked=prefs[key];
      else range.value=String(LA.studyPlan(prefs).sectionLimit);
      explain();
    }
  });
  // 两种提醒共用一项可选权限，只有最后一种关闭时才撤销。
  const keys=['alerts','finishAlerts'],permission={permissions:['notifications']};
  const allowed=await chrome.permissions.contains(permission);
  for (const key of keys) {
    const box=$(key);
    box.checked=allowed && prefs[key];
    box.onchange=async e=>{
      const before=!box.checked;
      if(!e.isTrusted) {box.checked=before;return;}
      for (const k of keys) $(k).disabled=true;
      let saved=false;
      try {
        if(box.checked && !await chrome.permissions.request(permission)) {
          box.checked=false;
          message('未获通知权限，仍会显示工具栏提示。');
          return;
        }
        const patch=Object.fromEntries(keys.map(k=>[k,$(k).checked]));
        saved=await save(patch);
        if (!saved) box.checked=before;
        if (!keys.some(k=>$(k).checked)) await chrome.permissions.remove(permission);
      } catch {
        if (!saved) box.checked=before;
        message(saved?'提醒已关闭，通知权限撤销失败。':'无法更改桌面提醒，请检查浏览器权限。');
      } finally {for (const k of keys) $(k).disabled=false;}
    };
  }
})().catch(()=>{document.getElementById('status').textContent='设置读取失败，请重新打开扩展。';});
