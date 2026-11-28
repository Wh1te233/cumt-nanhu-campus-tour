# 素材来源和本地文件

[返回首页](../README.md) · [本地渲染](rendering.md)

## 运行素材

下表的路径均相对于 `render/web3/`。当前工程从这些文件读取数据或加载模块。在已有原工程的电脑上，用本仓库的准备脚本复制即可。

| 路径 | 来源与用途 |
| --- | --- |
| `amap/amap.json`、`amap/detail.json` | 项目使用的高德轮廓、场地和细节标注 |
| `amap/ground.jpg` | 高德平面图与卫星纹理合成的地面图 |
| `amap/amap_cls.png`、`amap/tree_dens.png`、`amap/built.png` | 原工程的地类、树冠和建成区数据 |
| `scene.json` | 项目由 OpenStreetMap 整理的道路、水系、部分建筑和球场数据 |
| `land-50m.json`、`countries-50m.json` | World Atlas 地球开场数据 |
| `lib/` | 原工程使用的 Three.js r187 及本地模块 |
| `fonts/` | MiSans VF、得意黑、Space Grotesk、JetBrains Mono |

原工程的素材沿用各自来源及许可。将地图数据、字体或素材发布到公共仓库前，核对对应文件的授权和署名要求。地图与参考图出处可分别核对[高德开放平台](https://lbs.amap.com/)、[OpenStreetMap 版权与署名说明](https://www.openstreetmap.org/copyright)、[World Atlas](https://github.com/topojson/world-atlas)和[Three.js](https://github.com/mrdoob/three.js)。

## 参考图与实拍

- 项目根目录的南门、不显山、体育馆、镜湖和学校整体截图用于点位核对。实拍照片与校方图页可作为建筑外观、绿地和水岸的辅助参照。[校方校园地图](https://nic.cumt.edu.cn/fwzn2/xydt.htm) · [校方南湖航拍](https://jjc.cumt.edu.cn/info/1054/1096.htm)
- 原参考视频和中间导出保留在本地项目中。发布原始实拍、音乐或原参考视频时，需要按对应素材的许可处理。
- Git 仓库中的 `.gitignore` 已排除这些本地素材目录和视频文件。Releases 可单独附上允许分享的成片或剪辑素材。
