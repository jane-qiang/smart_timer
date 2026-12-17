# 把 smart_timer 推到 GitHub 并安装到 iPad（Windows 全流程）

> 适用：只有一台 Windows 电脑、没有 Mac、唯一 iOS 设备是 iPad。
> 本文所有命令都在 **PowerShell** 里执行，可逐条复制粘贴。
> 关键事实：**iOS 编译只能在云端的 macOS runner 上完成**，你的 Windows 只负责"推代码 + 下载 ipa + 侧载"。

---

## 0. 当前项目真实状态（已实测）

| 检查项 | 结论 |
| --- | --- |
| 是否装了 Git | ❌ **没装**（`git` 不在 PATH，执行任何 git 命令都会报"无法将 git 项识别为..."）→ 先做第 1 步 |
| 是否已是 git 仓库 | ❌ 没有 `.git` 目录，尚未 `git init` |
| 是否已有远程仓库 | ❌ 无 remote |
| `.gitignore` 是否排除依赖与产物 | ✅ 已排除 `node_modules/`、`dist/`、`ios/App/App/public/`、`ios/App/Pods/`、`ios/App/Podfile.lock`、`*.ipa`、`build/`、`*.log`、`.trae/` |
| 是否有不该提交的文件 | ✅ 已清理（旧的 `.vitest.log` 已删除）；无 `.env`、证书、密钥、`.mobileprovision` 等凭据文件 |
| 大文件 | ✅ 无 >5MB 的待提交文件；最大的是两个 30 秒铃声 `bell-down.wav` / `bell-up.wav` 各约 1.3MB，合计约 2.9MB，正常 |
| CI 必需文件 | ✅ `package-lock.json` 存在（`npm ci` 依赖它）、`.github/workflows/ios-unsigned-ipa.yml` 已就位 |
| iOS 最低版本 | ✅ 已统一为 iOS 15.0（`Podfile` + Xcode 工程），避免新版 Xcode 报"deployment target 过低" |

> 也就是说：**除了没装 Git、还没初始化仓库，其它都准备好了。**

---

## 1. 安装 Git for Windows（一次性）

在 PowerShell 里执行（有 winget 的话最快）：

```powershell
winget install --id Git.Git -e --source winget
```

如果没有 winget 或失败：打开 <https://git-scm.com/download/win> 下载 64-bit 安装包，一路"下一步"即可（默认选项就够用，会自带"Git Credential Manager"用于登录 GitHub）。

装完后**必须关掉当前 PowerShell 窗口再重新打开**（PATH 才会生效），然后验证：

```powershell
git --version
```

看到 `git version 2.x.x` 就成功了。

### 1.1 首次身份配置（只做一次）

```powershell
git config --global user.name "你的名字或昵称"
git config --global user.email "你的GitHub邮箱"
git config --global init.defaultBranch main
```

> `init.defaultBranch main` 很重要：Git 默认可能叫 `master`，而 GitHub 默认是 `main`，提前统一可避免后面"分支名不一致"的报错。

---

## 2. 在 GitHub 上创建空仓库

1. 浏览器登录 GitHub → 右上角 `+` → **New repository**。
2. Repository name 填 `smart_timer`（或任意名字）。
3. **不要**勾选 *Add a README file*、**不要**选 *.gitignore*、**不要**选 *license*（勾了会让首次推送被拒，见 §9-3）。
4. 可见性选择：
   - **Public**：Actions 的 macOS 构建**免费且不限量**，推荐。
   - **Private**：每月 2000 分钟免费额度，但 macOS runner 按 10 倍计费 → 实际约 200 分钟/月；本项目一次构建约 5–15 分钟，一个月约 15–30 次，也够用。
5. 点 **Create repository**，页面会显示仓库地址，形如 `https://github.com/你的用户名/smart_timer.git`——**记下它**。

---

## 3. 本地初始化并首次提交

> 注意：项目路径里有空格，**路径必须加引号**。

```powershell
cd "d:\vide codings\smart_timer"
git init
```

**先确认忽略规则生效**（重要，否则会把 300MB+ 的 `node_modules` 传上去）：

```powershell
git add .
git status --short
```

在输出里**不应该**出现 `node_modules/`、`dist/`、`ios/App/App/public/`、`.trae/`。
如果出现了，先执行：

```powershell
git rm -r --cached node_modules dist ios/App/App/public .trae
```

然后提交：

```powershell
git commit -m "初始化：课堂计时器（Web 核心 + Capacitor iOS 壳）"
```

