# Subscription Translate · 订阅翻译

<img src="assets/subscription-translate-logo.png" alt="订阅翻译 Logo" width="128">

在 Zotero 的 RSS 订阅列表中批量翻译文章标题、补全 DOI，并按需抓取关键词。

本插件基于 windingwind 和上游贡献者开发的 [Translate for Zotero（zotero-pdf-translate）v2.4.8](https://github.com/windingwind/zotero-pdf-translate/tree/v2.4.8) 重构，沿用了其翻译服务和设置控件。


## 安装与使用

1. 打开 Zotero 的「工具 → 插件」，在齿轮菜单选择「从文件安装插件」，选择从[发行页](https://github.com/ley664/subscription-translate/releases/latest)下载的 XPI 文件。
2. 按下方[翻译插件选择](#翻译插件选择)配置服务。
3. 在「主功能」选择标题译文的写入位置。
4. 勾选「抓取 Keywords」并选择关键词列，可以快速拉取文章关键词。
5. 在订阅列表选中一篇或多篇文章，右键选择「订阅翻译」。右下角提示会显示翻译篇数、抓取到的关键词数和实际写入数。


## 翻译插件选择

打开 Zotero「设置 → 订阅翻译 → 服务」，选择翻译引擎、源语言和目标语言。
本插件重构于 Translate for Zotero ，可到原插件发布页获取详细资料。
密钥和自定义端点的配置方法见 [Translate for Zotero 中文说明文档](https://zotero.yuque.com/books/share/4443494c-c698-4e08-9d1e-ed253390346d)。


## 自动翻译功能

在 Zotero「设置 → 订阅翻译 → 自动翻译」中设置检查间隔，勾选「自动补译订阅标题」。\\
功能默认关闭，间隔默认 30 分钟，开启后等待一个完整间隔再进行首次扫描。设置页会显示补译篇数、失败项数和下次检查时间。

- 检查范围包括 Zotero 已同步到本地的所有 RSS 订阅文章，含已读和未读。首次运行可能消耗较多翻译额度。普通资料库和群组不会被扫描。订阅源的更新频率仍由 Zotero 管理。
- 只补译标题，使用当前的翻译服务、语言和写入列。
- 每轮逐篇处理，失败的文章会在下一轮重试。上一轮结束后重新计时。取消勾选会停止后续处理，已发出的请求仍可能计费。退出 Zotero 后不运行，重启后重新计时。


## 软件兼容性

| 项目 | 范围或验证情况 |
| --- | --- |
| Zotero 桌面版 | 安装包声明的版本范围为 7.9.9 至 10.9.9。 |
| Windows | 1.00 版已在 Windows 11 专业版、Zotero 10.0.10 的独立配置中验证安装、设置页和订阅菜单写入流程。新版自动翻译已通过模拟测试，尚未在 Zotero 界面实测。 |
| 其他环境 | macOS、Linux 及上述范围内的其他 Zotero 版本尚未实测。 |


## 从源码打包

在项目根目录使用 Node.js 22 或更新版本执行：

```sh
npm ci
npm run build
```

构建会检查 TypeScript 类型，并生成 `build/subscription-translate.xpi`。本地升级可通过同一安装入口选择新版 XPI。插件沿用早期模板的 ID 和服务配置前缀。

运行 `npm test` 可重新构建插件并在模拟的 Zotero 环境中测试自动翻译，无需配置真实的订阅或翻译密钥。

## 许可

源码采用 [AGPL-3.0-or-later](LICENSE)。
