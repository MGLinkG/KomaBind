import { useEffect, useState, useSyncExternalStore } from "react";
import { convertFileSrc } from "@tauri-apps/api/core";
import { cropKey } from "./crop";
import { getThumbnail } from "./api";
import type { CropRect } from "@/types";

// ===== 缩略图加载调度 =====
// 1. 并发上限 6：预热与滚动时不会同时向 Rust 塞入几十个大图解码任务；
// 2. 同一路径（含同一裁剪区域）去重：列表 / 网格 / 预热共享同一个请求；
// 3. 完成后记住 asset URL：预热完成或滚回来直接同步命中，不重复 invoke、不闪占位；
// 4. 预热按页序 FIFO 进行；进入视口的页由 prioritizeThumbnail 插到队首优先生成；
// 5. 预热任务不因组件卸载而取消，覆盖当前任务的全部页面；
// 6. 清理缓存后递增 generation，让仍挂载的缩略图自动重新请求，并重启当前预热。
// 7. 非破坏性裁剪：请求身份 = 路径 + 裁剪签名，裁剪前后各自缓存、互不串图。

const MAX_CONCURRENT = 6;
/** 记住的 URL 上限（FIFO 淘汰）；每条只是短字符串，2 万条约 1MB 左右。 */
const MAX_REMEMBERED = 20000;

/** 缩略图请求目标（可选附裁剪区域）。 */
export interface ThumbTarget {
  path: string;
  crop?: CropRect;
}
export type ThumbTargetInput = string | ThumbTarget;

function targetOf(input: ThumbTargetInput): ThumbTarget {
  return typeof input === "string" ? { path: input } : input;
}

/** 请求身份：无裁剪时就是路径；有裁剪时附加裁剪签名。 */
function identityOf(path: string, crop?: CropRect | null): string {
  const k = cropKey(crop ?? undefined);
  return k ? `${path}\u0001${k}` : path;
}

interface Job {
  key: string;
  /** 记忆缓存身份（路径 + 裁剪签名） */
  id: string;
  path: string;
  crop?: CropRect;
  gen: number;
  /** 交互订阅者数量（Thumb 挂载时 +1） */
  waiters: number;
  /** 预热持有数（prewarmThumbnails 拥有时 > 0） */
  pins: number;
  started: boolean;
  promise: Promise<string>;
  resolve: (url: string) => void;
}

let generation = 0;
let running = 0;
const resolved = new Map<string, string>();
const jobs = new Map<string, Job>();
const queue: Job[] = [];
const listeners = new Set<() => void>();

function remember(id: string, url: string) {
  resolved.delete(id);
  resolved.set(id, url);
  if (resolved.size > MAX_REMEMBERED) {
    const oldest = resolved.keys().next().value;
    if (oldest !== undefined) resolved.delete(oldest);
  }
}

function createJob(target: ThumbTarget, priority: boolean): Job {
  const gen = generation;
  const id = identityOf(target.path, target.crop);
  const key = `${gen}\u0000${id}`;
  let resolveFn!: (url: string) => void;
  const promise = new Promise<string>((resolve) => {
    resolveFn = resolve;
  });
  const job: Job = {
    key,
    id,
    path: target.path,
    crop: target.crop,
    gen,
    waiters: 0,
    pins: 0,
    started: false,
    promise,
    resolve: resolveFn,
  };
  jobs.set(key, job);
  if (priority) queue.unshift(job);
  else queue.push(job);
  return job;
}

