import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../utils/config.js';
import '../utils/records.js';
import '../content/watch-clock.js';

test('记录键按课程、章节、附件隔离，无明文，物料重排后仍可定位',async()=>{
  const key = (scope,section,asset,index=0) => LA.recordKey(LA.identity({scope,section},{asset,kind:'视频'},index));
  const a = await key('课甲','第一章','片段A');
  assert.match(a,/^study\.v1\.[a-f0-9]{64}$/);
  assert.equal(a,await key('课甲','第一章','片段A',4));
  for (const id of [await key('课乙','第一章','片段A'), await key('课甲','第二章','片段A'),await key('课甲','第一章','片段B')]) assert.notEqual(a,id);
});
test('旧书签只影响时间轴，不能把位置冒充观看时长',()=>{
  const p = {position:1295,duration:1760,watched:160};
  const info = LA.progress(p,90);
  assert.equal(info.positionPercent,73.6);
  assert.equal(info.percent,9);
  assert.equal(info.byPosition,289);
  assert.equal(info.remaining,1424);
  assert.equal(info.reached,false);
});
test('跨刷新和重复上报时增量幂等，旧事件不能覆盖书签',()=>{
  const tick=(session,watched,position,at)=>({kind:'video',session,watched,position,duration:100,at});
  const a=tick('a',10,60,1), b=tick('b',4,64,2);
  let rec=LA.mergeRecord(undefined,a);
  rec=LA.mergeRecord(rec,a);
  rec=LA.mergeRecord(rec,b);
  rec=LA.mergeRecord(rec,tick('a',8,20,0));
  assert.equal(rec.total,14);
  assert.equal(rec.position,64);
  assert.equal(LA.totalWatched({...b,watched:6},rec),16);
  assert.equal(LA.totalWatched(tick('c',0,0,4),rec),14);
});
test('阅读记录只保留数值，过期写入无效',()=>{
  const record=LA.mergeRecord(undefined,{kind:'reading',page:6,pages:12,ratio:0.4,offset:0.3,at:88,title:'私有',src:'https://private.test'});
  assert.equal(record.page,6);
  assert.equal(record.title,undefined);
  assert.equal(record.src,undefined);
  assert.deepEqual(LA.mergeRecord(record,{kind:'reading',at:2,page:2}),record);
});

import '../content/history.js';
test('刷新时平台预定位不覆盖书签，暂停立即保存且关闭时不重复写入',async()=>{
  const sent=[];
  const history=LA.history({send:async msg=>{sent.push(msg);return true;},notify(){},log(){}});
  const item={player:{session:'session',duration:1800,position:700,mode:'paused',watched:0},
    history:{key:'sample',saved:{position:750}}};
  history.video(item,'scan');
  history.video(item,'seeked');
  history.video(item,'pause');
  assert.equal(sent.length,0);
  Object.assign(item.player,{position:701,watched:1,mode:'playing'});
  history.video(item,'timeupdate');
  assert.equal(sent.length,0);
  item.player.mode='paused';
  history.video(item,'pause');
  history.video(item,'scan');
  assert.equal(sent.length,1);
  assert.equal(sent[0].sample.position,701);
  assert.equal(sent[0].sample.watched,1);
  assert.equal(item.history.saved.position,750);
});

test('播放器先返回续播点时用书签总时长估算，不能拿它判断达标',()=>{
  const saved={position:946,duration:1974};
  const p={mode:'idle',position:946,duration:null,watched:0};
  assert.deepEqual(LA.timeline(p,saved),{source:'estimate',position:946,duration:1974});
  assert.equal(LA.progress(p,90,saved).reached,false);
  assert.equal(LA.progress(p,90,saved).byPosition,null);
  assert.equal(LA.timeline({...p,position:0},saved).source,'bookmark');
  assert.equal(LA.timeline({...p,mode:'playing',position:0},saved).source,'loading');
  assert.equal(LA.timeline({...p,position:1990},saved).source,'loading');
  assert.deepEqual(LA.timeline({...p,position:4,duration:20},saved),{source:'live',position:4,duration:20});
});
