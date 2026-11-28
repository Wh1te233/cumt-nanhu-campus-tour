# 本地渲染 v9

[返回首页](../README.md) · [运行素材清单](asset-sources.md)

## 环境

使用 Windows、Node.js 24、Chrome 和 FFmpeg。渲染器通过 Puppeteer 驱动本地无头 Chrome，默认使用 ANGLE D3D11。确认 `node --version` 和 `ffmpeg -version` 可正常运行。Chrome 安装位置不同时，在 PowerShell 中设置 `$env:CHROME` 为实际 `chrome.exe` 路径。

## 从已有工程准备素材

打开 PowerShell，进入本仓库根目录。将原工程的 `_work/web3` 路径替换成自己电脑上的实际位置。

```powershell
Set-Location -LiteralPath '.\render'
node .\prepare-local-assets.mjs 'C:\你的项目路径\矿大导览\_work\web3'
npm.cmd ci
```

准备脚本只复制原工程的运行素材。源码使用本仓库版本。缺少 `amap/`、`lib/` 或必要的地球和场景数据时，需要先补齐文件才能在该电脑上渲染。准备脚本将这些内容复制到被 Git 忽略的位置。

## 先检查一帧，再导出整片

两条命令都从 `render/` 运行。预览位于 `prev3/p_00.png`，约 23.65 秒可看到桃苑餐厅。

```powershell
node .\render3.mjs --preview 23.65 --dur 50.6 --fps 60
node .\render3.mjs v9-roof-fix.mp4 --dur 50.6 --fps 60
```

脚本同时生成 `cuts.json`。正式的插入点表见[剪辑说明](editing.md)。正常的整片规格是 50.6 秒、1920 × 1080、60 fps，共 3,036 帧。
