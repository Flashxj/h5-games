# 坦克大战 3D · Android（局域网合作）

Capacitor WebView 壳加载 `www/`，玩法与上游 `tank3D/` 同源；「双人合作」改为两台手机同一 Wi-Fi 的局域网房主 / 客机。架构细节见 [AGENTS.md](./AGENTS.md)。

- **AppId**：`com.h5games.tank3d`
- **横屏**：`sensorLandscape`
- **单机**：浏览器直开 `www/index.html` 可玩；局域网需装 APK（内含 `LanHost` 插件）

---

## 环境要求

| 工具 | 说明 |
|------|------|
| Node.js | 建议 18+（用于 `npm` / Capacitor CLI） |
| JDK **17** | Android Gradle Plugin 8.2 需要；可用 Android Studio 自带 JBR |
| Android SDK | 需 `platform-tools`（`adb`） |
| 手机 | 开启**开发者选项 → USB 调试**；vivo 等还需打开 **USB 安装** |

本机若 Gradle 找不到 Java 17，在 `android/gradle.properties` 设置（按本机路径改）：

```properties
org.gradle.java.home=D:\\Android\\Android Studio\\jbr
```

或临时：

```powershell
$env:JAVA_HOME = "D:\Android\Android Studio\jbr"
$env:Path = "$env:JAVA_HOME\bin;" + $env:Path
```

确认 SDK / adb：

```powershell
adb version
adb devices
```

`ANDROID_HOME` / `ANDROID_SDK_ROOT` 指向本机 SDK 根目录（例如 `D:\Android\AndoridSdk`）。

---

## 首次准备

在项目根目录 `tank3D-android/`：

```powershell
cd E:\h5-games\tank3D-android
npm install
npx cap sync android
```

`cap sync` 会把 `www/` 与 `plugins/lan-host` 同步进 `android/`。改 Web 或插件后都要再 sync 一次。

可选冒烟测试（不需真机）：

```powershell
npm test
# 或
node smoke-test.js
```

---

## 安装到手机

### 方式一：一键构建并安装（推荐）

1. USB 连接手机，`adb devices` 能看到 `device`（不是 `unauthorized`）。
2. 手机上允许「USB 安装 / USB 调试」相关弹窗。
3. 执行：

```powershell
cd E:\h5-games\tank3D-android
npx cap sync android
npx cap run android
```

多台设备时指定序列号（`adb devices` 第一列）：

```powershell
npx cap run android --target 10AD6X0BCD001JY
```

### 方式二：只装已编好的 APK

先构建一次（或用上面 `cap run` 编过之后）：

```powershell
cd E:\h5-games\tank3D-android\android
.\gradlew.bat assembleDebug
```

APK 路径：

`android\app\build\outputs\apk\debug\app-debug.apk`

安装 / 覆盖安装：

```powershell
adb install -r -t "E:\h5-games\tank3D-android\android\app\build\outputs\apk\debug\app-debug.apk"
```

指定设备：

```powershell
adb -s 10AD6X0BCD001JY install -r -t "E:\h5-games\tank3D-android\android\app\build\outputs\apk\debug\app-debug.apk"
```

启动：

```powershell
adb -s 10AD6X0BCD001JY shell am start -n com.h5games.tank3d/.MainActivity
```

卸载：

```powershell
adb uninstall com.h5games.tank3d
```

### 方式三：Android Studio

```powershell
npx cap open android
```

用 Studio 打开工程后选真机 Run。适合改 Kotlin 插件、查原生日志。

---

## 日常调试流程

改的是 **网页层**（`www/`）时：

```powershell
npx cap sync android
npx cap run android --target <设备序列号>
# 或只 sync 后用 adb 重装上面的 debug APK
```

改的是 **原生插件**（`plugins/lan-host/`）时：同样 `cap sync` + 重新构建安装；不要只拷 `www`。

查看设备与日志：

```powershell
adb devices -l
adb logcat | findstr /i "tank3d Capacitor chromium console"
```

Chrome 远程调试 WebView（装好 App 并打开游戏后）：

1. 电脑 Chrome 打开 `chrome://inspect`
2. 勾选 Discover USB devices
3. 在列表里点对应 WebView 的 **inspect**

浏览器里只调试单机 UI 时可直接打开：

`www/index.html`（无 `LanHost`，局域网入口会提示不可用）

---

## 局域网联机

1. 两台手机装**同一版** APK  
2. 连**同一 Wi-Fi**（部分路由器开启「AP 隔离」会导致连不上）  
3. 一台点「局域网合作 → 创建房间」，另一台「加入房间」  
4. 自动发现失败时，在客机输入房主显示的 `ws://IP:8765`

---

## 常见问题

**`INSTALL_FAILED_ABORTED: User rejected permissions`**  
手机拒绝了 USB 安装。打开开发者选项里的「USB 安装」，安装时在手机弹窗点允许。

**Gradle 下载 `gradle-8.2.1-all.zip` 超时**  
`android/gradle/wrapper/gradle-wrapper.properties` 里已加大 `networkTimeout`。也可手动下载后放到：

`%USERPROFILE%\.gradle\wrapper\dists\gradle-8.2.1-all\<哈希目录>\gradle-8.2.1-all.zip`

国内镜像示例：`https://mirrors.cloud.tencent.com/gradle/gradle-8.2.1-all.zip`

**`Android Gradle plugin requires Java 17`**  
当前在用 Java 11/8。按上文设置 `org.gradle.java.home` 或 `JAVA_HOME` 到 JDK 17。

**`adb devices` 为空 / unauthorized**  
换线、开 USB 调试、手机点「允许这台电脑调试」；驱动装好后再试。

**只改了 `www` 但手机没变化**  
必须重新 `cap sync` 并安装新 APK；仅改磁盘上的 `www` 不会自动进已安装包。

---

## 常用命令速查

```powershell
cd E:\h5-games\tank3D-android

npm install
npm test
npm run sync                 # = npx cap sync android
npx cap run android
npx cap run android --target <序列号>
npx cap open android

adb devices
adb install -r -t android\app\build\outputs\apk\debug\app-debug.apk
adb shell am start -n com.h5games.tank3d/.MainActivity
adb uninstall com.h5games.tank3d
```