function pump() {
  while (running < MAX_CONCURRENT && queue.length > 0) {
    const job = queue.shift()!;
    // 排队期间既无订阅者也无预热持有 → 直接丢弃
    if (job.waiters <= 0 && job.pins <= 0 && !job.started) {
      if (jobs.get(job.key) === job) jobs.delete(job.key);
      continue;
    }
    job.started = true;
    running += 1;
    (job.crop ? getThumbnail(job.path, job.crop) : getThumbnail(job.path))
      .then((thumbPath) => {
        if (job.gen !== generation) {
          // 缓存在其间被清理，旧结果作废（订阅者已因失效通知重新请求）
          job.resolve("");
          return;
        }
        const url = convertFileSrc(thumbPath);
        remember(job.id, url);
        job.resolve(url);
      })
      .catch(() => {
        // 缩略图生成失败（损坏 / 不支持格式）时回退原图，至少能显示出来
        const url = convertFileSrc(job.path);
        if (job.gen === generation) remember(job.id, url);
        job.resolve(url);
      })
      .finally(() => {
        running -= 1;
        if (jobs.get(job.key) === job) jobs.delete(job.key);
        pump();
      });
  }
}

export interface ThumbRequest {
  promise: Promise<string>;
  /** 组件卸载时调用：释放等待者，尚未开始的排队任务会被移除。 */
  cancel: () => void;
}

/** 请求某个路径（可带裁剪区域）的缩略图 URL（同步命中记忆缓存时立即完成）。 */
export function requestThumbnail(path: string, crop?: CropRect | null): ThumbRequest {
  const id = identityOf(path, crop);
  const cached = resolved.get(id);
  if (cached) {
    // 刷新 FIFO 顺序
    resolved.delete(id);
    resolved.set(id, cached);
    return { promise: Promise.resolve(cached), cancel: () => {} };
  }
  const key = `${generation}\u0000${id}`;
  let job = jobs.get(key);
  if (!job) {
    // 新请求按 FIFO 追加，保持队列与页序一致；
    // 进入视口的页由 prioritizeThumbnail 单独插队。
    job = createJob({ path, crop: crop ?? undefined }, false);
  }
  job.waiters += 1;
  let cancelled = false;
  const target = job;
  pump();
  return {
    promise: target.promise,
    cancel: () => {
      if (cancelled) return;
      cancelled = true;
      target.waiters -= 1;
      if (target.waiters <= 0 && target.pins <= 0 && !target.started) {
        const idx = queue.indexOf(target);
        if (idx >= 0) queue.splice(idx, 1);
        if (jobs.get(target.key) === target) jobs.delete(target.key);
      }
    },
  };
}

/** 同步读取已解析的缩略图 URL（无则返回 null）。 */
export function peekThumbnail(path: string, crop?: CropRect | null): string | null {
  return resolved.get(identityOf(path, crop)) ?? null;
}

/**
 * 把某个尚未开始的缩略图任务插到队首（视口内页面优先）。
 * 已开始、已完成或不在队列中的路径直接忽略。
 */
export function prioritizeThumbnail(path: string, crop?: CropRect | null): void {
  const id = identityOf(path, crop);
  if (resolved.has(id)) return;
  const job = jobs.get(`${generation}\u0000${id}`);
  if (!job || job.started) return;
  const idx = queue.indexOf(job);
  if (idx < 0) return;
  if (idx > 0) {
    queue.splice(idx, 1);
    queue.unshift(job);
  }
  pump();
}

// ===== 全量预热 =====

export interface PrewarmProgress {
  total: number;
  done: number;
  running: boolean;
}

const IDLE_PROGRESS: PrewarmProgress = { total: 0, done: 0, running: false };
let prewarmState: PrewarmProgress = IDLE_PROGRESS;
const prewarmListeners = new Set<() => void>();
let activePrewarm: { jobs: Job[]; items: ThumbTarget[]; cancelled: boolean } | null = null;

function setPrewarmState(next: PrewarmProgress) {
  prewarmState = next;
  for (const listener of prewarmListeners) listener();
}

function releasePins(pinnedJobs: Job[]) {
  for (const job of pinnedJobs) {
    job.pins = Math.max(0, job.pins - 1);
    if (job.pins <= 0 && job.waiters <= 0 && !job.started) {
      const idx = queue.indexOf(job);
      if (idx >= 0) queue.splice(idx, 1);
      if (jobs.get(job.key) === job) jobs.delete(job.key);
    }
  }
}

