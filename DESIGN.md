# 智能课堂计时器 设计方案（v2 · 已采纳评审意见）

| 项目 | 内容 |
| --- | --- |
| 项目代号 | smart_timer |
| 文档版本 | v2（v1 评审后修订，可进入开发） |
| 目标平台 | PC：Windows/macOS 浏览器 PWA；iPhone / iPad：**Capacitor 原生壳**（Web 代码 + 原生音频会话 + 本地通知） |
| 开发机 | Windows（`d:\vide codings\smart_timer`），核心功能与 PC 端全部在 Windows 上开发调试，**不依赖 Mac** |
| 交付形态 | Web 核心（一份代码） → PC 用 PWA，iOS/iPadOS 打成 App |

---

## 0. 评审决议（v1 → v2 的变更记录）

| 编号 | v1 待确认项 | 评审结论 | 对设计的影响 |
| --- | --- | --- | --- |
| D1 | Q1 锁屏/切后台是否必须可靠响铃 | **必须**。不能只做纯 Web，采用 **Capacitor 原生壳** + 后台音频 + 本地通知 | §3 技术形态改为"原生壳为主"，§5 新增"三层保障"，§13/§14 增加 `ios/` 与 Mac 构建路径 |
| D2 | Q2 响铃与下一阶段的关系 | **严格串行**：上课结束 → 响铃 30s → 铃停才开始休息倒计时；休息结束 → 响铃 30s → 铃停才开始上课倒计时 | §7 时序重写；状态机新增 `RING` 状态（v1 的"重叠"删除） |
| D3 | Q3 提前提醒节奏 | 剩余 2 分钟起，**每 30 秒一组，每组 6 声** | §8 参数化：`preAlertMinutes=2, interval=30s, beeps=6` |
| D4 | Q4 语音播报 | **需要**："下课时间到" / "上课时间到" | §6 增加 TTS 层（原生 AVSpeechSynthesizer / Web SpeechSynthesis） |
| D5 | Q5 课表预设 | **不做** | 从非目标确认；不建 `presets[]` |
| D6 | Q6 多设备同步 | **不做** | 纯本地存储 |
| D7 | Q7 误关页面后恢复 | **需要自动恢复**，按绝对时间戳恢复到"当前实际所处阶段与剩余时间" | §12 恢复算法（含跨多个阶段的中断） |
| N1 | 新增现实约束 | 开发机 Windows；iOS 打包需 Mac + Xcode + Apple ID（免费自签） | §14 专章：Windows 开发 + iOS 构建安装的路径对比 |
| N2 | 无 Mac、只有 Windows、唯一 iOS 设备是 iPad，且开发完成后才在 iPad 上测 | 原生壳改走 **云端 macOS 构建 ipa + Sideloadly 侧载**；同时保证 **iPad Safari 网页版当下即可完整使用**，并如实标注"锁屏不保证发声" | §14.3–§14.5 重写；§14.3.1 明确网页版能力边界；`.github/workflows/ios-unsigned-ipa.yml` |

---

## 1. 需求与验收标准

### 1.1 功能拆解

| 编号 | 需求要点 | 设计落点 |
| --- | --- | --- |
| F1 | 点击"计时开始"开始上课倒计时 | `IDLE --START--> CLASS` |
| F2 | 40 / 45 分钟或手动输入其它时长 | 预设 Chip（40、45）+ 自定义输入（1–180 分钟） |
| F3 | 剩 2 分钟"嘀嘀嘀" | 提前提醒里程碑：2:00 / 1:30 / 1:00 / 0:30，每组 6 声 |
| F4 | 倒计时结束持续响铃（下课铃） | `CLASS --TICK--> RING(下课)`，固定 30s |
| F5 | **铃停后**自动开始休息倒计时（10/15/自定义） | `RING --TICK--> BREAK`（严格串行，D2） |
| F6 | 休息剩 2 分钟"嘀嘀嘀" | 同一套里程碑机制 |
| F7 | 休息结束持续响铃（上课铃） | `BREAK --TICK--> RING(上课)` |
| F8 | 铃停后再开始上课，周而复始 | `RING(上课) --TICK--> CLASS` |
| F9 | 直到手动关闭结束 | "结束"按钮，长按 1.5s 防误触 |
| F10 | PC / iPhone / iPad 可用 | PC = PWA；iOS/iPadOS = Capacitor 壳 |
| F11 | **锁屏/切后台也一定能响**（D1） | 三层保障：后台音频会话保活 + 预排本地通知 + 恢复补偿（§5） |
| F12 | 语音播报"上课/下课时间到"（D4） | 响铃开始时播报，与铃声可叠加或先后 |
| F13 | 误关页面自动恢复（D7） | 运行时快照持久化 + 绝对时间重算（§12） |

### 1.2 验收标准（可测试）

1. 上课 40 分 / 休息 10 分：倒计时准确（1 小时内误差 < 1s）。
2. 剩 `02:00` 起出现"嘀嘀嘀"，**每 30 秒一组、每组 6 声**，共 4 组（2:00/1:30/1:00/0:30）。
3. 上课到 0 → 立即响下课铃 + 播报"下课时间到"，**期间休息倒计时保持 `10:00` 不动**；铃响满 30 秒后休息倒计时才从 `10:00` 开始递减。
4. 休息到 0 → 上课铃 + "上课时间到"，铃停后上课倒计时才从 `40:00` 开始。
5. 连续 3 轮循环无异常（轮次计数正确、时长不漂移）。
6. **iPhone/iPad 锁屏 5 分钟后解锁**：时间正确、跨过的提醒点会补发一次；期间到点的响铃从本地通知发出（声音可听）。
7. **切到别的 App 10 分钟后返回**：阶段与剩余时间正确，不重复刷屏响铃。
8. 杀掉 App 再冷启动：自动恢复到当前实际阶段与剩余时间，并提示"已恢复"。
9. PC 上刷新页面/关标签页再打开：同上。
10. 屏幕常亮生效；无法常亮时有明确提示。
11. 设备静音开关/勿扰开启时，UI 有可见引导（"铃声可能被系统静音"）。

---

## 2. 关键约束

