#!/usr/bin/env node
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { mkdir, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(SCRIPT_DIR, "..");
const DEFAULT_DREAM_SKIN_REPO = "/Users/jamie/namespace/github/Codex-Dream-Skin";
const DEFAULT_CLIENT_VERSION = "1.5.6";

const MEDIA_TYPES = new Map([
  ["theme.json", "application/json"],
  ["theme.css", "text/css"],
  ["license.txt", "text/plain"],
  ["background.jpg", "image/jpeg"],
  ["background.jpeg", "image/jpeg"],
  ["background.png", "image/png"],
  ["background.webp", "image/webp"],
]);

function usage() {
  return `Usage:
  node scripts/package-theme.mjs [theme-dir ...] [options]

Options:
  --out <path>              Output zip path. Only valid when packaging one theme
  --dist <dir>              Output directory when --out is not set. Defaults to dist
  --validator <path>        Dream Skin theme-package-validator.mjs path
  --client-version <value>  Validator client version. Defaults to ${DEFAULT_CLIENT_VERSION}
  --platform <value>        Validator platform. Defaults to macos
  --no-validate            Skip validator execution
  --help                   Show this help
`;
}

function parseArgs(argv) {
  const options = {
    themeDirs: [],
    out: null,
    dist: path.join(REPO_ROOT, "dist"),
    validate: true,
    validator: null,
    clientVersion: DEFAULT_CLIENT_VERSION,
    platform: "macos",
  };

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const next = () => {
      index += 1;
      if (index >= argv.length || argv[index].startsWith("--")) {
        throw new Error(`${arg} requires a value`);
      }
      return argv[index];
    };

    if (arg === "--help" || arg === "-h") {
      process.stdout.write(usage());
      process.exit(0);
    } else if (arg === "--out") {
      options.out = path.resolve(process.cwd(), next());
    } else if (arg === "--dist") {
      options.dist = path.resolve(process.cwd(), next());
    } else if (arg === "--validator") {
      options.validator = path.resolve(process.cwd(), next());
    } else if (arg === "--client-version") {
      options.clientVersion = next();
    } else if (arg === "--platform") {
      options.platform = next();
    } else if (arg === "--no-validate") {
      options.validate = false;
    } else if (arg.startsWith("--")) {
      throw new Error(`Unknown option: ${arg}`);
    } else {
      options.themeDirs.push(arg);
    }
  }

  return options;
}

async function discoverThemeDirs() {
  const ignored = new Set([".git", "dist", "scripts", "node_modules", "resources"]);
  const entries = await readdir(REPO_ROOT, { withFileTypes: true });
  return entries
    .filter((entry) => entry.isDirectory() && !ignored.has(entry.name))
    .map((entry) => path.join(REPO_ROOT, entry.name))
    .filter((dir) => existsSync(path.join(dir, "theme.json")))
    .sort();
}

async function resolveThemeDir(rawThemeDir) {
  if (rawThemeDir) {
    const fromCwd = path.resolve(process.cwd(), rawThemeDir);
    if (existsSync(path.join(fromCwd, "theme.json"))) return fromCwd;
    const fromRepo = path.resolve(REPO_ROOT, rawThemeDir);
    if (existsSync(path.join(fromRepo, "theme.json"))) return fromRepo;
    throw new Error(`Theme directory does not contain theme.json: ${rawThemeDir}`);
  }
  throw new Error("Theme directory is required");
}

async function resolveThemeDirs(rawThemeDirs) {
  if (rawThemeDirs.length) {
    return Promise.all(rawThemeDirs.map(resolveThemeDir));
  }
  const discovered = await discoverThemeDirs();
  if (!discovered.length) throw new Error("No theme directories found");
  return discovered;
}