---

## 4. 关联远程仓库并推送

把下面的 `<你的用户名>` 换成你的：

```powershell
git remote add origin https://github.com/<你的用户名>/smart_timer.git
git branch -M main
git push -u origin main
```

- 第一次推送会弹出浏览器窗口让你登录 GitHub（Git Credential Manager），点 **Sign in with your browser** 授权即可，之后不用再登录。
- 如果弹的是命令行要账号密码：**密码处不要填 GitHub 登录密码**（GitHub 早已禁用），要填 Personal Access Token，见 §9-2。

推送成功的标志：最后出现 `branch 'main' set up to track 'origin/main'`。

刷新 GitHub 页面，应该能看到 `src/`、`public/`、`ios/`、`.github/`、`DESIGN.md` 等，**看不到 `node_modules`**。

---

## 5. 在 Actions 里触发 ipa 构建

1. 打开仓库页面 → 顶部 **Actions** 标签。
2. 左侧列表点 **iOS 未签名 ipa 构建**。
3. 右侧有提示"该工作流只有 workflow_dispatch 触发器"，点 **Run workflow** → 分支保持 `main` → 再点绿色 **Run workflow**。
4. 等 30 秒刷新，会出现一次运行记录，点进去看实时日志。全过程约 **5–15 分钟**，依次执行：
   `npm ci` → 生成音效/图标 → `npm run build` → `cap sync ios` → `pod install` → `xcodebuild`（不签名）→ 打包 ipa。
5. 全部变绿后，回到该次运行的**底部 Artifacts** 区域，点 **smart-timer-unsigned-ipa** 下载。

> ⚠️ 下载下来的文件是 **zip**，里面才是 `smart-timer-unsigned.ipa`。**必须先解压**，Sideloadly 只认 `.ipa`。
> ⚠️ Artifact 默认保留 **14 天**，过期就重新跑一次工作流。

---

## 6. Windows 上侧载到 iPad（Sideloadly）

### 6.1 一次性准备

1. 安装 **Sideloadly**：<https://sideloadly.io>（Windows 版）。
2. 安装 **iTunes**（Apple 官网下载的 Windows 版，或 Microsoft Store 的 **Apple Devices**）——Sideloadly 依赖它的驱动识别设备。
3. **iPad 侧**：
   - 数据线连接电脑，iPad 上点"信任此电脑"并输入锁屏密码。
   - 打开 iPad「设置 → 隐私与安全性 → **开发者模式**」→ 打开 → 重启 iPad（iPadOS 16 及以上必须有这一步，否则装上也打不开）。
4. Windows 上先打开一次 iTunes，确认能看到你的 iPad。

### 6.2 安装 App

1. 打开 Sideloadly，`iOS device` 处应自动显示你的 iPad（没显示就点刷新/换 USB 口/换线）。
2. 把解压出来的 `smart-timer-unsigned.ipa` 拖进 **IPA** 框。
3. `Apple ID` 填你自己的 Apple 账号（免费账号即可，不需要付费开发者账号）。
4. 点 **Start**，按提示输入 Apple ID 密码。
   - 若开了双重认证，Sideloadly 会提示你生成专用密码 / 或在 iPad 上点"允许"。
   - 第一次会花 1–3 分钟（上传 + 签名 + 安装）。
5. **信任证书**：iPad「设置 → 通用 → VPN 与设备管理 → 开发者 App → 你的 Apple ID → 信任」。
6. 回主屏打开「课堂计时器」。首次打开若提示"未受信任的开发者"，重复第 5 步。

### 6.3 免费账号的硬性限制（必须知道）

- **证书 7 天过期**：第 8 天 App 会打不开并提示"不再可用"。重签方法见 §7。
- 同一免费账号同时最多 **3 个**自签 App、每年 **10 台**设备。
- 不能用 TestFlight / Ad Hoc 分发。
- 想彻底摆脱 7 天重签：购买 Apple Developer Program（99 美元/年），证书 1 年有效，可走 TestFlight。

---

## 7. 每 7 天重签（最短流程）

不用重新构建，**旧 ipa 直接重签即可**：

1. 打开 Sideloadly，拖入上次下载的 `smart-timer-unsigned.ipa`（保存在本地别删）。
2. Apple ID 保持同一个 → Start → 等完成。
3. iPad 上如果提示未受信任，再去「设置 → 通用 → VPN 与设备管理」信任一次。

