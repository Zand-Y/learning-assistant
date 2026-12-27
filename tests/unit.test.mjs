import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {Script} from 'node:vm';
import '../utils/config.js';
import '../utils/logger.js';
import '../content/aggregate.js';

const header = {root:'0.1', catalog:[], course:'私有课名', chapter:'章节原文'};
const make = (items = [], frames = []) => ({items, frames, counts:{}, tabId:7, frameId:13, docId:'私有标识'});
const job = {kind:'视频', required:true, status:'未完成', local:0, title:'敏感标题', target:'0.1.2'};
const frame = {path:'0.1.2', kind:'视频'};
test('清单、权限、脚本和弹窗文件完整', () => {
  const url = part => new URL('../' + part,import.meta.url);
  const manifest = JSON.parse(readFileSync(url('manifest.json')));
  assert.equal(manifest.manifest_version,3);
  assert.deepEqual(manifest.permissions,['storage']);
  assert.deepEqual(manifest.optional_permissions,['notifications']);
  assert.equal(LA.defaults.alerts,false);
  assert.equal(LA.version,manifest.version);
  assert.equal(manifest.content_scripts[0].all_frames,true);
  for (const m of manifest.content_scripts[0].matches) assert.ok(m.startsWith('https://mooc1.chaoxing.com/'));
  assert.deepEqual(manifest.content_scripts[1].matches,['https://pan-yz.chaoxing.com/*']);
  assert.deepEqual(manifest.content_scripts[1].js,['utils/config.js','utils/path.js','content/document.js','content/reader.js']);
  for (const file of [...manifest.content_scripts.flatMap(x=>x.js), manifest.background.service_worker,'background/records.js','background/coordinator.js','popup/popup.js']) {
    const source = readFileSync(url(file),'utf8');
    new Script(source,{filename:file});
    const runtime = file === 'content/video.js' ? source.replace('video.currentTime = position;', '') : source;
    assert.doesNotMatch(runtime,/\b(?:fetch|XMLHttpRequest|WebSocket|sendBeacon|eval)\b|document\.cookie|\.(?:currentTime|playbackRate)\s*[+*/%-]?=(?!=)/);
    if (file !== 'content/video.js') assert.doesNotMatch(source,/\.play\(|\.pause\(/);
  }
  assert.ok(existsSync(url(manifest.action.default_popup)) && existsSync(url('popup/popup.css')));
});
test('乱序报告按父子归并，游离报告不计入', () => {
  const reports = new Map([
    ['0.1.2', make([{kind:'视频',required:false,player:{duration:60}}])],
    ['0.7',make([job])], ['0.1',make([job],[frame])]
  ]);
  const m = LA.aggregate(header,reports);
  assert.equal(m.items.length,1);
  assert.equal(m.items[0].player.duration,60);
  assert.equal(m.items[0].key,'7:13:私有标识:0');
  assert.equal(m.stats.pending,1);
  assert.equal(job.player,undefined);
});
test('未响应的子框架保留外层证据，根缺失不复用历史任务', () => {
  const reports = new Map([['0.1',make([job],[frame])]]);
  assert.equal(LA.aggregate(header,reports).stats.missing,1);
  assert.equal(LA.aggregate(header,reports).stats.total,1);
  assert.equal(LA.aggregate({...header,root:null},reports).items.length,0);
});
test('已完成、未完成、状态未知和普通资料分别统计', () => {
  const tasks = [job,{...job,status:'已完成'},{...job,status:'状态未知'},{...job,required:false}];
  const model = LA.aggregate(header,new Map([['0.1',make(tasks)]]));
  assert.deepEqual(model.stats,{total:3,done:1,pending:1,unknown:1,resources:1,missing:0,manual:0});
});
test('导出仅含结构和统计，不含名称、标识或地址', () => {
  const m = LA.aggregate(header,new Map([['0.1',make([job],[{...frame,src:'https://invalid.test/?private=1'}])]]));
  const text = LA.diagnostic(m,[]);
  assert.doesNotMatch(text,/私有|敏感|章节原文|https|private|docId|tabId/);
  assert.equal(JSON.parse(text).stats.total,1);
});
test('调试过滤和日志上限', () => {
  const log = LA.logger({debug:false});
  log.add('DEBUG','框架','IDLE','测试');
  assert.equal(log.lines.length,0);
  for (let i=0;i<100;i++) log.add('INFO','扫描','IDLE',String(i));
  assert.equal(log.lines.length,60);
  assert.match(log.lines[0],/99$/);
});

test('同名小节切换时，旧正文不能参与新节计数和历史绑定',()=>{
  const last={...header,activeId:'cur102',section:'101',chapter:'单元'};
  const reports=new Map([[header.root,{...make([job]),section:'101'}]]);
  const pending=LA.aggregate(last,reports);
  assert.equal(pending.header.staleBody,true);
  assert.equal(pending.items.length,0);
  assert.equal(last.conflict,undefined);
  reports.get(header.root).section='102';
  const ready=LA.aggregate(last,reports);
  assert.equal(ready.header.section,'102');
  assert.equal(ready.stats.pending,1);
});

const candidate={kind:'PDF',local:1,required:false,status:'未见标记',pdfJob:true};
function withPdf(headerPatch,attachments=[candidate]) {
  const reports=new Map([[header.root,make([{...job,status:'已完成'},...attachments])]]);
  return LA.aggregate({...header,...headerPatch},reports);
}
test('空图标 PDF 仅在任务编号和目录缺口相符时判为待阅读',()=>{
  const model=withPdf({remaining:1});
  assert.equal(model.stats.total,2);
  assert.equal(model.stats.done,1);
  assert.equal(model.items[1].status,'未完成');
  assert.equal(model.items[1].fromCatalog,true);
  assert.equal(candidate.required,false);
  for (const patch of [{},{remaining:0},{remaining:2},{remaining:1,conflict:true}])
    assert.equal(withPdf(patch).stats.total,1);
  assert.equal(withPdf({remaining:1},[candidate,{...candidate,local:2}]).stats.total,1);
  assert.equal(withPdf({remaining:1},[{...candidate,pdfJob:false}]).stats.total,1);
});
test('只依据平台的完成标记判定课件完成，末页本身不会确认',()=>{
  assert.equal(withPdf({checked:true,remaining:0}).stats.done,2);
  assert.equal(withPdf({},[{...candidate,pdfFinished:true}]).stats.done,2);
  assert.equal(withPdf({remaining:1},[{...candidate,document:{atEnd:true}}]).stats.done,1);
});

const staleVideo={...job,jobKey:'v2',asset:'asset2',videoFinished:true};
const notes={...candidate,jobKey:'doc1',asset:'p1'};
const slides={...candidate,jobKey:'doc2',asset:'p2',local:3};
test('外层已完成但视频文字滞后时，核对两份 PDF 的目录缺口',()=>{
  const first=withPdf({remaining:2},[staleVideo,notes,slides]);
  assert.deepEqual(first.items.map(i=>i.status),['已完成','已完成','未完成','未完成']);
  assert.equal(first.items[1].fromCatalog,true);
  const second=withPdf({remaining:1},[staleVideo,{...notes,pdfFinished:true},slides]);
  assert.deepEqual(second.items.map(i=>i.status),['已完成','已完成','已完成','未完成']);
  assert.equal(second.stats.total,4);
  assert.equal(second.stats.pending,1);
  assert.equal(staleVideo.status,'未完成');
});
test('旧文字与外层完成样式冲突时，不用百分比、橙色 0 或不完整证据放行',()=>{
  for(const patch of [{},{remaining:0},{remaining:1},{remaining:3},{remaining:2,conflict:true}]){
    assert.equal(withPdf(patch,[staleVideo,notes,slides]).items[1].status,'未完成');
  }
  for(const change of [{jobKey:null},{videoFinished:false},{manual:true},{jobKey:'doc2'}]){
    assert.equal(withPdf({remaining:2},[{...staleVideo,...change},notes,slides]).items[1].status,'未完成');
  }
  assert.equal(withPdf({checked:true,remaining:0},[staleVideo,notes,slides]).stats.done,4);
  for(const extra of [{dialog:true},{frames:[frame]}]){
    const model=LA.aggregate({...header,remaining:2},new Map([[header.root,{...make([staleVideo,notes,slides]),...extra}]]));
    assert.equal(model.items[0].status,'未完成');
  }
});