function readJson(filePath) {
  try {
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch (error) {
    throw new Error(`Failed to read JSON ${filePath}: ${error.message}`);
  }
}

function sha256(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

function assertBasename(name, field) {
  if (typeof name !== "string" || !name || path.basename(name) !== name) {
    throw new Error(`${field} must be a file name in the theme directory`);
  }
}

function fileEntry(themeDir, fileName) {
  const filePath = path.join(themeDir, fileName);
  const mediaType = MEDIA_TYPES.get(fileName.toLowerCase());
  if (!mediaType) throw new Error(`Unsupported package file: ${fileName}`);
  if (!existsSync(filePath)) throw new Error(`Missing package file: ${filePath}`);
  return {
    path: fileName,
    mediaType,
    bytes: statSync(filePath).size,
    sha256: sha256(filePath),
  };
}

function ensureManifest(themeDir, theme) {
  const manifestPath = path.join(themeDir, "manifest.json");
  const manifest = existsSync(manifestPath)
    ? readJson(manifestPath)
    : {
        packageVersion: 1,
        themeId: theme.id,
        version: "1.0.0",
        skinApiVersion: 1,
        minClientVersion: DEFAULT_CLIENT_VERSION,
        platforms: ["macos", "windows"],
        capabilities: ["background", "tokens", "safe-css"],
        publisher: { id: "local", displayName: "Local" },
        license: "Personal Use",
        provenance: {
          aiGenerated: false,
          summary: "Local DreamSkin theme package.",
        },
        files: [],
        createdAt: new Date().toISOString(),
      };

  manifest.themeId = theme.id;

  const files = ["theme.json", theme.image];
  if (existsSync(path.join(themeDir, "theme.css"))) files.push("theme.css");
  if (existsSync(path.join(themeDir, "LICENSE.txt"))) files.push("LICENSE.txt");

  manifest.files = [...new Set(files)].map((name) => fileEntry(themeDir, name));
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: options.cwd ?? REPO_ROOT,
    encoding: "utf8",
    stdio: options.stdio ?? "pipe",
  });
  if (result.status !== 0) {
    const output = [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
    throw new Error(`${command} ${args.join(" ")} failed${output ? `:\n${output}` : ""}`);
  }
  return result;
}

async function zipPackage(themeDir, manifest, outPath) {
  await mkdir(path.dirname(outPath), { recursive: true });
  const staging = mkdtempSync(path.join(tmpdir(), "dreamskin-package-"));
  const zipPath = path.join(staging, path.basename(outPath));
  const packageFiles = ["manifest.json", ...manifest.files.map((entry) => entry.path)];

  try {
    for (const file of packageFiles) {
      const source = path.join(themeDir, file);
      const target = path.join(staging, file);
      writeFileSync(target, readFileSync(source));
    }

    run("zip", ["-q", "-X", zipPath, ...packageFiles], { cwd: staging });
    writeFileSync(outPath, readFileSync(zipPath));
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

function findValidator(explicitPath) {
  if (explicitPath) return explicitPath;
  const repo = process.env.DREAM_SKIN_REPO || DEFAULT_DREAM_SKIN_REPO;
  return path.join(repo, "macos", "assets", "theme-package-validator.mjs");
}

function validatePackage(themeDir, options) {
  if (!options.validate) return null;
  const validator = findValidator(options.validator);
  if (!existsSync(validator)) {
    return { skipped: true, reason: `validator not found: ${validator}` };
  }
  const stage = mkdtempSync(path.join(tmpdir(), "dreamskin-validate-"));
  try {
    const result = run(process.execPath, [
      validator,
      "--source", themeDir,
      "--stage", stage,
      "--platform", options.platform,
      "--client-version", options.clientVersion,
    ]);
    return JSON.parse(result.stdout);
  } finally {
    rmSync(stage, { recursive: true, force: true });
  }
}

async function packageTheme(themeDir, options) {
  const theme = readJson(path.join(themeDir, "theme.json"));
  assertBasename(theme.image, "theme.json.image");
  if (typeof theme.id !== "string" || !theme.id) throw new Error("theme.json.id is required");
  if (!MEDIA_TYPES.has(theme.image.toLowerCase())) {
    throw new Error(`theme.json.image must be one of: background.jpg, background.png, background.webp`);
  }

  const manifest = ensureManifest(themeDir, theme);
  const outPath = options.out ?? path.join(options.dist, `${theme.id}-dreamskin-official.zip`);
  await zipPackage(themeDir, manifest, outPath);
  const validation = validatePackage(themeDir, options);

  return {
    themeDir,
    manifest: path.join(themeDir, "manifest.json"),
    package: outPath,
    files: ["manifest.json", ...manifest.files.map((entry) => entry.path)],
    validation,
  };
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const themeDirs = await resolveThemeDirs(options.themeDirs);
  if (options.out && themeDirs.length !== 1) {
    throw new Error("--out can only be used when packaging one theme");
  }
  const results = [];
  for (const themeDir of themeDirs) {
    results.push(await packageTheme(themeDir, options));
  }

  process.stdout.write(`${JSON.stringify({
    count: results.length,
    packages: results,
  }, null, 2)}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error.message}\n`);
  process.exit(1);
});
