// 只响应正文附件指定的阅读窗口。pan-yz 和普通同源阅读框架共用相同的驱动。
(() => {
  if (window===top) return;
  let driver=null, path=null, round;
  const send = async message => {
    try { await chrome.runtime.sendMessage(message); } catch { stop(); }
  };
  const notify = () => send({type:'changed'});
  function stop() { driver?.destroy(); driver=null; path=null; }
  function update(reading) {
    send({type:'readerEvent',reading,path,round});
  }
  chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
    if (sender.id!==chrome.runtime.id) return;
    if (msg.type==='sleep') { stop(); reply(true); return; }
    if (msg.type==='probe') {
      if (driver && (!msg.root || path!==LA.path() || !path.startsWith(msg.root+'.'))) stop();
      return;
    }
    if (msg.type==='readerCommand') {
      reply(!!driver && msg.id===driver.id && path===LA.path() && driver.command(msg.action,msg.value));
      return;
    }
    if (msg.type!=='readerProbe' || msg.path!==LA.path()) return;
    if (document.querySelector('iframe#panView,video.vjs-tech') || !document.body) return;
    if (msg.kind!=='阅读器' && !document.querySelector('.pageNum,[data-page-number],article,main,[role="document"]')) return;
    reply(true);
    path=msg.path;
    round=msg.round;
    driver ??= LA.documentReader(update,notify);
    const reading=driver.snapshot();
    send({type:'report',round,data:{path,items:[],frames:[],reading,
      counts:{readerOnly:true,pageLabels:reading.labels}}});
  });
  window.addEventListener('pagehide',stop);
  window.addEventListener('pageshow',e=>{if(e.persisted) notify();});
  if (!location.href.startsWith(LA.courseURL.split('/mycourse/')[0]+'/')) notify();
})();
