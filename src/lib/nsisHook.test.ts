import { describe, expect, it } from "vitest";

const confFiles = import.meta.glob("../../src-tauri/tauri.conf.json", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const hookFiles = import.meta.glob("../../src-tauri/nsis/*.nsh", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;

const conf = JSON.parse(Object.values(confFiles)[0] ?? "{}") as {
  bundle?: { windows?: { nsis?: { installerHooks?: string } } };
};

describe("Windows 安装器图标刷新钩子", () => {
  it("tauri.conf.json 配置了存在的 installerHooks 文件", () => {
    const hookPath = conf.bundle?.windows?.nsis?.installerHooks;
    expect(hookPath).toBe("nsis/installer-hooks.nsh");
    const key = Object.keys(hookFiles).find((p) => p.endsWith(`/${hookPath}`));
    expect(key, "未找到 installerHooks 指向的 .nsh 文件").toBeTruthy();
  });

  it("POSTINSTALL 钩子调用 SHChangeNotify 刷新图标缓存", () => {
    const key = Object.keys(hookFiles).find((p) => p.endsWith("/installer-hooks.nsh"));
    const src = key ? hookFiles[key] : "";
    expect(src).toContain("!macro NSIS_HOOK_POSTINSTALL");
    expect(src).toContain("!macroend");
    expect(src).toContain("$INSTDIR");
    expect(src).toContain("${MAINBINARYNAME}.exe");
    expect(src).toContain("0x00002000");
    expect(src).toContain("0x00001000");
    expect(src).toContain("0x08000000");
    expect(src).toContain("0x1005");
    expect((src.match(/SHChangeNotify/g) ?? []).length).toBe(5);
  });

  it("更新模式下重建桌面与开始菜单快捷方式以刷新旧图标", () => {
    const key = Object.keys(hookFiles).find((p) => p.endsWith("/installer-hooks.nsh"));
    const src = key ? hookFiles[key] : "";
    expect(src).toMatch(/^[\x00-\x7F]*$/);
    expect(src).toContain("${If} $NoShortcutMode != 1");
    expect(src).toContain("${If} $UpdateMode = 1");
    expect(src).toContain('CreateShortcut "$DESKTOP\\${PRODUCTNAME}.lnk" "$INSTDIR\\${MAINBINARYNAME}.exe"');
    expect(src).toContain(
      'CreateShortcut "$SMPROGRAMS\\${PRODUCTNAME}.lnk" "$INSTDIR\\${MAINBINARYNAME}.exe"',
    );
    expect(src).toContain('CreateShortcut "$SMPROGRAMS\\$AppStartMenuFolder\\${PRODUCTNAME}.lnk"');
    expect(src).toContain('!insertmacro SetLnkAppUserModelId "$DESKTOP\\${PRODUCTNAME}.lnk"');
  });
});
