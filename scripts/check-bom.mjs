/**
 * 扫描仓库文本文件是否含 UTF-8 BOM。
 * 背景：CocoaPods 的 Nanaimo 解析 .pbxproj 时不认 BOM，会直接报
 *   Nanaimo::Reader::ParseError - Invalid character "\xEF" in unquoted string
 * 而 Xcode / git / 编辑器通常不会提示，所以必须在提交前与 CI 里各拦一道。
 *
 * 运行：npm run check:bom（本地 Windows 与 CI 通用）
 */
import { readdirSync, readFileSync } from 'node:fs';
import { extname, join, relative } from 'node:path';

const ROOT = process.cwd();

/** 不扫描的目录（依赖、构建产物、生成物） */
const SKIP_DIRS = new Set([
  'node_modules',
  'dist',
  '.git',
  '.trae',
  'Pods',
  'build',
  'Payload',
  'coverage',
  'xcuserdata',
]);

const SKIP_EXT = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.gif',
  '.webp',
  '.ico',
  '.wav',
  '.mp3',
  '.m4a',
  '.caf',
  '.ipa',
  '.zip',
  '.woff',
  '.woff2',
  '.ttf',
]);

/** 需要检查的文本文件类型（覆盖 iOS 工程文件与源码/配置） */
const CHECK_EXT = new Set([
  '.pbxproj',
  '.xcscheme',
  '.xcworkspacedata',
  '.plist',
  '.entitlements',
  '.swift',
  '.storyboard',
  '.json',
  '.webmanifest',
  '.yml',
  '.yaml',
  '.md',
  '.ts',
  '.tsx',
  '.css',
  '.html',
  '.mjs',
  '.js',
  '.xml',
  '.gitignore',
]);

const CHECK_NAMES = new Set(['Podfile', 'Podfile.lock', 'Gemfile', '.gitignore']);

function shouldCheck(name) {
  if (CHECK_NAMES.has(name)) return true;
  return CHECK_EXT.has(extname(name).toLowerCase());
}

const offenders = [];

function walk(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      // 跳过隐藏目录，但保留 .github（工作流也要求无 BOM）
      if (entry.name.startsWith('.') && entry.name !== '.github') continue;
      walk(join(dir, entry.name));
      continue;
    }
    if (!shouldCheck(entry.name)) continue;
    if (SKIP_EXT.has(extname(entry.name).toLowerCase())) continue;

    const full = join(dir, entry.name);
    const buf = readFileSync(full);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      offenders.push(relative(ROOT, full));
    }
  }
}

walk(ROOT);

if (offenders.length > 0) {
  console.error('❌ 发现含 UTF-8 BOM 的文件（会导致 CocoaPods / Xcode 解析失败）：');
  for (const file of offenders) console.error(`   - ${file}`);
  console.error('\n请用「UTF-8 无 BOM」重新保存这些文件后重试。');
  process.exit(1);
}

console.log('✅ 编码检查通过：未发现 UTF-8 BOM');
