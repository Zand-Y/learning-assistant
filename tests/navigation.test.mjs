import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../utils/config.js';
import '../utils/records.js';
import '../content/queue.js';
import '../content/navigation.js';

const head={root:'0.1',section:'1',chapter:'第一讲',catalog:[{current:true,name:'第一讲'},{group:true,name:'第二章'},{name:'第二讲'}],next:true};
const video={kind:'视频',required:true,status:'未完成',player:{id:'v',mode:'idle',paused:true}};
const doc={kind:'PDF',required:true,status:'未完成',document:{ready:true,id:'d'}};
const complete={...video,status:'已完成'};
function data(items,header=head) {
  return {header,bodyId:'body',items,stats:{total:items.filter(i=>i.required).length,done:items.filter(i=>i.status==='已完成').length}};
}
const plan=(m,p={})=>LA.sequencePlan(m,p);
test('按页面顺序处理未完成项，已完成项不会重播',()=>{
  assert.equal(plan(data([complete,doc,video])).item,doc);
  assert.equal(plan(data([video,doc])).item,video);
});
test('混合节可选配套资料，纯文档节直接阅读',()=>{
  const extra={...doc,required:false,status:'未见标记'};
  assert.equal(plan(data([complete,extra])).advance,true);
  assert.equal(plan(data([complete,extra]),{includeExtras:true}).item,extra);
  assert.equal(plan(data([extra])).item,extra);
});
test('播放结束或到达末页后仍需平台确认',()=>{
  const ended={...video,player:{...video.player,mode:'ended'}};
  const last={...doc,document:{...doc.document,atEnd:true}};
  for(const item of [ended,last]) assert.ok(plan(data([item,video])).confirm);
});
test('未知任务、弹窗、考试和作业均中止流程',()=>{
  const m=data([complete]);
  for(const bad of [{stats:{unknown:1}},{stats:{manual:1}},{dialog:true},
    {header:{...head,chapter:'考试'}},{header:{...head,catalog:[{current:true},{name:'课后作业'}]}}])
    assert.ok(plan({...m,...bad}).stop);
});
test('正文未返回、任务缺失、框架未齐及标题冲突时不切节',()=>{
  const m=data([complete]);
  for(const bad of [{bodyId:null},{items:[]},{stats:{missing:1}},{header:{...head,conflict:true}}])
    assert.ok(plan({...m,...bad}).wait);
});
test('目录排除章标题并区分末节和下一节按钮缺失',()=>{
  assert.equal(plan(data([complete])).next,'第二讲');
  assert.ok(plan(data([complete],{...head,next:false})).stop);
  assert.ok(plan(data([complete],{...head,next:false,catalog:[{current:true}]})).end);
});
test('接续时遇到已经访问的章节必须暂停',async t=>{
  const m=data([video]);
  globalThis.document={hidden:false};
  globalThis.chrome={runtime:{sendMessage:async()=>null}};
  LA.hasDialog=()=>false;
  t.after(()=>{delete globalThis.document;delete globalThis.chrome;});
  const noop=()=>{};
  const flow=LA.sequence({prefs:{},playback:{syncFollow:noop},reading:{},log:noop,notify:noop,rescan:noop,scanning:()=>false});
  flow.bind(m);
  const mark=await LA.recordKey(JSON.stringify([undefined,'1','第一讲']));
  flow.restore({seen:[mark],expires:Date.now()+10000});
  await new Promise(resolve=>setTimeout(resolve,60));
  assert.equal(flow.active(),false);
  assert.match(flow.state().summary,/重复/);
});

test('下一小节即使名称相同，也要核对目录编号',()=>{
  const h={...head,activeId:'cur101',catalog:[{current:true,id:'cur101',name:'第一讲'},{id:'cur102',name:'第一讲'}]};
  assert.equal(plan(data([complete],h)).nextId,'cur102');
  h.catalog[1].id='cur101';
  assert.match(plan(data([complete],h)).stop,/指向本节/);
});

