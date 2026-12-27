// 集成测试只在临时副本替换匹配源。回环服务器提供合成 DOM，不向学习通发请求。
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {mkdtempSync, readFileSync, writeFileSync, cpSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const browser = process.argv[2];
if (!browser) throw Error('请传入支持 --load-extension 的 Chromium 可执行文件路径');
const tmp = mkdtempSync(join(tmpdir(), 'la-test-'));
const ext = join(tmp, 'extension');
const token = randomUUID();
const origin = 'https://mooc1.chaoxing.com';
const path = '/mycourse/studentstudy';
const cards = '/mooc-ans/knowledge/cards';
const v = '<div class="ans-attach-ct videoContainer"><div class="ans-job-icon ans-job-video" aria-label="任务点未完成"></div><iframe class="ans-insertvideo-online" src="/ananas/modules/video/index.html"></iframe><div>完成条件 观看时长需 ≥ 总时长的 85%</div></div>';
const pdf = '<div class="ans-attach-ct"><div class="ans-job-icon"></div><iframe class="insertdoc-online-pdf" src="/ananas/modules/pdf/index.html"></iframe></div>';
const doc = pdf.replace('class="ans-job-icon"', 'class="ans-job-icon" aria-label="任务点已完成"');
const cases = {
  first: v.replace('video/index.html','video/movie.html')+'<div style="height:1300px"></div>'+
    pdf.replace('pdf/index.html','pdf/book.html').replace('class="insertdoc-online-pdf"', 'class="insertdoc-online-pdf" jobid="sample"'),
  second: v.replace('video/index.html','video/movie.html')+doc.replace('pdf/index.html','pdf/book.html').replace('任务点已完成','任务点未完成'),
  third: v.replace('video/index.html','video/movie.html').replace('任务点未完成','任务点已完成')+
    v.replace('video/index.html','video/deferred.html').replace('85%','90%')+
    pdf.replace('pdf/index.html','pdf/book.html'),
  longpdf: pdf.replace('pdf/index.html','pdf/long.html'),
  pages: pdf.replace('pdf/index.html','pdf/book.html'),
  mandatory: doc.replace('pdf/index.html','pdf/book.html').replace('任务点已完成','任务点未完成'),
  slides: '<div class="ans-attach-ct"><iframe title="示例.pptx" src="/ananas/modules/pdf/slides.html"></iframe></div>',
  web: '<div class="ans-attach-ct"><iframe title="网页阅读" src="/ananas/modules/reading/article.html"></iframe></div>',
  mix: '<ul>第一讲</ul>' + v + '<ol>配套课件：</ol>' + pdf,
  redirect: pdf.replace('pdf/index.html','pdf/redirect.html'),
  video: v, doc, multi: v + v, empty: '<p>阅读材料</p>',
  movie: v.replace('video/index.html','video/movie.html'),
  queue: (v + v).replaceAll('video/index.html','video/movie.html'),
  invalid: v.replace('video/index.html','video/missing.html'),
  unknown: '<div aria-label="任务点未完成">需手动处理</div>',
  blocked: '<iframe src="/not-matched"></iframe>',
  foreign: '<iframe src="data:text/html,hello"></iframe>',
  uncertain: v.replace('aria-label="任务点未完成"', ''),
  nested: v.replace('aria-label="任务点未完成">', '><span aria-label="任务点未完成"></span>'),
  unsafe: '<ul>&lt;img src=x onerror=alert(1)&gt;</ul>' + v
};
// 函数由浏览器在测试页执行，仅读取合成页面和面板，不含扩展特权。
async function run(token, path, cards) {
  const send = message => fetch('/' + token, {method:'POST', body:message});
  window.addEventListener('error',e=>send('FAIL 页面异常 '+e.message+' L'+e.lineno));
  send('READY 测试脚本已加载');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const until = async predicate => {
    for (let i = 0; i < 120; i++) {
      if (predicate()) return;
      await wait(100);
    }
    throw Error('等待超时');
  };
  const host = () => document.getElementById('learning-assistant-panel');
  const ui = () => host()?.shadowRoot;
  const read = () => ui()?.querySelector('main')?.textContent || '';
  const settled = () => ui()?.querySelector('#refresh')?.disabled===false &&
    !['异常','扫描中'].includes(ui().querySelector('#state').textContent);
  const body = document.querySelector('#iframe');
  // 正文导航期间旧框架已卸载而新文档尚未插入播放器。此时继续等待。
  const video = (index = 0) => body.contentDocument?.querySelectorAll('iframe')[index]?.contentDocument?.querySelector('video');
  const command = action => document.dispatchEvent(new Event('test-' + action));
  let step;
  async function check(name, condition) {
    step = name;
    await until(() => settled() && condition());
    await send('PASS ' + name);
  }
  async function change(key) {
    step='换节 '+key;
    document.querySelector('.prev_title').textContent = key;
    document.querySelector('.posCatalog_name').textContent = key;
    body.src = cards + '?' + key;
    await until(() => read().includes('课程名未识别' + key) && settled());
  }
  function tab(index) { [...ui().querySelectorAll('nav button')].find(b=>b.textContent===['本节','目录','诊断','日志','记录'][index]).click(); }
  try {
    step = '加载';
    if (location.search === '?chain' || location.search === '?last') {
      const confirmTask=(index=0)=>body.contentDocument.querySelectorAll('.ans-job-icon')[index].setAttribute('aria-label','任务点已完成');
      if (location.search==='?last') {
        await check('整页换节后仅在预期小节续播',()=>read().includes('third') && video(1)?.paused===false && read().includes('暂停跨节连播'));
        await check('跳过已完成首段，启动延后加载的第二段且不滚动配套资料',()=>
          video().paused && video().currentTime===0 && video(1).currentTime>0 && read().includes('90%') &&
          read().includes('1 / 2 已完成') && !read().includes('暂停滚屏'));
        confirmTask(1);
        await check('末节提前确认仍等到自然结束并显示总结',()=>video(1).ended && read().includes('已到课程末尾 · 本次核对 3 节'));
        await send('DONE');
        return;
      }
      const badge=document.querySelector('.posCatalog_active .orangeNew');
      const reopened=sessionStorage.getItem('resumeSequence')==='yes';
      if (!reopened) await check('目录有两项时将带任务编号的空图标 PDF 识别为任务',()=>read().includes('0 / 2 已完成') && read().includes('PDF · 任务点 · 目录核对'));
      const next=document.querySelector('#prevNextFocusNext');
      let clicks=0;
      next.onclick=()=>{
        if (++clicks===1) {
          document.querySelector('.prev_title').textContent='second';
          const active=document.querySelector('.posCatalog_active');
          active.classList.remove('posCatalog_active');
          active.nextElementSibling.classList.add('posCatalog_active');
          // 先更新目录，再加载新正文，模拟站点内切节的两个阶段。
          setTimeout(()=>{body.src=cards+'?second&courseid=local&knowledgeid=102';},1300);
        } else if (clicks===2) location.replace(path+'?last');
      };
      if (!reopened) {
        await check('课件位于正文可见区域之外',()=>read().includes('外层页面保持原位') && !!ui().querySelector('#sequence'));
        ui().querySelector('#sequence').click();
        await wait(300);
        await check('合成点击不能启动跨节学习',()=>video().paused && read().includes('一键跨节连播'));
        command('fast');
        command('seq-start');
        await check('一键启动第一段视频',()=>!video().paused && read().includes('暂停跨节连播'));
        command('seq-pause');
        await check('暂停整个流程也暂停视频',()=>video().paused && read().includes('继续跨节连播'));
        command('play');
        await check('用视频卡片继续也能接回跨节队列',()=>!video().paused && read().includes('暂停跨节连播'));
        video().pause();
        await check('原播放器暂停后保持跨节上下文',()=>video().paused && read().includes('继续并跨节连播'));
        await video().play();
        await check('原生播放恢复后自动接回原队列',()=>read().includes('暂停跨节连播'));
        command('seq-stop');
        await check('主动停止取消队列',()=>video().paused && read().includes('一键跨节连播'));
        await video().play();
        await wait(450);
        await check('停止后单独播放不再接回队列',()=>!video().paused && read().includes('一键跨节连播'));
        video().pause();
        command('seq-start');
        await check('恢复后继续视频',()=>!video().paused && ui().querySelector('#state').textContent==='连播中');
        window.dispatchEvent(new Event('offline'));
        await check('短时离线仍保留播放器和队列',()=>!video().paused && read().includes('网络中断'));
        window.dispatchEvent(new Event('online'));
        await wait(450);
        await check('恢复网络后自动复核当前播放',()=>!video().paused && ui().querySelector('#state').textContent==='连播中');
        await check('队列显示当前视频及后续 PDF',()=>read().includes('剩余 2 项') && ui().querySelector('.queueNext').textContent.includes('PDF'));
        video().dataset.delayProbe='1';
        ui().querySelector('#refresh').click();
        await wait(850);
        await check('框架报告迟到仍保留当前播放器',()=>!video().paused && read().includes('暂停跨节连播'));
        await check('报告迟到超过两秒，重新扫描后仍在连播',()=>video().currentTime>=3 && !video().paused && read().includes('暂停跨节连播'));
        await check('确认计时和累计各占一行',()=>{
          const metrics=ui().querySelector('.metrics').getBoundingClientRect();
          return metrics.height>0 && ui().querySelector('.total').getBoundingClientRect().top>=metrics.bottom;
        });
        await check('视频自然结束后等待确认，不提前切节或启动课件',()=>video().ended && read().includes('等待平台确认') && !clicks && !read().includes('暂停滚屏'));
        command('check-owner');
        await check('第二个章节页出现后阻止接管并暂停原队列',()=>
          document.body.dataset.exclusive==='true' && read().includes('检测到多个学习通章节页') &&
          read().includes('继续跨节连播') && video().paused);
        command('seq-start');
        await check('关闭重复页后手动恢复等待确认，不重播视频',()=>
          read().includes('暂停跨节连播') && read().includes('等待平台确认') && video().ended);
        confirmTask();
        badge.textContent='1';
        await check('视频确认后目录仍有一项，不提前切节',()=>read().includes('1 / 2 已完成') && !clicks);
        await check('保持外层原位并滚动跨域 PDF',()=>body.contentDocument.scrollingElement.scrollTop===0 && read().includes('暂停滚屏') && read().includes('第 2 / 4 页'));
        command('seq-pause');
        await check('暂停跨节流程也暂停屏幕外的课件',()=>read().includes('继续跨节连播') && !read().includes('暂停滚屏'));
        await wait(500);
        sessionStorage.setItem('resumeSequence','yes');
        location.reload();
        return;
      }
      await check('刷新后找回本节队列且没有自启',()=>read().includes('已找回本节队列') &&
        video()?.paused && read().includes('继续跨节连播') && !read().includes('暂停滚屏'));
      confirmTask();
      badge.textContent='1';
      await check('按新页面复核完成项并加载阅读书签',()=>read().includes('1 / 2 已完成') &&
        read().includes('恢复上次阅读 · 第 2 页'));
      command('reveal');
      await check('可选自动定位模式',()=>read().includes('点击后自动定位课件'));
      command('seq-start');
      await check('自动定位屏幕外的跨域 PDF 并开始滚屏',()=>body.contentDocument.scrollingElement.scrollTop>800 && read().includes('暂停滚屏'));
      await check('课件稳定末尾等待任务确认',()=>read().includes('已到末页 · 等待平台确认') && !clicks);
      badge.parentElement.className='icon_Completed';
      badge.remove();
      await check('新标题与旧正文并存时等待，不重复点击',()=>clicks===1 && read().includes('正在等待新小节正文') && video()?.paused===true);
      await check('同页切节后扫描新正文并播放下一段',()=>clicks===1 && read().includes('second') && video()?.paused===false);
      await check('第二节视频开始且课件未同时启动',()=>video().currentTime>0.3 && !read().includes('暂停滚屏'));
      confirmTask();
      await check('平台确认后视频提前暂停并自动接上 PDF',()=>video().paused && !video().ended &&
        video().currentTime<video().duration && read().includes('暂停滚屏') && clicks===1);
      const savedPosition=video().currentTime;
      await check('读至末页也不提前切节或重播视频',()=>read().includes('已到末页 · 等待平台确认') &&
        clicks===1 && video().paused && video().currentTime===savedPosition);
      command('natural');
      confirmTask(1);
      await until(()=>clicks===2);
      return;
    }
    if (location.search === '?refresh') {
      await check('刷新后折叠设置恢复', () => ui().querySelector('aside').classList.contains('fold') && read().includes('发现阅读器'));
      ui().querySelector('#toggle').click();
      await change('movie');
      await check('刷新后书签和累计有效记录恢复，本次从零开始', () =>
        read().includes('上次停在 0:04') && read().includes('本次有效播放 0:00') &&
        read().includes('本地累计 0:01') && video().paused);
      await until(()=>ui().querySelector('.restore')?.hidden===false);
      command('resumePoint');
      await check('按需恢复书签未补记有效时长或开始播放',()=>video().paused && video().currentTime>=4 &&
        read().includes('本地累计 0:01') && read().includes('本次有效播放 0:00'));
      // 书签包含点击继续到停止之间的零点几秒，须和真实恢复点比较。
      const resumedPercent=Math.round(video().currentTime*1000/video().duration)/10;
      body.contentDocument.querySelector('iframe').src='/ananas/modules/video/deferred.html';
      await check('未加载元数据时明确标出上次书签且不提前计时',()=>video()?.paused && read().includes('上次位置 '+resumedPercent+'%') &&
        read().includes('0:04 / 0:06') && read().includes('本次有效播放 0:00') && read().includes('等待播放器确认时长'));
      await change('queue');
      await check('双视频记录独立且重扫不重复累计',()=>ui().querySelectorAll('.total').length===2 &&
        ui().querySelector('.total').textContent.startsWith('本地累计 0:05') &&
        ui().querySelectorAll('.total')[1].textContent.startsWith('本地累计 0:00'));
      await change('pages');
      await check('恢复课件书签与滚速，等待手动继续',()=>read().includes('恢复上次阅读 · 第 2 页') &&
        read().includes('120 px/s') && read().includes('第 1 / 4 页') && !ui().querySelector('.reading .restore').hidden);
      command('doc-restore');
      await check('跨域恢复页码和页内位置后保持暂停',()=>read().includes('第 2 / 4 页') && read().includes('继续滚屏') &&
        ui().querySelector('.reading .clock').textContent===sessionStorage.getItem('reading'));
      location.replace(path+'?chain');
      return;
    }
    await check('多层混合章节与去重', () => read().includes('0 / 1 已完成') && read().includes('资料候选 1') &&
      read().includes('本节内容 · 2') && read().includes('播放器') && read().includes('发现阅读器') && read().includes('85%'));
    await check('只在顶层创建面板', () => !body.contentDocument.getElementById(host().id) && document.querySelectorAll('#learning-assistant-panel').length === 1);
    await check('星阅图标与五个页签',()=>ui().querySelector('.logo').style.backgroundImage.includes('data:image/png') &&
      ui().querySelectorAll('nav button').length===5);
    await check('初始计划保持连续跨节及自动阅读',()=>ui().querySelector('#sectionLimit')?.value==='0' &&
      ui().querySelector('#autoRead')?.checked);
    command('limit');
    await check('计划切换为仅本节和手动阅读',()=>ui().querySelector('#sectionLimit').value==='1' &&
      !ui().querySelector('#autoRead').checked && read().includes('开始本节学习') && video().paused);
    command('unlimit');
    await check('恢复跨节默认设置不启动视频',()=>read().includes('一键跨节连播') && video().paused);
    tab(4);
    await check('网页合成点击无法打开记录',()=>read().includes('本节内容'));
    command('records');
    const center=()=>ui().querySelector('main>div')?.shadowRoot;
    await check('记录列表空状态与七列图表',()=>center()?.querySelector('#list').textContent.includes('暂无记录') &&
      center().querySelectorAll('.bars span').length===7);
    await check('记录页无横向溢出',()=>ui().querySelector('main').scrollWidth<=ui().querySelector('main').clientWidth);
    command('seed');
    await check('本机旧记录仅计入累计，文档不计时',()=>[...center().querySelectorAll('.stats b')].map(b=>b.textContent).join()==='0:00,0:00,20:00' &&
      center().querySelectorAll('details').length===2);
    center().querySelector('[value="reading"]').click();
    await check('筛选文档不会启动播放',()=>center().querySelectorAll('details').length===1 &&
      center().querySelector('summary').textContent.includes('第 3 页') && video().paused);
    center().querySelector('summary').click();
    command('unseed');
    await check('本机更新后保留展开书签',()=>center().querySelector('.stats b:last-child') &&
      center().querySelectorAll('.stats b')[2].textContent==='0:00' && center().querySelector('details[open]'));
    command('clean');
    tab(0);
    tab(1);
    const nativePrev=document.querySelector('#prevNextFocusPrev');
    let moves=0;
    nativePrev.onclick=()=>moves++;
    await check('目录手动切节与设置入口可见',()=>!!ui().querySelector('#settings') &&
      ui().querySelectorAll('.chapterBar button').length===2 && !ui().querySelector('.chapterBar button').disabled);
    ui().querySelector('.chapterBar button').click();
    await check('合成点击不能触发原站上一节',()=>moves===0);
    command('prev');
    await check('手动请求只调用一次原生按钮，不启动视频',()=>moves===1 && video().paused);
    tab(0);
    if (location.search==='?records') {await send('DONE');return;}
    await check('面板靠右且未超出窗口', () => {
      const rect = ui().querySelector('aside').getBoundingClientRect();
      return rect.width > 200 && rect.left >= 7 && rect.top >= 7 && rect.bottom <= innerHeight &&
        Math.abs(rect.right - innerWidth + 18) <= 1 && ui().querySelector('main').scrollWidth <= ui().querySelector('main').clientWidth;
    });
    ui().querySelector('#toggle').click();
    await check('折叠后隐藏内容', () => ui().querySelector('main').getBoundingClientRect().height === 0);
    ui().querySelector('#toggle').click();
    await check('展开后显示内容', () => ui().querySelector('main').getBoundingClientRect().height > 0);
    tab(1);
    await check('目录及选中章节', () => read().includes('目录条目 · 2') && ui().querySelector('.active')?.textContent === 'mix');
    tab(2);
    await check('诊断包含第四层页码线索', () => read().includes('框架报告 · 4') && read().includes('页码元素 2'));
    body.contentDocument.querySelector('.insertdoc-online-pdf').contentDocument.querySelector('#panView').contentDocument.body.insertAdjacentHTML('beforeend','<span class="pageNum">3</span>');
    await check('课件懒加载触发重扫', () => read().includes('页码元素 3'));
    tab(3);
    await check('日志可见且没有资料标题', () => read().includes('SUCCESS') && !read().includes('第一讲'));
    tab(0);
    body.contentDocument.querySelector('.ans-job-video').setAttribute('aria-label','任务点已完成');
    await check('延迟确认更新', () => read().includes('1 / 1 已完成'));
    await change('redirect');
    await check('阅读器重定向到另一站点后仍能归并 PDF', () => read().includes('页码元素 53') && read().includes('本节内容 · 1'));
    tab(2);
    await check('跨站点专用探针已响应', () => read().includes('跨域阅读器 · 页码元素 53') && !read().includes('阅读器 · 未响应'));
    await check('跨站点新增页码后自动更新', () => read().includes('跨域阅读器 · 页码元素 54'));
    tab(0);
    await change('longpdf');
    await check('PDF 独立默认滚速和上限',()=>read().includes('1200 px/s') &&
      ui().querySelector('.scrollSpeed').max==='3000' && read().includes('第 1 / 53 页'));
    const began=performance.now();
    command('doc-start');
    await check('长课件高速滚屏已启动',()=>read().includes('暂停滚屏') && !read().includes('阅读位置 0%'));
    await check('长课件滚动中仍有进度更新',()=>parseInt(ui().querySelector('.reading .clock').textContent.replace('阅读位置 ',''))>=28);
    await check('长课件滚动至后半段',()=>parseInt(ui().querySelector('.reading .clock').textContent.replace('阅读位置 ',''))>=62);
    await check('53 页跨域 PDF 到达末页',()=>read().includes('第 53 / 53 页') && read().includes('阅读位置 100%'));
    const elapsed=(performance.now()-began)/1000;
    await send('TIME long PDF (seconds) '+elapsed.toFixed(1));
    if (elapsed<20 || elapsed>33) throw Error('长文档耗时超出预计范围');
    await change('pages');
    await check('跨域分页 PDF 资料',()=>read().includes('第 1 / 4 页') && read().includes('资料候选 1') && !ui().querySelector('.reading .primary').disabled);
    ui().querySelector('.reading .primary').click();
    await wait(300);
    await check('课件忽略网页合成点击',()=>read().includes('自动滚屏') && !read().includes('暂停滚屏'));
    command('doc-next');
    await check('跨域下一页',()=>read().includes('第 2 / 4 页'));
    command('doc-prev');
    await check('跨域上一页',()=>read().includes('第 1 / 4 页'));
    command('fast');
    await check('设置滚速',()=>read().includes('120 px/s'));
    command('doc-start');
    await check('自动滚屏与位置更新',()=>read().includes('暂停滚屏') && read().includes('第 2 / 4 页'));
    command('doc-pause');
    await check('面板暂停滚屏',()=>read().includes('继续滚屏'));
    const frozen=ui().querySelector('.reading .clock').textContent;
    sessionStorage.setItem('reading',frozen);
    await wait(550);
    await check('暂停期间阅读位置不变',()=>ui().querySelector('.reading .clock').textContent===frozen);
    await change('mandatory');
    await check('独立课件任务没有串用书签',()=>read().includes('第 1 / 4 页') && ui().querySelector('.reading .restore').hidden && read().includes('未完成 1'));
    command('doc-start');
    await check('末页不推断平台完成',()=>read().includes('等待平台确认') && read().includes('未完成 1'));
    body.contentDocument.querySelector('.ans-job-icon').setAttribute('aria-label','任务点已完成');
    await check('收到页面标记才确认阅读任务完成',()=>read().includes('已到末页 · 平台已确认完成'));
    await change('slides');
    await check('PPT 仍使用原速度',()=>read().includes('滚速 30 px/s') && ui().querySelector('.scrollSpeed').max==='120');
    command('other-fast');
    await check('PPT 内部滚动容器',()=>read().includes('120 px/s') && read().includes('PPT') && read().includes('第 1 / 3 页'));
    command('doc-next');
    const inner=()=>body.contentDocument.querySelector('iframe').contentDocument;
    await check('PPT 翻页只动内部容器',()=>inner().querySelector('section')?.scrollTop===80 && inner().scrollingElement.scrollTop===0 && read().includes('第 2 / 3 页'));
    command('doc-start');
    await check('PPT 自动滚屏',()=>read().includes('暂停滚屏'));
    inner().querySelector('section').dispatchEvent(new WheelEvent('wheel'));
    await check('手动滚动暂停',()=>read().includes('继续滚屏'));
    command('doc-start');
    await check('暂停后继续到当前末尾',()=>read().includes('等待后续页面加载'));
    inner().querySelector('section').insertAdjacentHTML('beforeend','<div style="height:180px" data-page-number="4">new</div>');
    await check('懒加载增加高度后继续向下滚动',()=>read().includes('第 4 / 4 页') &&
      inner().querySelector('section').scrollTop>240 && !read().includes('已到资料末尾'));
    await check('稳定末尾才停止，资料不计入必做任务',()=>read().includes('已到资料末尾') && read().includes('资料候选 1'));
    await change('web');
    await check('网页连续阅读',()=>read().includes('连续文档') && read().includes('阅读位置 0%'));
    command('doc-next');
    await check('网页按视口翻屏',()=>inner().scrollingElement.scrollTop>0 && !read().includes('阅读位置 0%'));
    await change('video');
    await check('单视频及章节重载', () => read().includes('未完成 1') && read().includes('播放器') && !read().includes('PDF'));
    await change('doc');
    await check('单文档及全部完成', () => read().includes('1 / 1 已完成') && read().includes('发现阅读器') && !read().includes('播放器'));
    await change('multi');
    await check('多个视频同标题不丢失', () => read().includes('未完成 2') && ui().querySelectorAll('.resource .controls:not(.reading)').length===2 && ui().querySelectorAll('.metrics').length===2);
    await change('empty');
    await check('普通无任务章节', () => read().includes('本节内容 · 0') && !read().includes('播放器'));
    await change('unknown');
    await check('未知任务保留', () => read().includes('未知类型') && read().includes('请手动核对'));
    await change('blocked');
    await check('路径不匹配诊断', () => read().includes('1 个框架未返回'));
    await change('foreign');
    tab(2);
    await check('不透明来源未匹配提示', () => read().includes('跨域未匹配'));
    tab(0);
    await change('uncertain');
    await check('无状态视频不猜测已完成', () => read().includes('状态未知 1') && read().includes('未完成 0'));
    await change('nested');
    await check('嵌套图标不重复', () => read().includes('未完成 1') && read().includes('本节内容 · 1'));
    await change('unsafe');
    await check('恶意标题按文本渲染', () => read().includes('<img') && !ui().querySelector('img'));
    ui().querySelector('#refresh').click();
    await check('手动重扫不重复', () => read().includes('本节内容 · 1') && read().includes('播放器'));
    await change('movie');
    await check('六秒无声视频元数据', () => read().includes('0:00 / 0:06') && read().includes('开始学习'));
    ui().querySelector('.controls .primary').click();
    await wait(200);
    await check('网页合成点击不能启动视频', () => video().paused);
    command('play');
    await check('跨框架播放与实时计时', () => !video().paused && read().includes('有效播放 0:01'));
    video().pause();
    await check('手动暂停被识别', () => read().includes('已暂停'));
    const before = ui().querySelector('.metrics').textContent;
    video().currentTime = 4;
    await wait(950);
    await check('拖动和暂停不补记且不强制恢复', () => video().paused && read().includes(before) && read().includes('0:04 / 0:06'));
    await check('位置条随原播放器变化，计时独立',()=>read().includes('播放位置 66.7%') && read().includes('本地累计 0:01'));
    command('play');
    await check('继续播放', () => !video().paused && read().includes('播放中'));
    command('pause');
    await check('面板暂停指令', () => video().paused && read().includes('继续学习'));
    command('play');
    await until(() => !video().paused);
    command('stop');
    await check('停止后不重置播放位置', () => video().paused && video().currentTime >= 4 && read().includes('已停止'));
    await change('queue');
    command('continuous');
    await until(() => ui().querySelector('#continuous')?.checked);
    command('play');
    await check('达到页面目标仅提示', () => read().includes('已达预计时长') && read().includes('未完成 2'));
    await until(() => video().ended);
    await wait(1000);
    await check('自然结束后未确认不跳过', () => video(1).paused && read().includes('等待平台确认'));
    body.contentDocument.querySelector('.ans-job-video').setAttribute('aria-label','任务点已完成');
    await check('平台确认后只连续播放第二段', () => video().ended && !video(1).paused && read().includes('1 / 2 已完成'));
    const dialog = document.createElement('dialog');
    document.body.append(dialog);
    dialog.showModal();
    await check('出现原生对话框中止连续播放', () => video(1).paused && read().includes('请先处理页面提示'));
    dialog.close();
    dialog.remove();
    await wait(1300);
    await check('对话框关闭后不主动恢复', () => video(1).paused);
    await change('invalid');
    await check('媒体错误提示', () => read().includes('视频错误'));
    body.remove();
    await check('正文卸载清理旧任务', () => read().includes('未找到正文') && !read().includes('播放器'));
    ui().querySelector('#toggle').click();
    await until(() => ui().querySelector('aside').classList.contains('fold'));
    await wait(350);
    location.replace(path + '?refresh');
  } catch (e) {
    const detail = read().slice(0,340);
    if (ui()?.querySelector('nav button')) tab(3);
    await send('FAIL ' + step + ' ' + e.message + ' ' + detail + ' ' + read().slice(0,400));
  }
}
let done;
const finished = new Promise(resolve => {done = resolve;});
const server = createServer((req, res) => {
  const [url, key] = req.url.split('?');
  if (process.argv.includes('--trace') && req.method==='GET') console.log('GET',url);
  if (url===path) {clearTimeout(startupTimer);console.log('本机测试页已请求');}
  res.setHeader('Content-Type','text/html; charset=utf-8');
  res.setHeader('Cache-Control','no-store');
  if (url === '/' + token && req.method === 'POST') {
    let line = '';
    req.on('data', c => { if (line.length < 1024) line += c; });
    req.on('end', () => {
      console.log(line);
      res.end('ok');
      if (/^(?:FAIL|DONE)/.test(line)) done(line === 'DONE');
    });
  } else if (url===path && key==='lock') {
    res.end('<!doctype html><title>第二标签</title><body></body>');
  } else if (url===path && (key==='chain'||key==='last')) {
    const current=key==='chain'?'first':'third';
    const directory=['first','second','third'].map((name,index)=>'<div id="cur'+(101+index)+'" class="posCatalog_select '+(current===name?'posCatalog_active':'')+'"><span class="posCatalog_name">'+name+'</span>'+(index===0?'<span class="catalog_points_yi"><span class="orangeNew">2</span></span>':'')+'</div>').join('');
    res.end('<!doctype html><meta charset="utf-8"><div class="prev_title">'+current+'</div>'+directory+
      (key==='chain'?'<div role="button" id="prevNextFocusNext">下一节</div>':'')+
      '<iframe id="iframe" src="'+cards+'?'+current+'&courseid=local&knowledgeid='+(key==='chain'?101:103)+'"></iframe><script>('+run.toString()+')("'+token+'","'+path+'","'+cards+'")</script>');
  } else if (url === path) {
    res.end('<!doctype html><meta charset="utf-8"><button id="prevNextFocusPrev">上一节</button><div class="prev_title">mix</div><div class="posCatalog_select"><span class="posCatalog_title">第一章</span></div><div class="posCatalog_select posCatalog_active"><span class="posCatalog_name">mix</span></div><iframe src="/ananas/modules/other"></iframe><iframe id="iframe" src="' + cards + '?mix"></iframe><script>(' + run.toString() + ')("' + token + '","' + path + '","' + cards + '")</script>');
  } else if (url === cards) res.end(cases[key.split('&')[0]] || '');
  else if (url === '/sample.webm') {
    const clip = readFileSync(join(root,'tests','sample.webm'));
    const range = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    const start = range ? Number(range[1]) : 0;
    const end = Math.min(clip.length - 1, Number(range?.[2] || clip.length - 1));
    res.setHeader('Content-Type','video/webm');
    res.setHeader('Accept-Ranges','bytes');
    if (start > end) { res.writeHead(416); res.end(); return; }
    res.setHeader('Content-Length',end-start+1);
    if (range) res.writeHead(206,{'Content-Range':'bytes ' + start + '-' + end + '/' + clip.length});
    res.end(clip.subarray(start,end+1));
  }
  else if (url.endsWith('/movie.html')) res.end('<video controls muted playsinline preload="auto" src="/sample.webm"></video>');
  else if (url.endsWith('/deferred.html')) res.end('<video muted class="vjs-tech" playsinline preload="none" src="/sample.webm"></video>');
  else if (url.endsWith('/missing.html')) res.end('<video muted preload="auto" src="/invalid.webm"></video>');
  else if (url.includes('/video/')) res.end('<video class="vjs-tech"></video>');
  else if (url.endsWith('/long.html')) res.end('<iframe id="panView" style="width:230px;height:90px;border:0" src="/mooc-ans/screen/file?long"></iframe>');
  else if (url.endsWith('/file') && key==='long') {
    res.writeHead(302,{Location:'http://localhost:' + server.address().port + '/long-reader'});
    res.end();
  }
  else if (url==='/long-reader') res.end('<!doctype html><style>body,ul{margin:0;padding:0}li{height:500px;display:block}</style><ul>'+Array.from({length:53},(_,i)=>'<li><span class="pageNum">'+(i+1)+'</span></li>').join('')+'</ul>');
  else if (url.endsWith('/book.html')) res.end('<style>body{margin:0}</style><iframe id="panView" style="width:230px;height:90px;border:0" src="/mooc-ans/screen/file?book"></iframe>');
  else if (url.endsWith('/file') && key==='book') {
    res.writeHead(302,{Location:'http://localhost:' + server.address().port + '/book-reader'});
    res.end();
  }
  else if (url==='/book-reader') res.end('<!doctype html><style>body,ul{margin:0;padding:0}li{height:90px;display:block}</style><div class="fileBox"><ul>'+[1,2,3,4].map(n=>'<li><span class="pageNum">'+n+'</span></li>').join('')+'</ul></div>');
  else if (url.endsWith('/slides.html')) res.end('<!doctype html><section style="height:80px;overflow-y:auto">'+[1,2,3].map(n=>'<div style="height:80px" data-page-number="'+n+'">slide</div>').join('')+'</section>');
  else if (url.endsWith('/article.html')) res.end('<!doctype html><article style="height:650px">正文</article>');
  else if (url.endsWith('/redirect.html')) res.end('<iframe id="panView" src="/mooc-ans/screen/file?redirect"></iframe>');
  else if (url.endsWith('/file') && key === 'redirect') {
    res.writeHead(302,{Location:'http://localhost:' + server.address().port + '/reader'});
    res.end();
  }
  else if (url === '/reader') res.end('<span class="pageNum">1</span>'.repeat(53) +
    '<video></video><script>setTimeout(()=>document.body.append(document.querySelector("span").cloneNode(true)),3000)</script>');
  else if (url.includes('/pdf/')) res.end('<iframe id="wpsView"></iframe><iframe id="panView" src="/mooc-ans/screen/file"></iframe>');
  else if (url.endsWith('/file')) res.end('<span class="pageNum">1</span><span class="pageNum">2</span>');
  else res.end('<video></video>');
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const local = 'http://127.0.0.1:' + server.address().port;
for (const part of ['background','content','utils','ui','popup','icons','manifest.json']) {
  cpSync(join(root, part),join(ext, part),{recursive:true});
}
for (const name of ['manifest.json','utils/config.js']) {
  const file = join(ext, name);
  writeFileSync(file, readFileSync(file,'utf8').replaceAll(origin,local));
}
// 浏览器匹配模式不应依赖端口。
const mf = join(ext,'manifest.json');
writeFileSync(mf, readFileSync(mf,'utf8').replaceAll(local,'http://127.0.0.1').replaceAll('https://pan-yz.chaoxing.com','http://localhost'));
// 测试专用驱动仅写在临时的本机副本中，直接调用面板回调，不改变正式版手势检查。
function harness() {
  if (window !== top) return;
  if (location.search==='?lock') {
    chrome.runtime.sendMessage({type:'acquire'}).then(result=>
      chrome.runtime.sendMessage({type:'test-lock-result',refused:result===false}));
    return;
  }
  document.addEventListener('test-check-owner',async()=>{
    const result=await chrome.runtime.sendMessage({type:'test-lock'});
    document.body.dataset.exclusive=String(result);
  });
  const panel = LA.panel;
  LA.panel = (prefs,actions) => {
    const ui = panel(prefs,actions);
    const key='study.v1.'+'e'.repeat(64),doc='study.v1.'+'d'.repeat(64);
    document.addEventListener('test-records',()=>{
      const root=document.getElementById('learning-assistant-panel').shadowRoot;
      root.querySelectorAll('nav button')[2].onclick({isTrusted:true});
    });
    document.addEventListener('test-seed',()=>chrome.storage.local.set({
      [key]:{kind:'video',total:1200,at:Date.now(),position:7,duration:1300},
      [doc]:{kind:'reading',page:3,pages:0,ratio:0.2,at:Date.now()}
    }));
    document.addEventListener('test-unseed',()=>chrome.storage.local.remove(key));
    document.addEventListener('test-clean',()=>chrome.storage.local.remove(doc));
    let model;
    for (const action of ['play','pause','stop','resumePoint']) {
      document.addEventListener('test-' + action, () => actions.video(model.items[0].player.id,action));
    }
    document.addEventListener('test-prev',()=>{
      const root=document.getElementById('learning-assistant-panel').shadowRoot;
      root.querySelector('.chapterBar button').onclick({isTrusted:true});
    });
    document.addEventListener('test-limit',()=>actions.save({sectionLimit:1,autoRead:false}));
    document.addEventListener('test-unlimit',()=>actions.save({sectionLimit:0,autoRead:true}));
    document.addEventListener('test-natural',()=>actions.save({advanceOnConfirm:false}));
    document.addEventListener('test-continuous',() => actions.save({continuous:true}));
    for (const action of ['start','pause','stop']) document.addEventListener('test-seq-'+action,()=>actions.sequence(action));
    document.addEventListener('test-reveal',()=>actions.save({keepPage:false}));
    document.addEventListener('test-fast',()=>actions.save({pdfSpeed:120}));
    document.addEventListener('test-other-fast',()=>actions.save({scrollSpeed:120}));
    for(const action of ['start','pause','prev','next','restore']) {
      document.addEventListener('test-doc-'+action,()=>actions.reading(model.items.find(i=>i.document)?.document.id,action));
    }
    return {...ui,render(data,...args) { model=data; ui.render(data,...args); }};
  };
}
// 仅在临时测试副本中推迟一份报告，模拟媒体框架比顶层更晚返回。
const mainFile=join(ext,'content','main.js');
writeFileSync(mainFile,readFileSync(mainFile,'utf8').replace('const send = async data => {',`const send = async data => {
  const slow=document.querySelector('video[data-delay-probe]');
  if (data.type==='report' && slow) {
    delete slow.dataset.delayProbe;
    await new Promise(resolve=>setTimeout(resolve,3500));
  }`));
// 只在测试副本中打开同源的第二个后台标签，直接检查工作线程的仲裁结果。
const worker = join(ext,'background','service-worker.js');
writeFileSync(worker,readFileSync(worker,'utf8')+`
let receiveResult;
chrome.runtime.onMessage.addListener((msg,sender,reply)=>{
  if (msg.type==='test-lock') {
    receiveResult=reply;
    chrome.tabs.create({url:LA.courseURL+'?lock',active:false});
    return true;
  }
  if (msg.type==='test-lock-result' && receiveResult) {
    const answer=receiveResult;
    receiveResult=null;
    reply(true);
    chrome.tabs.remove(sender.tab.id).then(()=>answer(msg.refused),()=>answer(false));
  }
});`);
// 仅临时副本向合成页开放内部视图，正式构建保持封闭。
const centerFile=join(ext,'ui','records.js');
writeFileSync(centerFile,readFileSync(centerFile,'utf8').replace("mode:'closed'","mode:'open'"));
const driver = join(ext,'ui','panel.js');
writeFileSync(driver,readFileSync(driver,'utf8') + '\n(' + harness.toString() + ')();');
const child = spawn(browser, ['--headless','--disable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--disable-backgrounding-occluded-windows','--no-first-run','--no-default-browser-check',
  '--disable-background-networking','--disable-sync','--disable-component-update',
  '--user-data-dir=' + join(tmp,'profile'), '--load-extension=' + ext, local + path + (process.argv.includes('--sequence')?'?chain':process.argv.includes('--records')?'?records':'')], {stdio:['ignore','ignore','pipe']});
child.stderr.on('data', b => { if (process.argv.includes('--trace') || /Failed to load extension|CONSOLE|FATAL/.test(String(b))) console.error(String(b).slice(0,400)); });
child.on('error', e => { console.error(e.message); done(false); });
const exit = new Promise(resolve => child.on('exit', () => {done(false);resolve();}));
const startupTimer=setTimeout(()=>{
  console.error('测试浏览器未在 45 秒内访问本机测试页');
  done(false);
},45000);
const timer = setTimeout(() => {
  console.error('浏览器回归未在时限内完成');
  done(false);
}, process.argv.includes('--records') ? 60000 : 230000);
process.exitCode = (await finished) ? 0 : 1;
clearTimeout(timer);
clearTimeout(startupTimer);
server.close();
server.closeAllConnections();
child.kill();
const forceExit=setTimeout(()=>child.kill('SIGKILL'),4500);
await exit;
clearTimeout(forceExit);
child.stderr.destroy();
rmSync(tmp, {recursive:true,force:true,maxRetries:3});
