import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import '../utils/config.js';
import '../utils/records.js';
import '../content/queue.js';
import '../content/navigation.js';
import '../content/aggregate.js';

function store() {
  const data={};
  return {data,get:async k=>({[k]:data[k]}),set:async v=>Object.assign(data,v),remove:async k=>{delete data[k];}};
}
const header={scope:['course-test','group-test'],section:'section-test',root:'r',
  catalog:[{current:true,name:'第一节'},{name:'第二节'}]};
const job={kind:'视频',asset:'asset',jobKey:'j1',required:true,status:'未完成',title:'同名',player:{id:'p',paused:true}};
const aggregate=(...items)=>LA.aggregate(header,new Map([['r',{items,frames:[],docId:'body'}]]));
test('队列按设置过滤配套资料，最后一项显示下一节',()=>{
  const extra={kind:'PDF',title:'讲义',required:false,document:{id:'d'}};
  const model=aggregate(job,extra);
  const view=LA.queueView(model,{},'p');
  assert.equal(view.count,1);
  assert.equal(view.active,true);
  assert.match(view.next,/第二节/);
  assert.equal(LA.queueView(model,{includeExtras:true},'p').next,'PDF · 讲义');
  model.header={...header,remaining:3};
  assert.equal(LA.queueView(model,{},'p').next,'等待核对');
});
test('重复任务保留活动播放器，名称相同而编号不同的任务保留',()=>{
  const model=aggregate(job,{...job,player:{id:'live',paused:false}},{...job,jobKey:'j2'});
  assert.equal(model.stats.total,2);
  assert.equal(model.items[0].player.id,'live');
});
test('相同任务的完成标记冲突时要求人工核对',()=>{
  const model=aggregate(job,{...job,status:'已完成'});
  assert.ok(model.stats.manual);
  assert.ok(LA.sequencePlan(model,{}).stop);
});
function points(storage) {return LA.checkpoints({storage,notify(){},warn:()=>assert.fail('读写失败')});}
test('重建队列仅匹配同一课程、班级和小节，停止后移除断点',async()=>{
  const local=store(),first=points(local);
  const seen=await LA.recordKey('测试小节');
  await first.bind(header);
  await first.save([seen]);
  assert.doesNotMatch(JSON.stringify(local.data),/course-test|group-test|section-test|测试小节/);
  const restored=points(local);
  for(const change of [{scope:['other','group-test']},{scope:['course-test','other']},{section:'another'}]){
    await restored.bind({...header,...change});
    assert.equal(restored.peek(),null);
  }
  await restored.bind(header);
  assert.deepEqual(restored.peek().seen,[seen]);
  await restored.clear();
  assert.deepEqual(local.data,{});
});
test('过期断点与格式错误的章节历史不会恢复',async()=>{
  const local=store(),first=points(local);
  await first.bind(header);
  await first.save([]);
  const saved=Object.values(local.data)[0];
  for(const wrong of [{at:Date.now()-31*86400000},{at:Date.now(),seen:['明文']}]) {
    Object.assign(saved,wrong);
    const restored=points(local);
    await restored.bind(header);
    assert.equal(restored.peek(),null);
  }
});