> 建议把 ipa 单独存一个固定文件夹（例如 `D:\ipa\`），并在手机日历里设一个"每周重签"提醒。

---

## 8. 以后改了代码，怎么更新到 iPad

```powershell
cd "d:\vide codings\smart_timer"
npm run check:bom        # 提交前自检：确认没有 UTF-8 BOM
git add .
git commit -m "说明这次改了什么"
git push
```

然后重复 §5（Actions → Run workflow）→ §6.2（拖新 ipa 重装）。

> 本地自测用 `npm run dev`，浏览器打开 <http://localhost:5173>；设置里打开「测试模式（秒级）」可把 40 分钟缩成 40 秒快速看完整流程。

---

## 9. 常见报错对照表

| # | 报错 / 现象 | 原因 | 处理 |
| --- | --- | --- | --- |
| 1 | `git : 无法将"git"项识别为 cmdlet...` | Git 没装，或装了没重开终端 | 执行 §1，关掉 PowerShell 重新打开；仍不行检查系统环境变量 PATH 里是否有 `C:\Program Files\Git\cmd` |
| 2 | `remote: Support for password authentication was removed` / 一直要密码 | GitHub 不再接受账号密码 | 用浏览器登录方式（Git Credential Manager）最省事；或用 PAT：GitHub → Settings → Developer settings → Personal access tokens (classic) → Generate new token（勾 `repo`）→ 密码框粘贴 token。**token 不要写进任何文件** |
| 3 | `! [rejected] main -> main (fetch first)` / `non-fast-forward` | 远程仓库里已有提交（比如创建时勾了 README） | 推荐：`git pull origin main --allow-unrelated-histories` → 有冲突就改好 → `git add .` → `git commit -m "merge"` → `git push -u origin main`。只有在确定远程只有自动生成的 README 且可丢弃时，才用 `git push -u origin main --force` |
| 4 | 推送时分支名对不上（提示 `master` 而远程是 `main`） | Git 默认分支名不同 | `git branch -M main` 后重新 `git push -u origin main`；仓库设置里也可改默认分支 |
| 5 | 推送卡住 / 仓库几百 MB / 传输超时 | 把 `node_modules` 提交进去了 | `git rm -r --cached node_modules dist ios/App/App/public` → `git commit -m "移除依赖目录"`。若历史里已经有大文件、清理麻烦，最省事的做法：删掉 `.git` 目录后从 §3 重来（GitHub 上的仓库也删了重建） |
| 6 | `remote: error: GH001: Large files detected`（>100MB） | 单个文件超 GitHub 限制 | 同上；本项目正常提交总量约 6MB，不应出现 |
| 7 | `fatal: not a git repository` | 当前目录不对 | `cd "d:\vide codings\smart_timer"` 再执行 |
| 8 | Actions 里 `npm ci` 报 `package.json and package-lock.json are not in sync` | lock 文件过期 | 本地执行 `npm install`，把更新后的 `package-lock.json` 提交推送，再重跑 |
| 9 | Actions 里 `does not contain a scheme named "App"` | Capacitor 的 iOS 模板**不带共享 scheme**，云端全新 checkout 上 `xcodebuild -scheme App` 找不到方案 | 仓库已补 `ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme`（务必提交推送）；本地核对：`git ls-files ios/App/App.xcodeproj` 应能看到该文件 |
| 10 | Actions 里 `NativeAudioPlugin.swift` 编译报错 | Swift 插件首次编译（本地无法预编译验证） | 看日志里**第一个** `error:`，把内容发我修。临时救急：在 `ios/App/App.xcodeproj/project.pbxproj` 里删掉 `NativeAudioPlugin.swift` 的编译引用，JS 会自动降级为网页音频（能跑，但锁屏不保证响） |
| 11 | `The iOS deployment target ... is set to 14.0, but the range of supported ... is 15.0 to ...` | 新版 Xcode 提高了最低版本 | 本仓库已统一为 15.0；若你换过工程，改 `ios/App/Podfile` 的 `platform :ios, '15.0'` 与 Xcode 的 Deployment Target |
| 12 | Actions 报 `Resource not accessible by integration` 或 `permissions` | 仓库 Actions 权限被限制 | 仓库 Settings → Actions → General → Workflow permissions 选 *Read and write* |
| 13 | Sideloadly 显示 `Unable to connect` / 看不到设备 | iTunes 驱动或线材问题 | 先开 iTunes 确认能识别 iPad；换原装线、换 USB 口、重启 Apple Mobile Device Service；Windows 设备管理器里看是否有叹号 |
| 14 | iPad 打开 App 提示"未受信任的开发者" | 证书未信任 | 设置 → 通用 → VPN 与设备管理 → 开发者 App → 信任 |
| 15 | App 装上但点开闪退 / 提示"需要在设置中启用开发者模式" | iPadOS 16+ 未开开发者模式 | 设置 → 隐私与安全性 → 开发者模式 → 打开 → 重启 iPad |
| 16 | 第 8 天 App 打不开，提示"不再可用" | 免费证书 7 天到期 | 按 §7 重新侧载一次 |
| 17 | Actions 页面找不到下载按钮 | Artifact 已过 14 天保留期 | 重新 Run workflow |
| 18 | 工作流列表里看不到「iOS 未签名 ipa 构建」 | `.github/workflows/` 没推上去 | 确认 `git ls-files .github` 有输出；没有就 `git add .github` 并提交推送 |
| 19 | `cap sync` 里报 `Nanaimo::Reader::ParseError - Invalid character "\xEF" in unquoted string` | `project.pbxproj` 被存成了 **UTF-8 带 BOM**（CocoaPods 的 Nanaimo 解析器不认 BOM） | 用 UTF-8 **无 BOM** 重存该文件；本地先跑 `npm run check:bom` 自检，CI 现在也会在最早一步直接拦截 |

---

## 9.1 构建失败时，需要发我哪几行日志

现在的工作流在失败时会自动把完整构建日志打包成 **`build-log`**（运行页面底部 Artifacts），这是最快的方式。如果拿不到，按下面顺序取：

1. 打开失败的那次运行页面，左侧步骤列表里找到打红叉的那一步（例如 `编译（不签名）`）——**先告诉我步骤名**。
2. 点开该步骤，把**最后 40 行左右**贴出来（通常最后几行就是真正原因）。
3. 在该步骤日志里搜索这几个关键词，命中行最重要：
   - `error:` / `error `
   - `** BUILD FAILED **`
   - `The following build commands failed`
   - `xcodebuild: error:`
   - `npm error`（依赖相关）
   - `Scheme` / `scheme`
4. 如果是 `编译（不签名）` 步骤失败，发我从**第一条 `error:`** 开始往后的 20 行（后面往往是连锁报错，第一条最关键）。
5. 顺带贴三个环境版本（日志开头"打印环境信息"步骤就有）：`xcodebuild -version`、`pod --version`、`node -v`。

> 不需要贴整份日志（几千行）；步骤名 + 第一条 `error:` + 最后 20 行，足够定位。

## 9.2 首次 CI 运行逐步骤复盘（2026-12-17，commit `b5d1e1f`）

流水线实际执行到第 8 步就中断了，后面的步骤全部未执行。逐条对照：

| # | 步骤 | 结果 | 关键证据（日志原文） |
| --- | --- | --- | --- |
| 1 | Set up job | ✅ | macOS 15.8.3 `arm64`，Xcode **16.4 (16F6)**，iOS SDK **18.5**，CocoaPods **1.17.0**，ruby 3.3.14，node v22.23.5 / npm 10.9.9 |
| 2 | 检出代码（`actions/checkout@v5`） | ✅ | 仓库 `jane-qiang/smart_timer`，commit `b5d1e1f`，分支 `main`；**v5 在云端可用**（原先的 Node 20 警告已消失） |
| 3 | 准备 Node（`setup-node@v5`） | ✅ | `v22.23.5` / `10.9.9` |
| 4 | 打印环境信息 | ✅ | 见上一行；`-sdk iphoneos18.5` |
| 5 | 安装依赖（`npm ci`） | ✅ | `added 213 packages … in 4s`（另有 12 条 audit 提示，属依赖告警，不影响构建） |
| 6 | 生成音效与图标 | ✅ | 4 个 wav + `icon-192/512` + `iOS AppIcon-512@2x.png 已更新` |
| 7 | 构建 Web 产物 | ✅ | `tsc --noEmit` 无输出；`vite v6.4.6 ✓ 33 modules transformed … ✓ built in 300ms` |
| 8 | 同步 Web 产物到 iOS 工程 | ❌ | `✔ Copying web assets …`、`✔ Updating iOS plugins` 都成功；随后 **`✖ Updating iOS native dependencies with pod install - failed!`** → `✖ update ios - failed!` → `Process completed with exit code 1` |
| 9+ | 安装 Pods / scheme 诊断 / 编译 / 打包 / 上传 ipa | ⏭ 未执行 | 被第 8 步中断 |
| 14 | 失败时上传构建日志 | ⚠️ 执行但为空 | `No files were found with the provided path: xcodebuild.log`（失败发生在 xcodebuild 之前，日志文件根本没生成） |

失败根因链（日志原文）：

```
Nanaimo::Reader::ParseError - [!] Invalid character "\xEF" in unquoted string
1>  ﻿// !$*UTF8*$!          ← 行首那个不可见字符就是 UTF-8 BOM（EF BB BF）
   /nanaimo-0.4.0/lib/nanaimo/reader.rb:284:in `raise_parser_error'
   /xcodeproj-1.28.1/lib/xcodeproj/plist.rb:27:in `read_from_path'
   /cocoapods-1.17.0/lib/cocoapods/installer/analyzer.rb:1194 … inspect_targets_to_integrate
