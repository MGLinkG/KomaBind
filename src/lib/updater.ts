/**
 * 应用内更新：封装 Tauri updater / process 插件。
 * - 版本比较、下载、签名校验与安装由 Rust 侧插件完成；
 * - 这里负责检查 / 下载 / 已下载待安装 / 安装中 / 已安装待重启状态机，
 *   下载完成后不自动退出，由用户准备好后点击重启安装（保存任务与落盘由 App 层负责）。
 */
import { useCallback, useRef, useState } from "react";
import { check, type Update } from "@tauri-apps/plugin-updater";
import { relaunch } from "@tauri-apps/plugin-process";
import { translate as tr } from "@/i18n";

/** 新版本信息（用于展示版本号、发布日期与更新说明）。 */
export interface UpdateInfo {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

/** 更新失败所处的阶段：决定错误弹窗 / 设置页的主重试按钮。 */
export type UpdateErrorStage = "download" | "install" | "relaunch";

export type UpdateState =
  | { status: "idle" }
  | { status: "checking" }
  | { status: "uptodate" }
  | { status: "available"; info: UpdateInfo }
  | {
      status: "downloading";
      info: UpdateInfo;
      downloaded: number;
      total?: number;
    }
  /** 更新包已下载并校验完成，等待用户点击「重启并安装」；期间可继续处理任务。 */
  | { status: "downloaded"; info: UpdateInfo }
  /** 已开始安装（Windows 会随即退出并由安装器重启；macOS 替换应用包后自动重启）。 */
  | { status: "installing"; info: UpdateInfo }
  /** macOS 安装完成但自动重启失败时的兜底状态，可手动重试重启。 */
  | { status: "ready"; info: UpdateInfo }
  | {
      status: "error";
      message: string;
      info?: UpdateInfo;
      /** 带 info 时为失败阶段；缺省按下载失败处理。 */
      stage?: UpdateErrorStage;
    };

/** 启动更新提示流程：未触发 / 待展示 / 已关闭（本次启动不再弹出）。 */
export type StartupPromptFlow = "none" | "prompting" | "dismissed";

/** 启动自动检查：正式版每次启动运行一次，开发模式跳过以免干扰开发。 */
export function shouldAutoCheckUpdates(isDev: boolean): boolean {
  return !isDev;
}

/**
 * 启动更新弹窗是否处于可展示状态：
 * 只有启动静默检测触发的流程（flow === "prompting"）且更新处于可用、下载 / 已下载、
 * 安装中、已安装或失败（带版本信息）时才展示；已是最新、检查失败或用户已关闭时不展示。
 */
export function isStartupPromptVisible(
  flow: StartupPromptFlow,
  state: UpdateState,
): boolean {
  if (flow !== "prompting") return false;
  switch (state.status) {
    case "available":
    case "downloading":
    case "downloaded":
    case "installing":
    case "ready":
      return true;
    case "error":
      return Boolean(state.info);
    default:
      return false;
  }
}

/** 处于下载 / 已下载 / 安装 / 待重启阶段时禁止重新检查更新覆盖当前 Update 资源。 */
export function isUpdateInProgressStatus(status: UpdateState["status"]): boolean {
  return (
    status === "downloading" ||
    status === "downloaded" ||
    status === "installing" ||
    status === "ready"
  );
}

export interface AppUpdater {
  state: UpdateState;
  /** 启动检测发现新版本后是否展示启动更新弹窗（欢迎弹窗关闭后才实际显示）。 */
  startupPromptVisible: boolean;
  /** 关闭启动更新弹窗：本次启动不再弹出；下载中关闭则下载在后台继续。 */
  dismissStartupPrompt: () => void;
  /** 设置按钮是否显示有新版本的角标（下载中 / 已下载 / 已安装待重启时同样保留）。 */
  hasUpdateBadge: boolean;
  /** 启动后的静默检查：只在发现新版本时更新状态，失败不打扰。 */
  checkSilently: () => Promise<void>;
  /** 设置页手动检查：结果（含失败）都会反映到 state。 */
  checkNow: () => Promise<void>;
  /** 下载并校验更新包（不安装、不退出）；完成后停在 downloaded，由用户决定何时重启安装。 */
  download: () => Promise<void>;
  /** 安装已下载的更新并重启（Windows 由安装器退出并自动重启；macOS 安装后自动重启）。 */
  installAndRestart: () => Promise<void>;
  /** 仅重启应用（安装完成但重启失败时重试）。 */
  relaunchApp: () => Promise<void>;
  /** 清理一次性的检查结果（已是最新 / 检查失败），不释放可用更新。 */
  clearTransient: () => void;
}

/** 字节数 → 人类可读文案（1.2 MB / 356 KB）。 */
export function formatUpdateSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return `${unit === 0 || value >= 100 ? Math.round(value) : value.toFixed(1)} ${units[unit]}`;
}

