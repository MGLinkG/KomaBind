import { useEffect, useRef } from "react";
import { dateLocale, useT } from "@/i18n";
import {
  downloadPercent,
  formatDownloadProgress,
  type UpdateErrorStage,
  type UpdateInfo,
  type UpdateState,
} from "@/lib/updater";
import { CloseIcon } from "./Icons";
import appLogo from "@/assets/KomaBind-icon.png";

interface StartupUpdateDialogProps {
  open: boolean;
  /** 更新状态：available / downloading / downloaded / installing / ready / error（带版本信息）时展示对应内容。 */
  state: UpdateState;
  /** 当前任务数：下载完成与重启前用于说明任务会保存并恢复。 */
  taskCount?: number;
  onDownload: () => void;
  onInstall: () => void;
  onRelaunch: () => void;
  /** 关闭弹窗（稍后 / 后台下载）：本次启动不再弹出，更新可在设置页继续。 */
  onLater: () => void;
  /** 打开「设置 → 更新」查看完整说明。 */
  onOpenSettings: () => void;
  /** 在浏览器打开发布页手动下载。 */
  onOpenReleases: () => void;
}

/** 对话框内可聚焦元素选择器：用于 Tab 焦点循环。 */
const FOCUSABLE =
  'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** 从更新状态中取出新版本信息；无新版本信息（如静默检查失败）时返回 undefined。 */
function updateInfoOf(state: UpdateState): UpdateInfo | undefined {
  switch (state.status) {
    case "available":
    case "downloading":
    case "downloaded":
    case "installing":
    case "ready":
      return state.info;
    case "error":
      return state.info;
    default:
      return undefined;
  }
}

/** 失败阶段：下载 / 安装 / 重启（缺省按下载失败处理）。 */
function errorStageOf(state: UpdateState): UpdateErrorStage {
  if (state.status === "error" && state.info) return state.stage ?? "download";
  return "download";
}

/**
 * 启动更新提示弹窗：每次启动静默检测到新版本后、在欢迎弹窗关闭后弹出。
 * 展示新版本号、当前版本、发布日期与更新说明；先在后台下载并校验更新包（不退出、可继续处理任务），
 * 下载完成后由用户点击「重启并安装」，重启前应用会自动保存当前任务并在重启后恢复。
 */
