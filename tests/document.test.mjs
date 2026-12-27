import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../utils/config.js';
import '../utils/records.js';
import '../content/document.js';

test('当前页按视口上部位置计算，末端可见的短页不丢失',()=>{
  const tops=[0,500,1000,1100];
  assert.equal(LA.pageIndex([],0,400,false),-1);
  assert.equal(LA.pageIndex(tops,399,400,false),0);
  assert.equal(LA.pageIndex(tops,400,400,false),1);
  assert.equal(LA.pageIndex(tops,800,400,true),3);
});
test('两页交界保留负偏移，调整缩放后按页内比例还原',()=>{
  const mark=LA.mergeRecord(undefined,{kind:'reading',at:1,page:2,offset:-0.1,ratio:0.45});
  assert.equal(LA.readTarget(mark,[0,500,1000],1000,1500),450);
  assert.equal(LA.readTarget(mark,[0,400,800],700,1200),360);
});
test('目标页未加载时保留书签，连续文档按比例定位',()=>{
  assert.equal(LA.readTarget({page:4,offset:0.5},[0,500],500,1000),null);
  assert.equal(LA.readTarget({page:0,ratio:0.4},[],500,1000),200);
  assert.equal(LA.readTarget({page:2,offset:0.9},[0,500],600,1000),600);
});
test('文档滚速限幅，非法值使用默认速度',()=>{
  assert.deepEqual([-7,40,300,'x'].map(x=>LA.readSpeed(x)),[5,40,120,30]);
});

test('PDF 滚速与旧文档设置独立，前后端共用同一范围',()=>{
  const prefs={...LA.defaults,scrollSpeed:120};
  assert.equal(prefs[LA.speedKey('PDF')],1200);
  for(const kind of ['PPT','网页']) assert.equal(prefs[LA.speedKey(kind)],120);
  assert.deepEqual([-1,120,712,1200,9999,'',Infinity].map(x=>LA.readSpeed(x,'pdfSpeed')),
    [5,120,710,1200,3000,1200,1200]);
});