function timedFlow(t,items,{scanning=()=>false,prefs={...LA.defaults}}={}) {
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const calls=[],noop=()=>{};
  globalThis.document={hidden:false};
  LA.hasDialog=()=>false;
  LA.header=()=>head;
  const flow=LA.sequence({prefs,playback:{syncFollow:noop,control:async(id,action)=>{
    calls.push(action);return true;
  }},reading:{pauseAll:()=>calls.push('pause'),control:async()=>{calls.push('read');return true;}},
    log:noop,notify:noop,rescan:()=>calls.push('rescan'),scanning});
  flow.bind(data(items));
  flow.control('start');
  t.after(()=>{flow.destroy(true);delete globalThis.document;delete LA.header;});
  return {flow,calls};
}
test('等待任务确认超过 60 秒后暂停，不重播或反复切节',t=>{
  const {flow,calls}=timedFlow(t,[{...video,player:{...video.player,mode:'ended'}}]);
  t.mock.timers.tick(0);
  assert.equal(flow.state().phase,'WAIT_CONFIRM');
  t.mock.timers.tick(31000);
  assert.equal(flow.active(),true);
  t.mock.timers.tick(30001);
  assert.equal(flow.state().phase,'NEED_USER');
  assert.match(flow.state().summary,/超时/);
  assert.equal(calls.includes('play'),false);
  assert.equal(flow.active(),false);
});
test('持续扫描也有截止时间',t=>{
  const {flow}=timedFlow(t,[video],{scanning:()=>true});
  t.mock.timers.tick(0);
  t.mock.timers.tick(15500);
  assert.equal(flow.active(),false);
  assert.match(flow.state().summary,/持续变动/);
});
test('视频缓冲和错误分别显示，发生超时后不再发暂停覆盖错误',async t=>{
  const p={...video.player};
  const {flow,calls}=timedFlow(t,[{...video,player:p}]);
  t.mock.timers.tick(0);
  await Promise.resolve();
  p.mode='waiting';p.paused=false;
  t.mock.timers.tick(250);
  assert.equal(flow.state().phase,'BUFFERING');
  p.mode='timeout';p.paused=true;
  t.mock.timers.tick(300);
  assert.match(flow.state().summary,/45 秒/);
  assert.deepEqual(calls,['play']);
});
test('课件位置不再更新时停止，不误报末页',async t=>{
  const d={...doc.document,ratio:0.3,running:false};
  const {flow,calls}=timedFlow(t,[{...doc,document:d}]);
  t.mock.timers.tick(0);
  await Promise.resolve();
  d.running=true;
  t.mock.timers.tick(200);
  assert.equal(flow.state().phase,'DOC_READING');
  t.mock.timers.tick(15500);
  assert.equal(flow.active(),false);
  assert.match(flow.state().summary,/课件位置已停滞/);
  assert.deepEqual(calls,['read','pause']);
});

test('同一视频真正恢复播放才接回跨节队列，过期事件及其他播放器无效',async t=>{
  const p={...video.player,mode:'playing',paused:false,session:'one',docId:'doc',frameId:1,revision:1};
  const {flow,calls}=timedFlow(t,[{...video,player:p}]);
  t.mock.timers.tick(0);
  await Promise.resolve();
  t.mock.timers.tick(200);
  Object.assign(p,{mode:'paused',paused:true,revision:2});
  t.mock.timers.tick(300);
  assert.equal(flow.state().resumeId,p.id);
  const next={...p,paused:false,mode:'playing',revision:3};
  for (const patch of [{revision:1},{frameId:7},{session:'two'},{docId:'new'},{id:'other'}]) {
    flow.mediaEvent('playing',{...next,...patch});
    assert.equal(flow.active(),false);
  }
  Object.assign(p,next);
  flow.mediaEvent('playing',p);
  assert.equal(flow.active(),true);
  t.mock.timers.tick(50);
  assert.deepEqual(calls,['play']);
});

test('播放结束立即复位时仍等平台确认，不重播刚结束的视频',async t=>{
  const p={...video.player,mode:'playing',paused:false};
  const {flow,calls}=timedFlow(t,[{...video,player:p}]);
  t.mock.timers.tick(0);
  await Promise.resolve();
  flow.mediaEvent('ended',{...p,mode:'ended',paused:true});
  Object.assign(p,{mode:'idle',paused:true});
  t.mock.timers.tick(200);
  t.mock.timers.tick(900);
  assert.equal(flow.state().phase,'WAIT_CONFIRM');
  assert.equal(calls.filter(c=>c==='play').length,1);
});

