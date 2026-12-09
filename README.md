# baidu-comate-bridge

百度文心快码（Baidu Comate）的 **Magpie / OpenCode** Provider 插件与独立 OpenAI 兼容代理。

> 仅供个人自用自己的文心快码账号。本插件通过 Comate 私有 SaaS 协议直连后端（非公开官方 API），账号风险自负。

## 功能特性

- **4 路登录**：
  1. **官网一键设备授权（推荐）**：打开 Comate 登录页点一下确认，自动获取 License，无需抓包或复制 Cookie。
  2. **自动复用本机凭据**：读取本机 Comate IDE/CLI、Magpie 已登录百度账号或百度搭子桌面端登录态。
  3. **手动粘贴 License**：从 [个人中心](https://comate.baidu.com/zh/user) 复制 License UUID。
  4. **粘贴百度 Cookie**：同时解锁 Comate 积分卡片（席位 / 增购 / 赠送 / 独立积分包）。
- **动态模型目录**：直连 `GET /api/v2/api/models/available`，自动透传官方上下文长度（`maxContextWindow`）、消耗倍率（`ratio`）、视觉与推理能力。
- **多轮会话哈希复用**：同一对话后续轮次沿用 Comate 服务端会话，仅发送增量消息与工具结果（可在插件选项中动态开关）。
- **双模式工具桥接**：默认 XML 协议流式拆分，支持在 Magpie 选项中切换实验性虚拟 MCP 服务器（`use_mcp_tool`），并支持常见工具名别名映射。
- **图片输入**：支持 OpenAI `image_url` / `input_image` 与 Anthropic `image` base64 内联图片自动上传。
- **独立 HTTP 代理**：附带 `bin/baidu-comate-api.mjs`，无 Magpie 时也可直接启动本地 OpenAI `/v1` 代理。
- **零运行时依赖**：纯 ESM，同时兼容 Node.js ≥ 18 与 Bun（Magpie 宿主运行时）。

## 安装与使用

### 在 Magpie 中安装

```bash
# 从 GitHub 安装
magpie plugin add github:DaBinBinah/baidu-comate-bridge

# 或从本地目录加载联调
magpie plugin add /path/to/baidu-comate-bridge
```

安装后在 Magpie 供应商页面选择 **文心快码 Comate**，推荐使用「文心快码官网一键设备授权」登录。

### 独立 OpenAI 本地代理

```bash
COMATE_LICENSE=<your-license> PORT=8181 node bin/baidu-comate-api.mjs
# 请求地址：http://127.0.0.1:8181/v1
```

## 开发与测试

```bash
npm run check
npm test
# 若已安装 Bun
npm run test:bun
```

---

## English Summary

Unofficial Magpie / OpenCode provider plugin and standalone OpenAI-compatible proxy for **Baidu Comate (文心快码)**.

- **Zero runtime dependencies**, pure ESM, compatible with Node.js ≥ 18 and Bun.
- **4 sign-in methods**: official one-click device authorization (no cookie capture), automatic local credential reuse, manual License paste, and browser Cookie paste (unlocks points quota card).
- **Capabilities**: live model discovery (with context window and credit ratio), hash-based multi-turn session reuse, XML & virtual MCP tool bridging, inline image uploads, and standalone `baidu-comate-api` OpenAI proxy.
- **Disclaimer**: Uses Comate's private SaaS protocol for personal use only; use at your own account risk.

## License

MIT
