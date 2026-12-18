# 00 · 基线 v1.0（教师发放副本，未作任何修改）

本目录存放课程仓库 `DSDH-ar/ISAD`（`main` 分支）在 **2026-12-11 19:35–19:50** 的原始文件副本，用于：

1. 证明本项目的起点是**教师发放的 v1.0 原型**，而不是自建基线；
2. 让改动前后可逐行对照（把本目录的 `classflow.js` 与 `../05-实施成果/classflow.js` 对比，即得全部改动）；
3. 让交付物在没有课程环境时也能复原成可运行页面。

## 文件清单（字节数与下载时一致）

| 文件 | 字节 | 说明 |
| --- | --- | --- |
| `classflow.js` | 56 424 | v1.0 主脚本，1143 行，本期改动的对象 |
| `classflow-cloud.js` | 8 162 | v1.0 云端数据层，208 行，本期重写 |
| `app.js` | 13 475 | 教材页原有脚本，**未改动** |
| `style.css` | 37 834 | 教材页原有样式，**未改动** |
| `index.html` | 443 | 教材页入口，**未改动** |
| `选课名单.json` | 335 | v1.0 样例名单，**未改动** |
| `LICENSE` | 1 760 | 原仓库许可证，保持原样 |

## 获取方式（可复核）

本机直连 `github.com:443` 超时、`raw.githubusercontent.com` 超时，最终通过 jsDelivr 镜像逐文件下载：

```powershell
curl.exe -L -o classflow.js "https://cdn.jsdelivr.net/gh/DSDH-ar/ISAD@main/classflow.js"
```

下载后核对字节数与行数（`classflow.js` 56424 B / 1143 行；`classflow-cloud.js` 8162 B / 208 行），与仓库 README 描述一致。

## 缺项说明

原仓库还有 `vendor/xlsx.full.min.js`（SheetJS，约 800 KB，用于 Excel 导入）。jsDelivr 的文件树 API 因仓库体积 > 50 MB 返回 403，无法枚举路径，故未纳入。影响面：**仅"直接导入 .xlsx"不可用**；CSV / TSV / TXT / JSON 与粘贴导入不受影响。需要 Excel 导入时，把课程发放的 `vendor/` 目录放到 `index.html` 同级即可（`classflow.js` 中路径为 `../vendor/xlsx.full.min.js`）。

## 如何用本目录复原一个可运行页面

```text
站点根/
├── index.html            <- 复制本目录
├── app.js                <- 复制本目录
├── style.css             <- 复制本目录
├── vendor/xlsx.full.min.js  <- 课程发放（可选）
├── classflow-core.js     <- 复制 ../05-实施成果/
├── classflow-cloud.js    <- 复制 ../05-实施成果/（v1.1 版本，覆盖 v1.0）
├── classflow-archive.js  <- 复制 ../05-实施成果/
├── classflow-addon.css   <- 复制 ../05-实施成果/
└── classflow.js          <- 复制 ../05-实施成果/（v1.1 版本，覆盖 v1.0）
```

即：**页面骨架用 v1.0，四个脚本与样式用 v1.1**。不要直接用本目录的 `classflow.js` / `classflow-cloud.js` 运行——那是未改动的基线，不包含本期的五项优化。