| 约束 | 说明 | 设计对策 |
| --- | --- | --- |
| C1 | Web 页面进入后台会被节流/冻结（iOS 尤甚） | 绝对时间戳 + 里程碑队列（§4）；原生壳下再用后台音频保活（§5） |
| C2 | iOS 音频需用户手势解锁；静音开关会压掉 Web 音频 | 播放走**原生 AVAudioPlayer**（不受静音开关影响的 `.playback` 类目）；Web 端保留解锁流程 |
| C3 | iOS 本地通知的声音必须是 App 包内文件且 ≤ 30 秒 | 铃声正好 30s 并打进 bundle（`ring-down.caf` / `ring-up.caf`） |
| C4 | 网页无法后台常驻；App 被划掉后进程终止 | 预排未来 N 个时间点的本地通知作为"最后一道保险"（§5.2） |
| C5 | 屏幕熄灭 → 页面挂起 | Wake Lock + iOS 引导式访问建议（§5.4） |
| C6 | 三端尺寸差异大 | 响应式 + `clamp()` 字号（§11） |
| C7 | 课堂场景单机、插电、长期运行 | 无后端、无账号、纯本地（D5/D6） |
| C8 | 开发机是 Windows，无 Xcode | 核心逻辑与 PC 端 100% 在 Windows 闭环；仅 iOS 编译需 Mac（§14） |
| C9 | 免费 Apple ID 自签有效期 7 天 | 交付文档给出续签操作流程（§14.4） |

---

## 3. 最终架构与技术形态

### 3.1 形态决策修订（v1 的 A2 升级为 "Web 核心 + 原生壳"）

| 方案 | 结论 | 理由 |
| --- | --- | --- |
| A1 单文件 HTML | ❌ | 无法后台保活，不满足 D1 |
| **A2' Web 核心（Vite + TS + Preact）+ Capacitor 壳** | ✅ **采纳** | 一份业务代码：PC 侧 PWA 直接用；iOS 侧加原生层解决"锁屏也一定响" |
| A3 纯原生（SwiftUI + Kotlin 各写一套） | ❌ | 三端要三套代码，成本远高于收益 |
| A4 Electron + 移动端 PWA | ❌ | 桌面浏览器已够用；移动端仍不解决后台 |

关键点：**业务逻辑（状态机/计时/提醒调度）完全不依赖 Capacitor**，`core/` 是纯 TS 纯函数；原生能力通过 `PlatformPort` 接口注入（§3.3），因此 Windows 上 `npm run dev` 就能跑通全部功能。

### 3.2 分层架构

```
┌──────────────────────────────────────────────────────────────┐
│  UI 层  Preact 组件（TimerScreen / SettingsSheet / RingOverlay）│
├──────────────────────────────────────────────────────────────┤
│  应用层  Scheduler（唯一推进入口）+ 持久化快照                  │
├──────────────────────────────────────────────────────────────┤
│  内核层  core/（纯 TS，零平台依赖，可在 Node 单测）              │
│          clock（单调时钟）· milestones（提醒点）· machine（状态机）│
├──────────────────────────────────────────────────────────────┤
│  平台层  PlatformPort（接口）                                   │
│   ┌────────────────────────┐   ┌────────────────────────────┐ │
│   │ WebPlatform            │   │ CapacitorPlatform          │ │
│   │ Web Audio / <audio>    │   │ 原生 AVAudioPlayer(30s铃)   │ │
│   │ SpeechSynthesis        │   │ AVSpeechSynthesizer        │ │
│   │ Wake Lock + 视频兜底    │   │ 同 Web（WKWebView 内）      │ │
│   │ 无通知（前台可靠）      │   │ LocalNotifications 预排     │ │
│   └────────────────────────┘   └────────────────────────────┘ │
└──────────────────────────────────────────────────────────────┘
```

### 3.3 平台能力矩阵

| 能力 | PC（Edge/Chrome PWA） | iPhone / iPad（Capacitor） | 兜底 |
| --- | --- | --- | --- |
| 计时准确（前台） | ✅ | ✅ | 绝对时间戳 |
| 计时准确（切后台） | ✅（节流 + 补偿） | ✅（后台音频保活） | 恢复补偿 |
| 锁屏时响铃 | ✅（桌面不休眠即可） | ✅（后台音频 + 本地通知） | 本地通知 |
| App 被划掉后响铃 | — | ✅ 仅靠预排本地通知 | 通知预排 |
| 防熄屏 | ✅ Wake Lock | ✅（原生壳内有效；另建议引导式访问） | 视频 hack |
| 语音播报 | ✅ SpeechSynthesis | ✅ AVSpeechSynthesizer | 仅铃声 |
| 自定义铃声 30s | ✅ | ✅（bundle + 通知音） | — |

---

## 4. 计时内核：绝对时间 + 链式推进 + 追赶

### 4.1 为什么不是"每秒减一"

后台挂起、锁屏、切 App 都会让 `setInterval` 停摆。**唯一正确做法**：只存"阶段结束的绝对时刻"，每次渲染用 `endsAt - now()` 反算。

```
Clock.now() = epochAnchor + (performance.now() - perfAnchor)
  · performance.now 是单调时钟，不受用户改系统时间/NTP 校时影响
  · 页面被挂起后恢复，它仍反映真实流逝
  · 降级：无 performance.now 时用 Date.now()，并监控跳变（|Δ|>500ms 记一次事件）
```

### 4.2 时间轴（严格串行，D2）

一个完整周期的时间点全部由"链式相加"得到，**永远从上一段的计划结束时刻往后推，而不是从 `now` 往后推**，这样即使某次 tick 晚了 300ms 也不会累积漂移：

```
cycleStart
  ├─ CLASS   [cycleStart,                 cycleStart + C)          C = 上课时长
  ├─ RING①   [cycleStart + C,             cycleStart + C + 30s)    ← 下课铃，计时段之外
  ├─ BREAK   [cycleStart + C + 30s,       + B)                     B = 休息时长
  ├─ RING②   [.. ,                        + 30s)                   ← 上课铃
  └─ 下一轮 CLASS 从 RING② 结束时刻开始
```

即：**响铃 30 秒是"计时段之外"的固定插曲**，不占用上课/休息时长，也不会被"响铃时长"之外的任何因素缩短或延长。

### 4.3 里程碑（提醒点）

每个计时阶段（CLASS / BREAK）生成一组里程碑，`atMs` 均为绝对时刻：

```
for (at = endsAt - preAlertMs; at < endsAt; at += intervalMs)   // 默认 120s 起，步长 30s
    milestones.push({ id, atMs: at, kind: 'preAlert', done: false })
// 默认得到 2:00 / 1:30 / 1:00 / 0:30 四个点；阶段时长 ≤ preAlert 时自动只保留 > now 的点
```

`RING` 阶段不生成里程碑。

### 4.4 追赶（恢复时如何对齐到"当前实际阶段"）

