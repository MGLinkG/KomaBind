#!/usr/bin/env node
/**
 * 生成 THIRD-PARTY-LICENSES.md：依据 package-lock.json 与 Cargo.lock 枚举全部第三方依赖，
 * 按许可证分组，并附各许可证全文（从本地已安装依赖中提取，避免手抄误差）。
 *
 * 用法：node scripts/generate-third-party-licenses.mjs
 * 升级依赖后重新运行即可刷新清单。
 */
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "THIRD-PARTY-LICENSES.md");
const CARGO_SRC = path.join(os.homedir(), ".cargo", "registry", "src");

const KNOWN_LICENSES = [
  "Apache-2.0 WITH LLVM-exception",
  "CDLA-Permissive-2.0",
  "CC-BY-4.0",
  "Unicode-3.0",
  "BSD-3-Clause",
  "Apache-2.0",
  "Unlicense",
  "MPL-2.0",
  "CC0-1.0",
  "MIT-0",
  "0BSD",
  "MIT",
  "ISC",
  "Zlib",
];

/** 每种基础许可证的完整文本来源（代表依赖），按 SPDX 名称匹配。 */
const TEXT_SOURCES = {
  MIT: { npm: "tinyglobby/LICENSE" },
  "Apache-2.0": { npm: "@tauri-apps/cli/LICENSE-APACHE-2.0" },
  "BSD-3-Clause": { npm: "source-map-js/LICENSE" },
  ISC: { npm: "picocolors/LICENSE" },
  "0BSD": { npm: "tslib/LICENSE.txt" },
  "CC-BY-4.0": { npm: "caniuse-lite/LICENSE" },
  "MPL-2.0": { cargo: { crate: "cssparser", file: "LICENSE" } },
  "Unicode-3.0": { cargo: { crate: "icu_normalizer_data", file: "LICENSE" } },
  "CDLA-Permissive-2.0": { cargo: { crate: "webpki-root-certs", file: "LICENSE" } },
  Zlib: { cargo: { crate: "zlib-rs", file: "LICENSE" } },
  Unlicense: { cargo: { crate: "memchr", file: "UNLICENSE" } },
  "CC0-1.0": { cargo: { crate: "constant_time_eq", file: "LICENSE-CC0" } },
  "MIT-0": { cargo: { crate: "constant_time_eq", file: "LICENSE-MIT0" } },
  "Apache-2.0 WITH LLVM-exception": {
    cargo: { crate: "target-lexicon", file: "LICENSE", from: "--- LLVM Exceptions" },
  },
};

function collectNpm() {
  const lock = JSON.parse(fs.readFileSync(path.join(ROOT, "package-lock.json"), "utf8"));
  const out = [];
  for (const [rel, entry] of Object.entries(lock.packages ?? {})) {
    if (!rel || entry.link) continue;
    const pkgPath = rel.startsWith("node_modules/")
      ? path.join(ROOT, rel, "package.json")
      : path.join(ROOT, "node_modules", rel, "package.json");
    if (!fs.existsSync(pkgPath)) continue;
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    out.push({
      ecosystem: "npm",
      name: pkg.name ?? entry.name,
      version: pkg.version ?? entry.version,
      license: typeof pkg.license === "string" ? pkg.license : "SEE-PACKAGE-LICENSE",
      licenseUrl: entry.resolved ?? null,
    });
  }
  return out;
}

function collectCargo() {
  const text = fs.readFileSync(path.join(ROOT, "src-tauri", "Cargo.lock"), "utf8");
  const blocks = text.split(/\[\[package\]\]\n/).slice(1);
  const registryDirs = fs.existsSync(CARGO_SRC)
    ? fs.readdirSync(CARGO_SRC).map((d) => path.join(CARGO_SRC, d))
    : [];

  const out = [];
  for (const block of blocks) {
    const name = /^name\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const version = /^version\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    const source = /^source\s*=\s*"([^"]+)"/m.exec(block)?.[1];
    if (!name || !version || !source || !source.startsWith("registry+")) continue;

    let license = "UNKNOWN";
    for (const dir of registryDirs) {
      const manifest = path.join(dir, `${name}-${version}`, "Cargo.toml");
      if (!fs.existsSync(manifest)) continue;
      const m = /^license\s*=\s*"([^"]+)"/m.exec(fs.readFileSync(manifest, "utf8"));
      if (m) license = m[1];
      break;
    }
    out.push({
      ecosystem: "cargo",
      name,
      version,
      license,
      licenseUrl: `https://crates.io/crates/${name}/${version}`,
    });
  }
  return out;
}

