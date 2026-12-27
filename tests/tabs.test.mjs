// 载入两个独立的顶层脚本上下文和同一个后台协调器。浏览器消息、界面与媒体回执由测试提供。
import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {setTimeout as wait} from 'node:timers/promises';

const load=(ctx,name)=>vm.runInContext(readFileSync(new URL('../'+name,import.meta.url),'utf8'),ctx,{filename:name});
function storage(){
  const data={};
  return {
    get:async key=>typeof key==='object'?{...key,...data}:{[key]:data[key]},
    set:async values=>Object.assign(data,values),remove:async key=>{delete data[key];}
  };
}
const noop=()=>{};
async function until(check){
  for(let i=0;i<200;i++) {
    if(check()) return;
    await wait(10);
  }
  assert.fail('等待消息超时');
}
test('发现第二页立即暂停，两页并存时均不启动，关闭后手动继续，刷新不自启',async t=>{
  let handle;
  const players=[],tabs=new Map(),area={local:storage(),session:storage(),onChanged:{addListener:noop}};
  const worker=vm.createContext({chrome:{
    storage:area,action:{setBadgeText:noop,setBadgeBackgroundColor:noop},
    runtime:{id:'ext',onMessage:{addListener:f=>{handle=f;}}},
    tabs:{onRemoved:{addListener:noop},sendMessage:async(id,msg)=>tabs.get(id).deliver(msg)}
  }});
  load(worker,'utils/config.js');
  load(worker,'background/coordinator.js');
  const url=worker.LA.courseURL;
  function open(id,doc){
    const self={},events={},tab={};
    tabs.set(id,tab);
    const listen=(type,f)=>{events[type]=f;};
    self.addEventListener=listen;
    const sender={id:'ext',frameId:0,url,documentId:doc,tab:{id}};
    const player={id:'p',revision:1,session:doc,mode:'idle',paused:true,position:0,duration:120,watched:0};
    const emit=(msg)=>new Promise(reply=>tab.listener(msg,{id:'ext'},reply));
    tab.deliver=emit;
    const sendMessage=async msg=>{
      if(msg.type==='route') return null;
      if(msg.type==='probe'){
        await emit({type:'report',round:msg.round,frameId:2,docId:doc,tabId:id,data:{path:'r',frames:[],
          items:[{kind:'视频',asset:'a',required:true,status:'未完成',local:0,player:{...player}}]}});
        return true;
      }
      if(msg.type==='mediaCommand'){
        players.push([id,msg.action]);
        player.revision++;
        player.paused=msg.action!=='play';
        player.mode=player.paused?'paused':'playing';
        await emit({type:'mediaEvent',event:player.mode,frameId:2,docId:doc,player:{...player}});
        return true;
      }
      return new Promise(resolve=>{if(!handle(msg,sender,resolve))resolve(false);});
    };
    const ctx=vm.createContext({crypto,TextEncoder,window:self,top:self,document:{addEventListener:listen,hidden:false},
      navigator:{onLine:true},location:{href:url},setTimeout,clearTimeout,
      chrome:{storage:area,runtime:{id:'ext',onMessage:{addListener:f=>{tab.listener=f;}},sendMessage}}});
    for(const file of ['utils/config','utils/records','utils/activity','utils/logger','content/history','content/aggregate',
      'content/watch-clock','content/controller','content/reading-control','content/queue','content/navigation'])
      load(ctx,file+'.js');
    Object.assign(ctx.LA,{
      observe:()=>noop,hasDialog:()=>false,
      header:()=>({chapter:'第一节',root:'r',scope:['course','class'],section:'1',catalog:[]}),
      panel:(_,actions)=>{
        tab.actions=actions;
        return {apply:noop,updateVideo:noop,destroy:noop,render:model=>{tab.ready=!!model?.bodyId;}};
      }
    });
    tab.state=()=>tab.actions.sequenceState();
    tab.close=()=>{events.pagehide();tabs.delete(id);};
    load(ctx,'content/main.js');
    return tab;
  }
  t.after(()=>{for(const tab of tabs.values()) tab.close();});
  const a=open(1,'a');
  await until(()=>a.ready);
  a.actions.sequence('start');
  await until(()=>players.length===1);
  const b=open(2,'b');
  await until(()=>a.state().guardMessage && b.ready && b.state().guardMessage);
  assert.deepEqual(players,[[1,'play'],[1,'pause']]);
  assert.equal(a.state().active,false);
  assert.equal(b.state().active,false);
  a.actions.sequence('start');
  b.actions.sequence('start');
  await until(()=>!a.state().active && !b.state().active);
  assert.equal(players.length,2);
  assert.equal(await b.actions.video('p','play'),false);
  assert.equal(players.length,2);
  a.close();
  await wait(20);
  assert.equal(players.length,2);
  b.actions.sequence('start');
  await until(()=>players.length===3);
  assert.deepEqual(players[2],[2,'play']);
  assert.equal(b.state().guardMessage,'');
  b.close();
  const refreshed=open(players[2][0],'refreshed');
  await until(()=>refreshed.ready && refreshed.state().restorable);
  assert.equal(refreshed.state().active,false);
  assert.equal(players.filter(item=>item[1]==='play').length,2);
});