```
advanceTo(now):
  cursor = state.anchorEndAt          // 当前段的计划结束时刻
  step = 0
  while (now >= cursor && step < MAX_STEPS /* 8 */) {
      cursor = nextBoundary(cursor)   // CLASS→+30s→BREAK→+B→RING→+30s→CLASS …（按链式表推进）
      step++
  }
  if (step >= MAX_STEPS) {                       // 中断太久（超过数个周期）
      重新以 now 为锚点开始"当前应处的阶段"，toast "检测到长时间中断，已重新对齐"
  } else {
      把状态直接置为 cursor 所属的阶段
      若 now 落在某个 RING 窗口内 → 进入 RING 并响铃（最多一次，不会连响多轮）
      否则 → 静默对齐，不补响
      若中断期间跨过 1 个以上提醒点 → 补发 1 组"嘀嘀嘀" + 一条 toast
  }
```

设计要点：**补发最多一次**，绝不"挂起 10 分钟回来连响 20 下"。

---

## 5. 后台/锁屏"一定能响"的三层保障（D1 核心）

| 层 | 机制 | 覆盖场景 | 失效条件 |
| --- | --- | --- | --- |
| **L1 后台音频会话保活** | iOS `UIBackgroundModes: audio` + `AVAudioSession` 类目 `.playback`，循环播放极低音量（-60dB）的保活音轨，使 App 在后台不被挂起 | 锁屏、切 App、后台长时间运行 | App 被划掉、系统极致省电杀进程 |
| **L2 预排本地通知** | 每次状态变化后，用 `LocalNotifications.schedule` 预排未来 8–16 个事件（4 个提醒点 + 2 个响铃 × 未来数轮），铃声用 bundle 内 30s 的 `ring-*.caf` | App 被冻结/被杀/后台音频失效 | 用户未授权通知、静音开关/勿扰、通知被系统关闭 |
| **L3 恢复补偿** | 回到前台/解锁时用 §4.4 追赶算法补状态、补一次提醒 | 任何中断 | 无（这是保底） |

补充说明：

- **L2 的铃声文件长度正好 30s**，与"响铃 30 秒"的产品定义完全吻合，系统通知音上限也是 30s，天然对齐。
- 通知内容做"人话化"：`下课时间到`, `上课时间到`, `还剩 2 分钟`（后者用短促提示音 + 静默，或只用视觉）。
- 若用户希望连静音开关/勿扰也能响：iOS 15+ 可用 `interruptionLevel: 'timeSensitive'`（需 `com.apple.developer.usernotifications.time-sensitive` 权限，免费自签可配置），文档在测试清单里给出验证项。
- **L1 的合规提示**：后台持续播放音频 + `audio` 后台模式，在正式上架 review 时可能被质疑"滥用后台音频"；本项目为**个人自用、免费自签旁加载**，不涉及上架审核，因此可行。若未来要上架，需改为"仅通知驱动"。

### 5.1 生命周期时序（App 在后台被 iOS 挂起前后）

```
用户点开始 → 建立音频会话（.playback）→ 播放 keepAlive 低音轨
   ↓ 锁屏 / 切 App
[L1] App 仍在后台运行（有持续音频） → Scheduler 每 250ms tick 正常推进
   ↓ 若被系统回收
[L2] 到点的本地通知弹出，播放 30s 铃声（不依赖 JS）
   ↓ 用户解锁回到 App
[L3] visibilitychange/resume → clock 重算 → 追赶 → 停止残留通知 → 恢复 keepAlive
```

### 5.2 通知预排策略

- 状态机每次进入新阶段 → **取消全部已排通知 → 重排**（避免重复响）。
- 预排窗口：未来 2 个完整周期（约 16 条），足够覆盖"App 被杀且长时间未打开"。
- 与前台音频互斥：App 在前台/活跃时，收到通知回调即静默丢弃（避免双响），由 App 内音频负责。

### 5.3 防熄屏

| 方案 | 采用 |
| --- | --- |
| Screen Wake Lock API | ✅ 主方案（PC Edge/Chrome、iOS 16.4+ 的 WKWebView） |
| 隐藏 1×1 循环静音视频 | ✅ 自动兜底（Wake Lock 失败时切换） |
| 系统设置引导 | ✅ 失败横幅提示"关闭自动锁定 / 开启引导式访问" |

### 5.4 iPad 课堂部署建议（写进使用说明）

- 插电 + 关闭自动锁定 + 设置 → 辅助功能 → 引导式访问（防止学生退出）。
- 把 App 放在首屏显眼位置。

---

## 6. 声音：音效文件 + 原生播放 + 语音播报

### 6.1 方案（v1 的 C2 合成声降级为兜底）

| 层 | 实现 | 说明 |
| --- | --- | --- |
| 播放器 | **原生 `AVAudioPlayer`**（iOS）/ **`HTMLAudioElement` + Web Audio 主增益**（PC） | 原生播放器 + `.playback` 会话：锁屏可播、不受静音开关影响 |
| 音效资源 | `public/sounds/` 下 3 个自生成 WAV（**用脚本合成，无版权风险**）：`beep.wav`（1 声）、`bell-down.wav`（30s 下课铃）、`bell-up.wav`（30s 上课铃） | 构建时复制进 App bundle；iOS 通知音另转 `caf` |
| 提示音时序 | 一组 = 6 声，每声 0.12s + 间隔 0.12s，组内循环 6 次 | 由播放器 `numberOfLoops` 或 JS 调度实现 |
| 语音 | `AVSpeechSynthesizer`（zh-CN）/ `SpeechSynthesisUtterance` | 在铃声开始的同时播报，与铃声错开 0.3s，避免糊在一起 |
| 保活音轨 | 单独 60s 极低音量循环文件 `keepalive.wav` | 与音效分离，静音时也不影响出声 |

> 用脚本生成音频（`scripts/gen-sounds.mjs` 直接写 PCM WAV）而不是下载现成铃声文件，避免版权问题，也能精确控制 30s 时长与音色。

### 6.2 Web 端音频解锁流程（PC / 纯浏览器访问时仍需要）

1. 用户点"计时开始"（真实手势）→ `ctx.resume()` → 播放 1 帧静音 buffer 作为解锁 probe；
2. 断言 `ctx.state === 'running'` 且 `currentTime` 在推进，否则置 `audioBlocked` 并显示"点击启用声音"；
3. 监听 `statechange`，被挂起时在恢复时立即 `resume()` 并补发漏掉的提醒。

### 6.3 音量

主音量（0–1，默认 0.8）+ 系统音量双重；淡入淡出 20ms 防爆音；设置面板提供"试听"按钮，逐项试听三种声音。

---

## 7. 阶段与响铃时序（严格串行）