const coordinator=readFileSync(new URL('../background/coordinator.js',import.meta.url),'utf8');
function worker(session=store()) {
  let handler,onClose,active=true;
  const badges=[],notices=[],local=store();
  const chrome={storage:{session,local},runtime:{id:'ext',getURL:path=>'chrome-extension://ext/'+path,onMessage:{addListener:f=>{handler=f;}}},
    tabs:{sendMessage:async()=>active,onRemoved:{addListener:f=>{onClose=f;}}},
    action:{setBadgeBackgroundColor:async()=>{},setBadgeText:async b=>badges.push(b.text)},
    notifications:{create:async(_,opts)=>{assert.match(opts.iconUrl,/icons\/icon-128\.png$/);notices.push(opts.message);},clear:async()=>{}}};
  vm.runInNewContext(coordinator,{LA,chrome});
  const ask=(id,type='acquire',reason='',frameId=0)=>new Promise(resolve=>{
    const handled=handler({type,reason},{frameId,tab:{id},documentId:'doc'+id,url:LA.courseURL,id:'ext'},resolve);
    if(!handled) resolve(null);
  });
  return {ask,release:()=>{active=false;},onClose,badges,notices,local};
}
test('同时启动仅一个标签获准，工作线程重启仍能互斥，暂停后允许接手',async()=>{
  const shared=store(),one=worker(shared);
  assert.deepEqual(await Promise.all([one.ask(1),one.ask(2)]),[true,false]);
  const two=worker(shared);
  assert.equal(await two.ask(2),false);
  two.release();
  assert.equal(await two.ask(2),true);
  await two.onClose(2);
  assert.equal(await worker(shared).ask(1),true);
});
test('子框架不能领取播放权或发提醒，默认仅显示工具栏提示',async()=>{
  const w=worker();
  assert.equal(await w.ask(1,'acquire','',1),null);
  assert.equal(await w.ask(1,'attention','check',1),null);
  assert.equal(await w.ask(1,'attention','interaction'),true);
  await w.ask(1,'clearAttention');
  assert.deepEqual(w.badges,['!','']);
  assert.deepEqual(w.notices,[]);
});
test('桌面提醒仅接受预设文案，同标签短时只弹一次',async()=>{
  const w=worker();
  await w.local.set({alerts:true});
  assert.equal(await w.ask(1,'attention','任意课程名称'),false);
  await w.ask(1,'attention','network');
  await w.ask(1,'attention','playback');
  assert.equal(w.notices.length,1);
  assert.match(w.notices[0],/网络/);
});
test('旧面板点击停止不会删除另一标签后来保存的队列',async()=>{
  const local=store(),first=points(local),second=points(local);
  await first.bind(header);
  await first.save([]);
  await second.bind(header);
  const mark=await LA.recordKey('第一节');
  await second.save([mark]);
  await first.clear();
  const reopened=points(local);
  await reopened.bind(header);
  assert.deepEqual(reopened.peek().seen,[mark]);
});
test('加载第二个章节页即发现冲突，原页未播放也要阻止启动，关闭后释放',async()=>{
  const session=store(),w=worker(session);
  assert.equal(await w.ask(1,'registerCourse'),true);
  assert.equal(await w.ask(2,'registerCourse'),false);
  assert.equal(await w.ask(2),false);
  assert.equal(await worker(session).ask(1),false);
  await w.onClose(2);
  assert.equal(await w.ask(1),true);
  assert.equal(await w.ask(1,'registerCourse'),true);
});

test('完成与异常分别提醒，重复完成不重复通知，关闭后只显示标记',async()=>{
  const w=worker();
  await w.local.set({finishAlerts:true,alerts:false});
  await w.ask(1,'attention','network');
  await w.ask(1,'attention','finished');
  await w.ask(1,'attention','finished');
  assert.deepEqual(w.badges,['!','✓','✓']);
  assert.equal(w.notices.length,1);
  assert.match(w.notices[0],/计划已结束/);
  await w.local.set({finishAlerts:false,alerts:true});
  await w.ask(1,'attention','interaction');
  await w.ask(2,'attention','finished');
  assert.equal(w.notices.length,2);
  assert.match(w.notices[1],/人工确认/);
});
test('计划范围随断点恢复，老队列保留升级前行为，额外字段不会入库',async()=>{
  const db=store(),p=points(db);
  await p.bind(header);
  await p.save([await LA.recordKey('已访问')],{sectionLimit:3,autoRead:false,title:'不可保留的标题'});
  const restored=points(db);
  await restored.bind(header);
  assert.deepEqual(restored.peek().plan,{sectionLimit:3,autoRead:false});
  assert.doesNotMatch(JSON.stringify(db.data),/标题/);
  delete Object.values(db.data)[0].plan;
  const legacy=points(db);
  await legacy.bind(header);
  assert.deepEqual(legacy.peek().plan,{sectionLimit:0,autoRead:true});
});
test('队列预告区分范围内的下个任务和计划终点',()=>{
  const model=aggregate(job);
  assert.match(LA.queueView(model,{sectionLimit:1}).next,/结束计划/);
  assert.match(LA.queueView(model,{},null,{sectionLimit:3},2).next,/第二节/);
  assert.match(LA.queueView(model,{},null,{sectionLimit:3},3).next,/结束计划/);
  assert.equal(LA.studyPlan({sectionLimit:-1}).sectionLimit,1);
});
