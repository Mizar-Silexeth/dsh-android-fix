# DSH Android 手机上「完全不能用」的两个病根与修复

> 面向 `woaiys3/deepseek-harness-android-app`（包名 `com.deepseek.harness`，v1.20.0 / 内核 0.2.1-rc.2）
> 适用症状：**选不了工作区**、**发消息没有回复**、加完工作区弹窗一片空白。

## 一句话结论

这不是不会用，是两个**老 WebView 兼容缺口**叠在一起，加上**一个权限通道没启动**。

| # | 病根 | 一句话 | 触发条件 |
|---|---|---|---|
| 1 | `AbortSignal.any` 缺失 | 点「添加工作区」→ 弹窗空白、红字报错、`打开` 永远是灰的 | WebView < Chrome 116 |
| 2 | `Promise.withResolvers` 缺失 | 消息发出去了、界面永远没有回复 | WebView < Chrome 119 |
| 3 | Shizuku 服务未启动 | `Android/data`、`settings get`、写系统设置全被拒 | App 有授权但 Shizuku server 没跑 |

## 病根 1 & 2：WebView 版本门槛

本机 WebView 是 **`com.huawei.webview` 114.0.5.302**，而 DSH 前端用到了：

| API | 需要 Chrome | 后果 |
|---|---|---|
| `AbortSignal.any` | 116+ | `dsh-client-ui-workspace` 的 `openWorkspace()` 首行就抛 ⇒ 工作区永远选不了 |
| `Promise.withResolvers` | 119+ | `dsh-api-gateway` 的 `terminalStreamFailure()` 建链失败 ⇒ 事件流断 ⇒ 有回复也不渲染 |
| `Iterator.prototype.*` | 122+ | 插件顶层 ReferenceError ⇒ 整页白屏 |
| `Object/Map.groupBy`、`Array.fromAsync` | 117+/121+ | 局部功能异常 |

**为什么不能换 WebView**：机器上装了 `com.android.chrome` 152（版本足够新），但华为 ROM 判定
`Incorrect signature`，不允许它作为 WebView provider。`settings put global webview_provider com.android.chrome`
也写不进去（系统在更底层校验）。

### 修法：user-patch 层注入 polyfill

App 自带官方机制 `UserPatches`（`android-app/src/com/deepseek/harness/UserPatches.java`）：

- 放在 `/sdcard/DeepSeekHarness/user-patch/` 下，**按内核树相对路径**存文件
- 每次启动引擎、在 App 的所有同步动作**之后**回放回内核树 ⇒ 重装/升级不会丢
- 只允许 `.js/.json/.yaml/.css/.html` 等白名单扩展名，拒绝可执行物

所以我们不改 APK、不重签，只放一个 `mobile.js`：

```
user-patch/dshroot/lib/node_modules/@deepseek-ai/dsh/node_modules/@deepseek-ai/dsh-web-frontend/dist/mobile.js
```

**关键坑（我第一次就在这里翻车）**：必须拿 **App 自带的 v1.19.8 版 mobile.js 作底**再拼 polyfill。
我第一版拿的是旧版 10221 字节（v1.3.1），结果把 App 自带的新版前端**降级**了，
软键盘/输入相关修复全丢——表现为“能发出去但行为怪异”。正确版本是 `21319` 字节，
同时含 `v1.19.8` 与 polyfill。

## 病根 3：Shizuku 只是「有授权」，服务没启动

App 的 `shizuku_status` 一直返回：

```
特权通道不可用：Request timeout. The connection between the current app
(com.deepseek.harness) and Shizuku app may be blocked by your system.
```

排查顺序（很重要，别跳步）：

1. `pm list packages | grep shizuku` → `moe.shizuku.privileged.api` 装着
2. `appops/权限`：`moe.shizuku.manager.permission.API_V23` granted=true ← **有授权**
3. 但 `ps -A | grep shizuku_server` **没有进程** ← 真凶：server 根本没跑
4. `rish` 也拿不到 shell（因为连不上）

### 修法：用官方 starter 启动 Shizuku server

Shizuku App 界面里「通过连接电脑启动（使用 adb）」给出的是这一行：

```sh
adb shell /data/app/~~XXXX/moe.shizuku.privileged.api-XXXX/lib/arm64/libshizuku.so
```

实测输出：

```
info: starter begin
info: killing old process...
info: starting server...
info: shizuku_server pid is 7811
info: shizuku_starter exit with 0
```

验证：

```sh
adb shell "cd /data/local/tmp && LD_LIBRARY_PATH=. ./rish -c 'id'"
# uid=2000(shell) ... groups=...,1078(ext_data_rw),1079(ext_obb_rw),...
```

**注意**：Shizuku server 每次手机重启后都要重新启动一次（官方已知限制，无 root 无法自启）。

### 还要重启一次 DSH

Shizuku server 起来之后，App 进程里缓存的失败状态不会自动恢复。必须：

```sh
adb shell "am force-stop com.deepseek.harness"
# 打开 App → 点「启动引擎」
```

之后 agent 就能用了 —— 实测：

```
特权通道可用（shizuku（App 进程 / Shizuku API））
shizuku_shell id -u  → 2000
shizuku_shell ls /sdcard/Android/data → android / cmb.pb / cn.gov.pbc.dcep   ✅
```

