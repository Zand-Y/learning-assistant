<p align="center">
  <img src="icons/icon-128.png" width="96" height="96" alt="星阅，学习助手的蓝色书本与星星图标">
</p>

<h1 align="center">Learning Assistant · 学习通课程助手</h1>

<p align="center">
  在学习通网页上安排学习计划，接着上次的视频或课件继续学习。
</p>

<p align="center">
  <strong><a href="https://github.com/Zand-Y/learning-assistant/releases/download/v1.0.0/learning-assistant-v1.0.0-install.zip">下载 v1.0.0 安装包</a></strong>
  &nbsp; · &nbsp; <strong><a href="#ai-一键安装">AI 一键安装</a></strong>
  &nbsp; · &nbsp; <a href="#手动安装">手动安装</a>
  &nbsp; · &nbsp; <a href="docs/guide.md">使用指南</a>
  &nbsp; · &nbsp; <a href="https://github.com/Zand-Y/learning-assistant/releases/latest">最新版本</a>
</p>

<p align="center">
  <img src="docs/images/plan-and-records.png" width="824" alt="浅色模式下的两个视图。左侧在本节选择连续学习 3 节，右侧查看最近 7 天播放时长、视频位置与 PDF 书签。">
  <br>
  <sub>左图为学习计划，右图为学习记录。截图来自 v1.0.0，课程和记录均为示例数据。</sub>
</p>

## 主要功能

| 功能 | 使用方法 |
| --- | --- |
| **连续学习** | 在「本节」选择仅本节、连续 2、3、5、10 节或连续跨节。当前小节算第 1 节。 |
| **视频与课件** | 按页面顺序接续视频和文档。PDF、PPT 和网页课件支持调速、翻页和手动阅读。 |
| **断点恢复** | 重新打开原小节，按需恢复视频位置、文档书签或学习计划。暂停后由你主动继续。 |
| **学习记录** | 按课程和资料类型查找书签，查看今天、近 7 天及本机累计的有效播放时长。 |
| **提醒与外观** | 选择浅色、深色或跟随系统。可分别开启计划结束提醒和异常提醒。 |

## 安装教程

适用于桌面版 **Chrome** 和 **Microsoft Edge**。安装无需 Node.js 或 Python。

### AI 一键安装

如果电脑上的 AI 助手能下载文件、解压并操作浏览器，点击下方代码块右上角的复制按钮，把这句话发给它即可。

```text
请帮我从 https://github.com/Zand-Y/learning-assistant 下载最新正式版安装包，自动解压并安装到我的 Chrome 或 Edge 浏览器，启用插件并固定到工具栏，尽可能全自动完成，安装后告诉我如何使用。
```

如果浏览器要求你确认安装，请按提示操作。安装完成后，刷新已打开的学习通章节页，看到右侧的「学习助手」面板就可以开始使用了。

如果 AI 只能帮你下载和解压，从下方[手动安装](#手动安装)的第 2 步接着操作即可。

### 手动安装

1. **下载并解压**　从 [正式版发布页](https://github.com/Zand-Y/learning-assistant/releases/tag/v1.0.0) 选择 [learning-assistant-v1.0.0-install.zip](https://github.com/Zand-Y/learning-assistant/releases/download/v1.0.0/learning-assistant-v1.0.0-install.zip)，解压到准备长期保留的文件夹。
2. **打开扩展管理页**　把对应地址复制到浏览器地址栏，按回车后打开「开发者模式」。

   | 浏览器 | 扩展管理页 |
   | --- | --- |
   | Chrome | `chrome://extensions/` |
   | Edge | `edge://extensions/` |

3. **加载扩展**　点击「加载未打包的扩展程序」或「加载已解压的扩展程序」。选中打开后能直接看到 `manifest.json` 的 **`learning-assistant` 文件夹**，不要选 ZIP 文件。
4. **确认安装**　进入已登录的学习通课程，打开一个章节详情页。若页面已打开，刷新一次。右侧出现带蓝色书本图标的「学习助手」面板，就可以开始了。

> [!IMPORTANT]
> 同一时间只打开一个学习通章节页，避免在其他设备或浏览器重复打开课程。多端登录可能触发平台提醒。

**已有旧版？** 先暂停学习，将新版文件覆盖到原安装目录。在扩展管理页重新加载原扩展，再刷新原课程页。请保留原来的扩展和文件夹，卸载可能丢失本机书签和累计时长。

## 第一次使用

建议先选「仅本节」，点 **开始本节学习**。希望自己翻阅课件时，取消勾选「文档自动滚屏」，计划就会在待阅读的文档处暂停。

![深色模式下的视频与课件示例。左侧分别显示播放位置、有效时长和平台确认状态，右侧可调节 PDF 滚速、翻页并恢复书签。](docs/images/video-and-reading.png)

**为什么播放位置和有效时长不一样？** 左图中的视频播到了 22 分 24 秒，本机累计有效播放为 21 分 58 秒。拖动进度条、暂停和缓冲都不会增加有效时长。即使达到页面标出的比例，助手仍会等待学习通确认任务完成。

<details>
<summary><strong>没有看到面板，或计划停住了？</strong></summary>

- **没有面板**　确认打开的是章节详情页。在工具栏点学习助手图标，检查「启用面板」，再到「阅读与外观」中点「展开并重置面板位置」。
- **等待确认**　查看原页面的任务标记。若出现验证、测验或播放许可提示，请先手动处理，再继续计划。
- **无法识别课件**　打开「诊断」并重新扫描。系统 PDF 查看器或未匹配的阅读器可能需要手动阅读。

查看[完整排查步骤](docs/guide.md#常见问题)。提交 [Issue](https://github.com/Zand-Y/learning-assistant/issues) 时请先复核脱敏诊断，避免公开账号、课程链接或个人信息。

</details>

## 数据与隐私

书签、学习记录和设置保存在当前浏览器配置中，不跨设备同步。共用浏览器配置的账号可能共用记录。扩展不读取密码或 Cookie，不代答作业或考试，也不会绕过验证。课程完成状态以学习通页面为准。

[隐私说明](PRIVACY.md) · [更新记录](CHANGELOG.md) · [测试结果](TESTING.md) · [开发与构建](docs/development.md)

[![扩展检查与打包](https://github.com/Zand-Y/learning-assistant/actions/workflows/check.yml/badge.svg?branch=main)](https://github.com/Zand-Y/learning-assistant/actions/workflows/check.yml)
