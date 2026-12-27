importScripts('../utils/config.js','../utils/records.js','../utils/activity.js','records.js','coordinator.js');

// 每次只在消息来源标签内转发，标签号、框架号和文档号均以浏览器为准。
// 不保存 tab 列表，MV3 工作线程休眠或重启后无需恢复状态。
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (sender.id !== chrome.runtime.id || !sender.tab || !message) return;
  if (sender.frameId===0 && sender.url?.startsWith(LA.courseURL) && message.type==='openSettings') {
    chrome.runtime.openOptionsPage().then(()=>reply(true),()=>reply(false));
    return true;
  }
  const tabId = sender.tab.id;
  let payload, target;
  if (sender.frameId === 0 && sender.url?.startsWith(LA.courseURL) && message.type === 'readerCommand') {
    if (!message.docId || !message.id || !['start','pause','speed','next','prev','restore'].includes(message.action)) return;
    payload = {type:'readerCommand',id:message.id,action:message.action,value:message.value};
    target = {documentId:message.docId};
  } else if (sender.frameId === 0 && sender.url?.startsWith(LA.courseURL) && message.type === 'mediaCommand') {
    if (!message.docId || !message.playerId || !['play','pause','stop','interaction','resumePoint'].includes(message.action)) return;
    payload = {type:'mediaCommand', playerId:message.playerId, action:message.action, position:message.position};
    // documentId 在 iframe 导航后改变，旧命令不会误投给下一章的播放器。
    target = {documentId:message.docId};
  } else if (sender.frameId === 0 && sender.url?.startsWith(LA.courseURL) &&
      ['probe', 'readerProbe', 'revealReader', 'sleep'].includes(message.type)) {
    payload = message; // 广播一次探测，各框架分别发送 report，不能只用首个响应。
  } else if (sender.frameId > 0 && ['changed', 'report','mediaEvent','readerEvent'].includes(message.type)) {
    payload = {...message, tabId, frameId: sender.frameId, docId: sender.documentId};
    target = {frameId: 0};
  } else {
    return;
  }
  chrome.tabs.sendMessage(tabId, payload, target)
    .then(result => reply(target?.documentId ? result === true : true), () => reply(false));
  return true;
});

// 仅在点击“下一节”前短暂保存同一标签的接续信息，供整页导航使用。
// 使用扩展会话存储，页面脚本无法自行写入连续学习指令。
const routeKey = tabId => 'next.' + tabId;
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if (sender.id!==chrome.runtime.id || sender.frameId!==0 || !sender.tab ||
      !sender.url?.startsWith(LA.courseURL) || msg?.type!=='route') return;
  const key=routeKey(sender.tab.id);
  (async()=>{
    if (msg.action==='put') {
      await chrome.storage.session.set({[key]:{...msg.value,source:sender.documentId,expires:Date.now()+20000}});
      return true;
    }
    const value=(await chrome.storage.session.get(key))[key];
    if (!value || msg.action==='take' && value.source===sender.documentId) return null;
    await chrome.storage.session.remove(key);
    return msg.action==='take' && value.expires>Date.now() ? value : null;
  })().then(reply,()=>reply(null));
  return true;
});
chrome.tabs.onRemoved.addListener(tabId=>chrome.storage.session.remove(routeKey(tabId)));
