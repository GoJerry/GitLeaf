#!/bin/bash
# Run from a macOS shell with Xcode Command Line Tools, Node.js 22+ and Git 2.38+.
set -euo pipefail
umask 022

die() { printf 'GitLeaf: %s\n' "$*" >&2; exit 1; }
[[ $# -le 1 ]] || die 'Usage: bash macos/build.sh [--bundle-node]'
case "${1:-}" in
  '') bundled=0 ;;
  --bundle-node) bundled=1 ;;
  *) die 'Usage: bash macos/build.sh [--bundle-node]' ;;
esac
[[ "$(/usr/bin/uname -s)" == Darwin ]] || die '请在 macOS 上构建 GitLeaf.app。'
root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"
command -v node >/dev/null || die '构建需要 Node.js 22 或更高版本。'
node -e 'process.exit(parseInt(process.versions.node, 10) >= 22 ? 0 : 1)' \
  || die '构建需要 Node.js 22 或更高版本。'
version="$(node -p 'require("./package.json").version')"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]] || die 'package.json 版本应为三段数字。'
/usr/bin/xcrun --sdk macosx --find clang >/dev/null || die '请安装 Xcode 命令行工具。'
for required in LICENSE LICENSE-lucide public/index.html public/app.js public/desktop.js server/desktop.mjs; do
  [[ -s "$required" ]] || die "缺少 $required"
done

flavor=universal
architectures=(arm64 x86_64)
if (( bundled )); then
  flavor="$(node -p 'process.arch')"
  case "$flavor" in
    arm64) architectures=(arm64) ;;
    x64) architectures=(x86_64) ;;
    *) die "不支持的 Node.js 架构 $flavor" ;;
  esac
fi
release="$root/release"
[[ ! -L "$release" ]] || die 'release 不能是符号链接。'
mkdir -p "$release"
work="$(mktemp -d "$release/.gitleaf-macos.XXXXXXXX")"
cleanup() {
  if [[ -d "$work" && "$work" == "$release"/.gitleaf-macos.* ]]; then
    /bin/rm -rf "$work"
  fi
}
trap cleanup EXIT
app="$work/GitLeaf.app"
contents="$app/Contents"
resources="$contents/Resources"
payload="$resources/app"
launcher="$contents/MacOS/GitLeaf"
plist="$contents/Info.plist"
archive="GitLeaf-macOS-$flavor.zip"
mkdir -p "$contents/MacOS" "$payload/public" "$payload/server"
printf 'Building GitLeaf %s (%s)\n' "$version" "$flavor"