/** 向下取整的下载百分比；总大小未知时返回 null。 */
export function downloadPercent(downloaded: number, total?: number): number | null {
  if (total === undefined || !Number.isFinite(total) || total <= 0) return null;
  const pct = Math.floor((Math.max(0, downloaded) / total) * 100);
  return Math.max(0, Math.min(100, pct));
}

/** 下载进度文案：`12.3 MB / 45.6 MB（27%）`；总大小未知时只显示已下载。 */
export function formatDownloadProgress(downloaded: number, total?: number): string {
  const pct = downloadPercent(downloaded, total);
  const done = formatUpdateSize(downloaded);
  if (pct === null || total === undefined) return tr("已下载 {{size}}", { size: done });
  return tr("{{done}} / {{total}}（{{pct}}%）", {
    done,
    total: formatUpdateSize(total),
    pct,
  });
}

/** 当前是否为 Windows（Windows 安装更新后会退出并由安装器自动重启）。 */
export function isWindowsPlatform(): boolean {
  return typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent || "");
}

/** 把插件返回的英文错误转换为面向用户的本地化提示。 */
export function describeUpdateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? "");
  const lower = raw.toLowerCase();
  if (/signature|minisign|verif/.test(lower)) {
    return tr("更新包签名校验失败，已取消安装。请稍后重试或前往 Releases 手动下载。");
  }
  if (/permission|denied|not permitted|read-only/.test(lower)) {
    return tr(
      "没有写入安装位置的权限。请确认应用位于「应用程序」文件夹后重试，或前往 Releases 手动下载。",
    );
  }
  if (/release json|status code|invalid json|http \d{3}|\b404\b/.test(lower)) {
    return tr(
      "暂时无法获取更新信息：服务端未提供有效的更新清单。请稍后重试，或前往 Releases 手动下载。",
    );
  }
  if (/network|timed? ?out|timeout|connect|dns|request|fetch/.test(lower)) {
    return tr("无法获取更新，请检查网络连接后重试。");
  }
  if (/extract|unzip|archive|tar|decompress/.test(lower)) {
    return tr("更新包解压失败，请重试或前往 Releases 手动下载。");
  }
  const short = raw.length > 160 ? `${raw.slice(0, 160)}…` : raw;
  return short ? tr("更新失败：{{detail}}", { detail: short }) : tr("更新失败，请稍后重试。");
}

function toInfo(update: Update): UpdateInfo {
  return {
    version: update.version,
    currentVersion: update.currentVersion,
    date: update.date,
    body: update.body,
  };
}

