// 与 Rust 端 serde(camelCase) 对应的类型定义。

export type ReadingDirection = "LeftToRight" | "RightToLeft";

/** 非破坏性裁剪区域：以摆正后原图宽高的 0–1 相对比例表示（不写回原图）。 */
export interface CropRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PageImage {
  path: string;
  filename: string;
  /** 非破坏性裁剪区域；缩略图、预览与导出 CBZ 时生效，撤销可恢复。 */
  crop?: CropRect;
  /** 前端记录：收集时的原始序号，用于「原始顺序」排序（不参与后端持久化）。 */
  origIndex?: number;
}

/** 书内的一话（章节）：只保存归属页面的路径集合，页序/导出顺序一律以整本页序为准。 */
export interface Chapter {
  id: string;
  name: string;
  /** 归属本话的页面路径（同一页最多属于一个话，不存在于任务页序中的路径应被清理） */
  paths: string[];
  /**
   * 话名是否仍为系统默认名（由系统自动命名且用户未手动改名）。
   * 仅该标记为 true 的话会在拖拽排序后被自动重新编号；手动改名后清除。
   */
  autoName?: boolean;
  /**
   * 是否启用序号前缀：为 true 时展示名按当前列表顺序拼成「1. 原名」，
   * 仅影响展示与导出，不改动 name；排序/增删话后序号自动跟随位置更新。
   */
  numbered?: boolean;
}

export interface ComicTask {
  id: string;
  title: string;
  author: string;
  series: string;
  volume: string;
  readingDirection: ReadingDirection;
  pages: PageImage[];
  sourceDir: string | null;
  /** 分话分组（仅前端内存态，不参与后端打包数据的序列化） */
  chapters: Chapter[];
  /**
   * 从 CBZ 导入时的原 CBZ 文件路径（仅前端内存态，后端序列化会忽略该字段）。
   * 存在时任务可「覆盖原 CBZ」：按当前页序与打包选项写回原文件。
   */
  sourceCbz?: string;
}

export interface PackOptions {
  padZeroes: boolean;
  writeComicinfo: boolean;
}

export interface PackResult {
  taskId: string;
  title: string;
  outputPath: string;
  pageCount: number;
}
