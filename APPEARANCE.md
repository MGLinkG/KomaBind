# KomaBind 外观说明

本文档描述 KomaBind 桌面端的视觉风格、界面结构、设计系统与可自定义外观选项，依据当前源码（`src/styles/`、`src/lib/appearance.ts`、`src/components/`、`src-tauri/tauri.conf.json`）整理。

## 1. 总体风格

**现代极简工具风 · 深空科技蓝紫 · 浅/深双主题（含纯黑）**

- 面向漫画整理与打包的生产力工具，视觉上克制、干净，突出缩略图与页序本身，不以装饰抢夺注意力。
- 品牌主色为蓝紫 `#6C63FF`，辅以青色 `#3ECFCF`；背景带一层位于右上角的淡紫径向光晕（`radial-gradient(1200px 600px at 80% -10%, ...)`）。
- 字体全部使用**本地系统字体栈**，无外部字体或图片请求，离线可用；等宽数字用于页数、进度、文件名编号等数据。
- 图标为统一 **24×24 视窗、`currentColor` 描边、2px 线宽** 的内联线性 SVG，随主题与强调色自动变色。

## 2. 应用标识与窗口

| 项目 | 规格 |
| --- | --- |
| 应用名 | KomaBind（`index.html` 标题 `KomaBind · 漫画打包 CBZ`） |
| 应用图标 | `src-tauri/icons/` 下的 Q 版银蓝短发少女怀抱印有「KB」的深蓝紫漫画册，两侧为带分格线的散页；深色圆角方形底、青色点缀，包含 `.icns` / `.ico` / 多尺寸 PNG 及 Windows 商店磁贴图 |
| 默认窗口 | 1120 × 780，居中；最小 880 × 600 |
| 标题栏 | `titleBarStyle: Overlay`、`hiddenTitle: true`，36px 高透明栏，直接透出主题背景；居中显示 12.5px 半粗「KomaBind」（`--muted` 色） |
| macOS | 保留原生交通灯，`trafficLightPosition: { x: 14, y: 11 }`，标题栏左右留 84px 安全距离 |
| Windows | 无系统边框，右侧自绘最小化 / 最大化（还原）/ 关闭按钮，关闭悬停为 `#E5484D` |
| 交互 | 整条标题栏为拖拽区，双击切换最大化；关闭交由应用统一处理（退出确认 / 最小化到托盘） |
| DMG | 背景图 `dmg/background.png`，窗口 660 × 400 |

## 3. 设计系统 Token

定义于 `src/styles/tokens.css`。

### 3.1 品牌与语义色（主题无关）

| Token | 色值 | 用途 |
| --- | --- | --- |
| `--primary` | `#6C63FF` | 主按钮、选中态、悬浮入口 |
| `--primary-strong` | `#574FD6` | 主色按下 / 加深态 |
| `--secondary` | `#3ECFCF` | 渐变辅助色 |
| `--accent` | `#FF6584` | 点缀色 |
| `--success` / `--danger` | `#34C759` / `#FF5A5A` | 成功与危险状态 |

### 3.2 浅色 / 深色 / 纯黑深色

| Token | 浅色 | 深色 | 纯黑深色（OLED） |
| --- | --- | --- | --- |
| `--bg` | `#F3F3FA` | `#0D0D1A` | `#000000` |
| `--bg-grad` | `#ECEAFF` 光晕 | `#1B1B3A` 光晕 | `none`（去掉光晕） |
| `--surface` | `#FFFFFF` | `#16162A` | `#0A0A0A` |
| `--surface-2` | `#F7F7FC` | `#1C1C33` | `#121212` |
| `--surface-hover` | `#F0F0FA` | `#23233F` | `#1C1C1C` |
| `--border` | `rgba(24,24,60,.10)` | `rgba(255,255,255,.10)` | `rgba(255,255,255,.12)` |
| `--text` | `#1A1A2E` | `#ECECF5` | `#F2F2F2` |
| `--text-secondary` | `#55556E` | `#B6B6CC` | `#B8B8B8` |
| `--muted` | `#8585A0` | `#8A8AA6` | `#8A8A8A` |
| `--primary`（深色提亮） | `#6C63FF` | `#7B75FF` | 随强调色保持 |

