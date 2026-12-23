# wx-wifi-prov

微信小程序 Wi-Fi 配网 SDK，通过微信 BLE API 与 ESP32 设备通信，调用 `sec2-rust` 构建并版本化的 WASM，完成 Espressif SEC2 patch 1 配网。无需 Rust/Cargo 或后端服务，不在运行时下载 WASM；Wi-Fi 密码不写入本地存储或云端。

## 背景与设计

智能设备需要一条无需安装独立 App 的配网路径。微信小程序提供扫码和 BLE 操作界面，设备侧继续使用 ESP-IDF SEC2，与 `esp-wifi-prov` 互操作。设备协议不随 UI 改变，其他符合 SEC2 patch 1 的 ESP32 固件也可接入。

三层职责各自独立：`sec2-rust` 实现协议核心并生成版本化 WASM；JavaScript 层封装 WASM ABI、微信 BLE 生命周期和错误状态；可选 Vue 组件负责扫码、选网和密码输入。原生小程序可只使用无 UI API，uni-app 项目可采用 Vue 面板。

手机当前 Wi-Fi 只用于推荐：按 SSID 与设备扫描列表匹配，不从名称猜频段，也不读取手机系统保存的密码。批量配网密码只有在用户主动选择后，才会在首次设备成功后临时保存在组件内存；后续每台设备仍要单独完成 SEC2 握手、用户确认和发送前网络复核。

无需后端、云存储或持久化密码。若微信权限或系统限制导致当前网络信息不可用，仍可手动选择设备扫描到的网络。

## 特性

- 无 UI ESM SDK，可接入微信原生小程序。
- 可选 `EspWifiProvision` uni-app Vue 3 组件，目标为 `mp-weixin`。
- 支持扫码设备码、BLE 搜索/连接、SEC2 握手、Wi-Fi 扫描和配置。
- 错误密码、AP 不存在时保留安全会话，允许重新输入。
- 手机当前 Wi-Fi 仅作为推荐条件，以设备实际扫描结果决定可用性。
- 同一组件实例内可选临时复用已验证密码；每台设备都需重新握手和二次确认。
- 旧 `C5PROV_` 设备名和通用 `PROV_` / 自定义设备名均可兼容。

## 安装与产物

