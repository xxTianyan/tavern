# 一梦

一个只给自己用的互动小说应用（项目代号 Tavern）。模型运行在家里的 Windows 电脑上（KoboldCpp），用 iPhone 在局域网里像读纸书一样读和写故事。

- 产品需求：[PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md)
- 技术方案：[TECH_DESIGN.md](TECH_DESIGN.md)
- 设计总览：[docs/design-overview.html](docs/design-overview.html)

当前进度：第 5 步完成。故事库、正文保存、回到上次读到的段落；角色库；新建故事五步流程；长按段落重新生成、编辑、删除此后内容、从这里分支，可选在当前故事中修改或另存为新故事，段落版本可切换。

数据保存在运行 Tavern 的那台电脑的 `data/` 目录里：`tavern.db`（SQLite 数据库）和 `avatars/`（角色头像）。这个目录不进 git，备份时复制整个 `data/` 目录即可。

## 需要

- Node.js 24 或更新版本
- 运行中的 KoboldCpp

## 配置

复制 `config.example.json` 为 `data/config.json`，按需修改：

```json
{
  "koboldUrl": "http://127.0.0.1:5001",
  "port": 8000
}
```

- 在 Mac 上开发时，`koboldUrl` 填 Windows 的局域网地址，例如 `http://192.168.0.104:5001`。
- 在 Windows 上运行时，填 `http://127.0.0.1:5001`。

## 在 Mac 上开发

```bash
npm install
npm run dev
```

电脑打开 http://localhost:5173 。iPhone 打开终端里 `Network:` 那一行的地址（例如 http://192.168.0.102:5173 ）。

## 在 Windows 上运行

```bash
git pull
npm install
npm run build
npm start
```

iPhone 打开 `http://Windows的IP:8000` ，在 Safari 里点"分享 → 添加到主屏幕"，之后从主屏幕图标打开就是全屏。