## 权限提升清单（无需 root 能拿到的全部）

```sh
PKG=com.deepseek.harness

# 1. 特殊权限走 appops（pm grant 对这三项无效）
adb shell "appops set $PKG MANAGE_EXTERNAL_STORAGE allow"
adb shell "appops set $PKG WRITE_SETTINGS allow"
adb shell "appops set $PKG SYSTEM_ALERT_WINDOW allow"
adb shell "appops set $PKG REQUEST_INSTALL_PACKAGES allow"
adb shell "appops set $PKG GET_USAGE_STATS allow"
adb shell "appops set $PKG RUN_IN_BACKGROUND allow"

# 2. Shizuku 授权
adb shell "pm grant $PKG moe.shizuku.manager.permission.API_V23"

# 3. 电池优化白名单（否则 Binder 连接会被系统掐，这是 Shizuku timeout 的另一大来源）
adb shell "cmd deviceidle whitelist +$PKG"
adb shell "cmd deviceidle whitelist +moe.shizuku.privileged.api"

# 4. 启动 Shizuku server（每次重启手机后都要做一次）
adb shell "$(adb shell pm path moe.shizuku.privileged.api | sed 's/package://' | tr -d '\r' | xargs dirname)/lib/arm64/libshizuku.so"
```

### 权限边界（实测，别信“提权了就能为所欲为”）

| 能力 | 普通 App uid(10082) | 经 Shizuku(2000) |
|---|---|---|
| 读写 `/sdcard/Download` | ✅ | ✅ |
| 列 `Android/data` | ❌ EACCES | ✅ |
| `settings get/put` | ❌ SecurityException | ✅ |
| `pm list packages` | ✅（意外可用） | ✅ |
| `/data/local/tmp` | ❌ | ✅ |
| root 专属操作 | ❌ | ❌（2000 不是 root） |

## 另一个易踩的坑：引擎 token 每次重启都变

App 的 WebView 用 `http://127.0.0.1:3080/?token=xxx` 加载，换 token 就会种新 cookie。
而 `onResume()` **不会重新加载页面**，只有点「打开主界面」（`enterMainUi()` → `loadHome()`）才会。

所以：**每次重启引擎后，都要重新点一次「打开主界面」**，否则页面握着旧 token，
`/api/remote.mux` 一直 401，界面卡在「正在加载工作区…」，消息也渲染不出来。

## 文件说明

```
patches/
  mobile.js                        ← 放到 user-patch 的最终前端补丁（polyfill + App 自带 v1.19.8）
  polyfills.js                     ← 纯 polyfill 源码，便于 review
  directory-picker-browse-index.js ← 把「选择工作区」起点从 App 私有目录改到 /storage/emulated/0
install.sh                         ← 一键装进 user-patch
```

### 关于 directory-picker 那个补丁

官方 `dsh-host-directory-picker-browse` 把起点写死成 `homedir()`。在 Android 上
`homedir()` = App 私有目录（`/data/user/0/<pkg>/files`），里面只有 `payload`/`rish` 两个内部目录，
**用户永远选不到自己的文件**。

该补丁把 `const home = homedir()` 换成 `process.env.DSH_MOBILE_HOME || '/storage/emulated/0'`。
实测 `directoryPicker/list` 的 `home` 从 `/data/user/0/.../files` 变为 `/storage/emulated/0`。

## 验证清单（每改一处都该跑）

```sh
# 1. 服务端真的在发 polyfill 吗（不是改了个没用的副本）
adb shell "curl -s -b cookie http://127.0.0.1:3080/mobile.js" | grep -c "AbortSignal.any = function"

# 2. 选择器起点对不对
adb shell "curl ... /api/directoryPicker/list" # 看 home 字段

# 3. 引擎真的跑完一轮了吗（对齐前端“没回复”的错觉）
adb shell "curl ... /api/session/page"        # 看有没有 assistant/message

# 4. Shizuku 通道
adb shell "cd /data/local/tmp && LD_LIBRARY_PATH=. ./rish -c id"
```

## 教训

1. **“API 通了”≠“用户能用”**。我用 API 直接建工作区、发消息都成功，就宣布修好了，
   但用户走的是 UI，UI 挂在 `AbortSignal.any` 上。**必须按用户的真实路径验证。**
2. **改文件前先确认引擎读的是哪个副本**。这个 App 里 `/sdcard`、`/data/local/tmp/dsh`、
   App 私有 `files/payload` 三份内核树并存，引擎只读私有那份（`DSH_HOME = <payload>/dshhome`）。
   磁盘上 index.html 950 字节、服务端返回 37161 字节，就是最直白的证据。
3. **补丁要基于“当前在用的版本”打**。我第一版用旧 mobile.js 打补丁，等于给新版前端降级，
   制造了一个新 bug。
4. **诊断信息要能被取证**。WebView 没有 devtools 时，往页面注入一个错误面板是最快的办法——
   `Promise.withResolvers` 这个真凶就是这样抓出来的。
5. **别在用户用手机时抢前台**。我一度把点击打到了外卖/微信/淘宝上，还据此得出错误结论。
