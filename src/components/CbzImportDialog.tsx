import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/i18n";
import type { CbzPreview, CbzRenameConflictPolicy } from "@/lib/api";
import {
  CBZ_MAX_PAD,
  CBZ_MAX_SEPARATOR_LEN,
  CBZ_MAX_START,
  DEFAULT_CBZ_NUMBERING,
  cbzDefaultTitle,
  cbzNumberPrefix,
  cbzResolvedTitles,
  clampCbzNumbering,
  summarizeCbzPreviews,
  type CbzImportConfirmOptions,
  type CbzNumberingOptions,
} from "@/lib/cbzImport";

interface CbzImportPreviewDialogProps {
  previews: CbzPreview[];
  /** create = 每本 CBZ 导入为独立任务；append = 解压后追加到当前任务末尾 */
  mode: "create" | "append";
  busy: boolean;
  onCancel: () => void;
  onConfirm: (options: CbzImportConfirmOptions) => void;
}

/**
 * CBZ 导入第 2 步：展示每本页数 / 子目录分组 / 读取失败原因。
 * create 模式下可逐本编辑任务书名、批量添加序号（「01. 书名」，不改原书名），
 * 并可勾选同步重命名磁盘上的原 CBZ 文件（含重名处理策略）；append 模式仅确认页数与建话。
 */