# Only copy application resources, never the current workspace, tests or caches.
/usr/bin/install -m 644 LICENSE LICENSE-lucide package.json "$payload/"
/usr/bin/install -m 644 public/*.js public/*.css public/*.svg "$payload/public/"
# WebKit may use an opaque origin for app-provided URL schemes. Explicitly
# authorize only this app's scheme in the existing local-only document policy.
/usr/bin/sed "s/'self'/'self' gitleaf:/g" public/index.html > "$payload/public/index.html"
/usr/bin/install -m 644 server/*.mjs "$payload/server/"
# Import the staged dependency tree before signing, including search and account modules.
node "$payload/server/desktop.mjs" --check || die '应用内的 Git 引擎或资源不完整。'
/usr/bin/sed "s/__VERSION__/$version/g" macos/Info.plist > "$plist"

verify_architectures() {
  local actual arch
  actual="$(/usr/bin/xcrun lipo -archs "$1")"
  for arch in "${architectures[@]}"; do
    [[ " $actual " == *" $arch "* ]] || die "$1 缺少 $arch 架构。"
  done
}
sign() { /usr/bin/codesign --force --sign - --timestamp=none "$1"; }
verify_signature() { /usr/bin/codesign --verify --strict --verbose=2 "$1"; }

if (( bundled )); then
  helper="$contents/Helpers/node"
  node scripts/runtime.mjs "$helper" "$resources/LICENSE-node"
  [[ -s "$resources/LICENSE-node" && -f "$helper" && ! -L "$helper" ]] || die '内置 Node.js 或授权文件不完整。'
  chmod 755 "$helper"
  verify_architectures "$helper"
  # A Homebrew Node may depend on libraries outside macOS and the app bundle.
  # Fail before publishing an archive which only works on the build machine.
  external="$(/usr/bin/xcrun otool -L "$helper" | /usr/bin/awk '
    /^[[:space:]]/ && $1 !~ /^\/usr\/lib\// && $1 !~ /^\/System\/Library\// { print $1 }')"
  [[ -z "$external" ]] || die "Node.js 依赖额外动态库，请改用官方二进制包。$external"
  minimum="$(/usr/bin/xcrun otool -l "$helper" | /usr/bin/awk '
    $1 == "cmd" { legacy=($2 == "LC_VERSION_MIN_MACOSX") }
    ($1 == "minos" || (legacy && $1 == "version")) && !found { print $2; found=1 }')"
  os_version_pattern='^[0-9]+\.[0-9]+(\.[0-9]+)?$'
  [[ "$minimum" =~ $os_version_pattern ]] || die '无法读取 Node.js 所需的 macOS 版本。'
  if [[ "${minimum%%.*}" -ge 12 ]]; then
    /usr/bin/plutil -replace LSMinimumSystemVersion -string "$minimum" "$plist"
  fi
  /usr/bin/plutil -insert GitLeafBundledNode -bool YES "$plist"
  # Preserve a valid upstream signature. Sign unsigned Mach-O helpers before the enclosing bundle.
  if ! /usr/bin/codesign --display "$helper" >/dev/null 2>&1; then sign "$helper"; fi
  verify_signature "$helper"
  [[ "$("$helper" --version)" == "$(node --version)" ]] || die '内置 Node.js 版本与构建环境不一致。'
fi
/usr/bin/plutil -lint "$plist"

# Render every Retina and standard icon size using only macOS frameworks.
mkdir "$work/GitLeaf.iconset"
/usr/bin/xcrun --sdk macosx clang -Os -fobjc-arc macos/Icon.m \
  -framework Foundation -framework CoreFoundation -framework CoreGraphics -framework ImageIO -o "$work/render-icon"
"$work/render-icon" "$work/GitLeaf.iconset"
/usr/bin/iconutil -c icns -o "$resources/GitLeaf.icns" "$work/GitLeaf.iconset"

flags=(-Os -fobjc-arc -mmacosx-version-min=12.0 -framework AppKit -framework Foundation -framework CoreFoundation -framework WebKit)
for arch in "${architectures[@]}"; do flags+=(-arch "$arch"); done
/usr/bin/xcrun --sdk macosx clang "${flags[@]}" macos/Launcher.m macos/Desktop.m -o "$launcher"
chmod 755 "$launcher"
sign "$app"
/usr/bin/ditto -c -k --keepParent --sequesterRsrc "$app" "$work/$archive"

# Verify the actual downloadable artifact after moving it to a path with spaces.
unpacked="$work/解压 验证"
mkdir "$unpacked"
/usr/bin/ditto -x -k "$work/$archive" "$unpacked"
copy="$unpacked/GitLeaf.app"
check="$copy/Contents/MacOS/GitLeaf"
[[ -x "$check" ]] || die '解压后启动器无法执行。'
verify_architectures "$check"
verify_signature "$copy"
for license in LICENSE LICENSE-lucide; do
  /usr/bin/cmp "$license" "$copy/Contents/Resources/app/$license"
done
export GITLEAF_HOME="$work/临时 用户目录"
if (( bundled )); then
  verify_signature "$copy/Contents/Helpers/node"
  verify_architectures "$copy/Contents/Helpers/node"
  /usr/bin/cmp "$resources/LICENSE-node" "$copy/Contents/Resources/LICENSE-node"
  # A bad external override must never replace the bundled runtime.
  export GITLEAF_NODE="$work/no such node"
else
  if GITLEAF_NODE="$work/no such node" "$check" --check >"$work/no-node.log" 2>&1; then
    die '缺少 Node.js 时 --check 应失败。'
  fi
  grep -q 'Node.js 22' "$work/no-node.log"
fi
if GITLEAF_GIT="$work/no such git" "$check" --check >"$work/no-git.log" 2>&1; then
  die '缺少 Git 时 --check 应失败。'
fi
grep -q 'Git 2.38' "$work/no-git.log"
"$check" --check
"$check" --smoke

# Keep a previous universal build intact when adding a self-contained Node variant.
[[ ! -L "$release/$archive" && ! -d "$release/$archive" ]] || die 'ZIP 输出位置无效。'
if (( ! bundled )); then
  destination="$release/GitLeaf.app"
  [[ ! -L "$destination" ]] || die '拒绝覆盖符号链接。'
  if [[ -e "$destination" ]]; then
    old_id="$(/usr/bin/plutil -extract CFBundleIdentifier raw -o - "$destination/Contents/Info.plist")"
    [[ "$old_id" == io.github.gojerry.GitLeaf ]] || die '输出位置已被其他应用占用。'
    /bin/mv "$destination" "$work/previous.app"
  fi
  /bin/mv "$app" "$destination"
  printf 'Created %s\n' "$destination"
fi
/bin/mv -f "$work/$archive" "$release/$archive"
printf 'Verified %s\n' "$release/$archive"