test('剩余任务没有对应媒体时禁止点击下一节，等待目录同步',()=>{
  const result=plan(data([complete],{...head,remaining:1}));
  assert.equal(result.confirm,true);
  assert.equal(result.advance,undefined);
  assert.equal(plan(data([complete],{...head,remaining:0})).advance,true);
});
test('无媒体的目录过渡页只有平台已打勾且正文加载后才能通过',()=>{
  const m=data([],{...head,checked:true,remaining:0});
  assert.equal(plan(m).advance,true);
  assert.ok(plan({...m,bodyId:null}).wait);
  assert.ok(plan({...m,dialog:true}).stop);
  assert.ok(plan(data([],{...head,remaining:0})).wait);
});

async function playingFlow(t,options) {
  const player={...video.player,mode:'playing',paused:false,duration:100,position:95,watched:95};
  const task={...video,threshold:90,player};
  const items=[task,{...doc,document:{...doc.document}}];
  const {flow,calls}=timedFlow(t,items,options);
  t.mock.timers.tick(0);
  await Promise.resolve();
  t.mock.timers.tick(250);
  return {flow,calls,player,task,items};
}
test('超过 90% 仍等平台，收到暂停回报且重扫确认后才启动阅读',async t=>{
  const {flow,calls,task,player,items}=await playingFlow(t);
  t.mock.timers.tick(500);
  assert.deepEqual(calls,['play']);
  task.status='已完成';
  flow.bind(data(items));
  t.mock.timers.tick(250);
  await Promise.resolve();
  t.mock.timers.tick(400);
  assert.deepEqual(calls,['play','pause']);
  Object.assign(player,{paused:true,mode:'paused'});
  t.mock.timers.tick(250);
  assert.equal(flow.state().phase,'WAIT_CONFIRM');
  flow.bind(data(items));
  t.mock.timers.tick(900);
  assert.deepEqual(calls,['play','pause','rescan','read']);
});
test('关闭提前接续时，即便视频确认完成也继续播放',async t=>{
  const {calls,task}=await playingFlow(t,{prefs:{advanceOnConfirm:false}});
  task.status='已完成';
  t.mock.timers.tick(1200);
  assert.deepEqual(calls,['play']);
});
test('平台确认时用户已经暂停，不能接着启动下一项',async t=>{
  const {flow,calls,task,player}=await playingFlow(t);
  Object.assign(player,{paused:true,mode:'paused'});
  task.status='已完成';
  t.mock.timers.tick(1000);
  assert.equal(flow.state().phase,'PAUSED');
  assert.deepEqual(calls,['play']);
});
test('暂停请求无人确认时不启动下一个任务',async t=>{
  const {flow,calls,task}=await playingFlow(t);
  task.status='已完成';
  t.mock.timers.tick(250);
  await Promise.resolve();
  t.mock.timers.tick(5300);
  assert.equal(flow.state().phase,'NEED_USER');
  assert.equal(calls.includes('read'),false);
});
test('切走时保留当前视频，返回后复核，手动暂停不会被覆盖',async t=>{
  const {flow,calls,player}=await playingFlow(t);
  document.hidden=true;
  flow.hidden();
  t.mock.timers.tick(120000);
  assert.deepEqual(calls,['play']);
  assert.equal(flow.state().phase,'BACKGROUND');
  document.hidden=false;
  flow.visible();
  t.mock.timers.tick(900);
  assert.equal(flow.state().phase,'VIDEO_PLAYING');
  document.hidden=true;
  flow.hidden();
  Object.assign(player,{paused:true,mode:'paused'});
  document.hidden=false;
  flow.visible();
  t.mock.timers.tick(900);
  assert.equal(flow.state().phase,'PAUSED');
  assert.deepEqual(calls,['play','rescan','rescan']);
});
test('后台不启动 PDF，回到原页面后处理已经自然结束的视频',async t=>{
  const {flow,calls,player,task}=await playingFlow(t);
  document.hidden=true;
  flow.hidden();
  Object.assign(player,{paused:true,mode:'ended'});
  task.status='已完成';
  t.mock.timers.tick(60000);
  assert.deepEqual(calls,['play']);
  document.hidden=false;
  flow.visible();
  t.mock.timers.tick(900);
  t.mock.timers.tick(900);
  assert.equal(calls.at(-1),'read');
});
for (const reason of ['hidden','paused']) {
  test('返回课程后仅接回因页面隐藏中断的课件 '+reason,async t=>{
    const d={...doc.document,running:true,ratio:0.1};
    const {flow,calls}=timedFlow(t,[{...doc,document:d}]);
    t.mock.timers.tick(0);
    await Promise.resolve();
    t.mock.timers.tick(200);
    document.hidden=true;
    flow.hidden();
    Object.assign(d,{running:false,reason});
    t.mock.timers.tick(50000);
    document.hidden=false;
    flow.visible();
    t.mock.timers.tick(900);
    assert.equal(calls.filter(x=>x==='read').length,reason==='hidden'?2:1);
  });
}

