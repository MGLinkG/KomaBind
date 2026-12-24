import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import { AlertIcon } from "./Icons";

interface FilesRemovedDialogProps {
  open: boolean;
  /** 自动退出倒计时（秒）；到 0 后调用 onQuit。 */
  autoQuitSeconds?: number;
  /** 触发退出（点击「立即退出」或倒计时结束）。 */
  onQuit: () => void;
}

/**
 * 程序文件被删除 / 移走提示弹窗（应用内自绘）：
 * 安装文件在运行期间被强制删除或移走后，进程原本仍会继续运行；
 * 后端守护线程确认后通过事件打开本弹窗，说明情况并倒计时自动退出。
 * 不可通过 Esc / 遮罩 / 关闭按钮取消，只提供「立即退出」；Tab 始终聚焦该按钮。
 */
export default function FilesRemovedDialog({
  open,
  autoQuitSeconds = 4,
  onQuit,
}: FilesRemovedDialogProps) {
  const t = useT();
  const [remaining, setRemaining] = useState(autoQuitSeconds);
  const quitRef = useRef<HTMLButtonElement>(null);
  const onQuitRef = useRef(onQuit);
  onQuitRef.current = onQuit;
  const firedRef = useRef(false);

  useEffect(() => {
    if (!open) return;
    firedRef.current = false;
    setRemaining(autoQuitSeconds);
    const qu = quitRef.current;
    qu?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      // 屏蔽 Esc（不允许关闭提示）与 Tab（焦点固定在唯一按钮上）
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      if (e.key === "Tab") {
        e.preventDefault();
        quitRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    const startedAt = Date.now();
    const timer = window.setInterval(() => {
      const remain = autoQuitSeconds - Math.floor((Date.now() - startedAt) / 1000);
      if (remain <= 0) {
        setRemaining(0);
        if (!firedRef.current) {
          firedRef.current = true;
          onQuitRef.current();
        }
        return;
      }
      setRemaining(remain);
    }, 200);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open, autoQuitSeconds]);

  if (!open) return null;

  const handleQuit = () => {
    if (firedRef.current) return;
    firedRef.current = true;
    onQuitRef.current();
  };

  return (
    <div className="exit-overlay files-removed-overlay" role="presentation">
      <div
        className="exit-dialog files-removed-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="files-removed-title"
        aria-describedby="files-removed-message"
      >
        <header className="exit-head">
          <span className="exit-icon" aria-hidden="true">
            <AlertIcon size={18} />
          </span>
          <div className="exit-heading">
            <h2 id="files-removed-title" className="exit-title">
              {t("程序文件已被删除")}
            </h2>
            <p id="files-removed-message" className="exit-message">
              {t(
                "KomaBind 的程序文件已被删除或移走，应用即将自动退出。当前未保存的任务与编辑将丢失；如需继续使用，请重新安装 KomaBind。",
              )}
            </p>
          </div>
        </header>

        <p className="exit-hint" role="status">
          {t("{{n}} 秒后自动退出", { n: remaining })}
        </p>

        <footer className="exit-foot">
          <button
            ref={quitRef}
            type="button"
            className="btn btn-primary"
            onClick={handleQuit}
          >
            {t("立即退出")}
          </button>
        </footer>
      </div>
    </div>
  );
}
