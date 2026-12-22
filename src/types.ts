// 与 Rust 端 serde(camelCase) 对应的类型定义。

export type ReadingDirection = "LeftToRight" | "RightToLeft";

export interface PageImage {
  path: string;
  filename: string;
  /** 前端记录：收集时的原始序号，用于「原始顺序」排序（不参与后端持久化）。 */
  origIndex?: number;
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