```

即：CocoaPods 解析 `ios/App/App.xcodeproj/project.pbxproj` 时被文件开头的 BOM 卡住。**BOM 来自之前用 PowerShell 批量改 Deployment Target 的那次写入**（PowerShell 5 的 `Set-Content` 会写 UTF-8 BOM）。已用字节级重写去掉 BOM，并新增 `npm run check:bom` 在 CI 最前面拦截。

### 本次并没有被验证到的部分（下次运行要看）

- **共享 scheme 修复是否有效**：`xcodebuild -list` 与 `xcodebuild -scheme App` 都没来得及跑。下次运行请看"确认 scheme 与 workspace"步骤是否列出 `App`。
- **Swift 插件 `NativeAudioPlugin.swift` 能否编译通过**：本地无 Xcode，只能等云端编译。
- **Pods 与 `use_frameworks!` 的集成**、`Release-iphoneos/App.app` 的产物路径。

### 顺带修掉的两个"排障体验"问题

| 问题 | 修法 |
| --- | --- |
| 失败发生在 xcodebuild 之前时，`build-log` 是空的 | `cap sync` 与 `pod install` 的输出改为 `tee cap-sync.log` / `tee pod-install.log`，失败时一并上传 |
| 看不到"scheme 到底有没有被提交" | 诊断步骤新增 `git ls-files ios/App/App.xcodeproj`，直接列出仓库里跟踪到的工程文件 |

### 非阻塞项（可以不管）

- `npm ci` 报 12 条 audit 漏洞：都来自开发依赖（vite/vitest 链路），不影响构建产物；如介意可后续单独升级。
- 日志尾部 `Node.js 20 is deprecated … actions/upload-artifact@v4`：只是官方提示，`upload-artifact` 目前最新稳定就是 v4，不影响结果。
- `checkout` 内部的 `hint: Using 'master' …`：checkout 自己临时 `git init` 的提示，与我们的仓库无关。

## 10. 安全与隐私提醒
- 本仓库**不需要、也没有**任何密钥、证书、Apple ID 密码或 token。Sideloadly 的 Apple ID 只填在它自己的界面里，不会进代码库。
- 如果仓库设为 Public，Actions 的**构建日志和产物是公开可下载的**；不希望别人拿到你的 ipa 就选 Private（注意 §2 的分钟额度）。
- 不要把 `.p12`、`.mobileprovision`、`.env`、PAT 提交进仓库；如需保存请放仓库外。

---

## 11. 可选：不想敲命令的人

装 **GitHub Desktop**（<https://desktop.github.com>），图形化完成同样的动作：
`File → Add local repository` 选 `d:\vide codings\smart_timer` → `Publish repository` → 之后再改代码只需在左下角填提交信息、点 `Commit to main` → `Push origin`。
Actions 那一步仍然要在浏览器里点 Run workflow，没有区别。

---

## 12. 一页速查（贴在手边）

```powershell
# 一次性
winget install --id Git.Git -e --source winget
git config --global user.name "昵称"
git config --global user.email "邮箱"
cd "d:\vide codings\smart_timer"
git init
git add .
git commit -m "初始化：课堂计时器"
git remote add origin https://github.com/<用户名>/smart_timer.git
git branch -M main
git push -u origin main

# 以后每次改完
git add .
git commit -m "改了什么"
git push
```

然后：GitHub → **Actions** → iOS 未签名 ipa 构建 → **Run workflow** → 等绿 → Artifacts 下载 → 解压 → **Sideloadly** 拖入 ipa + 填 Apple ID → Start → iPad 信任证书 → 打开 App。
