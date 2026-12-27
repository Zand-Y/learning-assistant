// 作为内容脚本加载样式文本，无需向网页公开扩展资源。
LA.styles = `
:host{all:initial;position:fixed!important;display:block!important;z-index:2147483646!important;right:18px;top:88px;max-width:calc(100vw - 16px)}
*{box-sizing:border-box}
[hidden]{display:none!important}
aside{--paper:#fff;--ink:#142844;--muted:#576d88;--blue:#205bd6;--soft:#edf4ff;--line:#e2e9f3;--ok:#07765e;--warn:#9a5606;--base:#f6f8fc;
width:min(350px,calc(100vw - 16px));max-height:calc(100vh - 16px);display:flex;flex-direction:column;overflow:hidden;background:var(--paper);color:var(--ink);border:1px solid var(--line);border-radius:19px;box-shadow:0 14px 50px #16356729,0 3px 8px #132f5012;font:13px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;text-align:left;letter-spacing:0;color-scheme:light}
.dark{--paper:#172234;--ink:#edf3ff;--muted:#aec1da;--blue:#91b8ff;--line:#32435b;--base:#202e42;--soft:#253b60;--ok:#68debf;--warn:#ffc077;color-scheme:dark}
header,footer,nav,.row,.between{display:flex;align-items:center;gap:10px}
header{padding:14px 16px;cursor:move;touch-action:none;user-select:none}
header b{white-space:nowrap;font-size:15px}
svg{display:block;width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.logo{display:block;flex:0 0 34px;height:34px;background:center/contain no-repeat;pointer-events:none}
button{border:0;cursor:pointer;font:inherit;font-weight:500;background:transparent;color:inherit;border-radius:9px;padding:7px 10px;transition:background .15s}
button:hover{background:var(--soft);color:var(--blue)}
button:focus-visible,main:focus-visible,.resource:focus{outline:2px solid var(--blue);outline-offset:-2px}
button:disabled{opacity:.58;cursor:wait}
header button{padding:6px;color:var(--muted)}
#state{margin-left:auto;color:var(--ok);font-size:12px;white-space:nowrap}
#state:before{content:"";display:inline-block;border-radius:50%;width:6px;height:6px;background:currentColor;margin-right:5px;vertical-align:2px}
#state.warn,.warn{color:var(--warn)}
#state.busy,.accent{color:var(--blue)}
.fold{width:218px}
.fold header{padding:9px 12px;gap:7px}
.fold .logo,.fold nav,.fold main,.fold footer{display:none}
.fold #toggle svg{transform:rotate(180deg)}
nav{padding:0 12px;gap:6px;border-bottom:1px solid var(--line)}
nav button{flex:1;border-radius:0;color:var(--muted);padding:6px 1px 9px;border-bottom:2px solid transparent;white-space:nowrap}
nav [aria-pressed=true]{color:var(--blue);border-color:var(--blue);font-weight:650}
main{min-height:76px;overflow:auto;overscroll-behavior:contain;scrollbar-width:thin;max-height:min(54vh,490px);padding:15px 17px;overflow-wrap:anywhere}
small,.muted{color:var(--muted);font-size:12px}
h2{font-size:17px;line-height:1.45;margin:4px 0 13px}
h3{font-size:13px;margin:16px 0 5px}
.summary{background:var(--soft);padding:12px 14px;border-radius:12px}
.between{justify-content:space-between}
.track{height:6px;background:var(--line);border-radius:9px;overflow:hidden;margin:10px 0 8px}
.track div{height:100%;background:#3478f6;border-radius:9px}
.entry{border-bottom:1px solid var(--line);padding:11px 0;display:flex;align-items:flex-start;gap:10px}
.entry:last-child{border:0;padding-bottom:3px}
.resource+.resource{border-top:1px solid var(--line);margin-top:10px}
.resource .entry{border-bottom:0}
.section{margin-top:15px}
.section label{display:flex;align-items:center;gap:6px;cursor:pointer}
.section input{accent-color:#225ed7;width:15px;height:15px;margin:0}
.sequence{margin:12px 0}
.planBox{border:1px solid var(--line);border-radius:12px;background:var(--base);padding:9px 11px;margin-bottom:9px}
.planBox select{font:inherit;font-size:12px;color:var(--blue);background:var(--paper);border:1px solid var(--line);padding:4px 8px;border-radius:8px;max-width:60%;cursor:pointer}
.planBox select:disabled{color:var(--ink);opacity:1;cursor:default}
.planBox .between+.between{font-size:12px;margin-top:7px}
.planBox label{display:flex;align-items:center;gap:6px}
.planBox input{accent-color:#225ed7;margin:0;width:15px;height:15px}
.planBox :focus-visible{outline:2px solid var(--blue);outline-offset:2px}
.sequence .finished{color:var(--ok);font-weight:600}
.sequence .primary{flex:1;padding:9px;font-weight:600}
.sequence .stop{border:1px solid var(--line)}
.sequence small{display:block;margin-top:6px}
.controls{background:var(--base);border-radius:12px;padding:11px 12px;font-size:12px}
.controls .row{margin-top:10px;gap:6px}
.controls .primary,.controls .stop{font-size:13px;padding:7px 12px}
.controls .stop{background:var(--paper);border:1px solid var(--line)}
.clock,.metrics,.goal{font-variant-numeric:tabular-nums}
.clock{flex-shrink:0}
.goal{margin-top:2px}
.position{margin-top:6px;color:var(--blue);font-weight:600}
.controls .track{margin:5px 0 8px}
.controls .measured div{background:#169b82}
.version{font-size:11px;color:var(--muted)}
.queue{border-left:3px solid var(--blue);padding:3px 0 3px 10px;margin:12px 0 8px}
.queue b,.queue small{font-size:12px}
.queueTask,.queueNext{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin-top:3px}
.queueTask{font-weight:600}
.queueNext{font-size:12px}
.metrics,.total{display:block;margin:2px 0;font-variant-numeric:tabular-nums}
.bookmark{margin-top:5px}
.restore{color:var(--blue);padding:4px 0}
.reading .step{background:var(--paper);border:1px solid var(--line);padding:7px 9px}
.reading .primary{white-space:nowrap}
.speed{margin-top:9px;gap:6px;font-variant-numeric:tabular-nums;white-space:nowrap}
.speed input{min-width:40px;width:55%;accent-color:var(--blue);cursor:pointer}
.reading .restore{margin-top:6px}
.controls button:disabled{cursor:default}
.entry .symbol{padding:8px;color:var(--blue);border-radius:10px;background:var(--soft)}
.entry .body{flex:1;min-width:0}
.entry b{font-weight:600}
.entry small{display:block;margin-top:4px}
.entry .status{white-space:nowrap;font-size:12px}
.ok{color:var(--ok)}
.note{font-size:12px;background:var(--base);padding:10px 12px;border-radius:10px;margin-top:10px}
.chapterBar{position:sticky;top:-15px;z-index:1;background:var(--paper);padding:8px 0;margin-bottom:8px;border-bottom:1px solid var(--line)}
.chapterBar button{flex:1;background:var(--soft);color:var(--blue);font-weight:600}
.chapterBar button:disabled{opacity:.5;cursor:default}
.chapterBar small{display:block;margin-top:5px}
.line{padding:6px 9px;border-radius:8px}
.line.active{background:var(--soft);color:var(--blue);font-weight:600}
.line.group{font-weight:650;margin-top:4px}
.log{font:12px/1.65 ui-monospace,monospace;border-top:1px solid var(--line);padding:8px 0}
footer{border-top:1px solid var(--line);padding:12px 16px;justify-content:space-between}
footer button{color:var(--muted);white-space:nowrap;padding:7px 5px}
@media(max-width:340px){footer{gap:4px;padding:9px}footer button{font-size:12px}footer svg{display:none}}
.primary,.primary:hover{background:#225ed7;color:white;display:flex;align-items:center;justify-content:center;gap:7px;flex:1;padding:9px}
.primary:hover{background:#184cb9}
textarea{width:100%;height:100px;resize:vertical;background:var(--base);color:var(--ink)}
@media(max-height:320px){header,footer{padding:4px 10px} main{min-height:30px} }
`;