function licenseTextFor(spdx) {
  const src = TEXT_SOURCES[spdx];
  if (!src) return null;
  let text = null;

  if (src.npm) {
    const p = path.join(ROOT, "node_modules", src.npm);
    if (fs.existsSync(p)) text = fs.readFileSync(p, "utf8");
  }
  if (!text && src.cargo && fs.existsSync(CARGO_SRC)) {
    for (const dir of fs.readdirSync(CARGO_SRC)) {
      const matches = fs
        .readdirSync(path.join(CARGO_SRC, dir))
        .filter((d) => d.startsWith(`${src.cargo.crate}-`) && /-\d+\.\d+/.test(d))
        .sort()
        .reverse();
      for (const m of matches) {
        const p = path.join(CARGO_SRC, dir, m, src.cargo.file);
        if (fs.existsSync(p)) {
          text = fs.readFileSync(p, "utf8");
          break;
        }
      }
      if (text) break;
    }
  }
  if (text && src.cargo?.from) {
    const i = text.indexOf(src.cargo.from);
    if (i >= 0) text = text.slice(i);
  }
  return text?.trim() || null;
}

const deps = [...collectNpm(), ...collectCargo()];
const groups = new Map();
for (const d of deps) {
  if (!groups.has(d.license)) groups.set(d.license, []);
  groups.get(d.license).push(d);
}

const usedBaseLicenses = new Set();
for (const expr of groups.keys()) {
  for (const spdx of KNOWN_LICENSES) {
    if (expr.includes(spdx)) usedBaseLicenses.add(spdx);
  }
}

const lines = [];
lines.push("# 第三方许可证清单");
lines.push("");
lines.push(
  "本清单由 `scripts/generate-third-party-licenses.mjs` 依据 `package-lock.json` 与 `Cargo.lock` 自动生成，",
  "涵盖 KomaBind 发布包中包含的全部第三方开源依赖（前端 npm 包与 Rust crates）。",
  "KomaBind 自身的许可见随包附带的 `LICENSE`（MIT）。"
);
lines.push("");
lines.push(
  `- 依赖总数：${deps.length}（npm ${deps.filter((d) => d.ecosystem === "npm").length} 项，Cargo ${deps.filter((d) => d.ecosystem === "cargo").length} 项）`
);
lines.push(`- 许可证表达式：${groups.size} 种`);
lines.push("");
lines.push(
  "未修改的第三方依赖源码均按各自许可证从上游获取：npm 包见 `https://registry.npmjs.org/<包名>/-/<包名>-<版本>.tgz`，",
  "Rust crate 见 `https://crates.io/crates/<包名>/<版本>`（含适用 MPL-2.0、Unicode-3.0 与 CDLA-Permissive-2.0 的源码获取途径）。",
  "如修改任一第三方依赖，须遵守其对应许可证条款。"
);
lines.push("");
lines.push("## 依赖与许可证对照");
lines.push("");

for (const [license, items] of [...groups.entries()].sort(([a], [b]) => a.localeCompare(b))) {
  lines.push(`### ${license}（${items.length}）`);
  lines.push("");
  for (const d of [...items].sort((a, b) => `${a.ecosystem}/${a.name}`.localeCompare(`${b.ecosystem}/${b.name}`))) {
    lines.push(`- \`${d.ecosystem}:${d.name}@${d.version}\``);
  }
  lines.push("");
}

lines.push("## 附录：第三方许可证全文");
lines.push("");
for (const spdx of [...usedBaseLicenses].sort()) {
  const text = licenseTextFor(spdx);
  if (!text) {
    lines.push(`### ${spdx}`, "", "（未能从本地依赖中提取全文，请按上文上游地址查阅。）", "");
    continue;
  }
  lines.push(`### ${spdx}`, "", "```text", text, "```", "");
}

fs.writeFileSync(OUT, lines.join("\n"), "utf8");
console.log(
  `written: ${OUT} (${deps.length} deps, ${groups.size} license expressions, ${usedBaseLicenses.size} license texts)`
);