```
 t=0          40:00                           42:00   42:30
  │             │                               │       │
  ▼             ▼                               ▼       ▼
┌──────────── 上课倒计时 40:00 ────────────┐ ┌─ 下课铃 30s ─┐
                                          ↑                ↑
                                   剩 2 分钟起            铃停瞬间
                              2:00/1:30/1:00/0:30          休息 10:00 开始
                              各 6 声嘀嘀嘀                 （严格串行）

 42:30        52:30                            52:30   53:00
  │             │                               │       │
  ▼             ▼                               ▼       ▼
┌──────────── 休息倒计时 10:00 ────────────┐ ┌─ 上课铃 30s ─┐
                                          ↑                ↑
                                   剩 2 分钟起         铃停瞬间
                              2:00/1:30/1:00/0:30      上课 40:00 开始
```

不可变规则：

1. 响铃 30 秒期间，下一阶段的倒计时**不启动**（数字冻结在完整时长，如 `10:00`）。
2. 铃响期间"结束"按钮可用；"暂停"按钮禁用（避免出现"暂停一个铃声"的歧义）。
3. 用户提前点停铃声 → 视为"铃已停"，立即开始下一阶段（`endsAt = now + 下一阶段时长`）。
4. 响铃 30 秒的时长可在设置中改为 15/30/60 秒（默认 30，D2 定死的默认值）。

---

## 8. 提前提醒节奏（D3）

| 项 | 值 |
| --- | --- |
| 起始点 | 阶段剩余 2 分钟 |
| 间隔 | 每 30 秒一组 → 共 4 组（2:00 / 1:30 / 1:00 / 0:30） |
| 每组 | 6 声"嘀"（0.12s 响 / 0.12s 停） |
| 可配 | 起始提前量（0–10 分钟，0=关闭）、间隔（0–300s，0=只响一组）、每组声数（1–9） |
| 阶段时长不足 2 分钟时 | 自动只保留 `at < endsAt` 的提醒点（不会出现负数） |

---

## 9. 参数与配置

### 9.1 `TimerConfig`（可持久化，设置面板可改）

| 字段 | 类型 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- | --- |
| `classMinutes` | number | 40 | 1–180 | 预设 40 / 45 |
| `breakMinutes` | number | 10 | 1–120 | 预设 10 / 15 |
| `ringSeconds` | number | **30** | 10–90 | 结束响铃时长（D2） |
| `preAlertMinutes` | number | **2** | 0–10 | 提前量，0 = 关闭 |
| `preAlertIntervalSec` | number | **30** | 0–300 | 提醒间隔，0 = 只响一组 |
| `preAlertBeeps` | number | **6** | 1–9 | 每组声数（D3） |
| `announceEnabled` | boolean | **true** | — | 语音播报（D4） |
| `announceText` | `{ class: string, break: string }` | 上课时间到 / 下课时间到 | — | 可自定义文案 |
| `volume` | number | 0.8 | 0–1 | 主音量 |
| `keepAudioAlive` | boolean | true | — | 后台保活（仅原生壳生效） |
| `keepScreenAwake` | boolean | true | — | 屏幕常亮 |
| `notificationsEnabled` | boolean | true | — | 预排本地通知（仅原生壳） |
| `preventAccidentalStop` | boolean | true | — | 结束需长按 1.5s |
| `secondsPrecision` | boolean | false | — | 测试用：允许秒级时长 |
| `theme` | `'auto' \| 'light' \| 'dark'` | auto | — | 主题 |

### 9.2 `TimerRuntime`（运行时快照，用于恢复）

| 字段 | 说明 |
| --- | --- |
| `status` | `idle / running / paused` |
| `phase` | `class / break / ring` |
| `ringKind` | `down / up`（`phase === 'ring'` 时有效） |
| `anchorEndAt` | 当前段（含响铃段）的计划结束绝对时刻 |
| `phaseStartedAt` | 当前段开始时刻（用于进度环） |
| `pausedRemainingMs` | 暂停冻结的剩余毫秒 |
| `milestones` | 当前段提醒点（含 `done`） |
| `cycleCount` | 已完成阶段数 |
| `updatedAt` | 快照写入时间（用于判断是否被长时间挂起） |

存储键：`smart_timer.config.v1` / `smart_timer.runtime.v1`，写入节流 1s。

### 9.3 边界规则

- 非法输入（空/0/负数/超限/非数字）→ 保留上次有效值 + 红框提示。
- 运行中修改时长 → 默认"下一阶段生效"，另有"立即应用到当前阶段"（二次确认，重置当前段）。
- 暂停时不允许点"结束"以外的操作改变阶段。

---

## 10. 状态机

### 10.1 状态（5 个）

| 状态 | 含义 | 主界面表现 |
| --- | --- | --- |
| `IDLE` | 未开始 / 已结束 | 显示设定时长，主按钮"计时开始" |
| `CLASS` | 上课倒计时 | 蓝色，"上课"，数字递减 |
| `RING` | 响铃中（30s，计时暂停） | 全屏高亮/脉动，大字"下课时间到"/"上课时间到"，副标题"铃声播放中 00:23"，显示"停止铃声" |
| `BREAK` | 休息倒计时 | 橙色，"休息" |
| `PAUSED` | 暂停 | 数字闪烁，主按钮"继续" |

正交标志：`preAlertActive`（最后 2 分钟视觉警示）、`audioBlocked`、`muted`、`persistWarning`。

`RING` 附带：`ringKind: 'down'|'up'`、`next: 'class'|'break'`。

### 10.2 转移表

| 当前 | 事件 | 条件 | 动作 | 下一状态 |
| --- | --- | --- | --- | --- |
| IDLE | `START` | 配置合法 | 解锁/初始化音频、申请 Wake Lock、请求通知权限、`anchorEndAt = now + C`、生成里程碑、预排通知、写快照 | CLASS |
| CLASS | `TICK` | 有到期 `preAlert` | 标记 done、播放 6 声、视觉警示 | CLASS |
| CLASS | `TICK` | `now >= anchorEndAt` | 停止提醒音、响下课铃 30s、播报"下课时间到"、`anchorEndAt += 30s`、取消并重排通知 | RING(down) |
| RING | `TICK` | `now >= anchorEndAt` | 停铃、`phaseStartedAt = now`、`anchorEndAt = now + B`、生成休息里程碑 | BREAK |
| BREAK | `TICK` | 到期 `preAlert` | 同 CLASS | BREAK |
| BREAK | `TICK` | `now >= anchorEndAt` | 响上课铃 + 播报"上课时间到"、`anchorEndAt += 30s` | RING(up) |
| RING | `TICK` | `now >= anchorEndAt` | 停铃、`anchorEndAt = now + C` | CLASS |
| RING | `STOP_RING` | 用户点"停止铃声" | 立即停铃，并按"铃已停"处理下一阶段（`anchorEndAt = now + 下一段时长`） | next 阶段 |
| CLASS/BREAK | `PAUSE` | — | `pausedRemainingMs = anchorEndAt - now`、停提醒音 | PAUSED |
| PAUSED | `RESUME` | — | `anchorEndAt = now + pausedRemainingMs`、按新 `anchorEndAt` 重算里程碑（已过点标 done） | 原阶段 |
| 任意 | `STOP`（长按 1.5s） | — | 停铃、释放 Wake Lock、取消通知、清 runtime、保留 config | IDLE |
| 任意 | `VISIBLE/RESUME_APP` | 运行中 | 重算时钟、`advanceTo(now)` 追赶、重新申请 Wake Lock/音频会话 | 可能切换 |
| CLASS/BREAK | `CONFIG_CHANGED` | 默认 | 写入 config，下一阶段生效 | 不变 |

