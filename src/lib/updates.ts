/** GitHub Releases 更新检测：仅在用户主动点击「检查更新」时发起一次只读请求。 */

export const REPO_OWNER = "MGLinkG";
export const REPO_NAME = "KomaBind";
export const GITHUB_REPO = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const RELEASES_API = `https://api.github.com/repos/${REPO_OWNER}/${REPO_NAME}/releases/latest`;

export interface ReleaseInfo {
  /** 去掉前导 v 后的版本号，如 "0.1.1"。 */
  version: string;
  tag: string;
  name: string;
  htmlUrl: string;
  publishedAt: string;
  notes: string;
}

export type UpdateCheckResult =
  | { state: "up-to-date"; latest: string }
  | { state: "available"; release: ReleaseInfo }
  | { state: "error"; message: string };

/** 解析版本号中的数字段，忽略前导 v 与预构建后缀。 */
export function parseVersion(raw: string): number[] {
  const cleaned = raw.trim().replace(/^v/i, "").split(/[+-]/)[0];
  const parts = cleaned.split(".").map((p) => Number.parseInt(p, 10));
  return parts.length > 0 ? parts : [0];
}

/** 返回 >0 表示 a 新于 b，<0 表示 a 旧于 b，0 表示相同。 */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const x = pa[i] ?? 0;
    const y = pb[i] ?? 0;
    if (Number.isNaN(x) || Number.isNaN(y)) {
      return a.localeCompare(b, undefined, { numeric: true });
    }
    if (x !== y) return x - y;
  }
  return 0;
}

/** 把 GitHub Release API 响应转为 ReleaseInfo；缺少必要字段时返回 null。 */
export function parseRelease(data: unknown): ReleaseInfo | null {
  if (!data || typeof data !== "object") return null;
  const d = data as Record<string, unknown>;
  const tag = typeof d.tag_name === "string" ? d.tag_name.trim() : "";
  const htmlUrl = typeof d.html_url === "string" ? d.html_url.trim() : "";
  if (!tag || !htmlUrl) return null;
  return {
    version: tag.replace(/^v/i, ""),
    tag,
    name: typeof d.name === "string" ? d.name.trim() : tag,
    htmlUrl,
    publishedAt: typeof d.published_at === "string" ? d.published_at : "",
    notes: typeof d.body === "string" ? d.body.trim() : "",
  };
}

/** 请求 GitHub 最新 Release 并与当前版本比较。 */
export async function checkLatestRelease(
  currentVersion: string,
  apiUrl = RELEASES_API,
  timeoutMs = 8000,
): Promise<UpdateCheckResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(apiUrl, {
      method: "GET",
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      },
      signal: controller.signal,
    });
    if (res.status === 404) {
      return {
        state: "error",
        message: "暂无公开 Release（仓库可能为私有或尚未发布版本）",
      };
    }
    if (res.status === 403) {
      return {
        state: "error",
        message: "GitHub API 访问频率受限，请稍后再试或直接前往 Releases 页面",
      };
    }
    if (!res.ok) {
      return { state: "error", message: `GitHub 返回 HTTP ${res.status}` };
    }
    const release = parseRelease(await res.json());
    if (!release) {
      return { state: "error", message: "Release 数据格式异常，请前往 Releases 页面查看" };
    }
    if (compareVersions(release.version, currentVersion) > 0) {
      return { state: "available", release };
    }
    return { state: "up-to-date", latest: release.version };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return {
      state: "error",
      message: /abort|timeout/i.test(msg)
        ? "连接 GitHub 超时，请检查网络"
        : `无法连接 GitHub：${msg}`,
    };
  } finally {
    clearTimeout(timer);
  }
}