export default function StartupUpdateDialog({
  open,
  state,
  taskCount = 0,
  onDownload,
  onInstall,
  onRelaunch,
  onLater,
  onOpenSettings,
  onOpenReleases,
}: StartupUpdateDialogProps) {
  const t = useT();
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const info = updateInfoOf(state);
  const downloading = state.status === "downloading";
  const installing = state.status === "installing";
  /** 下载 / 安装进行中不允许按 Esc 关闭，避免误触打断流程。 */
  const locked = downloading || installing;
  const onLaterRef = useRef(onLater);
  onLaterRef.current = onLater;

  // 每次打开聚焦主操作按钮，回车即可执行主操作。
  useEffect(() => {
    if (!open) return;
    primaryRef.current?.focus();
  }, [open, info?.version, state.status]);

  // 键盘处理：Esc 关闭（下载 / 安装中不响应）；Tab 在弹窗内循环。
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!locked) onLaterRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const card = cardRef.current;
      if (!card) return;
      const items = card.querySelectorAll<HTMLElement>(FOCUSABLE);
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      const inside = active instanceof Node && card.contains(active);
      if (e.shiftKey && (active === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [open, locked]);

  if (!open || !info) return null;

  const errorStage = errorStageOf(state);
  const title =
    state.status === "available"
      ? t("发现新版本 v{{version}}", { version: info.version })
      : state.status === "downloading"
        ? t("正在下载 v{{version}}…", { version: info.version })
        : state.status === "downloaded"
          ? t("v{{version}} 已下载并校验完成", { version: info.version })
          : state.status === "installing"
            ? t("正在安装更新并重启…")
            : state.status === "ready"
              ? t("✓ 更新已安装，重启后生效")
              : errorStage === "relaunch"
                ? t("更新已安装，但自动重启失败")
                : errorStage === "install"
                  ? t("更新安装失败")
                  : t("更新下载失败");

  return (
    <div className="startup-update-overlay" role="presentation">
      <div
        ref={cardRef}
        className="startup-update-card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="startup-update-title"
      >
        <header className="startup-update-head">
          <img
            className="startup-update-logo"
            src={appLogo}
            alt=""
            width={46}
            height={46}
            draggable={false}
          />
          <div className="startup-update-heading">
            <div className="startup-update-kicker">KomaBind · v{info.version}</div>
            <h2 id="startup-update-title" className="startup-update-title">
              {title}
            </h2>
            {state.status === "available" && (
              <div className="startup-update-meta">
                <span>
                  {t("当前版本 v{{version}}", { version: info.currentVersion })}
                </span>
                {info.date && (
                  <>
                    <span className="startup-update-dot" aria-hidden="true">
                      ·
                    </span>
                    <span>
                      {t("发布于 {{date}}", {
                        date: new Date(info.date).toLocaleDateString(dateLocale()),
                      })}
                    </span>
                  </>
                )}
              </div>
            )}
          </div>
          {!installing && (
            <button
              type="button"
              className="startup-update-close"
              onClick={onLater}
              aria-label={downloading ? t("后台下载") : t("关闭")}
              title={downloading ? t("后台下载") : t("关闭（Esc）")}
            >
              <CloseIcon size={15} />
            </button>
          )}
        </header>

        {state.status === "error" ? (
          <p className="startup-update-message" role="alert">
            {state.message}
          </p>
        ) : (
          info.body && (
            <div className="update-notes startup-update-notes">{info.body}</div>
          )
        )}

        {state.status === "available" && (
          <>
            <p className="startup-update-desc">
              {t(
                "先下载并校验更新包，不会自动退出；下载完成后可继续处理任务，由你决定何时重启安装。",
              )}
            </p>
            <footer className="startup-update-foot">
              <button type="button" className="btn btn-ghost" onClick={onLater}>
                {t("稍后")}
              </button>
              <span className="spacer" />
              <button
                type="button"
                className="link-btn"
                onClick={onOpenSettings}
              >
                {t("查看更新详情")}
              </button>
              <button
                ref={primaryRef}
                type="button"
                className="btn btn-primary"
                onClick={onDownload}
              >
                {t("下载更新")}
              </button>
            </footer>
          </>
        )}

        {state.status === "downloading" && (
          <>
            <div
              className="update-progress"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={
                downloadPercent(state.downloaded, state.total) ?? undefined
              }
            >
              <span
                style={{
                  width: `${
                    downloadPercent(state.downloaded, state.total) ?? 0
                  }%`,
                }}
              />
            </div>
            <div className="startup-update-progress-text">
              {formatDownloadProgress(state.downloaded, state.total)}
            </div>
            <p className="startup-update-desc">
              {t(
                "更新包正在后台下载并校验，期间可继续处理任务；完成后不会自动退出，由你决定何时重启安装。",
              )}
            </p>
            <footer className="startup-update-foot">
              <span className="spacer" />
              <button
                ref={primaryRef}
                type="button"
                className="btn btn-ghost"
                onClick={onLater}
              >
                {t("后台下载")}
              </button>
            </footer>
          </>
        )}

        {state.status === "downloaded" && (
          <>
            <p className="startup-update-desc">
              {taskCount > 0
                ? t(
                    "更新包已下载并校验完成，可继续处理任务；点击「重启并安装」后应用会先自动保存当前 {{n}} 个任务，重启后自动恢复。",
                    { n: taskCount },
                  )
                : t(
                    "更新包已下载并校验完成，可继续处理任务；点击「重启并安装」后应用会自动重启，当前任务会自动保存并在重启后恢复。",
                  )}
            </p>
            <footer className="startup-update-foot">
              <button type="button" className="btn btn-ghost" onClick={onLater}>
                {t("稍后")}
              </button>
              <span className="spacer" />
              <button
                type="button"
                className="link-btn"
                onClick={onOpenSettings}
              >
                {t("查看更新详情")}
              </button>
              <button
                ref={primaryRef}
                type="button"
                className="btn btn-primary"
                onClick={onInstall}
              >
                {t("重启并安装")}
              </button>
            </footer>
          </>
        )}

        {state.status === "installing" && (
          <>
            <p className="startup-update-desc">
              {t(
                "当前任务已自动保存，重启完成后会自动恢复；请勿关闭应用或强制退出。",
              )}
            </p>
            <footer className="startup-update-foot">
              <span className="spacer" />
            </footer>
          </>
        )}

        {state.status === "ready" && (
          <>
            <p className="startup-update-desc">
              {t(
                "v{{version}} 已替换当前版本，当前运行的仍是旧版本。重启前会先保存当前任务，重启后自动恢复。",
                { version: info.version },
              )}
            </p>
            <footer className="startup-update-foot">
              <button type="button" className="btn btn-ghost" onClick={onLater}>
                {t("稍后")}
              </button>
              <span className="spacer" />
              {taskCount > 0 && (
                <span className="startup-update-hint">
                  {t("重启前会自动保存 {{n}} 个任务", { n: taskCount })}
                </span>
              )}
              <button
                ref={primaryRef}
                type="button"
                className="btn btn-primary"
                onClick={onRelaunch}
              >
                {t("立即重启")}
              </button>
            </footer>
          </>
        )}

        {state.status === "error" && (
          <footer className="startup-update-foot">
            <button type="button" className="btn btn-ghost" onClick={onLater}>
              {t("稍后")}
            </button>
            <span className="spacer" />
            <button type="button" className="link-btn" onClick={onOpenReleases}>
              {t("打开发布页手动下载 ↗")}
            </button>
            <button
              ref={primaryRef}
              type="button"
              className="btn btn-primary"
              onClick={
                errorStage === "relaunch"
                  ? onRelaunch
                  : errorStage === "install"
                    ? onInstall
                    : onDownload
              }
            >
              {errorStage === "relaunch"
                ? t("重试重启")
                : errorStage === "install"
                  ? t("重试安装")
                  : t("重试下载")}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