### 10.3 状态图

```
                 START
      ┌────┐ ─────────► ┌───────┐  TICK(end)   ┌──────────────┐
      │IDLE│            │ CLASS │ ───────────► │ RING(down)   │
      └────┘ ◄───────── └───────┘              │ 30s 铃声+播报 │
        ▲   STOP(长按)      ▲                   └──────────────┘
        │                    │                          │ TICK(铃结束)
        │                    │ TICK(铃结束)             ▼
        │                    │                   ┌──────────────┐
        │              ┌──────────────┐ ◄─────── │ RING(up)     │
        │              │    BREAK     │  TICK(end)│ 30s 铃声+播报 │
        │              └──────────────┘          └──────────────┘
        │                    │
        │              PAUSE │  ▲ RESUME
        │                    ▼  │
        │              ┌────────┴─┐
        └──────────────│  PAUSED  │
             STOP      └──────────┘
```

### 10.4 内核伪代码

```ts
// 幂等：tick 调用多少次结果一致
function tick(now: number) {
  const s = state;

  if (s.status === 'paused' || s.status === 'idle') return;

  // 1) 提醒点（只在上课/休息阶段存在）
  const due = s.milestones.filter(m => !m.done && m.atMs <= now);
  if (due.length) {
    due.forEach(m => (m.done = true));
    audio.playBeeps(config.preAlertBeeps);          // 合并为一组，绝不叠加
  }

  // 2) 阶段边界（链式推进；追赶由 advanceTo 统一处理）
  if (now >= s.anchorEndAt) {
    advanceTo(now);                                 // 内部按 §4.4 走 0..N 步
  }

  ui.render(deriveView(s, now));
}
```

---

## 11. 界面与交互设计

### 11.1 信息架构

单页 + 覆盖式设置抽屉；无路由。运行态只有一个"大数字 + 主按钮"。

### 11.2 主界面（iPad 横屏 / PC）

```
┌──────────────────────────────────────────────────────────────┐
│  ⏱ 课堂计时器            [常亮✓] [声音✓] [通知✓]      ⚙ 设置  │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                        ● 上 课 ●                              │
│                                                              │
│                    ╭───────────────╮                         │
│                  ╱                   ╲                       │
│                 │      32:18          │   ← 等宽数字 + 进度环
│                  ╲   剩余 33 分钟    ╱      最后 2 分钟环变红并脉动
│                    ╰───────────────╯                         │
│                                                              │
│        上课 40 分钟 · 休息 10 分钟 · 响铃 30 秒 · 提前 2 分钟   │
│                                                              │
│         ┌────────────────┐   ┌──────────────────┐            │
│         │    暂停计时     │   │   结束（长按）     │            │
│         └────────────────┘   └──────────────────┘            │
│                                                              │
│  下一阶段：休息 10:00                 第 3 轮 · 已运行 1:12:30 │
└──────────────────────────────────────────────────────────────┘
```

### 11.3 响铃态（RING 覆盖层）

```
┌──────────────────────────────────────────────────────────────┐
│                                                              │
│                     🔔 下课时间到                             │
│                                                              │
│                    铃声播放中                                 │
│                      00:23                                   │
│               ▓▓▓▓▓▓▓▓▓▓▓░░░░░░░                             │
│                                                              │
│                 ┌──────────────────┐                         │
│                 │    停止铃声       │                         │
│                 └──────────────────┘                         │
│                                                              │
│            铃停后自动开始：休息 10:00                          │
└──────────────────────────────────────────────────────────────┘
   · 整屏呼吸式高亮（respects prefers-reduced-motion）
   · 语音播报同时进行；进度条显示 30s 倒计时
```

### 11.4 iPhone 竖屏

```
┌─────────────────────┐
│ ⏱ 计时器      ⚙    │
│      ● 休息 ●        │
│   ╭─────────────╮   │
│   │    08:42     │   │
│   ╰─────────────╯   │
│   ▓▓▓▓▓▓░░░░░░ 58%  │
│  上课 40 · 休息 10    │
│ ┌─────────────────┐ │
│ │    暂停计时      │ │  ≥56px 高，拇指区
│ └─────────────────┘ │
│ ┌─────────────────┐ │
│ │   结束（长按）    │ │
│ └─────────────────┘ │
└─────────────────────┘
```

### 11.5 设置抽屉

1. **时长**：上课（Chip 40/45 + 自定义）、休息（Chip 10/15 + 自定义）
2. **提醒**：提前量（2 分钟/关闭）、间隔（30s）、每组声数（6）
3. **铃声**：响铃时长（15/30/60）、音量滑块、三种声音试听、语音播报开关与文案
4. **设备**：屏幕常亮、后台保活（原生）、本地通知（原生）、防误触长按、深色模式
5. **关于**：版本、能力自检（音频/常亮/通知/平台）

### 11.6 交互细节

| 场景 | 交互 |
| --- | --- |
| 开始 | 单击，按钮变"暂停"；同时完成音频解锁 + 通知授权（原生） |
| 暂停/继续 | 同位置切换；暂停时数字闪烁 |
| 结束 | 长按 1.5s，按住显示环形填充；松手过早则取消并轻提示 |
| 响铃中 | 整屏呼吸高亮 + 可点"停止铃声"；暂停禁用 |
| 修改设置 | 即时写入；影响当前阶段时显示"下一阶段生效" |
| 键盘（PC） | `Space` 开始/暂停、`Esc` 结束（二次确认）、`S` 设置、`T` 试听、`R` 停铃 |
| 首次进入 | 引导条：需点击开始以授权声音、建议常亮、iOS 建议加入主屏/安装 App |
| 恢复 | 冷启动/刷新后若快照仍有效 → 直接进入对应阶段，顶部 toast "已恢复：休息 06:12" |

