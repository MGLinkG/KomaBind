# 参与贡献

感谢你愿意改进 KomaBind！提交 Issue 或 PR 前请先阅读以下约定。

## 开发环境

- Node.js 22+
- Rust stable 1.90+（通过 rustup 安装）
- macOS：Xcode Command Line Tools；Windows：Microsoft C++ Build Tools

```bash
npm install            # 安装前端依赖
npm run tauri:dev      # 开发模式（热更新）
npm run typecheck      # TypeScript 类型检查
npm test               # 前端单元测试（Vitest）
(cd src-tauri && cargo test && cargo clippy --all-targets -- -D warnings)
```

提交 PR 前请确保以上检查全部通过，并运行 `cargo fmt` 保持 Rust 格式一致。

## 目录与约定

- `src/`：React + TypeScript 前端；`src/lib/` 放纯逻辑与测试（`*.test.ts`）。
- `src-tauri/src/`：Rust 后端；`access.rs` 是会话级路径授权白名单，新增涉及文件访问的 Tauri 命令时必须复用 `ensure_authorized` / `ensure_pages_authorized` 并在命令入口校验。
- `scripts/`：图标、DMG 背景图与 `latest.json` 生成脚本；素材一律由脚本生成，不提交来源不明的图片或字体。
- 代码注释与界面文案以中文为主。

## 安全红线

- **不要提交任何密钥、密码、证书或 `.env` 文件**；更新签名私钥只保存在维护者本地与 GitHub Secrets 中。
- 不要在 CI 中把签名密钥放到 job 级 `env`，也不要将未经校验的表达式直接拼进 `run:` 脚本。
- 不要引入 `eval`、`innerHTML`、`dangerouslySetInnerHTML` 或远程脚本 / 样式 / 字体。
- 新增依赖前确认其许可证与维护状态；优先选择 MIT / Apache-2.0 / BSD / ISC 等宽松许可。
- 新增或升级依赖后运行 `npm run licenses` 刷新 `THIRD-PARTY-LICENSES.md`，随安装包分发的许可清单须与 `package-lock.json`、`Cargo.lock` 保持一致。
- 安全问题请按 [SECURITY.md](./SECURITY.md) 私密报告，不要公开提交 Issue。

## 提交与 PR

- 一个 PR 聚焦一件事；说明动机、改动点与验证方式（截图或命令输出更佳）。
- 涉及界面变化时请附 macOS / Windows 任一平台截图；涉及打包逻辑时请补充或更新单元测试。
- 贡献的代码默认按仓库的 [MIT 许可证](./LICENSE) 授权。
