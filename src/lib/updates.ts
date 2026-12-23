/**
 * GitHub 仓库与发布页地址常量。
 * 版本检查与下载已改用 Tauri updater 插件（读取 Release 中的 latest.json），
 * 不再由前端直接请求 GitHub API；这里只保留页面跳转所需的链接。
 */

export const REPO_OWNER = "MGLinkG";
export const REPO_NAME = "KomaBind";
export const GITHUB_REPO = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;
export const GITHUB_RELEASES = `${GITHUB_REPO}/releases`;
export const GITHUB_DISCLAIMER = `${GITHUB_REPO}/blob/main/DISCLAIMER.md`;
export const GITHUB_ISSUES = `${GITHUB_REPO}/issues`;
