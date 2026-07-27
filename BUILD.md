# Build

本仓库的打包脚本是多主题通用流程。默认情况下，`npm run package` 会扫描仓库根目录下所有包含 `theme.json` 的主题目录，并为每个主题生成一个官方 DreamSkin zip。

## Package All Themes

```bash
npm run package
```

当前输出：

```text
dist/noir-mono-dreamskin-official.zip
```

`dist/` 是本地输出目录，已被 `.gitignore` 忽略。

## Package Specific Themes

只打包一个主题：

```bash
node scripts/package-theme.mjs noir-mono
```

一次打包多个指定主题：

```bash
node scripts/package-theme.mjs noir-mono another-theme
```

指定单主题输出路径：

```bash
node scripts/package-theme.mjs noir-mono --out /tmp/noir-mono.zip
```

## What The Script Does

`scripts/package-theme.mjs` 会对每个主题执行：

1. 读取主题目录里的 `theme.json`。
2. 同步 `manifest.json.themeId`。
3. 重新计算 `manifest.json.files` 中的 `bytes` 和 `sha256`。
4. 将 `manifest.json`、`theme.json`、背景图、可选 `theme.css` 和可选 `LICENSE.txt` 写入 zip。
5. 如果本地存在 DreamSkin validator，则执行官方格式校验。

不要手动维护 `manifest.json.files`，这部分由脚本刷新。

## Options

```bash
node scripts/package-theme.mjs --help
```

常用选项：

| Option | Meaning |
| --- | --- |
| `--dist <dir>` | 指定输出目录 |
| `--out <path>` | 指定单主题 zip 输出路径 |
| `--validator <path>` | 指定 DreamSkin validator |
| `--client-version <version>` | 指定校验用客户端版本 |
| `--platform <platform>` | 指定校验平台，默认 `macos` |
| `--no-validate` | 跳过 validator |