/** 取消当前预热：尚未开始的预热任务移出队列，已开始的会自然完成并写入缓存。 */
export function cancelPrewarm() {
  const ap = activePrewarm;
  if (!ap) return;
  activePrewarm = null;
  ap.cancelled = true;
  releasePins(ap.jobs);
  if (prewarmState.running || prewarmState.total > 0) setPrewarmState(IDLE_PROGRESS);
}

/**
 * 全量预热：为给定页面（路径 + 裁剪区域）预先请求缩略图（写入磁盘缓存并记住 URL），
 * 不依赖组件挂载，导入后立即开始，滚动到任意页都能直接显示。会先取消上一次预热。
 */
export function prewarmThumbnails(inputs: ThumbTargetInput[]): void {
  cancelPrewarm();
  const seen = new Set<string>();
  const unique: ThumbTarget[] = [];
  for (const input of inputs) {
    const target = targetOf(input);
    if (!target.path) continue;
    const id = identityOf(target.path, target.crop);
    if (seen.has(id)) continue;
    seen.add(id);
    unique.push(target);
  }
  const pending: ThumbTarget[] = [];
  let done = 0;
  for (const target of unique) {
    if (resolved.has(identityOf(target.path, target.crop))) done += 1;
    else pending.push(target);
  }
  const total = unique.length;
  if (pending.length === 0) {
    if (total > 0) setPrewarmState({ total, done: total, running: false });
    return;
  }
  const totalCount = total;
  const ap: { jobs: Job[]; items: ThumbTarget[]; cancelled: boolean } = {
    jobs: [],
    items: unique,
    cancelled: false,
  };
  activePrewarm = ap;
  setPrewarmState({ total: totalCount, done, running: true });
  for (const target of pending) {
    const key = `${generation}\u0000${identityOf(target.path, target.crop)}`;
    let job = jobs.get(key);
    if (!job) job = createJob(target, false);
    job.pins += 1;
    ap.jobs.push(job);
    job.promise.then(() => {
      if (ap.cancelled) return;
      done += 1;
      const finished = done >= totalCount;
      if (finished && activePrewarm === ap) activePrewarm = null;
      setPrewarmState({
        total: totalCount,
        done: Math.min(done, totalCount),
        running: !finished,
      });
    });
  }
  pump();
}

function subscribePrewarm(listener: () => void) {
  prewarmListeners.add(listener);
  return () => {
    prewarmListeners.delete(listener);
  };
}

export function getPrewarmProgress(): PrewarmProgress {
  return prewarmState;
}

/** 订阅全量预热进度（供工具条轻量进度指示使用）。 */
export function usePrewarmProgress(): PrewarmProgress {
  return useSyncExternalStore(subscribePrewarm, getPrewarmProgress, getPrewarmProgress);
}

/** 缓存被清理后调用：清空记忆并通知所有挂载中的缩略图重新请求，同时重启当前预热。 */
export function invalidateThumbnails() {
  const items = activePrewarm?.items ?? [];
  cancelPrewarm();
  generation += 1;
  resolved.clear();
  for (const job of queue) jobs.delete(job.key);
  queue.length = 0;
  for (const listener of listeners) listener();
  if (items.length > 0) prewarmThumbnails(items);
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot() {
  return generation;
}

/** 缩略图 URL Hook：首帧命中缓存则同步返回，否则返回 null 并排队生成。 */
export function useThumbnailSrc(path: string, crop?: CropRect | null): string | null {
  const gen = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  const sig = cropKey(crop);
  const [src, setSrc] = useState<string | null>(() => peekThumbnail(path, crop));

  useEffect(() => {
    const cached = peekThumbnail(path, crop);
    if (cached) {
      setSrc(cached);
      return;
    }
    setSrc(null);
    let alive = true;
    const req = requestThumbnail(path, crop);
    req.promise.then((url) => {
      if (alive && url) setSrc(url);
    });
    return () => {
      alive = false;
      req.cancel();
    };
    // sig 覆盖 crop 的内容变化；crop 对象本身每次可能是新引用
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, sig, gen]);

  return src;
}
