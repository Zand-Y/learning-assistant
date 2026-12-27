import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import '../utils/config.js';
import '../content/navigation.js';

const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
const manifest=JSON.parse(read('manifest.json'));
test('扩展选项页复用工具栏并且所有本地资源存在',()=>{
  assert.equal(manifest.options_ui.page,manifest.action.default_popup);
  const html=read(manifest.options_ui.page);
  for(const [,src] of html.matchAll(/(?:src|href)="([^"]+)"/g)){
    const target=new URL(src,new URL('../'+manifest.options_ui.page,import.meta.url));
    assert.ok(target.href.startsWith(new URL('../',import.meta.url).href));
    assert.ok(readFileSync(target).length);
  }
});
test('设置入口只响应本站顶层扩展消息，失败时回传状态',async()=>{
  const handlers=[];
  let count=0;
  const chrome={runtime:{id:'test',onMessage:{addListener:f=>handlers.push(f)},
    openOptionsPage:async()=>{if(++count===2) throw Error();}},tabs:{onRemoved:{addListener(){}}}};
  runInNewContext(read(manifest.background.service_worker),{importScripts(){},chrome,LA});
  function request(changes) {
    return new Promise(resolve=>{
      const sender={id:'test',frameId:0,url:LA.courseURL,tab:{id:1},...changes};
      if(!handlers[0]({type:'openSettings'},sender,resolve)) resolve(null);
    });
  }
  for(const change of [{id:'other'},{url:'https://example.com/'},{frameId:1}]) assert.equal(await request(change),null);
  assert.equal(await request({}),true);
  assert.equal(await request({}),false);
  assert.equal(count,2);
});
function setup(t) {
  const state={flow:{},blocked:false,dialog:false,disabled:false,calls:[]};
  const header={chapter:'第二节',activeId:'cur2',section:'2',root:'0.1',scope:['a','b'],previous:true,next:true,
    catalog:[{name:'第一节',id:'cur1'},{name:'第二节',id:'cur2',current:true},{name:'第三节',id:'cur3'}]};
  state.model={header,items:[],bodyId:'body'};
  state.live=structuredClone(header);
  globalThis.document={hidden:false,querySelector:sel=>({
    innerText:state.label || (sel===LA.selectors.previous?'上一节':'下一节'),
    closest:()=>state.disabled,getClientRects:()=>[{}],getAttribute:()=>null,click:()=>state.calls.push(sel)
  })};
  globalThis.getComputedStyle=()=>({visibility:'visible'});
  LA.header=()=>state.live;
  LA.hasDialog=()=>state.dialog;
  t.after(()=>{delete globalThis.document;delete globalThis.getComputedStyle;delete LA.header;delete LA.hasDialog;});
  state.move=LA.manualNavigation({getModel:()=>state.model,getFlow:()=>state.flow,
    blocked:()=>state.blocked,beforeMove:()=>state.calls.push('save')});
  return state;
}
test('手动切节先保存记录，只触发一个原有按钮，换正文后能再次操作',t=>{
  const s=setup(t);
  s.move('previous');
  s.move('next');
  assert.deepEqual(s.calls,['save',LA.selectors.previous]);
  s.model.bodyId='new';
  s.move('next');
  assert.deepEqual(s.calls,['save',LA.selectors.previous,'save',LA.selectors.next]);
});
test('播放、滚屏、暂停计划和待恢复队列都不会被切节打断',t=>{
  const s=setup(t);
  for(const k of ['active','paused','restorable']) {s.flow={[k]:true};s.move('next');}
  s.flow={};
  for(const item of [{player:{paused:false}},{document:{running:true}}]) {
    s.model.items=[item];s.move('previous');
  }
  s.model.items=[];
  s.blocked=true;s.move('next');
  assert.deepEqual(s.calls,[]);
});
test('手动切节核对目录、正文、弹窗、按钮方向和测验',t=>{
  const s=setup(t);
  s.label='上一节';s.move('next');
  s.label='提交';s.move('previous');
  s.label='';s.disabled=true;s.move('next');
  s.disabled=false;s.dialog=true;s.move('previous');
  s.dialog=false;s.live.section='3';s.move('next');
  s.live.section='2';s.live.catalog[2].name='章节测验';s.move('next');
  s.move('unknown');
  assert.deepEqual(s.calls,[]);
});