/** 更新检查与下载安装状态机（应用级单例，随 App 挂载一次）。 */
export function useAppUpdater(): AppUpdater {
  const [state, setState] = useState<UpdateState>({ status: "idle" });
  const [startupFlow, setStartupFlow] = useState<StartupPromptFlow>("none");
  const updateRef = useRef<Update | null>(null);
  const checkingRef = useRef(false);
  const silentCheckedRef = useRef(false);
  /** 下载并校验已成功，才允许调用 install（插件要求先 download 再 install）。 */
  const downloadedRef = useRef(false);
  // 在异步回调与事件处理中读取最新状态，避免下载 / 安装时被重复检查或重复安装覆盖
  const statusRef = useRef<UpdateState["status"]>("idle");
  statusRef.current = state.status;

  /** 释放旧的 Update 资源（仅未安装时需要）。 */
  const disposeUpdate = useCallback(() => {
    const old = updateRef.current;
    updateRef.current = null;
    downloadedRef.current = false;
    if (old) void old.close().catch(() => {});
  }, []);

  const runCheck = useCallback(
    async (silent: boolean) => {
      if (checkingRef.current) return;
      if (isUpdateInProgressStatus(statusRef.current)) return;
      checkingRef.current = true;
      if (!silent) setState({ status: "checking" });
      try {
        const update = await check();
        if (update) {
          disposeUpdate();
          updateRef.current = update;
          // 启动静默检测才触发启动更新弹窗；用户已在设置页手动发现更新时不再弹窗打扰。
          if (silent && statusRef.current !== "available") {
            setStartupFlow("prompting");
          }
          setState({ status: "available", info: toInfo(update) });
        } else if (!silent) {
          setState({ status: "uptodate" });
        }
      } catch (e) {
        // 启动静默检查失败不打扰用户；保留 idle，手动检查时再提示。
        if (!silent) setState({ status: "error", message: describeUpdateError(e) });
      } finally {
        checkingRef.current = false;
      }
    },
    [disposeUpdate],
  );

  const checkSilently = useCallback(async () => {
    if (silentCheckedRef.current) return;
    silentCheckedRef.current = true;
    await runCheck(true);
  }, [runCheck]);

  const checkNow = useCallback(async () => {
    await runCheck(false);
  }, [runCheck]);

  /**
   * 下载并校验更新包：只下载不安装、不退出应用；完成后进入 downloaded 状态，
   * 用户可以继续处理任务，准备好后再点击「重启并安装」。
   */
  const download = useCallback(async () => {
    const update = updateRef.current;
    if (!update) return;
    const cur = statusRef.current;
    if (
      cur === "downloading" ||
      cur === "downloaded" ||
      cur === "installing" ||
      cur === "ready"
    ) {
      return;
    }
    const info = toInfo(update);
    downloadedRef.current = false;
    let downloaded = 0;
    let total: number | undefined;
    setState({ status: "downloading", info, downloaded: 0 });
    try {
      await update.download((event) => {
        if (event.event === "Started") {
          total = event.data.contentLength;
          setState({ status: "downloading", info, downloaded, total });
        } else if (event.event === "Progress") {
          downloaded += event.data.chunkLength;
          setState({ status: "downloading", info, downloaded, total });
        }
      });
      downloadedRef.current = true;
      setState({ status: "downloaded", info });
    } catch (e) {
      // 保留 update 引用，允许重试下载或改用发布页手动下载。
      setState({ status: "error", message: describeUpdateError(e), info, stage: "download" });
    }
  }, []);

  /** 仅重启：安装完成但自动重启失败时由用户手动重试。 */
  const relaunchApp = useCallback(async () => {
    try {
      await relaunch();
    } catch (e) {
      setState((prev) =>
        prev.status === "ready" ||
        (prev.status === "error" && prev.info && prev.stage === "relaunch")
          ? {
              status: "error",
              message: describeUpdateError(e),
              info: prev.info,
              stage: "relaunch",
            }
          : prev,
      );
    }
  }, []);

  /**
   * 安装已下载的更新并重启：Windows 上插件启动安装器后进程随即退出并由安装器自动重启；
   * macOS 上安装替换应用包后立即调用 relaunch 启动新版本。
   * 调用前由 App 层负责先落盘工作区快照并拦截处理中的操作。
   */
  const installAndRestart = useCallback(async () => {
    const update = updateRef.current;
    if (!update || !downloadedRef.current) return;
    const cur = statusRef.current;
    if (cur !== "downloaded" && cur !== "error") return;
    const info = toInfo(update);
    setState({ status: "installing", info });
    try {
      await update.install({ restartAfterInstall: true });
      downloadedRef.current = false;
    } catch (e) {
      setState({ status: "error", message: describeUpdateError(e), info, stage: "install" });
      return;
    }
    // Windows 上安装器已被拉起并退出应用，不会执行到这里；macOS 安装完成，立即重启。
    setState({ status: "ready", info });
    await relaunchApp();
  }, [relaunchApp]);

  const clearTransient = useCallback(() => {
    setState((prev) =>
      prev.status === "uptodate" || (prev.status === "error" && !prev.info)
        ? { status: "idle" }
        : prev,
    );
  }, []);

  const dismissStartupPrompt = useCallback(() => {
    setStartupFlow((prev) => (prev === "prompting" ? "dismissed" : prev));
  }, []);

  const badge =
    state.status === "available" ||
    state.status === "downloading" ||
    state.status === "downloaded" ||
    state.status === "installing" ||
    state.status === "ready";

  return {
    state,
    startupPromptVisible: isStartupPromptVisible(startupFlow, state),
    dismissStartupPrompt,
    hasUpdateBadge: badge,
    checkSilently,
    checkNow,
    download,
    installAndRestart,
    relaunchApp,
    clearTransient,
  };
}