### 11.7 视觉与无障碍

- 上课 = 蓝绿 `#1F7A8C`，休息 = 暖橙 `#E07A2F`，警示 = 红 `#D64545`，深色模式各一套。
- 数字 `clamp(64px, 18vw, 320px)` + `tabular-nums`。
- 对比度 ≥ 4.5:1；点击区 ≥ 44px；`prefers-reduced-motion` 时关闭脉动，仅变色。

---

## 12. 持久化与自动恢复（D7）

**写**：每次状态变化（开始/暂停/恢复/阶段切换/提醒点触发/响铃开始结束）+ 每 1s 节流一次。

**读（启动时）**：

```
1) 读 runtime 快照；无 → IDLE
2) 若有 ENDED 标记（status=idle）→ IDLE
3) 有运行快照 → 用 clock.now() 与快照的 anchorEndAt 比较 → advanceTo(now)
   · 若 now 仍在当前段 → 直接恢复该阶段，剩余 = anchorEndAt - now
   · 若已跨过 → 按 §4.4 追赶，落到"当前实际阶段"，期间最多补发 1 组提醒 + 1 次响铃
   · toast："已恢复：第 5 轮 · 休息 06:12"（3s 后淡出）
4) 快照超过 12 小时（可配）→ 视为过期，进入 IDLE 并提示"上次计时已结束"
5) 恢复后立即重新申请 Wake Lock / 音频会话 / 重排通知
```

---

## 13. 文件结构（当前实现）

```
smart_timer/
├─ index.html                     # PWA meta（apple-mobile-web-app-*、viewport-fit=cover）
├─ package.json / tsconfig.json / vite.config.ts / vitest.config.ts
├─ capacitor.config.ts            # appId、appName、webDir: 'dist'
├─ DESIGN.md
├─ .github/workflows/ios-unsigned-ipa.yml   # 云端 macOS 构建未签名 ipa（手动触发）
├─ public/
│  ├─ manifest.webmanifest
│  ├─ sw.js                       # 手写缓存策略（导航网络优先、静态资源缓存优先）
│  ├─ icons/                      # 192 / 512 PNG（脚本生成）
│  └─ sounds/                     # beep / bell-down / bell-up / keepalive（脚本生成）
├─ scripts/
│  ├─ gen-sounds.mjs              # 直接写 PCM WAV，零版权风险、精确 30s
│  └─ gen-icons.mjs               # 手写 PNG 编码生成图标（含 iOS 1024）
├─ src/
│  ├─ main.tsx
│  ├─ app.tsx                     # 装配：core + platform + ui
│  ├─ core/                       # ★纯 TS，零平台依赖，Windows 上可单测
│  │  ├─ types.ts
│  │  ├─ config.ts                # 默认值 / 校验 / 预设 / 时长换算
│  │  ├─ clock.ts                 # 单调时钟 + 跳变重锚定
│  │  ├─ milestones.ts            # 提醒点生成 / 到期合并
│  │  ├─ machine.ts               # reduce(state, event) 纯函数状态机 + 派生视图
│  │  ├─ engine.ts                # 引擎：tick 驱动、副作用分发、快照持久化
│  │  ├─ notifications.ts         # 本地通知预排计划（纯函数）
│  │  └─ format.ts                # mm:ss 格式化
│  ├─ platform/
│  │  ├─ types.ts                 # Platform 接口 + 能力矩阵 + 音效路径
│  │  ├─ web-platform.ts          # Web Audio + SpeechSynthesis + Wake Lock
│  │  ├─ native-platform.ts       # 原生插件 + LocalNotifications（插件缺失自动降级到 Web）
│  │  ├─ wakeLock.ts              # Wake Lock 封装（回前台自动重申请）
│  │  ├─ index.ts                 # 运行时选择实现（Capacitor.isNativePlatform）
│  │  └─ storage.ts               # localStorage：配置 + 运行快照
│  ├─ ui/
│  │  ├─ TimerScreen.tsx          # 主界面：阶段标签 / 进度环 / 大字倒计时 / 按钮
│  │  ├─ RingOverlay.tsx          # 响铃全屏覆盖层
│  │  ├─ SettingsSheet.tsx        # 设置抽屉
│  │  ├─ HoldButton.tsx           # 长按防误触按钮
│  │  ├─ CapabilityBadges.tsx     # 常亮/声音/通知自检徽标
│  │  └─ Toast.tsx
│  └─ styles/{tokens.css, app.css}
├─ tests/
│  ├─ machine.test.ts             # 转移表全覆盖（含严格串行、暂停恢复）
│  ├─ milestones.test.ts          # 6 声/30s/4 组、短时长裁剪、合并补发
│  ├─ catchup.test.ts             # 追赶、快照恢复、单调时钟、引擎推送
│  └─ notifications.test.ts       # 本地通知预排
└─ ios/                           # Capacitor 生成（Windows 可生成/改代码，编译在云端 macOS）
   ├─ App/App/Info.plist          # UIBackgroundModes: audio
   ├─ App/App/AppDelegate.swift
   ├─ App/App/NativeAudioPlugin.swift   # AVAudioSession(.playback) + AVAudioPlayer + AVSpeechSynthesizer
   ├─ App/App/Assets.xcassets     # App 图标（脚本生成的 1024 PNG）
   └─ App/App/public/             # cap sync 注入的 Web 产物（含 sounds/*.wav，已 gitignore）
```

**为什么自研一个 ~150 行的音频插件**：本项目成败的关键是 `AVAudioSession` 的 category/mode/options 与后台模式配置，"能后台播放"这件事第三方音频插件不保证；自己控制 audio session 才敢承诺 D1。TTS 与铃声同属一个会话，也一并封装。

---

## 14. 构建与交付（Windows 开发 → iOS 安装）

### 14.1 总原则

- **业务代码与 PC 端 100% 在 Windows 上开发与验证**：`npm run dev` / `npm test` / `npm run build` / 浏览器 PWA 实测，全程不需要 Mac。
- `ios/` 目录只是壳：Windows 上可以生成工程、改 Swift、`cap sync` 拷资源；**只有"编译成 .app/.ipa"这一步必须 macOS**，因此放到 GitHub Actions 的云端 macOS runner 上。
- **唯一 iOS 真机是 iPad，且在开发完成后才做真机验证**：所以先保证网页版在 iPad Safari 上完整可用，再由云端构建的原生壳补上"锁屏也一定响"。
- 功能回归以 Windows + 浏览器端为主（内核已有 46 条单测），iPad 上只做 §16 的真机清单。

### 14.2 日常开发（Windows）

