#!/usr/bin/env node
/**
 * 根据 CI 下载的安装包与签名文件生成 Tauri updater 使用的 latest.json。
 *
 * 用法：node scripts/generate-latest-json.mjs <artifactsDir> <tag>
 *
 * 产物约定（Tauri 2，`createUpdaterArtifacts: true`）：
 * - macOS：KomaBind.app.tar.gz + KomaBind.app.tar.gz.sig（universal 包同时登记
 *   darwin-aarch64 与 darwin-x86_64）
 * - Windows：KomaBind_<version>_x64-setup.exe + .exe.sig
 *
 * 任一必需产物或签名缺失时以非零状态退出，避免发布无法自动更新的 latest.json。
 */
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export const REPO_OWNER = "MGLinkG";
export const REPO_NAME = "KomaBind";
export const RELEASE_DOWNLOAD_BASE = `https://github.com/${REPO_OWNER}/${REPO_NAME}/releases/download`;

/** 在文件名列表中查找唯一匹配的产物；找不到或出现多个时报错。 */
export function findArtifact(files, predicate, label) {
  const matched = files.filter(predicate);
  if (matched.length === 0) {
    throw new Error(`缺少 ${label}（已找到：${files.join(", ") || "空目录"}）`);
  }
  if (matched.length > 1) {
    throw new Error(`${label} 匹配到多个文件：${matched.join(", ")}`);
  }
  return matched[0];
}

/**
 * 生成 latest.json 对象。
 * @param {object} opts
 * @param {string[]} opts.files artifacts 目录下的文件名列表
 * @param {string} opts.tag 版本标签，如 "v0.1.2"
 * @param {(name: string) => string} opts.readSignature 读取 .sig 文件内容的函数
 * @param {string} [opts.notes] 更新说明
 * @param {string} [opts.pubDate] RFC 3339 发布时间，默认当前 UTC 时间
 * @param {string} [opts.downloadBase] 下载地址前缀，默认本仓库 Releases
 */
export function buildLatestJson({
  files,
  tag,
  readSignature,
  notes,
  pubDate = new Date().toISOString(),
  downloadBase = RELEASE_DOWNLOAD_BASE,
}) {
  const version = String(tag ?? "").trim().replace(/^v/i, "");
  if (!version) throw new Error("版本标签不能为空");

  const macTar = findArtifact(files, (f) => f.endsWith(".app.tar.gz"), "macOS 更新包（*.app.tar.gz）");
  const macSig = `${macTar}.sig`;
  if (!files.includes(macSig)) throw new Error(`缺少 macOS 更新包签名：${macSig}`);

  const winExe = findArtifact(files, (f) => f.endsWith("-setup.exe"), "Windows 安装包（*-setup.exe）");
  const winSig = `${winExe}.sig`;
  if (!files.includes(winSig)) throw new Error(`缺少 Windows 安装包签名：${winSig}`);

  const urlFor = (name) =>
    `${downloadBase}/${encodeURIComponent(tag)}/${encodeURIComponent(name)}`;
  const macEntry = {
    signature: readSignature(macSig).trim(),
    url: urlFor(macTar),
  };

  return {
    version,
    notes: notes?.trim() || `KomaBind ${version} 更新，详情请查看 GitHub Release 页面。`,
    pub_date: pubDate,
    platforms: {
      "darwin-aarch64": { ...macEntry },
      "darwin-x86_64": { ...macEntry },
      "windows-x86_64": {
        signature: readSignature(winSig).trim(),
        url: urlFor(winExe),
      },
    },
  };
}

/**
 * 读取仓库内该标签的发布说明文件（.github/release-notes/<tag>.md），
 * 作为 latest.json 的 notes 供应用内更新弹窗展示。文件不存在或为空时返回 undefined。
 */
export function readReleaseNotes(tag, cwd = process.cwd()) {
  const version = String(tag ?? "").trim();
  if (!version) return undefined;
  try {
    const text = readFileSync(
      join(cwd, ".github", "release-notes", `${version}.md`),
      "utf8",
    ).trim();
    return text || undefined;
  } catch {
    return undefined;
  }
}

function main() {
  const [dir, tag] = process.argv.slice(2);
  if (!dir || !tag) {
    console.error("用法：node scripts/generate-latest-json.mjs <artifactsDir> <tag>");
    process.exit(1);
  }
  const files = readdirSync(dir)
    .filter((name) => {
      try {
        return statSync(join(dir, name)).isFile();
      } catch {
        return false;
      }
    })
    .sort();
  // 更新说明优先取环境变量，其次读取仓库内随标签提交的发布说明文件。
  const notes = process.env.LATEST_JSON_NOTES?.trim() || readReleaseNotes(tag);
  const latest = buildLatestJson({
    files,
    tag,
    readSignature: (name) => readFileSync(join(dir, name), "utf8"),
    notes,
  });
  const out = join(dir, "latest.json");
  writeFileSync(out, `${JSON.stringify(latest, null, 2)}\n`);
  console.log(`latest.json 已生成：${out}（v${latest.version}）`);
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  try {
    main();
  } catch (err) {
    console.error(`生成 latest.json 失败：${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