test('断网超过 20 秒仅停一次，恢复网络不自行播放',t=>{
  const {flow,calls}=timedFlow(t,[video]);
  flow.offline();
  t.mock.timers.tick(19500);
  assert.equal(flow.state().phase,'RECONNECT');
  t.mock.timers.tick(501);
  assert.equal(flow.state().phase,'NEED_USER');
  flow.online();
  t.mock.timers.tick(2000);
  assert.deepEqual(calls,[]);
});
test('离线期间手动暂停后，联网不重启队列',t=>{
  const {flow,calls}=timedFlow(t,[video]);
  flow.offline();
  flow.control('pause');
  flow.online();
  t.mock.timers.tick(5000);
  assert.equal(flow.state().phase,'PAUSED');
  assert.deepEqual(calls,[]);
});
test('课件迟迟未就绪时按间隔重扫，超时后不再发起请求',t=>{
  const {flow,calls}=timedFlow(t,[{...doc,document:{ready:false,id:'d'}}]);
  t.mock.timers.tick(0);
  for(let i=0;i<80;i++) t.mock.timers.tick(250);
  assert.equal(flow.state().phase,'NEED_USER');
  assert.deepEqual(calls,['rescan','rescan','rescan','rescan']);
});
test('等待播放权期间手动暂停，迟到的许可不能启动视频',async t=>{
  globalThis.document={hidden:false};
  t.after(()=>{delete globalThis.document;});
  const noop=()=>{},calls=[];
  let grant;
  const flow=LA.sequence({prefs:{},authorize:()=>new Promise(resolve=>{grant=resolve;}),
    playback:{syncFollow:()=>calls.push('sync')},reading:{},log:noop,notify:noop,rescan:noop,scanning:()=>false});
  flow.bind(data([video]));
  flow.control('start');
  flow.control('pause');
  grant(true);
  await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(calls,[]);
  assert.equal(flow.active(),false);
});

test('恢复阅读队列时等待书签，再依次执行恢复位置和启动滚屏',async t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const calls=[],noop=()=>{};
  globalThis.document={hidden:false};
  LA.hasDialog=()=>false;
  LA.header=()=>head;
  const history={loaded:false};
  const flow=LA.sequence({prefs:{...LA.defaults},playback:{syncFollow:noop},
    reading:{pauseAll:noop,control:async(id,action)=>{calls.push(action);return true;}},
    log:noop,notify:noop,rescan:noop,scanning:()=>false,checkpoint:{peek:()=>({seen:[]}),save:noop}});
  t.after(()=>{flow.destroy(true);delete globalThis.document;delete LA.header;});
  flow.bind(data([{...doc,document:{...doc.document,atStart:true},history}]));
  assert.equal(flow.state().restorable,true);
  flow.control('start');
  t.mock.timers.tick(0);
  assert.match(flow.state().summary,/读取本机书签/);
  assert.deepEqual(calls,[]);
  Object.assign(history,{loaded:true,saved:{page:2,ratio:0.45}});
  t.mock.timers.tick(250);
  await Promise.resolve();
  assert.deepEqual(calls,['restore']);
  t.mock.timers.tick(450);
  await Promise.resolve();
  assert.deepEqual(calls,['restore','start']);
});

