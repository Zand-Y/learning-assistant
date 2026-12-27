import {test} from 'node:test';
import assert from 'node:assert/strict';
import '../utils/config.js';
import '../utils/records.js';
import '../content/watch-clock.js';
import '../content/video.js';
import '../content/controller.js';

test('从中途进入不记入之前的进度，暂停、缓冲后重新建立基线', () => {
  const c=LA.watchClock();
  assert.equal(c.sample(0,55,1,true),0);
  assert.equal(c.sample(500,55.5,1,true),0.5);
  assert.equal(c.sample(1000,56,1,false),0.5);
  assert.equal(c.sample(45000,56,1,true),0.5);
  assert.equal(c.sample(46000,57,1,true),1.5);
});
test('跳进、回跳、长时间无采样与无进度不累计', () => {
  const c=LA.watchClock();
  for (const [t,x] of [[0,0],[500,90],[800,0],[6000,5],[6300,5]]) {
    assert.equal(c.sample(t,x,1,true),0);
  }
});
test('倍速不把观看秒数放大，切换速率不回补', () => {
  const c=LA.watchClock();
  c.sample(0,0,2,true);
  assert.equal(c.sample(1000,2,2,true),1);
  assert.equal(c.sample(1500,2.5,1,true),1);
  assert.equal(c.sample(2500,3.5,1,true),2);
});
test('分别读取 85%、90% 和未知条件，未加载时不显示虚假达标', () => {
  const p={duration:100,watched:85,position:99};
  assert.equal(LA.progress(p,85).reached,true);
  assert.equal(LA.progress(p,90).remaining,5);
  assert.equal(LA.progress(p,null).remaining,null);
  assert.equal(LA.progress({...p,duration:null},90).reached,false);
  assert.equal(LA.progress(p,90).percent,85);
});
function fixture() {
  const video=Object.assign(new EventTarget(),{
    paused:true,currentTime:0,duration:99,playbackRate:1,readyState:4,isConnected:true,ended:false,
    play() { this.paused=false; this.dispatchEvent(new Event('play'));return Promise.resolve(); },
    pause() { this.paused=true;this.dispatchEvent(new Event('pause')); }
  });
  globalThis.location = {pathname:'/ananas/modules/video/index.html'};
  globalThis.document = {hidden:false,querySelectorAll:q=>q==='video'?[video]:[]};
  const events=[];
  const media=LA.createMedia(msg=>events.push(msg));
  media.sync();
  const snap=()=>media.snapshot(video);
  const act=a=>media.command(snap().id,a);
  return {media,video,events,snap,act};
}
test('真实事件监听路径区分 waiting、seeking、playing 和 error，重扫不重复绑定', () => {
  const {media,video,events,snap,act}=fixture();
  media.sync();
  act('play');
  for(const [name,mode] of [['playing','playing'],['waiting','waiting'],['seeking','seeking'],['seeked','playing'],['error','error']]) {
    video.dispatchEvent(new Event(name));
    assert.equal(snap().mode,mode);
  }
  assert.equal(video.paused,true);
  assert.equal(events.filter(e=>e.event==='waiting').length,1);
  media.destroy();
  const last=events.length;
  video.dispatchEvent(new Event('play'));
  assert.equal(events.length,last);
});
test('浏览器拒绝播放后不会循环尝试',async () => {
  const {video,act,snap,media}=fixture();
  let n=0;
  video.play=()=>{n++; return Promise.reject(new Error());};
  act('play');
  await Promise.resolve();
  assert.equal(snap().mode,'blocked');
  assert.equal(n,1);
  media.destroy();
});
test('错误文档、错误框架和旧事件不能改写当前视频', () => {
  const {media}=fixture();
  const player={id:'p',docId:'d',frameId:1,revision:5,watched:0,mode:'idle'};
  const noop=()=>{};
  const ctrl=LA.controller({prefs:{},send:noop,log:noop,rescan:noop,notify:noop});
  ctrl.bind({header:{},items:[{player}]});
  for (const [docId,frameId,revision] of [['wrong',1,8],['d',2,8],['d',1,4]]) {
    ctrl.handle({docId,frameId,event:'timeupdate',player:{id:'p',revision,watched:100}});
  }
  assert.equal(player.watched,0);
  media.destroy();
});
test('连续播放遇到文档任务时中止，不越过文档启动下一个视频',async () => {
  const {media}=fixture();
  const calls=[], noop=()=>{};
  const ctrl=LA.controller({prefs:{continuous:true},send:async msg=>{calls.push(msg);return true;},log:noop,rescan:noop,notify:noop});
  const player={id:'p',docId:'d',frameId:1,revision:1,watched:0,mode:'idle',paused:true};
  const task={kind:'视频',required:true,status:'未完成',player};
  const data={header:{},stats:{},items:[task,{required:true,kind:'PDF',status:'未完成'},{...task,player:{...player,id:'n'}}]};
  ctrl.bind(data);
  await ctrl.control('p','play');
  ctrl.handle({docId:'d',frameId:1,event:'ended',player:{...player,mode:'ended',revision:2}});
  task.status='已完成';
  ctrl.bind(data);
  assert.deepEqual(calls.map(c=>c.playerId),['p']);
  ctrl.reset();
  media.destroy();
});
test('启动回执与设置变更交错时仍能等待确认并接续', async () => {
  const {media}=fixture();
  const calls=[],noop=()=>{};
  const ctrl=LA.controller({prefs:{continuous:true},send:async msg=>{calls.push(msg);return true;},log:noop,rescan:noop,notify:noop});
  const player={id:'p',docId:'d',frameId:1,revision:1,watched:0,mode:'idle',paused:true};
  const task={kind:'视频',required:true,status:'未完成',player};
  const data={header:{},stats:{},items:[task,{...task,player:{...player,id:'next'}}]};
  ctrl.bind(data);
  const start=ctrl.control('p','play');
  ctrl.syncFollow();
  await start;
  ctrl.handle({docId:'d',frameId:1,event:'ended',player:{...player,mode:'ended',revision:2}});
  ctrl.bind(data);
  assert.equal(calls.length,1);
  task.status='已完成';
  ctrl.bind(data);
  assert.deepEqual(calls.map(c=>c.playerId),['p','next']);
  ctrl.reset();
  media.destroy();
});
test('持续缓冲 45 秒后暂停且不自动重启', t => {
  t.mock.timers.enable({apis:['setTimeout']});
  const {media,video,act,snap}=fixture();
  act('play');
  video.dispatchEvent(new Event('waiting'));
  t.mock.timers.tick(15001);
  assert.equal(video.paused,false);
  t.mock.timers.tick(30000);
  assert.equal(snap().mode,'timeout');
  assert.equal(video.paused,true);
  t.mock.timers.tick(30000);
  assert.equal(video.paused,true);
  media.destroy();
});

test('短暂缓冲后即使没有 playing 事件也从实际进度恢复',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const {video,act,snap,media}=fixture();
  act('play');
  video.dispatchEvent(new Event('waiting'));
  t.mock.timers.tick(20000);
  video.currentTime=1;
  video.dispatchEvent(new Event('timeupdate'));
  t.mock.timers.tick(26000);
  assert.equal(snap().mode,'playing');
  assert.equal(video.paused,false);
  media.destroy();
});
test('旧播放请求迟到的拒绝不会中断已恢复的视频',async()=>{
  const {media,video,act,snap}=fixture();
  const play=video.play;
  let reject;
  video.play=()=>new Promise((_,fail)=>{reject=fail;});
  act('play');
  act('pause');
  video.play=play;
  act('play');
  video.dispatchEvent(new Event('playing'));
  reject(new Error('old request'));
  await Promise.resolve();
  assert.equal(snap().mode,'playing');
  assert.equal(video.paused,false);
  media.destroy();
});
