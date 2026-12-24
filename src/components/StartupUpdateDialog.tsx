import { useEffect, useRef, useState } from "react";
import { dateLocale, useT } from "@/i18n";
import {
  downloadPercent,
  formatDownloadProgress,
  isWindowsPlatform,
  type UpdateInfo,
  type UpdateState,
} from "@/lib/updater";
import { CloseIcon } from "./Icons";
import appLogo from "@/assets/KomaBind-icon.png";

interface StartupUpdateDialogProps {
  open: boolean;
  /** 更新状态：available / downloading / ready / error（带版本信息）时展示对应内容。 */
  state: UpdateState;
  /** 当前未导出的任务数：重启前再次确认，避免丢失任务。 */
  taskCount?: number;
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
    case "ready":
      return state.info;
    case "error":
      return state.info;
    default:
      return undefined;
  }
}

/**
 * 启动更新提示弹窗：每次启动静默检测到新版本后、在欢迎弹窗关闭后弹出。
 * 展示新版本号、当前版本、发布日期与更新说明，可直接在应用内下载安装并显示进度；
 * 安装完成后提示重启（macOS）或等待安装器自动重启（Windows），失败时提供重试与发布页入口。
 * 「稍后」或右上角关闭后本次启动不再弹出，设置按钮角标与「设置 → 更新」入口保留。
 */
export default function StartupUpdateDialog({
  open,
  state,
  taskCount = 0,
  onInstall,
  onRelaunch,
  onLater,
  onOpenSettings,
  onOpenReleases,
}: StartupUpdateDialogProps) {
  const t = useT();
  const [confirmRelaunch, setConfirmRelaunch] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const info = updateInfoOf(state);
  const downloading = state.status === "downloading";
  const onLaterRef = useRef(onLater);
  onLaterRef.current = onLater;

  // 每次打开重置重启确认；首次打开聚焦主操作按钮，回车即可开始更新。
  useEffect(() => {
    if (!open) return;
    setConfirmRelaunch(false);
    primaryRef.current?.focus();
  }, [open, info?.version]);

  // 键盘处理：Esc 关闭（下载/安装中不响应，避免误关）；Tab 在弹窗内循环。
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (!downloading) onLaterRef.current();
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
  }, [open, downloading]);

  if (!open || !info) return null;

  const title =
    state.status === "available"
      ? t("发现新版本 v{{version}}", { version: info.version })
      : state.status === "downloading"
        ? state.installing
          ? t("正在安装更新…")
          : t("正在下载 v{{version}}…", { version: info.version })
        : state.status === "ready"
          ? t("✓ 更新已安装，重启后生效")
          : t("更新安装失败");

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
          <button
            type="button"
            className="startup-update-close"
            onClick={onLater}
            aria-label={downloading ? t("后台下载") : t("关闭")}
            title={downloading ? t("后台下载") : t("关闭（Esc）")}
          >
            <CloseIcon size={15} />
          </button>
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
              {isWindowsPlatform()
                ? t("下载完成后会自动退出并完成安装，随后自动重启应用。")
                : t("下载完成后会自动校验签名并安装，完成后由你决定何时重启。")}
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
                {t("立即更新")}
              </button>
            </footer>
          </>
        )}

        {state.status === "downloading" && (
          <>
            {!state.installing && (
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
              </>
            )}
            <p className="startup-update-desc">
              {isWindowsPlatform()
                ? t(
                    "下载完成后将自动退出应用并安装，安装完成后会自动重启，请勿关闭窗口。",
                  )
                : t(
                    "下载完成后会自动校验签名并安装，完成后由你决定何时重启。",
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

        {state.status === "ready" && (
          <>
            <p className="startup-update-desc">
              {t("v{{version}} 已替换当前版本，当前运行的仍是旧版本。", {
                version: info.version,
              })}
            </p>
            {confirmRelaunch ? (
              <div className="update-confirm">
                <div className="update-confirm-text">
                  {t(
                    "当前有 {{n}} 本任务未导出，重启会丢失这些任务及页序、分话调整。仍要立即重启吗？",
                    { n: taskCount },
                  )}
                </div>
                <div className="update-actions">
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setConfirmRelaunch(false)}
                  >
                    {t("取消")}
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary btn-sm"
                    onClick={onRelaunch}
                  >
                    {t("仍要重启")}
                  </button>
                </div>
              </div>
            ) : (
              <footer className="startup-update-foot">
                <button type="button" className="btn btn-ghost" onClick={onLater}>
                  {t("稍后")}
                </button>
                <span className="spacer" />
                {taskCount > 0 && (
                  <span className="startup-update-hint">
                    {t("重启前会再次确认，避免丢失当前任务")}
                  </span>
                )}
                <button
                  ref={primaryRef}
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    if (taskCount > 0) setConfirmRelaunch(true);
                    else onRelaunch();
                  }}
                >
                  {t("立即重启")}
                </button>
              </footer>
            )}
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
              onClick={onInstall}
            >
              {t("重试下载安装")}
            </button>
          </footer>
        )}
      </div>
    </div>
  );
}