test('本节完成复核后点击一次下一节，等新正文就绪再播放新视频',async t=>{
  const called=[],noop=()=>{};
  const section={...head,scope:['course','group'],activeId:'cur1',
    catalog:[{current:true,id:'cur1',name:'第一讲'},{id:'cur2',name:'第二讲'}]};
  const next={...section,activeId:'cur2',section:'2',chapter:'第二讲',next:false,
    catalog:[{id:'cur1',name:'第一讲'},{current:true,id:'cur2',name:'第二讲'}]};
  let model=data([complete],section);
  let resolvePlay;
  const ready=new Promise(resolve=>{resolvePlay=resolve;});
  const button={innerText:'下一节',closest:()=>null,getClientRects:()=>[{}],getAttribute:()=>null,
    click(){
      called.push('next');
      model={...model,header:next};
      flow.bind(model);
      setTimeout(()=>{
        model={...data([{...video,player:{...video.player,id:'second'}}],next),bodyId:'new'};
        flow.bind(model);
      },370);
    }};
  globalThis.document={hidden:false,querySelector:()=>button};
  globalThis.chrome={runtime:{sendMessage:async()=>true}};
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  LA.header=()=>model.header;
  LA.hasDialog=()=>false;
  const flow=LA.sequence({prefs:{...LA.defaults},authorize:async()=>true,
    playback:{syncFollow:noop,control:async(id,action)=>{
      called.push([id,action,model.bodyId]);resolvePlay();return true;
    }},reading:{},log:noop,notify:noop,rescan:()=>flow.bind(model),scanning:()=>false});
  t.after(()=>{flow.destroy(true);delete globalThis.document;delete globalThis.chrome;
    delete globalThis.getComputedStyle;delete LA.header;});
  flow.bind(model);
  flow.control('start');
  let timer;
  try{
    await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(flow.state().summary)),5500);})]);
  }finally{clearTimeout(timer);}
  assert.deepEqual(called,['next',['second','play','new']]);
});

test('仅本节在平台确认和目录复核后结束，不处理下一节测验',()=>{
  const h={...head,catalog:[{current:true},{name:'期末考试'}]};
  const opts={sectionLimit:1};
  assert.ok(plan(data([complete],h),opts).limited);
  assert.ok(plan(data([complete],{...h,remaining:1}),opts).confirm);
  assert.ok(plan(data([{...video,player:{mode:'ended'}}]),opts).confirm);
  assert.ok(plan({...data([complete]),dialog:true},opts).stop);
  assert.ok(plan({...data([complete]),stats:{missing:1}},opts).wait);
  assert.ok(LA.sequencePlan(data([complete]),{sectionLimit:3},2).advance);
  assert.ok(LA.sequencePlan(data([complete]),{sectionLimit:3},3).limited);
});
test('手动阅读不会滚动或越过待办文档，平台确认后可以继续视频',t=>{
  const prefs={...LA.defaults,autoRead:false,sectionLimit:2};
  const {flow,calls}=timedFlow(t,[doc,video],{prefs});
  t.mock.timers.tick(0);
  assert.equal(flow.state().phase,'PAUSED');
  assert.match(flow.state().summary,/手动阅读/);
  assert.deepEqual(calls,[]);
  prefs.autoRead=true;
  prefs.sectionLimit=0;
  flow.control('start');
  t.mock.timers.tick(0);
  assert.equal(flow.state().plan.autoRead,false);
  assert.equal(flow.state().plan.sectionLimit,2);
  assert.deepEqual(calls,[]);
  flow.bind(data([{...doc,status:'已完成'},video]));
  flow.control('start');
  t.mock.timers.tick(0);
  assert.deepEqual(calls,['play']);
  flow.control('stop');
  assert.equal(flow.state().plan.sectionLimit,0);
});
test('手动文档模式对纯资料节、待加载阅读器和末页分别处理',()=>{
  const p={autoRead:false};
  assert.ok(plan(data([{...doc,required:false}]),p).manualRead);
  assert.ok(plan(data([{...doc,document:null}]),p).manualRead);
  assert.ok(plan(data([{...doc,document:{...doc.document,atEnd:true}}]),p).confirm);
  assert.ok(plan(data([{...doc,required:false,document:{...doc.document,atEnd:true}}]),p).advance);
});
test('恢复第 3 节时保留原计划，二次扫描通过后只提醒一次，绝不点击下一节',t=>{
  t.mock.timers.enable({apis:['setTimeout','Date'],now:10000});
  const calls=[],noop=()=>{};
  globalThis.document={hidden:false,querySelector:()=>{calls.push('next');return null;}};
  LA.hasDialog=()=>false;
  LA.header=()=>head;
  let saved={seen:['first','second'],plan:{sectionLimit:3,autoRead:false}};
  const flow=LA.sequence({prefs:{...LA.defaults},playback:{syncFollow:noop},reading:{},
    checkpoint:{peek:()=>saved,save:noop,clear:()=>{saved=null;calls.push('clear');}},
    finished:()=>calls.push('finish'),log:noop,notify:noop,scanning:()=>false,
    rescan:()=>{calls.push('scan');flow.bind(data([complete]));}});
  t.after(()=>{flow.destroy(true);delete globalThis.document;delete LA.header;});
  flow.bind(data([complete]));
  assert.equal(flow.state().index,3);
  flow.control('start');
  t.mock.timers.tick(0);
  assert.deepEqual(calls,['scan']);
  t.mock.timers.tick(850);
  t.mock.timers.tick(60000);
  assert.deepEqual(calls,['scan','clear','finish']);
  assert.equal(flow.state().phase,'FINISHED');
  assert.match(flow.state().summary,/计划结束.*3 节.*1\/1/);
  assert.equal(flow.state().restorable,false);
});
test('整页接续沿用原计划和小节计数，不采用新默认值',async t=>{
  const m=data([doc]);
  const noop=()=>{},calls=[];
  globalThis.document={hidden:false};
  globalThis.chrome={runtime:{sendMessage:async()=>true}};
  LA.hasDialog=()=>false;
  LA.header=()=>head;
  const flow=LA.sequence({prefs:{...LA.defaults},playback:{syncFollow:noop},reading:{control:()=>calls.push('read')},
    log:noop,notify:noop,rescan:noop,scanning:()=>false});
  t.after(()=>{flow.destroy(true);delete globalThis.document;delete globalThis.chrome;delete LA.header;});
  flow.bind(m);
  flow.restore({seen:['one'],expected:await LA.recordKey(JSON.stringify([null,head.chapter,null])),
    plan:{sectionLimit:2,autoRead:false},expires:Date.now()+20000});
  for (let i=0;i<100 && flow.active();i++) await new Promise(resolve=>setTimeout(resolve,20));
  assert.equal(flow.state().index,2);
  assert.match(flow.state().summary,/手动阅读/);
  assert.deepEqual(calls,[]);
});

