import appLogo from "@/assets/KomaBind-icon.png";
import { useT } from "@/i18n";

interface EmptyStateProps {
  onScan: () => void;
  onCreateTask: () => void;
}

export default function EmptyState({ onScan, onCreateTask }: EmptyStateProps) {
  const t = useT();
  return (
    <div className="empty-state">
      <img className="big" src={appLogo} alt="" aria-hidden="true" draggable={false} />
      <h3>{t("把散页漫画收成一本 CBZ")}</h3>
      <p>
        {t("扫描文件夹：每个子目录自动成为一本，批量打包。")}
        <br />
        {t("创建任务：选择文件夹或图片，确认任务名后新建一本。")}
        <br />
        {t("支持补零重命名、ComicInfo 元数据与日漫右翻。")}
        <br />
        {t("也可以直接把文件夹或图片拖进窗口。")}
      </p>
      <div className="actions">
        <button className="btn btn-primary" onClick={onScan}>
          {t("扫描文件夹")}
        </button>
        <button className="btn btn-ghost" onClick={onCreateTask}>
          {t("创建任务")}
        </button>
      </div>
    </div>
  );
}