```powershell
npm install
npm run dev -- --host            # PC 浏览器打开 http://localhost:5173，手机同网段用局域网 IP
npm test                         # 内核单测（Node 环境，无需浏览器）
npm run build                    # 产出 dist/
npx cap sync ios                 # 把 dist 同步进 ios/（Windows 可执行，不编译）
```

PC 端交付：Edge/Chrome → "安装此应用"，得到独立窗口、任务栏固定、离线可用。

### 14.3 路径取舍（用户手上完全没有 Mac 的场景）

| 路径 | Windows 上能完成的 | 需要借助的外部条件 | 现实限制 | 采用 |
| --- | --- | --- | --- | --- |
| **C1 网页版（PWA）直接用在 iPad Safari** | 开发、构建、自测、部署网页 | 一个 HTTPS 静态站点（GitHub Pages / Cloudflare Pages / 内网 Nginx） | **锁屏或长时间切到别的 App 后，网页无法保证继续响铃**（Safari 会挂起页面） | ✅ 立即可用，第一级交付 |
| **C2 GitHub Actions（云端 macOS）出未签名 ipa + Windows Sideloadly 侧载** | 全部编码、构建 Web、改 Swift、推代码、下载产物、侧载 | GitHub 账号（Actions 的 macOS runner）+ 免费 Apple ID | 免费证书 **7 天过期需重签**；每次重签要连数据线 | ✅ 原生壳主路径 |
| C3 借用 / 租用一台 Mac | 同上 | 别人的 Mac 或云 Mac 桌面 | 需一次性 30–60 分钟环境搭建 | 可选，仅排障时用 |
| C4 只做 PWA、不做原生壳 | 全部 | 同 C1 | 不满足"锁屏也能响"的目标 | ❌ |
| C5 黑苹果 / 虚拟机 | — | — | 违反 Apple 许可协议 | ❌ |

结论：**"iPad Safari 网页版"与"原生壳"不是二选一，而是先后的两级交付**。C1 今天就能用（边界是锁屏不保证发声），C2 补上锁屏可靠性。

### 14.3.1 网页版（C1）今天就能用的能力与边界

**能**：40/45/自定义时长、剩余 2 分钟起每 30 秒一组 6 声提醒、30 秒响铃 + 语音播报、严格串行的自动循环、暂停/恢复/长按结束、刷新或误关页面后按绝对时间恢复、屏幕常亮（Wake Lock，iOS/iPadOS 16.4+ 起支持）。

**不能（必须如实告知）**：iPad **锁屏**、或切到其它 App 较长时间后，Safari 会挂起页面，到点的铃声可能不响或延后。回到页面时会立刻按真实时间对齐，并补发一次提醒。降低影响的办法：插电 + 关闭自动锁定 + 用"引导式访问"（设置 → 辅助功能）把 iPad 锁在本 App 上。

### 14.4 GitHub Actions 构建未签名 ipa（C2 主路径）

仓库已带工作流：[ios-unsigned-ipa.yml](.github/workflows/ios-unsigned-ipa.yml)，手动触发，**不含任何账号、证书或凭据**。

Windows 侧操作：
1. 在 GitHub 新建仓库，把本项目推送上去（公开库完全免费；私有库每月有免费 macOS runner 额度）。
2. 打开仓库 → **Actions** → 选中「iOS 未签名 ipa 构建」→ **Run workflow**。
3. 等待约 5–15 分钟，在该次运行页面的 **Artifacts** 里下载 `smart-timer-unsigned.ipa`。

云端 macOS runner 依次执行：`npm ci` → `npm run assets`（生成音效与图标）→ `npm run build` → `npx cap sync ios` → `pod install` → `xcodebuild ... CODE_SIGNING_ALLOWED=NO` → 把 `Payload/App.app` 打成 ipa → 上传 artifact。

### 14.5 Sideloadly 侧载到 iPad（仍在 Windows 上完成）

1. Windows 安装 Sideloadly 与 iTunes（或 Apple Devices 驱动），数据线连接 iPad 并「信任此电脑」。
2. Sideloadly 中拖入 `smart-timer-unsigned.ipa`，Apple ID 填自己的免费账号（设备 UDID 会自动登记）。
3. Start → 输入 Apple ID 密码 → 完成后在 iPad「设置 → 通用 → VPN 与设备管理」里信任该开发者证书。
4. 首次打开 App 时若提示"未受信任的开发者"，重复第 3 步即可。

免费账号的硬性限制（必须接受）：
- 证书 **7 天**失效，失效后 App 无法打开；重新用同一流程侧载即可（代码不用改）。
- 同一免费账号同时最多 3 个自签 App、每年 10 台设备。
- 不能用 TestFlight / Ad Hoc 分发。
- 想彻底摆脱 7 天重签：购买 Apple Developer Program（99 美元/年），证书 1 年有效，可用 TestFlight 安装。

### 14.6 版本与续签的现实建议

- **短期（自用验证）**：免费 Apple ID + 7 天重签，接受"每周点一次"的成本。
- **长期（每天上课都要用）**：建议购买 Apple Developer Program（99 美元/年），证书 1 年有效，可用 TestFlight / Ad Hoc 分发到家里 3 台设备，彻底告别每周重签。文档不强制，交由评审决定。
- 无论哪条路径，**PC 端 PWA 始终可用作降级方案**（同一份 `dist/`）。

### 14.7 部署 PC 端（PWA）

| 方案 | 说明 |
| --- | --- |
| 本机 `npm run build` + 任意静态服务器 | 最省事；`http://localhost` 可用 Wake Lock |
| Cloudflare Pages / GitHub Pages | 有 HTTPS，手机也能临时访问 |
| 内网 Nginx + 自签证书 | 学校内网可用；自签需在设备上信任根证书 |

---

## 15. 实现步骤

| 阶段 | 内容 | 验收 |
| --- | --- | --- |
| **S1 工程骨架** | Vite + TS + Preact + 手写 SW/manifest；`npm run dev/build/test` 跑通 | Windows 上三条命令全绿 |
| **S2 计时内核** | `clock / milestones / machine / scheduler` + 单测（4 个测试文件） | 单测全绿；Node 里模拟 3 轮循环时间轴完全符合 §7 |
| **S3 声音与平台层** | `gen-sounds.mjs` 生成 4 个 WAV；Web 音频引擎（试用 6 声/30s 铃/语音）；Wake Lock；storage 快照恢复 | PC 上完成 §1.2 的 1–5、9、10 条 |
| **S4 界面** | 主界面、RING 覆盖层、设置抽屉、长按结束、能力徽标、深色模式 | 三档宽度（1440/1024/390）无溢出 |
| **S5 PWA 化** | manifest、SW 预缓存、图标、离线启动 | 断网可启动；Edge 可安装 |
| **S6 Capacitor 壳** | `capacitor.config.ts`、`cap add ios`、自研 `NativeAudioPlugin.swift`、`Info.plist` 后台音频、`LocalNotifications` 预排 | 代码与配置就绪；Mac 上一次构建通过 |
| **S7 真机验证** | §16 清单；重点：锁屏 5/15 分钟、切 App、杀进程后通知补偿 | 锁屏期间铃声可从通知发出 |
| **S8 交付文档** | 安装/续签/课堂部署说明（写入 DESIGN.md 或单独的 USAGE） | 可照着做一遍 |