test('两节计划仅点击一次下一节，第二节确认后停下，默认设置改变不延长本轮',async t=>{
  const noop=()=>{},clicks=[],tickets=[];
  const prefs={...LA.defaults,sectionLimit:2,autoRead:false};
  const page=i=>({...head,scope:['course','group'],section:String(i),activeId:'cur'+i,chapter:'讲义'+i,
    catalog:[1,2,3].map(n=>({id:'cur'+n,name:'讲义'+n,current:n===i}))});
  let model=data([complete],page(1)),finish;
  const ready=new Promise(resolve=>{finish=resolve;});
  const button={innerText:'下一节',closest:()=>null,getClientRects:()=>[{}],getAttribute:()=>null,
    click(){
      clicks.push(model.header.section);
      prefs.sectionLimit=0;
      prefs.autoRead=true;
      model={...data([complete],page(2)),bodyId:'second'};
      flow.bind(model);
    }};
  globalThis.document={hidden:false,querySelector:()=>button};
  globalThis.chrome={runtime:{sendMessage:async msg=>{if(msg.action==='put') tickets.push(msg.value);return true;}}};
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  LA.header=()=>model.header;
  LA.hasDialog=()=>false;
  const flow=LA.sequence({prefs,playback:{syncFollow:noop},reading:{},finished:finish,
    log:noop,notify:noop,rescan:()=>flow.bind(model),scanning:()=>false});
  let timer;
  t.after(()=>{clearTimeout(timer);flow.destroy(true);delete globalThis.document;delete globalThis.chrome;
    delete globalThis.getComputedStyle;delete LA.header;});
  flow.bind(model);
  flow.control('start');
  await Promise.race([ready,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error(flow.state().summary)),5500);})]);
  assert.deepEqual(clicks,['1']);
  assert.equal(tickets.length,1);
  assert.deepEqual(tickets[0].plan,{sectionLimit:2,autoRead:false});
  assert.equal(flow.state().phase,'FINISHED');
  assert.match(flow.state().summary,/本次核对 2 节/);
});