export function CbzImportPreviewDialog({
  previews,
  mode,
  busy,
  onCancel,
  onConfirm,
}: CbzImportPreviewDialogProps) {
  const t = useT();
  const [createChapters, setCreateChapters] = useState(false);
  // 每本可导入 CBZ 的书名（路径 → 基础书名，不含序号前缀）
  const [titles, setTitles] = useState<Record<string, string>>(() => {
    const init: Record<string, string> = {};
    for (const p of previews) {
      if (p.ok) init[p.path] = cbzDefaultTitle(p);
    }
    return init;
  });
  const [numbering, setNumbering] =
    useState<CbzNumberingOptions>(DEFAULT_CBZ_NUMBERING);
  const [renameOriginals, setRenameOriginals] = useState(false);
  const [onConflict, setOnConflict] =
    useState<CbzRenameConflictPolicy>("suffix");
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const summary = summarizeCbzPreviews(previews);
  const hasGroups = summary.groups > 0;
  const willCreate = createChapters && hasGroups;
  const isCreate = mode === "create";
  // 可导入项在列表中的序号（失败项不计数、不加序号）
  const okIndexByPath = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of previews) {
      if (p.ok) map.set(p.path, map.size);
    }
    return map;
  }, [previews]);
  const resolvedTitles = useMemo(
    () => cbzResolvedTitles(previews, titles, numbering),
    [previews, titles, numbering],
  );
  const patchNumbering = (patch: Partial<CbzNumberingOptions>) =>
    setNumbering((prev) => clampCbzNumbering({ ...prev, ...patch }));

  const title = mode === "create" ? t("导入 CBZ 漫画包") : t("从 CBZ 添加");
  const confirmLabel = busy
    ? mode === "create"
      ? t("导入中…")
      : t("添加中…")
    : mode === "create"
      ? willCreate
        ? t("导入 {{n}} 本（{{pages}} 页，新建 {{ch}} 话）", {
            n: summary.importable,
            pages: summary.pages,
            ch: summary.groups,
          })
        : t("导入 {{n}} 本（{{pages}} 页）", {
            n: summary.importable,
            pages: summary.pages,
          })
      : willCreate
        ? t("添加 {{n}} 页并新建 {{ch}} 话", {
            n: summary.pages,
            ch: summary.groups,
          })
        : t("添加 {{n}} 页", { n: summary.pages });

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="create-dialog cbz-import-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cbz-import-title"
      >
        <header className="create-head">
          <div className="create-title" id="cbz-import-title">
            {title}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            disabled={busy}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body cbz-import-body">
          <div className="create-preview">
            <span className="cp-source">
              {t("已选 {{n}} 个 CBZ", { n: summary.total })}
            </span>
            <span className="cp-pages">
              {summary.failed > 0
                ? t("{{pages}} 页 · {{failed}} 个无法导入", {
                    pages: summary.pages,
                    failed: summary.failed,
                  })
                : t("共 {{n}} 页", { n: summary.pages })}
            </span>
          </div>

          <ul
            className="folder-add-list cbz-add-list"
            aria-label={t("已选 {{n}} 个 CBZ", { n: summary.total })}
          >
            {previews.map((p, idx) => (
              <li
                key={`${p.path}-${idx}`}
                title={p.path}
                className={p.ok ? undefined : "is-error"}
              >
                {isCreate && p.ok ? (
                  <div className="cbz-title-wrap">
                    {numbering.enabled && (
                      <span className="cbz-title-prefix" aria-hidden="true">
                        {cbzNumberPrefix(okIndexByPath.get(p.path) ?? 0, numbering)}
                      </span>
                    )}
                    <input
                      className="cbz-title-input"
                      type="text"
                      value={titles[p.path] ?? cbzDefaultTitle(p)}
                      placeholder={cbzDefaultTitle(p)}
                      disabled={busy}
                      spellCheck={false}
                      aria-label={t("{{name}} 的书名", {
                        name: p.name || p.path,
                      })}
                      onChange={(e) =>
                        setTitles((prev) => ({
                          ...prev,
                          [p.path]: e.target.value,
                        }))
                      }
                    />
                  </div>
                ) : (
                  <span className="fa-name">{p.name || p.path}</span>
                )}
                {p.ok ? (
                  <span className="fa-meta">
                    {t("{{n}} 页", { n: p.pageCount })}
                    {p.groups.length > 0
                      ? ` · ${t("{{n}} 个子文件夹", { n: p.groups.length })}`
                      : ""}
                    {p.hasComicInfo ? ` · ${t("含 ComicInfo 元数据")}` : ""}
                  </span>
                ) : (
                  <span className="fa-meta fa-error">
                    {p.error || t("读取失败")}
                  </span>
                )}
              </li>
            ))}
          </ul>

          {isCreate && (
            <>
              <div className="cbz-option-box">
                <label
                  className={`cbz-check-row${
                    summary.importable === 0 ? " is-disabled" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={numbering.enabled}
                    disabled={busy || summary.importable === 0}
                    onChange={(e) =>
                      patchNumbering({ enabled: e.target.checked })
                    }
                  />
                  <span className="fc-text">
                    <span className="fc-title">{t("为书名添加序号")}</span>
                    <span className="fc-desc">
                      {t(
                        "按列表顺序在书名前加序号，可随时关闭还原；补零位数填 0 表示不补零。",
                      )}
                    </span>
                  </span>
                </label>
                {numbering.enabled && (
                  <div className="cbz-numbering-row">
                    <label className="cbz-field">
                      <span>{t("起始序号")}</span>
                      <input
                        className="cbz-num-input"
                        type="number"
                        min={0}
                        max={CBZ_MAX_START}
                        value={numbering.start}
                        disabled={busy}
                        onChange={(e) =>
                          patchNumbering({ start: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="cbz-field">
                      <span>{t("补零位数")}</span>
                      <input
                        className="cbz-num-input"
                        type="number"
                        min={0}
                        max={CBZ_MAX_PAD}
                        value={numbering.pad}
                        disabled={busy}
                        onChange={(e) =>
                          patchNumbering({ pad: Number(e.target.value) })
                        }
                      />
                    </label>
                    <label className="cbz-field">
                      <span>{t("分隔符")}</span>
                      <input
                        className="cbz-sep-input"
                        type="text"
                        maxLength={CBZ_MAX_SEPARATOR_LEN}
                        value={numbering.separator}
                        disabled={busy}
                        onChange={(e) =>
                          patchNumbering({ separator: e.target.value })
                        }
                      />
                    </label>
                    <div className="cbz-number-example">
                      {t("示例：{{title}}", {
                        title: `${cbzNumberPrefix(0, numbering)}${t("书名")}`,
                      })}
                    </div>
                  </div>
                )}
              </div>

              <div className="cbz-option-box">
                <label
                  className={`cbz-check-row${
                    summary.importable === 0 ? " is-disabled" : ""
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={renameOriginals}
                    disabled={busy || summary.importable === 0}
                    onChange={(e) => setRenameOriginals(e.target.checked)}
                  />
                  <span className="fc-text">
                    <span className="fc-title">
                      {t("同步重命名原 CBZ 文件")}
                    </span>
                    <span className="fc-desc">
                      {t(
                        "导入成功后把磁盘上的原 CBZ 文件改名为「新书名.cbz」（文件名未变时跳过）；只改文件名，不改文件内容。",
                      )}
                    </span>
                  </span>
                </label>
                {renameOriginals && (
                  <div className="cbz-rename-policy">
                    <label className="cbz-field cbz-field-wide">
                      <span>{t("重名时")}</span>
                      <select
                        className="cbz-select"
                        value={onConflict}
                        disabled={busy}
                        onChange={(e) =>
                          setOnConflict(
                            e.target.value as CbzRenameConflictPolicy,
                          )
                        }
                      >
                        <option value="suffix">{t("自动加后缀")}</option>
                        <option value="skip">{t("跳过并提示")}</option>
                        <option value="overwrite">{t("覆盖同名文件")}</option>
                      </select>
                    </label>
                    {onConflict === "overwrite" && (
                      <div className="cbz-conflict-warning" role="alert">
                        {t("覆盖会替换磁盘上同名的原 CBZ 文件，无法撤销。")}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </>
          )}

          <label className={`folder-chapters${hasGroups ? "" : " is-disabled"}`}>
            <input
              type="checkbox"
              checked={willCreate}
              disabled={!hasGroups || busy}
              onChange={(e) => setCreateChapters(e.target.checked)}
            />
            <span className="fc-text">
              <span className="fc-title">{t("每个子文件夹建一话")}</span>
              <span className="fc-desc">
                {hasGroups
                  ? t(
                      "识别到 {{n}} 个子文件夹，将各新建一话（默认话名）；根目录散图归入未分组。",
                      { n: summary.groups },
                    )
                  : t("所选 CBZ 包内没有子文件夹，全部图片归入未分组。")}
              </span>
            </span>
          </label>

          <div className="create-hint">
            {mode === "create"
              ? renameOriginals
                ? t(
                    "CBZ 内的图片会解压到应用缓存目录后再导入；原 CBZ 仅按上方设置重命名文件名，内容不变；导入后可拖拽排序、改名、裁剪或删除。",
                  )
                : t(
                    "CBZ 内的图片会解压到应用缓存目录后再导入，原 CBZ 保持不变；导入后可拖拽排序、改名、裁剪或删除。",
                  )
              : t("新图片追加到当前任务末尾；已在任务中的图片会自动跳过。")}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button
            className="btn btn-primary"
            onClick={() =>
              onConfirm({
                createChapters: willCreate,
                titles: isCreate ? resolvedTitles : {},
                renameOriginals: isCreate && renameOriginals,
                onConflict,
              })
            }
            disabled={busy || summary.importable === 0}
          >
            {confirmLabel}
          </button>
        </footer>
      </div>
    </div>
  );
}

interface CbzOverwriteDialogProps {
  /** 导入时的原 CBZ 路径 */
  path: string;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}

/** 覆盖原 CBZ 前的确认弹窗：明确不可撤销与写入方式。 */
export function CbzOverwriteDialog({
  path,
  busy,
  onCancel,
  onConfirm,
}: CbzOverwriteDialogProps) {
  const t = useT();
  const cancelRef = useRef(onCancel);
  cancelRef.current = onCancel;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busyRef.current) {
        e.preventDefault();
        cancelRef.current();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div
      className="modal-overlay"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !busy) onCancel();
      }}
    >
      <div
        className="create-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cbz-overwrite-title"
      >
        <header className="create-head">
          <div className="create-title" id="cbz-overwrite-title">
            {t("覆盖原 CBZ 文件")}
          </div>
          <button
            className="btn btn-icon btn-ghost"
            onClick={onCancel}
            disabled={busy}
            title={t("关闭（Esc）")}
            aria-label={t("关闭")}
          >
            ✕
          </button>
        </header>

        <div className="create-body">
          <div className="create-desc">
            {t(
              "将用当前任务的全部页面覆盖原 CBZ 文件：{{path}}。覆盖后原文件内容会被替换，无法撤销。",
              { path },
            )}
          </div>
          <div className="create-hint">
            {t(
              "按当前页序与打包选项写回整本（忽略分话分组）；先写临时文件再原子替换，中途失败不会损坏原文件。",
            )}
          </div>
        </div>

        <footer className="create-foot">
          <button className="btn btn-ghost" onClick={onCancel} disabled={busy}>
            {t("取消")}
          </button>
          <button
            className="btn btn-primary"
            onClick={onConfirm}
            disabled={busy}
          >
            {busy ? t("处理中…") : t("确认覆盖")}
          </button>
        </footer>
      </div>
    </div>
  );
}
