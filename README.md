# 一梦

一个只给自己用的互动小说应用（项目代号 Tavern）。模型运行在家里的 Windows 电脑上（KoboldCpp），用 iPhone 在局域网里像读纸书一样读和写故事。

- 产品需求：[PRODUCT_REQUIREMENTS.md](PRODUCT_REQUIREMENTS.md)
- 技术方案：[TECH_DESIGN.md](TECH_DESIGN.md)
- 设计总览：[docs/design-overview.html](docs/design-overview.html)

当前进度：计划的功能都已完成，最近加入了世界书（兼容 SillyTavern）、替我写和角色卡开场白。可以部署到 Windows，用访问密码保护，iPhone 添加到主屏幕后全屏使用。

数据保存在运行 Tavern 的那台电脑的 `data/` 目录里：`tavern.db`（SQLite 数据库）、`avatars/`（角色头像）、`backups/`（每日自动备份）、`auth.json`（访问密码）和 `config.json`（本机设置）。这个目录不进 git。在"设置"页可以下载完整备份和恢复。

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

- `koboldUrl` 是第一次启动时登记的模型地址。在 Mac 上开发时填 Windows 的局域网地址，例如 `http://192.168.0.104:5001`；在 Windows 上运行时填 `http://127.0.0.1:5001`。
- 之后在设置页的"模型"里登记更多模型（例如 27B 在 5002 端口）。一梦自动使用正在运行的那个。

## 在 Mac 上开发

```bash
npm install
npm run dev
```

电脑打开 http://localhost:5173 。iPhone 打开终端里 `Network:` 那一行的地址（例如 http://192.168.0.102:5173 ）。

## 部署到 Windows

1. 安装 [Node.js](https://nodejs.org) 24 LTS 和 [Git](https://git-scm.com)。
2. 取得代码（仓库是私有的，需要登录 GitHub）：

   ```bat
   git clone https://github.com/xxTianyan/tavern.git
   cd tavern
   ```

3. 运行安装脚本（会弹出管理员确认，用来在防火墙放行端口）：

   ```bat
   powershell -ExecutionPolicy Bypass -File windows\setup.ps1
   ```

   它会安装依赖、打包前端、创建 `data\config.json`（模型地址 `http://127.0.0.1:5001`）、放行端口 8000。最后显示手机要打开的地址。

4. 打开 KoboldCpp，再双击 `windows\start.bat` 启动一梦。窗口开着就在运行，关掉窗口就停止。窗口里也会显示手机要打开的地址。
5. iPhone 用 Safari 打开那个地址（例如 `http://192.168.0.104:8000`），第一次打开时设置访问密码，然后点"分享 → 添加到主屏幕"。
6. 把 Mac 上的数据搬过来：在 Mac 的"设置"页下载完整备份，在 Windows 上打开 `http://localhost:8000`，在"设置"页选"从备份文件恢复"。

一梦和 KoboldCpp 都不会自动启动，用的时候手动打开。

### 日常维护

- 更新到新版本：双击 `windows\update.bat`。一梦正在运行的话会自动换成新版本，手机回到一梦时会自动刷新。
- 停止：关掉 `start.bat` 的窗口（或者双击 `windows\stop.bat`）。
- 忘记访问密码：在这台电脑上运行 `npm run reset-password`，再用手机重新设置。这台电脑自己打开一梦（`http://localhost:8000`）不需要密码。
