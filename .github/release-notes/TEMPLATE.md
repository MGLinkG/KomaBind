<!--
发布说明模板：复制为 .github/release-notes/<tag>.md 后填写。
格式约定：
1. 正文不要重复写「KomaBind vX.Y.Z」小标题，Release 标题由工作流设置；
2. 「新增」与「修改」必须分开：全新功能放「新增」，已有功能的变更与修复放「修改」并说明前后差异；
3. 没有对应条目的小节直接删除。
-->

### 新增
- **功能名**：功能说明。

### 修改
- **功能名**：原行为 → 现行为，说明改动原因或效果。

### 校验
- 下载 `SHA256SUMS.txt` 后执行 `shasum -a 256 -c SHA256SUMS.txt`（macOS）或 `sha256sum -c SHA256SUMS.txt`（Windows）核对文件完整性。
- 应用内更新读取 `latest.json`，macOS 与 Windows 安装包均带签名。
