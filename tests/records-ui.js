(async()=>{
  const wait=()=>new Promise(resolve=>setTimeout(resolve,40));
  const checks=[];
  function check(name,v){ if(!v) throw Error(name); checks.push(name); }
  const native=Element.prototype.attachShadow;
  let root,listener;
  Element.prototype.attachShadow=function(opts){
    const node=native.call(this,opts);
    if(opts.mode==='closed') root=node;
    return node;
  };
  const scope=["test","A"],id='a'.repeat(64);
  LA.courseKey=async ()=>id;
  LA.partKey=async ()=>'f'.repeat(64);
  const key='study.v1.'+'c'.repeat(64),pdf='study.v1.'+'d'.repeat(64);
  const link={course:id,part:'f'.repeat(64),slot:1,format:'视频'};
  let fail=true;
  const db={[key]:{kind:'video',link,position:654,duration:1200,total:1230,at:Date.now()},
     [pdf]:{kind:'reading',ratio:.6,page:8,pages:10,at:Date.now()-10},
     [LA.activityKey]:LA.addActivity(null,Date.now(),30,id)};
  window.chrome={storage:{local:{get:async()=>{if(fail) throw Error('retry');return db;},
     set:async o=>{Object.assign(db,o);for(const [k,v] of Object.entries(o)) listener({[k]:{newValue:v}},'local');}},
     onChanged:{addListener:f=>listener=f,removeListener:f=>{if(listener===f) listener=null;}}}};
  let moves=0,settings=0;
  const prefs={...LA.defaults},flow={};
  const panel=LA.panel(prefs,{sequenceState:()=>flow,status:()=>({}),
    settings:async()=>{settings++;return true;},move:()=>{moves++;return '手动切节';},
    save:patch=>{Object.assign(prefs,patch);panel.apply();}});
  const outer=document.getElementById('learning-assistant-panel').shadowRoot;
  const nav=outer.querySelectorAll('nav button');
  check('logo',outer.querySelector('.logo').style.backgroundImage.includes('data:image/png') && nav.length===5);
  nav[2].click(); check('gesture',!root);
  nav[2].onclick({isTrusted:true});
  LA.queueView=()=>({count:1});
  const model={stats:{pending:1,done:0,total:1,resources:0,unknown:0},header:{previous:true,root:'0.1',course:'示例',scope,catalog:[{id:'cur123',name:'第一章'}]},items:[{kind:'视频',title:'第一讲',required:true,status:'未完成',player:{position:624},history:{key}}]};
  panel.render(model,'IDLE',[]);
  await wait();
  const find=s=>root.querySelector(s),all=s=>[...root.querySelectorAll(s)];
  check('retry',!find('#retry').hidden);
  fail=false;find('#retry').click();await wait();
  check('scope',find('select').value===id && all('details').length===1);
  check('stats',all('.stats b').map(n=>n.textContent).join()==='0:30,0:30,20:30');
  check('bars',all('.bars span').length===7);
  check('layout',outer.querySelector('main').scrollWidth===outer.querySelector('main').clientWidth);
  find('summary').click();await wait();
  check('bookmark',find('details[open]').textContent.includes('10:54') && find('details').textContent.includes('10:24') && find('details').textContent.includes('待页面核对'));
  find('#edit').click();find('input').value='OS'; await find('form').onsubmit({isTrusted:true,preventDefault(){}});
  await wait();check('alias',find('select').selectedOptions[0].textContent.includes('OS') && find('details').open);
  find('select').value='';find('select').onchange();await wait();
  check('all',all('details').length===2);
  find('button[value=reading]').click();await wait();
  check('pdf',all('details').length===1 && find('summary').textContent.includes('8 / 10'));
  find('button[value=video]').click();await wait();
  const next={...model,items:[{...model.items[0],status:'已完成'}]};
  panel.render(next,'IDLE',[]);await wait();
  check('confirmed',find('details').textContent.includes('页面已确认完成'));
  panel.render(next,'ERROR',[]);await wait();
  check('stale',!find('.detail button') && !find('details').textContent.includes('页面已确认完成'));
  panel.render(next,'IDLE',[]);await wait();
  find('summary').click();await wait();
  find('.detail button').onclick({isTrusted:true});await wait();
  check('jump',outer.activeElement===outer.querySelector('.resource') && nav[0].getAttribute('aria-pressed')==='true');
  check('cleanup',!listener);
  const range=outer.querySelector('#sectionLimit'),auto=outer.querySelector('#autoRead');
  check('defaults',range.value==='0' && auto.checked && !range.disabled);
  range.value='3';range.dispatchEvent(new Event('change'));
  check('untrusted',prefs.sectionLimit===0 && range.value==='0');
  range.value='3';range.onchange({isTrusted:true,target:range});
  auto.checked=false;auto.onchange({isTrusted:true,target:auto});
  check('choose',prefs.sectionLimit===3 && !prefs.autoRead && outer.querySelector('#sequence').textContent.includes('3 节'));
  Object.assign(flow,{restorable:true,index:2,plan:{sectionLimit:2,autoRead:true}});
  panel.updateVideo();
  check('locked',range.value==='2' && range.disabled && auto.checked && auto.disabled &&
    outer.querySelector('.planBox').textContent.includes('第 2 / 2 节'));
  check('plan-layout',outer.querySelector('main').scrollWidth===outer.querySelector('main').clientWidth);
  Object.assign(flow,{restorable:false,plan:null,phase:'FINISHED',summary:'计划结束'});
  panel.updateVideo();
  check('finished',!range.disabled && range.value==='3' && outer.querySelector('.finished').textContent==='计划结束');
  nav[1].click();
  const [prev,nextButton]=outer.querySelectorAll('.chapterBar button');
  check('navigation',!prev.disabled && nextButton.disabled);
  const button=outer.querySelector('#settings');
  button.click();prev.click();
  check('gestures',!moves && !settings);
  prev.onclick({isTrusted:true});await button.onclick({isTrusted:true});
  check('settings',moves===1 && settings===1 && outer.querySelector('.chapterBar small').textContent==='手动切节');
  check('footer',outer.querySelector('footer').scrollWidth===outer.querySelector('footer').clientWidth);
  panel.destroy();
  webkit.messageHandlers.test.postMessage('PASS '+checks.join(', '));
})().catch(e=>webkit.messageHandlers.test.postMessage(String(e)+' '+e.stack));
