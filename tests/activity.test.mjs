import {test} from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {readFileSync} from 'node:fs';
import '../utils/config.js';
import '../utils/records.js';
import '../utils/activity.js';
import '../ui/logo.js';

const now=new Date(2026,11,27,12,0,0).getTime();
const day=LA.localDay(now),a='a'.repeat(64),b='b'.repeat(64);
const key='study.v1.'+a;
const link={course:a,part:b,slot:1,format:'视频'};
const sample={kind:'video',at:Date.now(),session:'1'.repeat(36),watched:30,duration:2000,position:1230};
function worker(initial={}) {
  const data=structuredClone(initial),writes=[];
  let listener;
  const chrome={runtime:{id:'local',onMessage:{addListener:fn=>listener=fn}},
    storage:{local:{
      async get(ids) {
        return structuredClone(Object.fromEntries([ids].flat().map(k=>[k,data[k]])));
      },
      async set(patch) { writes.push(Object.keys(patch));Object.assign(data,structuredClone(patch)); }
    }}};
  runInNewContext(readFileSync(new URL('../background/records.js',import.meta.url),'utf8'),{LA,chrome});
  const receive=(msg,reply)=>listener(msg,{id:'local',frameId:0,url:LA.courseURL},reply);
  function send(msg) {
    return new Promise(resolve=>assert.equal(receive(msg,resolve),true));
  }
  const save=(s=sample)=>send({type:'saveRecord',key,link,sample:s});
  const summary=()=>LA.activitySummary([{...data[key],key}],data[LA.activityKey],a,'all',sample.at);
  return {data,save,send,receive,summary,writes};
}
test('星阅 PNG 尺寸、工具栏路径和面板内嵌图像一致',()=>{
  const read=name=>readFileSync(new URL('../'+name,import.meta.url));
  const manifest=JSON.parse(read('manifest.json'));
  for(const [size,path] of Object.entries({...manifest.icons,...manifest.action.default_icon,64:'icons/icon-64.png'})){
    const png=read(path);
    assert.equal(png.subarray(1,4).toString(),'PNG');
    assert.equal(png.readUInt32BE(16),+size);
    assert.equal(png.readUInt32BE(20),+size);
  }
  assert.equal(LA.logo==='data:image/png;base64,'+read('icons/icon-64.png').toString('base64'),true);
});
test('关联只保存摘要、类型与序号，班级隔离，标识缺失时不归组',async()=>{
  const header={scope:['课程标识','班级标识'],section:'课节标识',course:'私有课程'};
  const meta=await LA.recordLink(header,{kind:'PDF',title:'私有标题'},3);
  assert.equal(meta.slot,4);
  assert.notEqual(meta.course,await LA.courseKey([header.scope[0],'另一个班级']));
  assert.equal(await LA.courseKey(['1',null]),null);
  assert.equal(await LA.recordLink({}, {},0),null);
  assert.deepEqual(LA.cleanLink({...meta,src:'地址'}),meta);
  assert.doesNotMatch(JSON.stringify(meta),/标识|私有/);
  assert.equal(LA.cleanLink({...meta,part:'abc'}),null);
  assert.equal(LA.cleanLink({...meta,slot:-1}),null);
});
test('新用户和无播放日与未采集日期分开显示',()=>{
  const stats=LA.activitySummary([],LA.addActivity(null,now,0,null,now),null,'all',now);
  assert.deepEqual(stats.days.map(d=>d.seconds),[null,null,null,null,null,null,0]);
  assert.equal(stats.today,0);
  assert.equal(LA.activitySummary([],null,null,'all',now).today,null);
});
test('23:59:58 开始播放 5 秒，午夜前后分别归入 2 和 3 秒',()=>{
  const t=new Date(2026,0,1,0,0,3).getTime();
  const activity=LA.addActivity(null,t,5,a,t);
  assert.deepEqual(activity.days,{'2025-12-31':{[a]:2},'2026-01-01':{[a]:3}});
  assert.equal(LA.activitySummary([],activity,a,'all',t).week,5);
  assert.equal(LA.addActivity(null,t-3000,1.5,a,t).days['2025-12-31'][a],1.5);
});
test('仅保留 30 个自然日，七天窗口不影响累计',()=>{
  const base={since:LA.localDay(now,-100),days:{}};
  for(let i=0;i<40;i++) base.days[LA.localDay(now,-i)]={[a]:1};
  const next=LA.addActivity(base,now,-10,a,now);
  assert.equal(Object.keys(next.days).length,30);
  const s=LA.activitySummary([{key,link,kind:'video',total:1532}],next,a,'all',now);
  assert.equal(s.total,1532);
  assert.equal(s.week,7);
  assert.equal(s.today,1);
});
test('课程过滤、未关联汇总、最近排序与文档筛选独立于视频计时',()=>{
  const data={since:day,days:{[day]:{[a]:10,[b]:20,unlinked:7}}};
  const list=[{key,link,kind:'video',at:1,total:90},{key:'2',link,kind:'reading',at:3,total:42},
    {key:'3',kind:'video',at:2,total:7},{key:'4',link:{...link,course:b},kind:'video',at:4,total:20}];
  const all=LA.activitySummary(list,data,null,'all',now);
  assert.deepEqual(all.rows.map(r=>r.at),[4,3,2,1]);
  assert.equal(all.today,37);
  assert.equal(all.total,117);
  const pdf=LA.activitySummary(list,data,a,'reading',now);
  assert.equal(pdf.rows.length,1);
  assert.equal(pdf.total,90);
  assert.equal(pdf.today,10);
});
test('旧书签关联不改保存时间，升级后 20 分钟加 30 秒只向当天写入 30 秒',async()=>{
  const w=worker({[key]:{kind:'video',total:1200,at:123}});
  assert.equal(w.receive({type:'registerCourse'},()=>assert.fail()),undefined);
  await w.send({type:'linkRecord',key,link});
  assert.equal(w.data[key].at,123);
  assert.equal(w.summary().today,0);
  assert.equal(await w.save(),true);
  assert.equal(w.summary().total,1230);
  assert.equal(w.summary().today,30);
  assert.deepEqual(w.writes.at(-1),[key,LA.activityKey]);
});
test('同一会话并发上报、倒序更新、后台重启均不重复计时',async()=>{
  const w=worker();
  await Promise.all([10,10,8,15].map(watched=>w.save({...sample,watched})));
  assert.equal(w.summary().today,15);
  const restarted=worker(w.data);
  await restarted.save({...sample,watched:15});
  assert.equal(restarted.summary().today,15);
  await restarted.save({...sample,session:'2'.repeat(36),watched:3});
  assert.equal(restarted.summary().total,18);
  assert.equal(restarted.summary().today,18);
});
test('阅读书签更新保留关联，不写入视频日统计',async()=>{
  const w=worker();
  await w.send({type:'saveRecord',key,link:{...link,format:'PDF'},sample:{kind:'reading',at:1,page:3,ratio:1}});
  await w.send({type:'saveRecord',key,sample:{kind:'reading',at:2,page:4,ratio:1}});
  assert.equal(w.data[key].link.format,'PDF');
  assert.equal(w.data[key].page,4);
  assert.equal(w.data[LA.activityKey],undefined);
  assert.equal(w.summary().total,0);
});
