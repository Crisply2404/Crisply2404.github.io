# Crisply2404

主页使用 Three.js 移植 `mono-tower` 的物件和绘制规则：平台、尖刺、球体、门框、编号、出口图案、检查点、接触标记和方向预览。Game view 使用直走廊连接内容入口，List view 按顺序显示同一组入口。

线宽采用原游戏的 2.5 世界单位，通过投影计算屏幕宽度；各个方向使用相同规则。字体图集和出口纹理由 Godot 导出，球体、线条和旗帜保留原游戏的深度与遮挡处理。

## Local development

```sh
npm ci
npm run dev
```

Set `VITE_PRESENCE_WS_URL` to an available WSS endpoint when testing visitor presence. Without it, the local ball and doors remain usable.

The Cloudflare Worker lives in `presence/`. Run `npm ci && npm start` there, then start the site with `VITE_PRESENCE_WS_URL=ws://localhost:8788/lobby`. Deployment and account login commands are in `docs/deployment.md`.

## Content

Add Markdown files to `src/content/notes/` or `src/content/essays/`. The collection page and article route are generated during the Vite build.

## 验证

```sh
npm run check
npm test
npm run build
```

`npm test` checks the physics and the safety navigation graph. Run `npm test` inside `presence/` to check joining, broadcasting, rate limits, leaving and twenty connected visitors. Page appearance and interaction are checked by hand on the published site.

## Deployment

The Pages workflow creates the public site and builds the private `Crisply2404/chuan-zi` repository into `/chuan-zi/`. Configure `CHUAN_ZI_TOKEN`, `VITE_PRESENCE_WS_URL`, and `CHUAN_ZI_WS_URL` in the public repository secrets. The token needs read access to the private repository.

