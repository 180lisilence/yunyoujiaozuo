# 云游天下（yunyou-tianxia）1.1.1

基于 Three.js 的网页端纯静态三维文旅漫游 Demo：选择人物角色进入三维地图，自由行走、切换视角、查看景点与地标介绍、打卡收集、浏览图鉴、参与本地知识问答并生成足迹纪念卡。**无注册登录、无后端、无联机**，所有进度仅存浏览器本地。

- 线上演示：https://180lisilence.github.io/yunyoujiaozuo/ （GitHub Pages，main 推送后 Actions 自动构建部署）
- 远端仓库：https://github.com/180lisilence/yunyoujiaozuo
- 调试模式：URL 加 `?debug=1` 常显调试 HUD，`~` 切换光标与面板

## 技术栈

- Three.js 0.169 + TypeScript 5.6.2 + Vite 5.4.8 + 3d-tiles-renderer ^0.4.28
- 三角色 GLB 已接入模型加载（静态低模，骨骼动画待补，见后期方向 R1）；WebAudio 程序化占位音频
- 本地存储：localStorage（景点打卡、地标浏览、足迹时间线、问答答对集合），纯本地 JSON 导入导出
- 部署：GitHub Pages 子路径 `/yunyoujiaozuo/`，`.github/workflows/deploy-pages.yml` 自动构建

## 目录结构

```
yunyou-jiaozuo-1.0/
├── index.html                  # 启动页 / 选角页 / 游戏 HUD / 菜单与字幕条
├── package.json                # 包名 yunyou-tianxia，版本 1.1.1
├── vite.config.ts              # base /yunyoujiaozuo/，manualChunks 分包
├── tsconfig.json
├── public/
│   ├── audio/                  # BGM 与景点讲解 wav
│   ├── landmark-images/        # 地标配图
│   ├── models/                 # 角色与地标 GLB
│   ├── spot-images/            # 景点实景图
│   └── tiles/                  # 14 套 3D Tiles（b3dm + tileset.json）
└── src/
    ├── main.ts                 # 流程状态机、主循环、拾取、打卡、视角切换、音频/菜单接线
    ├── config/
    │   ├── assets.ts           # assetUrl/modelUrl、资源目录前缀 ASSET_DIRS、模型版本号
    │   ├── app.ts             # 产品标识、版本号、存储 key、导出文件名常量
    │   ├── characters.ts       # 可选角色配置
    │   └── deviceTier.ts        # high/mid/low 性能分级
    ├── data/
    │   ├── spots.ts            # 景点点位 + 城市沙盘模块配置
    │   ├── landmarks.ts        # 44 条地标与 5 个地标子地图
    │   └── quiz.ts             # 本地静态知识题库
    ├── scene/
    │   ├── World.ts            # 场景/灯光/地面/道路/建筑/树木/水面/沙盘/地标/POI/子地图
    │   └── terrain.ts          # 统一地形高度采样
    ├── character/Player.ts     # 角色控制器、移动、相机、两档视角、动画状态机
    ├── audio/audioManager.ts    # WebAudio 占位 BGM/提示音/讲解释放、静音、暂停恢复
    ├── textures/TextureFactory.ts# 程序化可平铺纹理
    ├── reservations/placeholders.ts
    └── util/debug.ts           # 调试开关与 debugLog
```

