// 临时 WebKit 内注入模拟扩展接口，不向真实浏览器申请通知权限。
(() => {
  let granted=false,allow=true,listener;
  const db={autoRead:false,sectionLimit:2,[LA.activityKey]:LA.addActivity(null,Date.now(),83,null)};
  window.chrome={runtime:{getManifest:()=>({version:LA.version})},
    storage:{local:{get:async defaults=>({...defaults,...db}),set:async patch=>Object.assign(db,patch)},
      onChanged:{addListener:f=>listener=f}},
    permissions:{contains:async()=>granted,request:async()=>granted=allow,remove:async()=>{granted=false;}}};
  const $=id=>document.getElementById(id);
  const checks=[];
  function check(name,value){if(!value) throw Error(name);checks.push(name);}
  async function toggle(id,on) {
    $(id).checked=on;
    await $(id).onchange({isTrusted:true});
  }
  async function test() {
    check('settings',$('sectionLimit').value==='2' && !$('autoRead').checked && $('explain').textContent.includes('暂停'));
    check('stats',$('today').textContent==='1 分 23 秒');
    listener({[LA.activityKey]:{newValue:LA.addActivity(null,Date.now(),0,null)}},'local');
    check('live',$('week').textContent==='0 分 0 秒');
    $('sectionLimit').value='1';
    $('sectionLimit').onchange();
    check('range',db.sectionLimit===1 && $('explain').textContent.includes('仅处理当前'));
    for(const b of document.querySelectorAll('nav button')) {
      b.click();
      check(b.textContent,!$(b.getAttribute('aria-controls')).hidden &&
        document.querySelectorAll('section:not([hidden])').length===1 &&
        document.documentElement.scrollWidth<=342 && document.body.scrollHeight<=600);
    }
    await toggle('alerts',true);
    await toggle('finishAlerts',true);
    await toggle('alerts',false);
    check('shared',granted && db.finishAlerts && !db.alerts);
    await toggle('finishAlerts',false);
    check('remove',!granted && !db.finishAlerts);
    allow=false;
    await toggle('alerts',true);
    check('denied',!$('alerts').checked && !db.alerts && $('status').textContent.includes('未获'));
    webkit.messageHandlers.test.postMessage('PASS '+checks.join(', '));
  }
  setTimeout(()=>test().catch(e=>webkit.messageHandlers.test.postMessage(String(e)+' '+e.stack)),80);
})();