纯黑深色仅在 `data-theme="dark"` 且 `data-pure-black="true"` 时生效，同时把浮层遮罩改为纯黑（`.modal-overlay` `rgba(0,0,0,.66)`、`.drawer-scrim` `.5`、`.viewer-overlay` `.97`），避免蓝调残留；浅色或系统解析为浅色时自动失效，无需额外同步逻辑。

### 3.3 分话徽标 6 色循环

用于区分「话 / 章节」，浅色与深色各有一套，类名为 `.ch-0` ~ `.ch-5`：

- 浅色：`#5B54E8`、`#0B8A9E`、`#C05621`、`#B02A6B`、`#2B8A3E`、`#6741D9`
- 深色：`#9D97FF`、`#4DD4E8`、`#FFB066`、`#FF8FB1`、`#69DB7C`、`#C0A8FF`

徽标为 18px 高的胶囊，边框与底色均由对应色 `color-mix` 生成，文字使用该色。

### 3.4 间距、圆角、字体与动效

- **8pt 网格**：`--space-1/2/3/4/5/6/8/10` = 4 / 8 / 12 / 16 / 20 / 24 / 32 / 40 px
- **圆角**：`--radius-lg` 14px、`--radius` 12px、`--radius-sm` 10px、`--radius-xs` 8px
- **字体**：`--font-body` = `system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", "Noto Sans SC", "Segoe UI", sans-serif`；`--font-num` = `ui-monospace, "SF Mono", "Cascadia Mono", Consolas` + 正文字体
- **动效**：`--ease-standard: cubic-bezier(.2,0,0,1)`、`--ease-spring: cubic-bezier(.34,1.56,.64,1)`、`--ease-decelerate: cubic-bezier(0,0,.2,1)`；时长 `--dur-fast: 150ms`、`--dur-med: 250ms`
- **阴影**：`--shadow-sm` / `--shadow-md` / `--shadow-primary`（主色投影），浅深主题各自调校透明度

## 4. 布局与主要界面

```
TitleBar（36px 透明）
└─ app-body
   ├─ Sidebar（268px，可折叠至 60px；任务队列 + 左下角设置入口）
   └─ main
      ├─ stage / TaskEditor（悬浮胶囊工具条 + 页序舞台）
      └─ footer-bar（底部操作栏）
```

- **侧栏**：半透明表面 `color-mix(in srgb, var(--surface) 45%, transparent)` + 1px 右边框；含新建任务、扫描文件夹、任务列表、折叠按钮；折叠后为 56/60px 宽的图标与色点快捷条。左下角设置按钮在新版本可用时右上角显示主色小圆点。
- **悬浮工具条（`.float-bar`）**：顶部居中的 42px 高胶囊，`backdrop-filter: blur(14px)`，承载任务名、页数、排序、视图切换、视图模式等操作；窄窗口按 1240 / 1080 / 860px 断点逐级隐藏次要信息。
- **页序视图**：支持列表行与网格卡片（`.page-card`）两种模式，卡片含缩略图与拖拽态投影（`--shadow-md` + `z-index: 10`）；数字页数、编号使用等宽字体。
- **分话视图**：按「话」分组的卡片列表，配 6 色徽标、选择模式、组内拖拽排序与底部「新建一话」投放区。
- **全屏图片查看器（Lightbox）**：`rgba(6,7,14,.94)` + `blur(10px)` 深色遮罩，支持缩放、翻页、删除与非破坏性裁剪（自由或 1:1 / 3:4 / 4:3 / 2:3 比例框）。
- **设置弹窗**：780 × 640，圆角 16px，左侧 188px 分类导航（常规、外观、性能、缓存、更多选项、关于、更新）+ 右侧内容区，默认打开「外观」页；外观页内含三主题迷你界面预览卡片（`ThemeMock`）。
- **其他浮层**：创建任务弹窗、欢迎弹窗、启动更新提示、退出确认、文件被删提示（不可关闭、倒计时自动退出）、Toast、拖拽导入虚线框遮罩（2px 主色虚线 + 毛玻璃）。
- **底部操作栏**：`color-mix(in srgb, var(--surface) 70%, transparent)` + `blur(12px)`，显示页数摘要与主操作按钮。