## 本地启动

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # tsc && vite build
npm run preview    # 预览生产产物
```

> Windows 下若 esbuild 在系统 TEMP 解压报 Access denied，先在工程内建 `.tmp/` 并把 `TEMP`/`TMP` 指向它再构建。

## 操作按键

| 按键 | 作用 |
|---|---|
| W / A / S / D 或 ↑ ← ↓ → | 前后左右移动 |
| Shift | 奔跑加速（1.6 倍） |
| Space | 跳跃 |
| V | MC 原生两档视角：第一人称 ↔ 后背第三人称 |
| L / 锁定视角按钮 | 相机视角锁定/解锁 |
| T | 时段循环（清晨/正午/黄昏/夜晚） |
| N | 晴/雾天气切换 |
| ~ | 隐藏鼠标 + 调试面板开关（`?debug=1` 常显） |
| 鼠标拖拽 / 滚轮 | 环视俯仰 / 第三人称拉近推远 |
| 触屏 | 左下虚拟摇杆移动，右半屏拖拽环视，双指捏合调节观察距离 |

## 数据口径

- **9 个点位**：8 个可打卡景点 + `jiaozuostation` 交通节点（`checkable:false`）；**44 条地标**，其中 5 个带独立子地图。
- **资源规模**：14 套 3D Tiles（9 景点 + 5 地标子地图）、17 个 GLB、1 条 BGM + 9 条景点讲解 wav；5 条地标讲解（fenglinxia / qinglongxia / chenjiagou / jiayingguan / xidajing）当前为提示音回退，素材待补。
- **localStorage key（保留不可改）**：`yyjz-checked-spots`（打卡）、`yyjz-visited-landmarks`（地标浏览）、`yyjz-trail-timestamps`（足迹首次时间戳）、`yyjz-quiz-correct`（问答答对 id 集合）。
- **导出契约**：payload `app: 'yunyou-tianxia'`；打卡文件 `yunyou-tianxia-checkin.json`；纪念卡 `yunyou-tianxia-card-<dateStr>.png`；导出字段含 checked / visited / trail / quiz；导入按 id 白名单校验，兼容旧版无 visited/trail/quiz 字段的 JSON。

## 已实现能力

### 流程与漫游
- 启动加载页 → 角色选择 → 进入场景完整流程；WebGL 不可用时降级提示页
- 第三人称漫游：WASD / 方向键移动、鼠标拖拽环绕、滚轮调距；Shift 奔跑、Space 跳跃，落地贴合地形
- 帧率无关计时：主循环按真实帧间隔（Clock）钳制，高刷屏不再按帧数放大速度
- 两档视角（第一人称 ↔ 后背第三人称）：机位帧率无关指数平滑跟随，遮挡射线避让留缓冲，地形下限保护；俯仰 `-1.2 ~ 1.35` rad，观察距离 2.6–14m（默认 7.5m）
- 相机视角锁定（L / 按钮）：锁定后环视被忽略，相机追尾角色后背
- 昼夜循环（太阳方位/光照/背景色/雾/环境光联动）与晴/雾天气切换

### 场景与渲染
- 程序化可平铺纹理：草地、沥青道路、建筑墙面、水面；青天河/龙源湖/大沙河水面波纹漂移
- 程序化地形起伏：统一高度采样，道路/建筑/树木/水面/点位/玩家落点贴合同一地表
- 网格街道路网 + 沿街高低错落建筑群；行道树与建筑均按材质分组 InstancedMesh 实例化
- 程序化走动行人 NPC：沿街游走、摆臂摆腿、贴地形高度
- 三处地标程序化建模：龙源湖电视塔、影视城牌坊、缝山针
- 点位子地图：进入隐藏主场景，加载 `/tiles/<id>/tileset.json` 的 3D Tiles，支持拖动旋转；退出释放瓦片并恢复主场景
- 设备性能分级（high/mid/low）：按 CPU 核数 / 内存 / 触屏标识 / 软件渲染迹象钳制 DPR、抗锯齿、阴影档位；调试面板可读档位、DPR、draw call、三角面、几何与贴图数
- 代码分包：three 引擎、3d-tiles-renderer、主应用独立 chunk

### 本地留存与互动
- 景点 POI 标签（Canvas Sprite，参与深度遮挡），点击拾取弹出介绍面板
- 打卡收集与本地保存，景点列表标记已打卡；地标浏览图鉴与完成度角标
- 五档成就称号奖章（启程旅人 / 初来乍到 / 城市探索家 / 深度漫游者 / 走遍全域）+ 足迹时间线
- 足迹纪念卡：本地 750×1000 Canvas 生成 PNG，含称号、按时间排序的足迹时间线与完成度进度条，不联网、不托管
- 本地知识问答：静态题库答题，选项判对错、附解析与进度统计，答对进度存本地并随 JSON 导入导出
- 讲解字幕条框架：信息卡/子地图打开时底部展示讲解文案，音频结束/停止/失败自动隐藏
- 打卡记录 JSON 导出 / 导入，纯本地文件，不联网
- 调试面板（`?debug=1`）：近 0.5 秒窗口平均 FPS、性能指标与状态观测

### 移动端
- 触屏虚拟摇杆（`pointer: coarse` 判定，精确鼠标设备不误显）、右半屏拖拽环视、双指捏合缩放
- 竖屏横屏引导遮罩；设置菜单按 `dvh` 限高内部滚动，窄屏完成度行保留可见

## 未实现 / 后期方向

详见 `docs/后期方向展望.md`。当前主要遗留：角色绑骨四动作成品 GLB、授权真人 BGM 与讲解音频、实景倾斜摄影瓦片与素材授权替换、真机帧率/发热与俯仰手感回归、资产压缩管线（Draco/meshopt/KTX2）、数据配置化迁移、本地路线推荐。

## 边界红线（本工程明确不做）

- 后端服务、数据库、在线业务 API；注册登录、账号体系、云存档与联网同步
- 多人联机、组队、排行、点赞评论；AI 在线问答；购票电商；线下定位；WebXR 专项；框架整体迁移

## 版本与基线

- 当前版本：1.1.1（讲解 TTS 兜底与防串段 / 镜头平滑推近 / 自动巡航 / 模型预览小窗 / 地标按需显隐 / 数据校验加固；1.1.0 含性能分级 / 实例化 / 本地图鉴与纪念卡 / 成就称号 / 足迹时间线 / 字幕框架 / 本地问答）
- 代码基线：以当前 `main` 分支 HEAD 为准（见 `git log`）
- 历史开发过程见 `docs/开发记录.md`；方向调研与未闭环项见 `docs/后期方向展望.md`；AI 协作脉络见 `docs/AI开发对话总结.md`

## 备注

- 全程无注册/登录入口；清除浏览器数据会清空本地打卡记录，可用「导出打卡」先备份。
- 坐标、文案、素材均为占位；首批点位以焦作内容填充，后续按云游天下框架接入其他城市，正式展示前替换为各地真实资料与授权素材。