---

## 16. 测试清单（真机部分以 iPad 为主，iPhone 项作为后续可选）

| # | 用例 | PC | iPhone | iPad |
| --- | --- | --- | --- | --- |
| 1 | 40 分全程（测试模式缩到 40 秒） | 必测 | 必测 | 必测 |
| 2 | 剩 2 分钟起 4 组 × 6 声，间隔 30s | 必测 | 必测 | 必测 |
| 3 | 上课到 0 → 下课铃 30s，期间休息数字冻结在 10:00 | 必测 | 必测 | 必测 |
| 4 | 铃停瞬间休息倒计时从 10:00 开始 | 必测 | 必测 | 必测 |
| 5 | 休息到 0 → 上课铃 30s → 铃停后上课从 40:00 开始 | 必测 | 必测 | 必测 |
| 6 | 语音播报时间点与内容 | 必测 | 必测 | 必测 |
| 7 | 连续 3 轮无漂移（对照秒表 < 1s/小时） | 必测 | 必测 | 必测 |
| 8 | 锁屏 5 / 15 分钟：解锁后状态正确 | — | 必测 | 必测 |
| 9 | 锁屏期间到点：通知是否按时响铃（30s 铃声完整） | — | 必测 | 必测 |
| 10 | 切 App 10 分钟返回：状态正确、只补发一次 | 必测 | 必测 | 必测 |
| 11 | 杀掉 App 再启动：按快照恢复到当前实际阶段 | — | 必测 | 必测 |
| 12 | 刷新/关标签页再打开（PC）：恢复正确 | 必测 | — | — |
| 13 | 静音开关开/关、勿扰开：铃声与播报表现 | — | 必测 | 必测 |
| 14 | 低电量模式：Wake Lock/后台音频是否降级 | — | 必测 | 必测 |
| 15 | 横竖屏旋转不断计时 | — | 必测 | 必测 |
| 16 | 暂停 5 分钟后继续不跳变 | 必测 | 必测 | 必测 |
| 17 | 修改时长 → 下一阶段生效 | 必测 | 必测 | 必测 |
| 18 | 断网启动（PWA 缓存） | 必测 | 必测 | 必测 |
| 19 | 电池 8 小时连续运行（耗电与发热记录） | — | 必测 | 必测 |
| 20 | 免费证书 7 天过期后的重签流程走通 | — | 必测 | 必测 |

---

## 17. 剩余开放项

| # | 问题 | 当前默认 | 影响 |
| --- | --- | --- | --- |
| O1 | 是否购买 Apple Developer Program（99$/年）以摆脱 7 天重签 | 先用免费账号 | 只影响分发体验，不影响代码 |
| O2 | 通知是否启用 `timeSensitive`（可穿勿扰） | 先不启用，留配置位 | 需要额外 entitlement |
| O3 | 响铃期间是否需要"静音/重播"按钮 | 只做"停止铃声" | 影响 RING 层按钮数量 |
| O4 | 是否需要"跳过本阶段"快捷操作 | 不做 | 会破坏串行语义，暂不加 |
| O5 | 语音播报是否需要选择音色/语速 | 用系统默认 zh-CN | 影响 TTS 参数面板 |

---

## 18. 非目标（明确不做）

- 课表排期、按星期自动切换、多套预设管理（D5）。
- 多设备同步、账号、云端（D6）。
- 家长端远程监控、统计报表、任务清单。
- App Store 上架（自签旁加载即可；若未来上架需重新评估后台音频的合规性）。
- 多语言（先中文，文案集中管理）。

---

## 19. 当前实现状态（本次开发交付）

| 项 | 状态 | 说明 |
| --- | --- | --- |
| 计时内核（状态机/里程碑/追赶/暂停恢复） | ✅ 已完成 | `src/core/*`，纯函数、零平台依赖 |
| 单元测试 | ✅ 46 条全绿 | `npm test`：状态转移、严格串行、4 组×6 声、追赶对齐、快照恢复、时钟跳变、引擎推送 |
| 音效与图标资源 | ✅ 脚本生成 | `npm run assets` → `public/sounds/*.wav`、`public/icons/*.png`、iOS 1024 图标 |
| 浏览器端（PC/iPad Safari） | ✅ 已实现并在浏览器实测 | 倒计时递减、设置即时生效、响铃覆盖层可见、循环推进均通过 |
| PWA（离线、manifest、SW） | ✅ 已实现 | `public/sw.js` + `manifest.webmanifest`，构建后注册 |
| 屏幕常亮 / 声音自检 | ✅ 已实现 | Wake Lock + 能力徽标，失败时给出可点击提示 |
| 原生壳工程（Capacitor iOS） | ✅ 已生成 | `ios/`，含 `UIBackgroundModes: audio`、自研 `NativeAudioPlugin.swift`（已登记到 Xcode 工程） |
| 本地通知预排 | ✅ 代码就绪 | 纯函数 `buildNotificationPlan` + `@capacitor/local-notifications` |
| 云端构建工作流 | ✅ 已提供 | `.github/workflows/ios-unsigned-ipa.yml`，需在你的 GitHub 仓库手动触发 |
| **iPad 真机验证（锁屏响铃、免费证书 7 天重签）** | ⬜ 待你执行 | iOS 编译只能在云端 macOS 完成；步骤见 §14.4 / §14.5 与 §16 清单 |

**下一步（需要你参与的两件事）**

1. 把仓库推到你的 GitHub，触发工作流拿到 `smart-timer-unsigned.ipa`，按 §14.5 侧载到 iPad。**逐条可复制的操作步骤见 [GITHUB-IOS-DEPLOY.md](GITHUB-IOS-DEPLOY.md)**（含 Git 安装、首次提交、推送、Actions 触发、Sideloadly 侧载、7 天重签与 18 条常见报错处理）。
2. 照 §16 清单在 iPad 上验收，重点第 8–11 条（锁屏/切 App/杀进程/重签）。任何一条不达标，我按 §5 的三层保障继续调。
