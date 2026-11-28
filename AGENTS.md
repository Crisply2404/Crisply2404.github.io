# 项目要求

## 原则

- 这个网站是站长个人特色的一个可以逛的世界。只要理解了它要做什么，以前的成果和下面的规定都可以推翻；发现不合理的规定就直接改掉，不被过去的做法束缚。

## 聊天记录

- 每轮对话结束前，将用户消息与助手最终回复按出现顺序追加到根目录 `CHAT_HISTORY.md`。一轮从用户发起开始，到助手最终回复结束；期间的 steer 消息归入同一轮。
- 用户消息使用可读 Markdown 保留原文、链接、换行与代码。结构化回答保留完整问题与回答；用户自身的代码保留原格式。skill 引用只记录名称。助手每轮只保存最终回复。
- 日期与时间使用 `Asia/Shanghai`。收到图片时，将原图保存到 `docs/chat-assets/`，并在对应用户原文下使用相对 Markdown 图片链接；没有图片时只保存原文。
- 用户更新设计要求时，将原文追加到 `CHAT_HISTORY.md`，并同步更新 `GLOSSARY.md` 或 `docs/adr/` 中已经确定的领域语言与决定。

## 修改范围

- `mono-tower` 游戏和 `chuan-zi` 源代码保持原样。主站只连接 `chuan-zi` 的构建产物。
- 主站根目录的 `chuan-zi/` 源目录属于本地参考内容，使用 `.gitignore` 排除，不发布到主站仓库。
- 使用 `apply_patch` 编辑文本文件。中间文件使用仓库内的忽略目录；不使用 `/tmp`。
- 实现完成后运行 `npm run build` 和 `npm test`，修改 `presence/` 时在其中运行 `npm test`。页面效果由用户在发布后的网站上检查；不编写或运行浏览器自动检查、像素比较和 Godot 参考图比较，需要时只打开页面看一眼。看页面和截图用 Chrome（Claude in Chrome），内置浏览器的视野太窄。

## MONO TOWER 复刻

- 原游戏是画面的起点：从原游戏搬来的物件（方块、尖刺、球、旗子、门框等）沿用原来的尺寸、图案、线宽、深度和遮挡，修改它们的绘制时阅读原游戏对应的完整代码与 `DESIGN.md`，并检查 `docs/adr/0003-browser-monotower-rendering.md`。新加的东西按网站自己的需要设计，不必在原游戏里有出处。
- 线条使用原游戏的 2.5 世界单位线宽，通过投影计算各个方向的相同显示宽度；门内图形等细线另有规定。
- 网站场景与入口要求见 `docs/adr/0004-corridor-interaction.md`。提交消息采用 Conventional Commits。
- 走廊以外的区域（塔区、合作区、钥匙门、井房、秘密花园）见 `docs/adr/0007-explorable-world.md`，布局集中在 `src/world.ts`。其他区域各自成区，平时看不见；走廊仍是大多数访客看到的主要部分，可以按需要改。门是两侧相通的真门，门后的房间只按球的视线显示，没有把球单向送走的门，规则见 `docs/adr/0008-doors-and-line-of-sight.md`。秘密花园使用带光照的箱庭画风，是上面两条的唯一例外；所有玩家的球在全站始终是白色的。
- 各区域的全貌图不进这个公开仓库，只放在本机被忽略的 `.work/world/`。改动区域的布局以后，重新截取对应的全貌图交给用户看。
- 按完整、可以独立审查的修改创建提交；同一轮相关修改与文档统一提交。

## Agent skills

### Issue tracker

Issues and project tasks are tracked in GitHub Issues for `Crisply2404/Crisply2404.github.io`; use the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

This is a single-context repository. Read `GLOSSARY.md` and relevant records under `docs/adr/` when they exist. See `docs/agents/domain.md`.