## 5. 可自定义外观选项

入口：**左下角设置 → 外观**，改动即时生效，全部持久化到 `localStorage`（`src/lib/appearance.ts` 的 `useAppearance`）。

| 选项 | 取值 | 说明 | 存储键 |
| --- | --- | --- | --- |
| 语言 | 跟随系统 / 简体中文 / English / 其他语言（繁中、日、韩、法、德、西） | 设置 → 外观 → 语言 | `komabind.language` |
| 颜色主题 | 浅色 / 深色 / 跟随系统 | 跟随系统实时监听 `prefers-color-scheme: dark` | `komabind-theme` |
| 纯黑深色 | 开 / 关 | 仅在实际解析为深色时可用；背景纯黑、去掉蓝紫光晕，强调色不变 | `komabind-pure-black` |
| 强调色 | 蓝紫 / 海蓝 / 青绿 / 琥珀 / 玫红 / 朱红 / 石墨 | 覆盖 `--primary`、`--primary-strong`、`--secondary`、`--primary-soft` 与 `--shadow-primary`；深色下自动提亮 | `komabind-accent` |
| 界面密度 | 标准 / 紧凑 | 紧凑模式缩减间距与圆角 Token，侧栏宽度 268→236px（折叠 60→56px），任务项内边距减小 | `komabind-density` |
| 动态效果 | 标准 / 减弱 | 减弱模式将过渡与动画时长统一压至 1ms，并限制 `animation-iteration-count: 1` | `komabind-motion` |

底部「恢复默认外观」一键回到：系统颜色 · 蓝紫 · 标准密度 · 标准动效 · 纯黑关闭。

### 强调色一览

| ID | 名称 | 浅色主色 | 深色主色 | 辅助色 |
| --- | --- | --- | --- | --- |
| `violet` | 蓝紫（默认） | `#6C63FF` | `#7B75FF` | `#3ECFCF` |
| `ocean` | 海蓝 | `#3B82F6` | `#60A5FA` | `#38BDF8` |
| `teal` | 青绿 | `#10B981` | `#34D399` | `#2DD4BF` |
| `amber` | 琥珀 | `#F59E0B` | `#FBBF24` | `#FB923C` |
| `rose` | 玫红 | `#EC4899` | `#F472B6` | `#FB7185` |
| `red` | 朱红 | `#EF4444` | `#F87171` | `#FB923C` |
| `slate` | 石墨 | `#64748B` | `#94A3B8` | `#94A3B8` |

## 6. 外观相关文件索引

| 文件 | 职责 |
| --- | --- |
| `src/styles/tokens.css` | 品牌色、浅/深/纯黑主题、8pt 间距、圆角、字体、动效 Token |
| `src/styles/app.css` | 全部布局与组件样式、紧凑密度、减弱动效、响应式断点 |
| `src/lib/appearance.ts` | 主题模式、纯黑、强调色、密度、动效状态管理与持久化 |
| `src/components/SettingsModal.tsx` | 设置弹窗与「外观」页全部控件、主题预览卡片 |
| `src/components/TitleBar.tsx` | 跨平台标题栏与窗口按钮 |
| `src/components/Icons.tsx` | 统一线性 SVG 图标集 |
| `src-tauri/tauri.conf.json` | 窗口尺寸、Overlay 标题栏、交通灯位置、图标与 DMG 背景 |
| `src-tauri/icons/` | 应用图标与平台图标资源 |
