/**
 * 英文词典：键 = 中文源文案（含 {{变量}} 占位符），值 = 英文译文。
 * - 中文界面直接显示键本身（缺失时 i18next 回退为键并完成插值），无需维护中文字典；
 * - 新增界面文案时必须在此补充英文，否则 t() 的类型检查与 i18n 单元测试会失败；
 * - 占位符（如 {{n}} / {{name}}）须与键保持一致，单元测试会校验；
 * - 需要英文单复数时额外提供 `${键}_one` 与 `${键}_other`，调用时传 { count } 触发；
 *   中文没有对应复数键，会自动回退到基础键。
 */
export const en = {
  // ===== 通用 =====
  "取消": "Cancel",
  "关闭": "Close",
  "关闭（Esc）": "Close (Esc)",
  "重命名": "Rename",
  "删除": "Delete",
  "撤销": "Undo",
  "未命名": "Untitled",
  "根目录散图": "Loose pages",
  "页": "pages",
  "应用": "Apply",
  "重置": "Reset",
  "完成": "Done",
  "全选": "Select all",
  "清除": "Clear",
  "重试": "Retry",
  "确认": "Confirm",
  "设置": "Settings",

  // ===== 侧栏 / 空状态 / 标题栏 =====
  "展开任务队列": "Expand task queue",
  "收起任务队列": "Collapse task queue",
  "任务队列 · {{n}}": "Task queue · {{n}}",
  "扫描文件夹（每个子目录一本）": "Scan folder (one book per subfolder)",
  "扫描文件夹": "Scan folder",
  "创建任务（选择文件夹或图片）": "Create task (pick a folder or images)",
  "创建任务": "Create task",
  "{{title}} · {{n}} 页": "{{title}} · {{n}} pages",
  "{{title}}，{{n}} 页": "{{title}}, {{n}} pages",
  "还没有任务。": "No tasks yet.",
  "扫描文件夹自动生成多本，": "Scan a folder to create multiple books,",
  "或创建任务新建一本。": "or create a task to make a new book.",
  "重命名任务": "Rename task",
  "重命名任务 {{title}}": "Rename task {{title}}",
  "移除任务": "Remove task",
  "移除任务 {{title}}": "Remove task {{title}}",
  "创建中…": "Creating…",
  "处理中…": "Working…",
  "正在检查…": "Checking…",
  "把散页漫画收成一本 CBZ": "Bind loose manga pages into one CBZ",
  "扫描文件夹：每个子目录自动成为一本，批量打包。":
    "Scan folder: each subfolder becomes one book, ready to batch pack.",
  "创建任务：选择文件夹或图片，确认任务名后新建一本。":
    "Create task: choose a folder or images, confirm the title, and add a book.",
  "支持补零重命名、ComicInfo 元数据与日漫右翻。":
    "Supports zero-padded renaming, ComicInfo metadata, and right-to-left manga.",
  "也可以直接把文件夹或图片拖进窗口。": "You can also drag folders or images into the window.",
  "最小化": "Minimize",
  "最大化": "Maximize",
  "还原": "Restore",

  // ===== 创建任务弹窗 =====
  "选择图片来源，将合并为一个漫画任务：": "Choose an image source to merge into one comic task:",
  "选择文件夹": "Choose folder",
  "递归读取文件夹内全部图片（自然排序），合并为一本；默认任务名取文件夹名称":
    "Recursively read all images in the folder (natural sort) into one book; default title uses the folder name",
  "选择图片": "Choose images",
  "可多选图片文件，按自然排序合并；默认任务名取第一张图片的名称":
    "Select multiple images (natural sort); default title uses the first image name",
  "共 {{n}} 页": "{{n}} pages total",
  "任务名（同时作为导出 CBZ 的文件名）": "Task title (also used as the exported CBZ filename)",
  "默认取{{hint}}，可修改；创建后仍可在任务列表中双击任务名再次修改。":
    "Defaults to {{hint}}, editable; you can also double-click the task title in the list to rename it later.",

  // ===== 打包信息抽屉 =====
  "打包信息": "Pack info",
  "书籍信息": "Book info",
  "书名（同时作为输出文件名；分话时为「书名-话名.cbz」）":
    'Title (also the output filename; with chapters it becomes "Book-Chaptername.cbz")',
  "例如：海贼王 第01卷": "e.g. One Piece Vol. 01",
  "作者": "Author",
  "系列": "Series",
  "卷号": "Volume",
  "可选": "Optional",
  "阅读方向": "Reading direction",
  "从左往右": "Left to right",
  "从右往左（日漫）": "Right to left (manga)",
  "分话": "Chapters",
  "已分 <b>{{chapters}}</b> 话 · 已分话 <b>{{assigned}}</b> 页":
    "<b>{{chapters}}</b> chapters · <b>{{assigned}}</b> pages assigned",
  " · 未分组 <b>{{n}}</b> 页": " · <b>{{n}}</b> unassigned pages",
  "{{n}} 页 · {{range}}": "{{n}} pages · {{range}}",
  "按话导出为「书名-话名.cbz」；未分组页不会自动进入任何话，导出前会提示是否另存为「书名-未分组.cbz」。":
    'Chapters are exported as "Book-Chaptername.cbz"; unassigned pages never join a chapter automatically, and you will be asked whether to save them separately as "Book-Unassigned.cbz" during export.',
  "导出全部话": "Export all chapters",
  "管理分话": "Manage chapters",
  "打开「分话」视图，可重命名、删除或单独导出每话":
    "Open the Chapters view to rename, delete, or export each chapter",
  "尚未分话。在页序区点击「选择分话」，勾选页面后可打包为 1 话；之后每话导出为「书名-话名.cbz」。":
    'No chapters yet. Click "Select chapters" in the page area, select pages, and pack them into a chapter; each chapter then exports as "Book-Chaptername.cbz".',
  "打包选项": "Packing options",
  "以下选项对整本打包与每个分话同样生效。":
    "These options apply to whole-book packing and each chapter export.",
  "补零重命名": "Zero-padded names",
  "页面命名为 001、002…，避免阅读器把第 10 页排在第 2 页前。建议开启。":
    "Names pages 001, 002, … so readers don't sort page 10 before page 2. Recommended.",
  "写入 ComicInfo.xml": "Write ComicInfo.xml",
  "记录书名、作者、卷号、页数与阅读方向，媒体库可展示；日漫右翻依赖此文件。":
    "Records title, author, volume, page count, and reading direction for media libraries; right-to-left manga relies on this file.",

  // ===== 分话视图 =====
  "未分组": "Unassigned",
  "{{name}}（点击选择，拖动可移动归属）": "{{name}} (click to select, drag to move)",
  "{{name}}（点击取消选择，拖动可移动归属）": "{{name}} (click to deselect, drag to move)",
  "{{name}}（拖到其他话或未分组）": "{{name}} (drag to another chapter or Unassigned)",
  "话：{{name}}": "Chapter: {{name}}",
  "话名": "Chapter name",
  "{{n}} 页": "{{n}} pages",
  "0 页": "0 pages",
  "第 {{n}} 页": "Page {{n}}",
  "第 {{a}}–{{b}} 页": "Pages {{a}}–{{b}}",
  "共 {{n}} 页（不连续）": "{{n}} pages total (non-contiguous)",
  图片: "Image",
  "导出为「{{name}}.cbz」": 'Export as "{{name}}.cbz"',
  "导出本话": "Export chapter",
  "重命名话": "Rename chapter",
  "重命名 {{name}}": "Rename {{name}}",
  "删除此话（页面保留为未分组）": "Delete this chapter (pages remain unassigned)",
  "删除 {{name}}": "Delete {{name}}",
  "这一话没有页面": "This chapter has no pages",
  "未分组页面": "Unassigned pages",
  "不会被「导出全部话」打包": 'Not included in "Export all chapters"',
  "暂无未分组页面，可将页面拖到此处移出话":
    "No unassigned pages; drag pages here to remove them from chapters",
  "松开移入目标话或未分组": "Release to move into the target chapter or Unassigned",
  "已在未分组，松开无变化": "Already unassigned; nothing will change",
  "松开移出话 · 变为未分组": "Release to remove from chapters · becomes unassigned",
  "已在「{{name}}」，松开无变化": 'Already in "{{name}}"; nothing will change',
  "松开移入「{{name}}」": 'Release to move into "{{name}}"',
  "分话打包": "Chapter export",
  "共 {{chapters}} 话 · {{assigned}} 页已分话 · {{pages}} 页未分组":
    "{{chapters}} chapters · {{assigned}} pages assigned · {{pages}} unassigned",
  "共 {{n}} 页，尚未分话": "{{n}} pages, no chapters yet",
  "在当前视图勾选页面打包为 1 话，也可直接拖动缩略图调整归属":
    "Select pages in this view to pack a chapter, or drag thumbnails to change chapter membership",
  "选择分话": "Select chapters",
  "每个话导出为一个 CBZ；未分组的页面不会被包含":
    "Each chapter exports as one CBZ; unassigned pages are not included",
  "还没有分话": "No chapters yet",
  "点击「选择分话」勾选若干页后点「完成」或「打包为 1 话」。":
    'Click "Select chapters", pick pages, then choose "Done" or "Pack as 1 chapter".',
  "也可以直接把缩略图拖到其他话或「未分组」调整归属。":
    'You can also drag thumbnails to another chapter or "Unassigned" to change membership.',
  "每话导出为「书名-话名.cbz」；未分组的页面可用底部「打包当前为 CBZ」整本导出。":
    'Each chapter exports as "Book-Chaptername.cbz"; unassigned pages can still be exported as a whole book with "Pack current as CBZ" at the bottom.',
  "{{n}} 页原属「{{name}}」": '{{n}} pages from "{{name}}"',
  "（原话将被移空并自动移除）": " (chapter will be emptied and removed automatically)",
  "选中页面中有": "Some selected pages are already in other chapters: ",
  "，保存后将移入本话。": "; they will move into this chapter after saving.",

  // ===== 任务编辑区 =====
  "正在准备全部缩略图（{{done}}/{{total}}），完成后滚动即可直接浏览":
    "Preparing all thumbnails ({{done}}/{{total}}); scrolling will be instant once done",
  "准备缩略图 {{done}}/{{total}}": "Preparing thumbnails {{done}}/{{total}}",
  "打包为 1 话": "Pack as 1 chapter",
  "已选 {{n}} 页": "{{n}} pages selected",
  "已选 {{count}} 页": "{{count}} pages selected",
  "已选 {{count}} 页_one": "{{count}} page selected",
  "已选 {{count}} 页_other": "{{count}} pages selected",
  "已选 <b>{{count}}</b> 页_one": "<b>{{count}}</b> page selected",
  "已选 <b>{{count}}</b> 页_other": "<b>{{count}}</b> pages selected",
  "KomaBind · 漫画打包 CBZ": "KomaBind · CBZ comic packer",
  "、": ", ",
  "话名（导出文件为「书名-话名.cbz」）": 'Chapter name (exported as "Book-Chaptername.cbz")',
  "话内页序遵循当前整本页序；保存后可在「分话」视图继续重命名、删除或单独导出。":
    "Chapter pages follow the current book page order; after saving you can rename, delete, or export each chapter from the Chapters view.",
  "仅保存": "Save only",
  "只保存分组，稍后再导出": "Save the chapter only; export later",
  "保存并导出 CBZ": "Save and export CBZ",
  "保存分组并选择保存路径导出 CBZ": "Save the chapter and choose a path to export the CBZ",
  "未选择页面，已退出分话选择": "No pages selected; left chapter selection",
  "分话选择": "Chapter selection",
  "点击勾选 · Shift 连选 · 拖动已选页整组移动":
    "Click to select · Shift for range · Drag selected pages as a group",
  "点击勾选 · Shift 连选": "Click to select · Shift for range",
  "把已选页面打包为 1 话": "Pack the selected pages as 1 chapter",
  "保存已选的 {{n}} 页为 1 话": "Save {{n}} selected pages as 1 chapter",
  "退出分话选择（Esc）": "Exit chapter selection (Esc)",
  " · {{n}} 话": " · {{n}} chapters",
  "图片展示方式": "Page display mode",
  "列表视图": "List view",
  "☰ 列表": "☰ List",
  "网格视图": "Grid view",
  "▦ 网格": "▦ Grid",
  "分话视图：按话分组查看、管理与导出": "Chapters view: group, manage, and export by chapter",
  "▤ 分话": "▤ Chapters",
  "图片缩放": "Image zoom",
  "缩小（Ctrl/⌘ + 滚轮向下）": "Zoom out (Ctrl/⌘ + scroll down)",
  "缩小": "Zoom out",
  "缩放档位": "Zoom level",
  "拖动调整图片大小（也可 Ctrl/⌘ + 滚轮）": "Drag to resize thumbnails (or Ctrl/⌘ + scroll)",
  "放大（Ctrl/⌘ + 滚轮向上）": "Zoom in (Ctrl/⌘ + scroll up)",
  "放大": "Zoom in",
  "重置为 100%": "Reset to 100%",
  "当前缩放 {{pct}}，点击重置为 100%": "Zoom {{pct}}; click to reset to 100%",
  "勾选部分页面打包为 1 话": "Select pages to pack as 1 chapter",
  "向当前任务追加图片（可多选）": "Add images to the current task (multiple allowed)",
  "添加图片": "Add images",
  "这本书还没有图片": "This book has no images yet",
  "点击下方按钮向当前任务追加图片，支持一次多选。":
    "Use the button below to add images to this task; multiple selection is supported.",
  "删除的图片可通过提示条上的「撤销」恢复。":
    'Removed images can be restored with "Undo" on the toast.',

  // ===== 页序列表 / 网格 =====
  "上移": "Move up",
  "下移": "Move down",
  "拖拽排序": "Drag to reorder",
  "双击查看大图": "Double-click to view full size",
  "重命名第 {{n}} 页": "Rename page {{n}}",
  "所属：{{name}}": "In chapter: {{name}}",
  "重命名第 {{n}} 页：{{filename}}": "Rename page {{n}}: {{filename}}",
  "删除第 {{n}} 页：{{filename}}": "Delete page {{n}}: {{filename}}",
  "删除第 {{n}} 页": "Delete page {{n}}",

  // ===== 图片查看器 / 裁剪 =====
  "仅当前页": "Current page only",
  "本话「{{name}}」": 'This chapter ("{{name}}")',
  "全部 {{n}} 页": "All pages ({{n}})",
  "图片查看器": "Image viewer",
  "加载中…": "Loading…",
  "无法加载图片": "Unable to load image",
  "裁剪操作": "Crop actions",
  "裁剪": "Crop",
  "裁剪比例": "Crop aspect ratio",
  "自由": "Free",
  "自由比例": "Free ratio",
  "锁定比例 {{label}}": "Lock aspect ratio {{label}}",
  "恢复到已应用的裁剪区域": "Restore to the applied crop region",
  "取消本次裁剪（Esc）": "Cancel this crop (Esc)",
  "应用到": "Apply to",
  "批量按相同相对区域应用到其他页面": "Apply the same relative region to other pages",
  "裁剪应用范围": "Crop scope",
  "应用裁剪（Enter）": "Apply crop (Enter)",
  "图片操作": "Image actions",
  "缩小（-）": "Zoom out (-)",
  "当前缩放比例": "Current zoom",
  "放大（+）": "Zoom in (+)",
  "适应窗口（0）": "Fit to window (0)",
  "适应": "Fit",
  "原始大小 1:1（1）": "Actual size 1:1 (1)",
  "GIF 动图暂不支持裁剪": "Cropping is not supported for animated GIFs",
  "裁剪当前页（非破坏性，不改原图）": "Crop current page (non-destructive; original file untouched)",
  "裁剪当前页": "Crop current page",
  "删除当前页（可在提示条撤销）": "Delete current page (can be undone from the toast)",
  "删除当前页": "Delete current page",
  "上一张（←）": "Previous (←)",
  "上一张": "Previous",
  "下一张（→）": "Next (→)",
  "下一张": "Next",
  "已裁剪": "Cropped",
  "拖动调整选区": "Drag to adjust the selection",

  // ===== 排序菜单 =====
  "文件名": "Filename",
  "自然排序": "Natural order",
  "修改时间": "Modified time",
  "创建时间": "Created time",
  "文件大小": "File size",
  "原始顺序": "Original order",
  "扫描时": "At scan",
  "排序方式与方向": "Sort field and direction",
  "选择排序字段": "Choose sort field",
  "排序字段": "Sort field",
  "当前正序，点击切换为倒序": "Currently ascending; click to switch to descending",
  "当前倒序，点击切换为正序": "Currently descending; click to switch to ascending",

  // ===== 设置：导航与通用 =====
  "外观": "Appearance",
  "性能": "Performance",
  "缓存": "Cache",
  "关于": "About",
  "更新": "Updates",
  "关于 KomaBind": "About KomaBind",
  "设置分类": "Settings sections",
  "浅色": "Light",
  "深色": "Dark",
  "跟随系统": "Follow system",
  "标准": "Standard",
  "紧凑": "Compact",
  "减弱": "Reduced",

  // ===== 设置：语言 =====
  "语言": "Language",
  "界面显示语言；「跟随系统」按操作系统语言自动选择，支持简体中文、繁體中文、English、日本語、한국어、Français、Deutsch、Español，切换立即生效。":
    'Display language; "Follow system" picks automatically from your OS language. Supports Simplified Chinese, Traditional Chinese, English, Japanese, Korean, French, German, and Spanish. Changes apply immediately.',
  "简体中文": "简体中文",
  "English": "English",
  "其他语言": "Other languages",
  "选择其他语言": "Choose another language",

  // ===== 设置：外观 =====
  "颜色主题": "Color theme",
  "选择界面明暗风格；「跟随系统」会随操作系统外观自动切换。":
    'Choose the interface light/dark style; "Follow system" tracks your OS appearance.',
  "纯黑深色": "Pure black dark",
  "背景纯黑、去掉蓝紫光晕，适合 OLED 屏幕；强调色保持不变。":
    "Pure black background without the violet glow, ideal for OLED screens; the accent color is unchanged.",
  "仅在实际为深色主题时生效；当前为浅色，切换到深色或系统深色后自动启用。":
    "Only applies in dark theme; currently light, it turns on automatically in dark or system dark mode.",
  "强调色": "Accent color",
  "用于按钮、选中态与悬浮入口的主色调。":
    "Primary color used for buttons, selected states, and floating actions.",
  "蓝紫": "Violet",
  "海蓝": "Ocean",
  "青绿": "Teal",
  "琥珀": "Amber",
  "玫红": "Rose",
  "朱红": "Red",
  "石墨": "Slate",
  "当前：{{label}}": "Current: {{label}}",
  "界面与动效": "Interface & motion",
  "界面密度": "Interface density",
  "紧凑模式缩小间距，同屏显示更多内容": "Compact mode tightens spacing to fit more on screen",
  "动态效果": "Motion effects",
  "减弱界面过渡与动画，降低干扰": "Reduce transitions and animations for less distraction",
  "恢复默认外观": "Restore default appearance",
  "系统颜色 · 蓝紫 · 标准密度 · 标准动效 · 纯黑关闭":
    "System color · Violet · Standard density · Standard motion · Pure black off",

  // ===== 设置：性能 =====
  "全量渲染": "Full rendering",
  "导入后立即在后台预热全部缩略图；页数不超过上限时，一次性渲染全部列表行 / 网格卡片，滚动到任意位置都直接显示、无需等待。超过上限自动改为虚拟滚动（只渲染可见区域），避免超长列表卡顿，缩略图仍会全部预热。":
    "All thumbnails are prewarmed in the background right after import. When a task has no more pages than the limit, every list row / grid card is rendered up front so scrolling is instant anywhere. Above the limit, the list switches to virtual scrolling (visible rows only) to avoid lag on very long lists; thumbnails are still all prewarmed.",
  "全量渲染上限": "Full render limit",
  "当前任务页数 ≤ 上限时全量渲染；默认 300 页，可自定义选择。":
    "Render everything when the current task has ≤ limit pages; default is 300, selectable.",
  "100 页": "100 pages",
  "300 页": "300 pages",
  "500 页": "500 pages",
  "1000 页": "1000 pages",
  "不限": "Unlimited",
  "当前：<b>不限</b>，始终一次性渲染全部页面（超长列表首次渲染可能变慢）":
    "Current: <b>Unlimited</b> — all pages are always rendered at once (first render may be slow for very long lists)",
  "当前：≤ <b>{{n}}</b> 页全量渲染，超过自动回退虚拟滚动":
    "Current: full render for ≤ <b>{{n}}</b> pages; falls back to virtual scrolling above that",

  // ===== 设置：缓存 =====
  "缩略图缓存": "Thumbnail cache",
  "列表与网格的缩略图保存在本地缓存目录（长边 512px 的 JPEG），用于加速滚动加载；超出上限后自动清理最久未使用的文件。大图查看与打包始终使用原图，清理缓存不影响任何图片与任务。":
    "List and grid thumbnails are stored in a local cache folder (JPEG, 512px on the long edge) to speed up scrolling; the least recently used files are evicted above the limit. Full-size viewing and packing always use the original images, so clearing the cache never affects your images or tasks.",
  "正在读取缓存信息…": "Reading cache info…",
  "读取缓存信息失败": "Failed to read cache info",
  "重新读取": "Reload",
  "当前占用": "Current usage",
  "缩略图数量": "Thumbnail count",
  "{{n}} 张": "{{n}} files",
  "自动清理上限": "Auto-clean limit",
  "缓存位置": "Cache location",
  "清理缩略图缓存": "Clear thumbnail cache",
  "正在清理…": "Clearing…",
  "已清理 {{size}}": "Cleared {{size}}",
  "清理失败：{{err}}": "Failed to clear: {{err}}",

  // ===== 设置：关于 =====
  "散页图片 → CBZ 漫画包 · 本地处理，不上传、免注册":
    "Loose images → CBZ comic archives · Local only, no uploads, no sign-up",
  "版本": "Version",
  "开源协议": "License",
  "项目仓库": "Repository",
  "在浏览器打开 GitHub 仓库": "Open the GitHub repository in your browser",
  "GitHub 仓库 ↗": "GitHub repository ↗",
  "技术栈": "Tech stack",
  "隐私": "Privacy",
  "完全本地处理，图片不会上传": "Fully local; images are never uploaded",
  "版本更新": "Updates",
  "检查是否有新版本 ↗": "Check for updates ↗",
  "© 2026 KomaBind · 更新记录见": "© 2026 KomaBind · Release notes:",
  "本地处理，尊重版权": "Local processing, copyright respected",
  "用户需确保输入素材拥有合法处理、修改、导出和发布权限。KomaBind 只在本机整理并打包已有图片，不提供素材、下载源或破解功能，也不会改变原素材版权归属；不得用于规避版权保护、传播违法内容或侵犯他人权益。": "You are responsible for ensuring that the images you import are legally obtained and that you have the right to process, modify, export, and publish them. KomaBind only organizes and packs existing images on your device; it provides no content, download sources, scraping, or circumvention features, and does not change the copyright ownership of your material. Do not use it to bypass copyright protection, distribute unlawful content, or infringe on others' rights.",
  "打包、裁剪、重命名与覆盖导出可能改动或替换文件，请自行备份原图。本软件按 MIT 许可「按现状」提供，不附带任何担保；本页面不构成法律意见。": "Packing, cropping, renaming, and overwriting exports may modify or replace files, so back up your originals first. KomaBind is provided \"as is\" under the MIT License without any warranty; this page does not constitute legal advice.",
  "查看完整免责声明 ↗": "Read the full disclaimer ↗",
  "在浏览器打开完整免责声明": "Open the full disclaimer in your browser",
  "第三方软件声明": "Third-party software notices",
  "感谢支持 KomaBind 的开源项目及其贡献者。": "Thanks to the open-source projects and contributors that make KomaBind possible.",
  "界面与交互": "UI and interaction",
  "图片解码与 CBZ 打包": "Image decoding and CBZ packing",
  "桌面框架与插件": "Desktop framework and plugins",
  "各项版权归其作者所有。完整声明及附加许可见随包 THIRD-PARTY-LICENSES.md 和各组件的许可证文件。": "All rights belong to their respective authors. See the bundled THIRD-PARTY-LICENSES.md and each component's license file for the full notices and additional terms.",

  // ===== 设置：更新 =====
  "当前版本 v{{version}}": "Current version v{{version}}",
  "更新会直接在应用内下载、校验签名并安装，无需手动下载安装包。":
    "Updates are downloaded, signature-verified, and installed inside the app—no manual installer download needed.",
  "检查更新": "Check for updates",
  "✓ 当前已是最新版本": "✓ You're on the latest version",
  "已是最新发布版本，无需更新。": "This is the latest released version; no update needed.",
  "发现新版本 v{{version}}": "New version v{{version}} available",
  "发布于 {{date}}": "Released on {{date}}",
  "下载完成后会自动退出并完成安装，随后自动重启应用。":
    "Once downloaded, the app will exit, finish installing, and restart automatically.",
  "下载并安装": "Download & install",
  "前往 Releases 查看 ↗": "View on Releases ↗",
  "正在安装更新…": "Installing update…",
  "正在下载 v{{version}}…": "Downloading v{{version}}…",
  "下载完成后将自动退出应用并安装，安装完成后会自动重启，请勿关闭窗口。":
    "After downloading, the app will exit and install automatically, then restart. Please keep the window open.",
  "下载完成后会自动校验签名并安装，完成后由你决定何时重启。":
    "After downloading, the signature is verified and the update is installed; you decide when to restart.",
  "✓ 更新已安装，重启后生效": "✓ Update installed; restart to apply",
  "v{{version}} 已替换当前版本，当前运行的仍是旧版本。":
    "v{{version}} has replaced the current version; the running app is still the old version.",
  "当前有 {{n}} 本任务未导出，重启会丢失这些任务及页序、分话调整。仍要立即重启吗？":
    "{{n}} tasks haven't been exported; restarting will lose them along with page order and chapter changes. Restart now?",
  "仍要重启": "Restart anyway",
  "立即重启": "Restart now",
  "重启前会再次确认，避免丢失当前任务":
    "You'll be asked to confirm before restarting so tasks aren't lost",
  "更新安装失败": "Update installation failed",
  "检查失败": "Check failed",
  "重试下载安装": "Retry download & install",
  "打开发布页手动下载 ↗": "Open release page to download manually ↗",
  "启动时及点击「检查更新」时会访问 GitHub Releases 读取版本信息；下载的更新包由内置公钥校验签名后才安装，图片始终只在本地处理。":
    'At startup and when you click "Check for updates", the app contacts GitHub Releases to read version info; downloaded updates are installed only after their signature is verified with the built-in public key. Images always stay local.',

  // ===== 更新错误与进度（lib/updater.ts） =====
  "已下载 {{size}}": "Downloaded {{size}}",
  "{{done}} / {{total}}（{{pct}}%）": "{{done}} / {{total}} ({{pct}}%)",
  "更新包签名校验失败，已取消安装。请稍后重试或前往 Releases 手动下载。":
    "Update signature verification failed; installation was canceled. Try again later or download manually from Releases.",
  "没有写入安装位置的权限。请确认应用位于「应用程序」文件夹后重试，或前往 Releases 手动下载。":
    "No permission to write to the install location. Make sure the app is in the Applications folder and try again, or download manually from Releases.",
  "暂时无法获取更新信息：服务端未提供有效的更新清单。请稍后重试，或前往 Releases 手动下载。":
    "Unable to get update info: the server didn't provide a valid update manifest. Try again later or download manually from Releases.",
  "无法获取更新，请检查网络连接后重试。":
    "Unable to check for updates. Check your network connection and try again.",
  "更新包解压失败，请重试或前往 Releases 手动下载。":
    "Failed to extract the update package. Try again or download manually from Releases.",
  "更新失败：{{detail}}": "Update failed: {{detail}}",
  "更新失败，请稍后重试。": "Update failed. Please try again later.",

  // ===== 应用主流程（App.tsx）与提示条 =====
  "松开以导入": "Release to import",
  "文件夹按「扫描文件夹」处理，图片将新建任务":
    "Folders are scanned as a library; images create a new task",
  "松开以扫描文件夹": "Release to scan folder",
  "每个第一层子目录自动成为一本，批量打包":
    "Each top-level subfolder becomes one book, ready for batch packing",
  "松开以创建任务": "Release to create a task",
  "把图片合并为一本，松开后可确认任务名":
    "Images are merged into one book; you can confirm the title after releasing",
  "仅支持文件夹或图片": "Only folders or images are supported",
  "支持 jpg / png / webp / gif / bmp 图片，拖入文件夹则扫描整库":
    "Supports jpg / png / webp / gif / bmp images; drop a folder to scan a whole library",
  "更新已安装，重启应用后生效": "Update installed. Restart the app to apply.",
  "查看更新": "View update",
  "该目录下没有找到可打包的图片": "No packable images were found in this folder",
  "扫描完成，新增 {{n}} 本": "Scan complete: {{n}} books added",
  "选择漫画根目录（每个子目录 = 一本）": "Select the comic root folder (each subfolder = one book)",
  "新建任务": "New task",
  "文件夹名称": "folder name",
  "文件夹：{{dir}}": "Folder: {{dir}}",
  "选择要创建任务的文件夹": "Select a folder to create a task",
  "第一张图片名称": "first image name",
  "图片名称": "image name",
  "图片：{{name}}": "Image: {{name}}",
  "已选 {{n}} 张图片（首张：{{name}}）": "{{n}} images selected (first: {{name}})",
  "选择图片（可多选，第一张的名称作为默认任务名）":
    "Select images (multiple allowed; the first image name becomes the default task title)",
  "选择要添加的漫画图片（可多选）": "Select comic images to add (multiple allowed)",
  "正在处理中，请稍候再拖入": "Still working, please drop again in a moment",
  "请先关闭设置窗口再拖入": "Close the settings window before dropping files",
  "仅支持拖入文件夹或图片（jpg / png / webp / gif / bmp）":
    "Only folders or images (jpg / png / webp / gif / bmp) can be dropped",
  "已创建「{{title}}」，共 {{n}} 页": 'Created "{{title}}" ({{n}} pages)',
  "已重命名为「{{name}}」": 'Renamed to "{{name}}"',
  "已移除「{{name}}」{{hint}}": 'Removed "{{name}}"{{hint}}',
  "，原「{{names}}」已无页面自动移除":
    '; the original "{{names}}" was removed automatically because it has no pages left',
  "，「{{names}}」已无页面自动移除":
    '; "{{names}}" was removed automatically because it has no pages left',
  "，裁剪区域没有变化": ", crop region unchanged",
  "GIF 动图暂不支持裁剪，未做改动":
    "Cropping is not supported for animated GIFs; nothing was changed",
  "裁剪区域没有变化": "The crop region is unchanged",
  "已裁剪「{{name}}」": 'Cropped "{{name}}"',
  "已按相同区域裁剪 {{n}} 页": "Cropped {{n}} pages with the same region",
  "已恢复原图「{{name}}」": 'Restored original "{{name}}"',
  "已恢复 {{n}} 页为未裁剪": "Restored {{n}} pages to uncropped",
  "{{base}}，跳过 {{n}} 个 GIF": "{{base}} (skipped {{n}} GIFs)",
  "所选图片已全部在页序中，已跳过重复":
    "All selected images are already in the page list; duplicates skipped",
  "已添加 {{n}} 页（跳过 {{dups}} 页重复图片）":
    "Added {{n}} pages (skipped {{dups}} duplicate images)",
  "已添加 {{n}} 页": "Added {{n}} pages",
  "已导出：{{path}}": "Exported: {{path}}",
  "选择批量输出目录": "Select the batch output folder",
  "（已分话任务按话拆分，未分组页已另存）":
    " (chaptered tasks exported per chapter; unassigned pages saved separately)",
  "（已分话任务按话拆分，{{n}} 页未分组未导出）":
    " (chaptered tasks exported per chapter; {{n}} unassigned pages not exported)",
  "（已分话任务按话拆分）": " (chaptered tasks exported per chapter)",
  "批量导出完成，共 {{n}} 个 CBZ{{tail}} → {{dir}}":
    "Batch export complete: {{n}} CBZ files{{tail}} → {{dir}}",
  "批量导出完成，共 {{n}} 本 → {{dir}}": "Batch export complete: {{n}} books → {{dir}}",
  "「{{chapter}}」没有页面，无法导出": '"{{chapter}}" has no pages to export',
  "已导出「{{chapter}}」：{{path}}": 'Exported "{{chapter}}": {{path}}',
  "已创建「{{name}}」（{{n}} 页）": 'Created "{{name}}" ({{n}} pages)',
  "查看分话": "View chapters",
  "已将 {{n}} 页移入「{{name}}」": 'Moved {{n}} pages into "{{name}}"',
  "已将 {{n}} 页移出话，变为未分组": "Moved {{n}} pages out of chapters to Unassigned",
  "已删除「{{name}}」，{{n}} 页已变为未分组":
    'Deleted "{{name}}"; {{n}} pages are now unassigned',
  "还没有可分话导出的页面，请先选择页面打包为 1 话":
    "No pages to export by chapter yet. Select pages and pack them into a chapter first.",
  "选择分话输出目录": "Select the chapter output folder",
  "已导出 {{chapters}} 话 + 未分组（{{pages}} 页），共 {{files}} 个 CBZ → {{dir}}":
    "Exported {{chapters}} chapters + Unassigned ({{pages}} pages): {{files}} CBZ files → {{dir}}",
  "已导出 {{chapters}} 话 → {{dir}}（另有 {{pages}} 页未分话，未导出）":
    "Exported {{chapters}} chapters → {{dir}} ({{pages}} unassigned pages were not exported)",
  "已导出 {{chapters}} 话 → {{dir}}": "Exported {{chapters}} chapters → {{dir}}",
  "发现新版本 <b>v{{version}}</b>，可在应用内直接更新":
    "New version <b>v{{version}}</b> is available — update directly in the app",
  "关闭更新提示": "Dismiss update notice",
  "设置（有新版本可用）": "Settings (update available)",
  "设置，有新版本可用": "Settings, update available",
  "共 <b>{{books}}</b> 本 · <b>{{pages}}</b> 页":
    "<b>{{books}}</b> books · <b>{{pages}}</b> pages",
  "批量打包全部": "Pack all",
  "整本打包": "Pack whole book",
  "忽略分话，把当前任务的全部页面整本打包为一个 CBZ":
    "Ignore chapters and pack all pages of this task as one CBZ",
  "按话分别导出为 CBZ（如有未分组页会先确认）":
    "Export each chapter as a CBZ (unassigned pages will be confirmed first)",
  "导出全部话（{{n}} 话）": "Export all chapters ({{n}})",
  "打包当前为 CBZ": "Pack current as CBZ",
  "「{{title}}」已分 {{chapters}} 话，另有 {{pages}} 页未分组，按话导出时不会包含在这些话中。":
    '"{{title}}" has {{chapters}} chapters and {{pages}} unassigned pages; unassigned pages will not be included when exporting by chapter.',
  "每话输出为「书名-话名.cbz」；也可将未分组页另存为「{{stem}}-未分组.cbz」。之后仍可用底部「整本打包」导出全部页面。":
    'Each chapter is saved as "Book-Chaptername.cbz"; unassigned pages can also be saved separately as "{{stem}}-Unassigned.cbz". You can still use "Pack whole book" at the bottom to export all pages later.',
  "仅导出分话": "Export chapters only",
  "未分组另存": "Save unassigned too",
  "其中 {{books}} 本已分话的任务共有 {{pages}} 页未分组，按话导出时不会包含；未分话的任务仍整本输出。":
    "{{books}} chaptered tasks have {{pages}} unassigned pages in total, which are excluded when exporting by chapter; tasks without chapters are still packed as whole books.",
  "已分话任务每话输出「书名-话名.cbz」；选择另存后，每本含未分组页的书会额外输出「书名-未分组.cbz」。":
    'Chaptered tasks output "Book-Chaptername.cbz" per chapter; if you choose to save them, each book with unassigned pages also outputs "Book-Unassigned.cbz".',
  "忽略未分组页": "Ignore unassigned pages",
  "未分组页一并另存": "Save unassigned pages too",

  // ===== 原生对话框（api.ts / Rust 默认标题与过滤器） =====
  "保存 CBZ": "Save CBZ",
  "漫画图片": "Comic images",
  "CBZ 漫画包": "CBZ archive",
  "选择图片（可多选）": "Select images (multiple allowed)",

  // ===== 默认话名与后端错误提示（backend.ts 模板） =====
  "第 {{n}} 话": "Chapter {{n}}",
  "操作失败，请稍后重试。": "Operation failed. Please try again.",
  "无法解析路径 {{path}}：{{err}}": "Failed to resolve path {{path}}: {{err}}",
  "未授权的路径：{{path}}": "Unauthorized path: {{path}}",
  "裁剪区域参数无效": "Invalid crop region",
  "裁剪区域必须位于图片范围内": "Crop region must be within the image bounds",
  "裁剪区域不能超出图片边界": "Crop region cannot extend beyond image bounds",
  "图片尺寸无效": "Invalid image dimensions",
  "裁剪区域过小（至少 {{min}}×{{min}} 像素）": "Crop region is too small (minimum {{min}}×{{min}} pixels)",
  "打开图片失败：{{err}}": "Failed to open image: {{err}}",
  "识别图片格式失败：{{err}}": "Failed to detect image format: {{err}}",
  "读取图片信息失败：{{err}}": "Failed to read image metadata: {{err}}",
  "解码图片失败：{{err}}": "Failed to decode image: {{err}}",
  "编码 JPEG 失败：{{err}}": "Failed to encode JPEG: {{err}}",
  "编码 PNG 失败：{{err}}": "Failed to encode PNG: {{err}}",
  "编码 WebP 失败：{{err}}": "Failed to encode WebP: {{err}}",
  "编码 BMP 失败：{{err}}": "Failed to encode BMP: {{err}}",
  "该图片格式暂不支持裁剪：{{fmt}}": "Cropping is not supported for this image format: {{fmt}}",
  "无法解析所选目录：{{err}}": "Failed to resolve the selected folder: {{err}}",
  "无法解析所选图片：{{err}}": "Failed to resolve the selected image: {{err}}",
  "无法解析保存路径：{{err}}": "Failed to resolve the save path: {{err}}",
  "授权读取所选目录失败：{{err}}": "Failed to grant read access to the selected folder: {{err}}",
  "授权读取所选图片失败：{{err}}": "Failed to grant read access to the selected image: {{err}}",
  "授权读取重命名后的图片失败：{{err}}": "Failed to grant read access to the renamed image: {{err}}",
  "输出文件必须以 .cbz 结尾：{{path}}": "Output file must end with .cbz: {{path}}",
  "缩略图任务执行失败：{{err}}": "Thumbnail task failed: {{err}}",
  "读取缓存统计失败：{{err}}": "Failed to read cache statistics: {{err}}",
  "清理缓存任务执行失败：{{err}}": "Failed to clear thumbnail cache: {{err}}",
  "登记拖入路径失败：{{err}}": "Failed to register dropped path: {{err}}",
  "授权缩略图缓存目录失败：{{err}}": "Failed to authorize thumbnail cache folder: {{err}}",
  "写入 ComicInfo.xml 失败：{{err}}": "Failed to write ComicInfo.xml: {{err}}",
  "写入 {{name}} 失败：{{err}}": "Failed to write {{name}}: {{err}}",
  "裁剪 {{name}} 失败：{{err}}": "Failed to crop {{name}}: {{err}}",
  "打开图片失败 {{path}}：{{err}}": "Failed to open image {{path}}: {{err}}",
  "复制图片失败：{{err}}": "Failed to copy image data: {{err}}",
  "完成 ZIP 失败：{{err}}": "Failed to finalize ZIP: {{err}}",
  "「{{name}}」没有图片，无法打包": "\"{{name}}\" has no images to pack",
  "创建输出目录失败 {{path}}：{{err}}": "Failed to create output folder {{path}}: {{err}}",
  "创建临时输出文件失败 {{path}}：{{err}}": "Failed to create temporary output file {{path}}: {{err}}",
  "保存输出文件失败 {{path}}：{{err}}": "Failed to save output file {{path}}: {{err}}",
  "创建输出目录失败：{{err}}": "Failed to create output folder: {{err}}",
  "不是目录：{{path}}": "Not a folder: {{path}}",
  "未选择任何图片或文件夹": "No images or folders selected",
  "所选内容里没有可打包的图片": "No packable images were found in the selection",
  "不支持的排序方式：{{key}}": "Unsupported sort method: {{key}}",
  "文件不存在：{{path}}": "File not found: {{path}}",
  "文件名不能为空": "Filename cannot be empty",
  "文件名不合法": "Invalid filename",
  "文件名包含非法字符（/ \\ : * ? \" < > |）": "Filename contains illegal characters (/ \\ : * ? \" < > |)",
  "文件名不能以空格或点结尾": "Filename cannot end with a space or a dot",
  "文件名是系统保留名（如 CON、NUL），请更换：{{name}}": "Filename is a reserved system name (e.g. CON, NUL); please choose another: {{name}}",
  "无法获取文件所在目录": "Unable to determine the file's parent folder",
  "同名文件已存在：{{name}}": "A file with the same name already exists: {{name}}",
  "重命名失败：{{err}}": "Rename failed: {{err}}",
  "没有可打包的图片": "No images to pack",
  "获取应用缓存目录失败：{{err}}": "Failed to get the app cache directory: {{err}}",
  "创建缓存目录失败：{{err}}": "Failed to create cache directory: {{err}}",
  "创建临时缩略图失败：{{err}}": "Failed to create temporary thumbnail file: {{err}}",
  "编码缩略图失败：{{err}}": "Failed to encode thumbnail: {{err}}",
  "写入缩略图失败：{{err}}": "Failed to write thumbnail: {{err}}",
  "保存缩略图失败：{{err}}": "Failed to save thumbnail: {{err}}",
  "读取缓存目录失败：{{err}}": "Failed to read cache directory: {{err}}",
  "删除缓存文件失败：{{err}}": "Failed to delete cache file: {{err}}",
  "欢迎使用 KomaBind": "Welcome to KomaBind",
  "KomaBind 是由开源社区驱动的免费工具，所有功能均可免费使用。你可以自由转载与分享本软件，但请勿将其收费出售。所有图片与数据均在你的设备本地处理，不会上传到任何服务器。":
    "KomaBind is a free tool driven by its open-source community, and every feature is free to use. You are welcome to redistribute and share this software, but please do not sell it. All images and data are processed locally on your device and are never uploaded to any server.",
  "问题反馈与交流": "Feedback & discussion",
  "本地处理，不上传你的素材": "Processed locally — your files are never uploaded",
  "进入应用": "Get started",
  "请先进入应用再拖入文件": 'Click "Get started" before dropping files',

  // ===== 退出确认与系统托盘 =====
  "退出 KomaBind？": "Quit KomaBind?",
  "仍有 {{n}} 个任务尚未打包，退出后将丢失未保存的页序、裁剪与分话编辑。":
    "{{n}} tasks have not been packed yet. Quitting will discard unsaved page order, crop, and chapter edits.",
  "选择「最小化到托盘」可保留当前任务，点击托盘图标即可恢复。":
    'Choose "Minimize to tray" to keep your tasks; click the tray icon to restore the window.',
  "记住我的选择": "Remember my choice",
  "最小化到托盘": "Minimize to tray",
  "退出应用": "Quit application",
  "已最小化到托盘，点击托盘图标可恢复": "Minimized to tray — click the tray icon to restore",
  "正在处理中，请等待完成后再退出":
    "Processing — please wait until it finishes before quitting",
  "显示主窗口": "Show Main Window",
  "退出 KomaBind": "Quit KomaBind",
  "主窗口不存在": "Main window not found",
  "隐藏主窗口失败：{{err}}": "Failed to hide the main window: {{err}}",
  "创建托盘菜单项失败：{{err}}": "Failed to create a tray menu item: {{err}}",
  "创建托盘菜单失败：{{err}}": "Failed to create the tray menu: {{err}}",
  "托盘图标不存在": "Tray icon not found",
  "更新托盘菜单失败：{{err}}": "Failed to update the tray menu: {{err}}",
  "创建系统托盘失败：{{err}}": "Failed to create the system tray: {{err}}",

  // ===== 设置 · 常规 =====
  "常规": "General",
  "关闭主窗口时": "When closing the main window",
  "选择点击关闭、按 Esc 或退出应用时的默认行为；在退出确认弹窗中勾选「记住我的选择」也会同步更新此项。":
    'Choose the default behavior when clicking close, pressing Esc, or quitting; ticking "Remember my choice" in the quit confirmation also updates this setting.',
  "默认关闭行为": "Default close behavior",
  "有未打包任务时按此设置执行；「每次询问」会在退出前弹出确认。":
    'Applies when there are unpacked tasks; "Ask every time" shows a confirmation before quitting.',
  "每次询问": "Ask every time",
  "直接退出": "Quit directly",
  "系统托盘": "System tray",
  "选择「最小化到托盘」后，应用会隐藏到系统托盘（Windows 通知区域 / macOS 菜单栏）并保留当前任务；点击托盘图标恢复窗口，右键菜单可退出。":
    'With "Minimize to tray" selected, the app hides to the system tray (Windows notification area / macOS menu bar) and keeps your tasks; click the tray icon to restore the window, or right-click the icon to quit.',

  // ===== 分话视图增强 / 更多选项 =====
  "前往设置": "Open settings",
  "更多选项": "More options",
  "分话视图": "Chapters view",
  "分话视图大图翻页范围": "Page-turning range in the chapters view viewer",
  "整本页序": "Whole-book page order",
  "仅当前组内": "Current group only",
  "双击分话视图中的缩略图打开大图后，←/→ 翻页的范围。「整本页序」与网格/列表一致；「仅当前组内」只在本话或未分组内翻页。":
    'Range for ←/→ page turning after double-clicking a thumbnail in chapters view. "Whole-book page order" matches grid/list view; "Current group only" stays within the current chapter or unassigned pages.',
  "整本页序：按整本书从第一页翻到最后一页；仅当前组内：翻到本话或未分组边界即停止。":
    "Whole-book page order: turn from the first to the last page of the book; Current group only: stop at the boundary of the current chapter or unassigned pages.",
  "分话视图查看大图的翻页范围可在「设置 → 更多选项」中调整":
    "The page-turning range for the chapters view enlarged viewer can be changed in Settings → More options",
  "{{name}}（双击查看大图，拖动可排序或移动归属）":
    "{{name}} (double-click to view enlarged; drag to reorder or move)",
  "拖到此处新建一话": "Drop here to create a chapter",
  "也可在「未分组」上悬停片刻触发新建":
    'You can also hover over "Unassigned" briefly to create one',
  "松开新建「{{name}}」": 'Release to create "{{name}}"',
  "松开移入目标话、调整顺序或新建一话":
    "Release to move into a chapter, reorder, or create a new chapter",
  "程序文件已被删除": "Application files were removed",
  "KomaBind 的程序文件已被删除或移走，应用即将自动退出。当前未保存的任务与编辑将丢失；如需继续使用，请重新安装 KomaBind。": "KomaBind's application files have been deleted or moved, so the app will quit automatically. Unsaved tasks and edits will be lost. Reinstall KomaBind to keep using it.",
  "立即退出": "Quit now",
  "{{n}} 秒后自动退出": "Quitting automatically in {{n}}s",
  "已新建空话「{{name}}」": "Created empty chapter \"{{name}}\"",
  "已删除空话「{{name}}」": "Deleted empty chapter \"{{name}}\"",
  "新建空话并进入改名，随后可把页面拖进去": "Create an empty chapter and name it; you can then drag pages into it",
  "新建话": "New chapter",
  "未分组操作": "Unassigned actions",
  "新建空话": "New empty chapter",
  "也可以把缩略图直接拖到这里新建一话。": "You can also drag a thumbnail right here to create a chapter.",
  "拖入此处即可新建一话": "Drop here to create a chapter",
  "已悬停确认 · 松开移入「{{name}}」": "Hover confirmed · Release to move into \"{{name}}\"",
  "停留片刻即可新建一话": "Hold briefly to create a chapter",
  "立即更新": "Update now",
  "稍后": "Later",
  "后台下载": "Download in background",
  "查看更新详情": "View update details",
  "添加到话": "Add to chapter",
  "移出话（变为未分组）": "Remove from chapter",
  "新建话并移入": "New chapter with this page",
  "新建话并移入 {{n}} 页": "New chapter with {{n}} pages",
  "页面操作": "Page actions",
  "分话操作": "Chapter actions",
  "没有可添加的话": "No chapter to add to",
};
