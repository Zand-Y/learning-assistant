# 开发指南

[返回首页](../README.md) · [使用指南](guide.md) · [验证记录](../TESTING.md)

## 工作方式与权限

必需权限为 `storage`。只有手动启用桌面提醒时才申请可选的 `notifications`，两种提醒都关闭后撤销该权限。提醒使用固定文案，不含课程名称、网址或阅读位置。`mooc1.chaoxing.com` 只匹配章节详情、正文卡片、附件模块及文件阅读路径。`pan-yz.chaoxing.com` 以独立脚本支持重定向后的阅读器，路径可以变化。该脚本在顶层直接退出，只响应正文附件指定的阅读窗口。它读取页码节点、滚动尺寸和可见状态，按指令调整滚动位置，不获取课件图片地址或正文。不匹配的域名保持未响应提示。

顶层为每次探测生成编号，工作线程按来源标签转发。各框架只读自己的 DOM，按窗口序号关联。播放器命令进一步绑定浏览器 documentId 和播放器随机标识，媒体报告带递增序号。过期轮次和旧文档事件丢弃。同一附件的图标、嵌入框架、内层播放器或阅读器归并展示。DOM 变化、媒体就绪或手动重扫会刷新统计。仅在连续学习运行时定期核对当前状态。切节时，扩展使用 `chrome.storage.session` 短暂保存当前标签的章节摘要和来源文档标识。只允许在 20 秒内接续，取用或关闭标签后移除。

标签互斥使用会话存储保存已加载助手的课程标签编号及播放页面的临时标识，提醒频率按标签记录。队列仅保存课程和小节摘要、已访问小节的摘要列表、计划范围、自动滚屏选项、写入实例编号和时间。超过 30 天的队列不再恢复，新的队列会覆盖旧记录。

偏好、播放位置、时长、最近的计时会话标识、记录时间与阅读书签存储在 `chrome.storage.local`。按课程、章节和附件标识生成摘要作为键，缺少标识时使用标题和顺序作为后备，课程改版或重排可能影响匹配。页面标题与日志仅留在内存。记录中心保存课程、班级与章节的摘要、资源类型和序号。手动输入的别名以明文存于本机，请勿填写敏感内容。日统计最多保留最近 30 个自然日，累计时长不随之过期。播放或滚屏时约每 1.2 秒合并写入，暂停及离开页面会尝试立即保存。意外退出可能丢失最后数秒。记录属于当前浏览器配置，不跨设备同步，同一配置切换账号也可能共用相同课件的记录。卸载扩展会丢失本地记录。扩展不读取 Cookie、登录表单或密码，无统计服务，无远程脚本。播放器正常播放产生的网站自身请求由原网页负责。测试程序与运行时代码隔离。

## 仓库结构

```text
manifest.json                权限、匹配范围、内容脚本顺序
background/service-worker.js 标签页内消息和文档定向命令
background/coordinator.js    播放权、工具栏提示与可选通知
background/records.js        串行保存多标签页的记录
utils/records.js             记录键、时长合并与去重
utils/activity.js            本机课程归组、按日分配与时长汇总
ui/records.js                学习记录中心
icons/ 与 ui/logo.js         星阅图标和面板内嵌图像
tests/activity.test.mjs      图标、书签升级和跨日计时测试
utils/config.js              站点、选择器和设置默认值
utils/path.js                跨来源窗口序号定位
utils/logger.js              本地日志和导出白名单
content/scanner.js           章节、附件、条件和状态识别
content/aggregate.js         归并父子框架并统计任务
content/reader.js            跨域阅读器消息与生命周期
content/document.js          滚动容器、翻页、可见性和末页判定
content/reading-control.js   顶层文档控制与平台确认
content/history.js           绑定书签、节流保存及恢复
content/observer.js          结构变化和加载事件合并
content/watch-clock.js       有效播放计时与目标计算
content/video.js             媒体事件、播放控制和超时
content/queue.js             任务列表和本机队列断点
content/navigation.js        跨节学习顺序、暂停保护和整页接续
content/controller.js        顶层视频调度、暂停与延迟确认
content/main.js              扩展生命周期、扫描轮次和设置同步
ui/panel.js                  Shadow DOM 面板及实时进度视图
ui/styles.js                 面板样式和主题
popup/popup.html             工具栏统计与分组设置
tests/webkit.swift           macOS 临时界面测试入口
tests/records-ui.js          模拟课程面板与记录页
tests/popup-ui.js            模拟工具栏统计、设置与通知权限
popup/popup.css              设置页样式
popup/popup.js               设置读写及复位
tests/unit.test.mjs          清单、归并、日志与脱敏测试
tests/video.test.mjs         计时、事件、异常与调度测试
tests/records.test.mjs       记录隔离和重复写入测试
tests/document.test.mjs      翻页、缩放与滚速边界测试
tests/navigation.test.mjs    章节顺序、重复章节和人工处理测试
tests/browser.mjs            隔离浏览器和双站点本地集成测试
tests/sample.webm            自制 6 秒无声纯色测试片
.github/workflows/check.yml  GitHub 推送和拉取请求时的本地逻辑检查
.gitignore                   排除凭据、调试数据和构建产物
tests/release.test.mjs       发布入口、设置路由与手动切节
scripts/release.py           按清单打包并逐文件校验
RELEASE.md                   发布说明
PRIVACY.md                   数据处理和权限说明
README.md                    项目概览与安装教程
docs/guide.md                使用指南和常见问题
docs/development.md          架构、调试与本地构建
docs/images/                 使用示例截图
TESTING.md                   验收范围和复现步骤
CHANGELOG.md                 版本变化
```

## 本地构建发布包

在项目根目录使用 Node.js 24 和 Python 3.9 以上版本。安装扩展无需这两个工具。

```sh
node --test tests/*.test.mjs
python3 scripts/release.py
```

在 `dist/` 获取安装包、源码包和 SHA-256 校验文件。脚本仅处理本机文件。安装包只带扩展运行文件，源码包另外包含测试、工作流和文档。在 macOS 下可进入产物目录运行 `shasum -a 256 -c learning-assistant-v1.0.0-SHA256SUMS.txt`。在 Windows PowerShell 可运行 `Get-FileHash .\*.zip -Algorithm SHA256` 对照摘要。

## 调试与维护

在课程页按 ⌘⌥I 或 Ctrl+Shift+I。Elements 中搜索 `learning-assistant-panel` 并展开 shadow root。打开工具栏的调试日志，在 Console 按 `Learning Assistant` 过滤，或在 Sources → Content scripts 里给 `LA.scan` 和 `LA.controller` 设置断点。需要查看隔离变量 `LA` 时先选中对应框架下的扩展执行上下文。在扩展管理页点 Service Worker 可检查消息路由。改代码后先重载扩展，再刷新课程页。

适配新模板时先观察正文边界、任务图标与附件的关联方式，使用脱敏最小样例添加回归测试，再调整选择器、归并和必要的精确匹配路径。请勿开启全站访问或绕过浏览器同源策略。详见 [测试说明](../TESTING.md) 和 [版本记录](../CHANGELOG.md)。