当前 SDK 包：`wx-wifi-prov-0.3.0.tgz`，从 [Releases](https://github.com/windstear/wx-wifi-prov/releases/tag/v0.3.0) 下载。

```bash
npm install ./wx-wifi-prov-0.3.0.tgz
```

包内固定包含：

```text
index.js
client.js
wechat.js
current-wifi.js
components/esp-wifi-provision/esp-wifi-provision.vue
vendor/0.1.0/esp_prov.wasm
vendor/0.1.0/manifest.json
```

`0.3.0` 是 JavaScript SDK 版本；`vendor/0.1.0` 是 sec2-rust WASM 版本，两者独立递增。

## 无 UI SDK

```js
import { createProvisioner } from 'wx-wifi-prov'

const provisioner = createProvisioner({
  wasmPath: 'static/esp_prov.wasm',
  onState: state => console.log(state),
  log: message => console.debug(message)
})

try {
  await provisioner.connect(qrText)
  const aps = await provisioner.scan()
  const ap = await chooseNetwork(aps) // 由宿主实现选网界面
  await provisioner.provision(ap, password, (status, seconds) => {
    console.log(status, seconds)
  })
} catch (error) {
  console.error(error.code, error.stage, error.retryable)
} finally {
  provisioner.close()
}
```

公开状态：`idle`、`discovering`、`connecting`、`securing`、`selecting`、`scanning`、`applying`、`connected`、`closed`。

常见错误码：`STATE`、`QR`、`BUSY`、`INPUT`、`AUTH`、`AP_NOT_FOUND`、`WIFI`、`RESULT_UNKNOWN`、`SESSION_FAILED`、`CANCELLED`。

`RESULT_UNKNOWN` 表示配置发送后无法确认设备状态，不应直接判定密码错误；先查看设备状态再决定是否重试。

## Vue 3 组件

```vue
<template>
  <EspWifiProvision
    :prefer-current-wifi="true"
    :reuse-session-credentials="false"
    @success="connected"
    @error="failed"
    @cancel="cancelled"
  />
</template>

<script setup>
import EspWifiProvision from '@/sdk/esp-wifi/components/esp-wifi-provision/esp-wifi-provision.vue'

function connected({ ip }) { console.log('LAN IP:', ip) }
function failed(error) { console.warn(error.code, error.stage) }
function cancelled() {}
</script>
```

组件 props：

| Prop | 默认值 | 说明 |
|---|---:|---|
| `wasmPath` | `static/esp_prov.wasm` | 微信可访问的 WASM 路径 |
| `allowManual` | `false` | 是否显示手动输入设备码入口 |
| `preferCurrentWifi` | `true` | 是否尝试获取手机当前 Wi-Fi 并推荐 |
| `reuseSessionCredentials` | `false` | 是否允许同一组件实例临时复用密码 |
| `credentialTtl` | `600` | 密码有效期，单位秒，最大 600 |

组件事件：`success`、`error`、`cancel`、`state`、`log`。

## 当前网络推荐与密码复用

`currentWifi()` 调用微信 `startWifi()` / `getConnectedWifi()`，仅获取 SSID、BSSID 和安全属性，**不会读取手机系统保存的密码**。

`recommend(aps, phone)`：

- 按 UTF-8 SSID 精确匹配。
- 同名同认证选择设备扫描 RSSI 较强的 AP。
- 认证类型冲突时不推荐。
- 无法获得手机网络或权限被拒绝时返回普通选网流程。
- 无有效 BSSID 时允许推荐，但禁止密码复用。

临时复用规则：

- 必须由用户主动开启并在首次成功后选择保留。
- 只保存在组件实例 JavaScript 内存中，最多 600 秒。
- 仅在设备已取得局域网 IP 后保存。
- 每台后续设备都要建立新的 SEC2 会话。
- 发送前显示目标设备和网络，必须再次确认。
- 手机网络变化、取消、卸载、失败、手动清除或超时都会清除。
- JavaScript 字符串由运行时回收，不能宣称物理内存擦除。

宿主可以通过组件暴露的 `clearCredentials()` 主动清理。

## 设备码与协议兼容

设备码为 v1 JSON，示例：

```json
{
  "ver": "v1",
  "name": "PROV_123456",
  "username": "wifiprov",
  "pop": "device-specific-pop",
  "transport": "ble"
}
```

要求 `transport=ble`、设备名与广播名一致、名称为 1–29 个 UTF-8 字节且不含控制字符。兼容旧 `C5PROV_` 和通用设备名称。

设备端必须提供 Espressif protocomm BLE 服务、SEC2 security version 2 / patch 1，以及 `prov-scan`、`prov-session`、`prov-config`、`proto-ver` 特征。SDK 不实现 BluFi、SEC1 或 SoftAP。

## 开发与验证

```bash
npm ci
npm test
npm pack
```

测试会校验：

- 固定 WASM 的 SHA-256、大小、ABI 和无外部 import。
- 16 帧 SEC2 协议向量。
- 中文 SSID、双频匹配、权限降级和认证冲突。
- 用户确认、网络切换、缓存清理和 600 秒 TTL。
- 并发会话、取消和 BLE 资源清理。

WASM 二进制必须来自 `sec2-rust/dist/<version>/` 的版本化产物，不能在宿主工程中建立源码或相邻目录依赖。

## 芯片范围

SDK 按协议连接设备，不按芯片名称限制。实际可用性取决于设备是否同时支持 Wi-Fi、BLE、`network_provisioning` 和 SEC2 patch 1。芯片编译与真机验证范围请以设备端 [`esp-wifi-prov`](../esp-wifi-prov) README 为准；不要把 C5 的 5 GHz 能力推广给所有 ESP32 型号。

## 隐私与安全

- 不需要账号、后端或云数据库。
- Wi-Fi 密码、设备码和日志仅在当前页面/组件会话内存中处理。
- 不要输出或持久化二维码、PoP、Wi-Fi 密码和 BLE 原始帧。
- 生产设备必须使用一机一密；共享开发凭证只适合测试。
- 请按微信平台要求配置隐私说明和权限声明。

## 许可证

Apache License 2.0，见仓库根目录 `LICENSE`。
