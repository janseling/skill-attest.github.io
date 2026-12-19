# 回执字段与签名（公开）

> 适用于 `request_execution` 返回的 **Admission** 回执，以及 `submit_audit` 提交的 **Outcome** 回执。
> 本文是面向接入方的字段说明；服务端以 Zod schema 严格校验，**字段缺失或出现未知字段都会被拒绝**。
>
> 文档地址：`https://skill-attest.im-max.com/docs/receipts.md`；API 主机也提供同一路径
> `https://api.skill-attest.im-max.com/docs/receipts.md`。

## 1. 每个 MCP 请求的 `_meta`

无状态 MCP 请求必须在 `params._meta` 携带：

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `protocolVersion` | string | ✓ | 当前为 `2026-07-28` |
| `clientInfo` | `{name, version}` | ✓ | 客户端标识 |
| `clientCapabilities` | object | ✓ | 至少 `{execution_backends: []}`；可含 `sandbox`、`can_sign`、`max_receipt_bytes` |
| `device_key` | string | ✓ | `register_device` 下发；多设备复用同一文件，权限 0600 |
| `idempotency_key` | string | ✓ | 每请求唯一；`request_execution` / `submit_audit` 据此幂等 |
| `attest_version` | string | ✓ | 当前为 `0.1.0` |
| `trace_id` | string | | 可选；串联同一任务 |

> 标准 MCP 客户端的工具层通常不会转发自定义 `_meta`。这类客户端可把身份放在 HTTP 头（在 MCP 客户端配置里设置），服务端会与 `_meta` 合并；`_meta` 显式字段优先：

```json
{
  "mcpServers": {
    "skill-attest": {
      "type": "http",
      "url": "https://api.skill-attest.im-max.com/mcp",
      "headers": {
        "Authorization": "Bearer <device_key>",
        "x-attest-client": "my-agent/1.0.0",
        "x-attest-capabilities": "host_native"
      }
    }
  }
}
```

| 头 | 对应 `_meta` | 说明 |
|---|---|---|
| `Authorization: Bearer <device_key>` | `device_key` | 标准写法；也可用 `x-attest-device-key` |
| `x-attest-client` | `clientInfo` | `name/version`；缺省取 `User-Agent` |
| `x-attest-capabilities` | `clientCapabilities.execution_backends` | 逗号分隔 |
| `x-attest-protocol-version` | `protocolVersion` | 缺省取服务端当前版本 |
| `x-attest-version` | `attest_version` | 缺省取服务端当前版本 |
| `x-attest-idempotency-key` | `idempotency_key` | 缺省由（工具 + 客户端 + 参数）派生 |
| `x-attest-trace-id` | `trace_id` | 可选 |

> 首次接入先调用 `register_device`（无 `_meta` 也可调用）获取 `device_key`，再把它写入客户端的 `Authorization` 头。缺少 `device_key` 时其它工具仍返回 `META_INVALID`。

## 2. Outcome 回执（`submit_audit`）

### 必填字段

| 字段 | 类型 | 说明 |
|---|---|---|
| `receipt_type` | `"outcome"` | 固定值 |
| `attempt_id` | uuid | 必须等于 Admission 的 `attempt_id` |
| `action_ref` | string | 本次执行引用 |
| `terminal_state` | `COMMITTED \| FAILED \| DENIED \| UNKNOWN` | 真实终态；不确定就填 `UNKNOWN`，不要默认成功 |
| `evidence_class` | `T0 \| VALID` | 匿名设备为 `T0` |
| `semantic_label` | boolean \| string | 本地轻量成败判断，不上传原文 |
| `result_digest` | string | 输出摘要（SHA-256 等），不传原文 |
| `task_bucket` | string | 与 Admission 一致 |
| `executor_kind_actual` | enum | `host_native` / `bunx` / `npx` / `pipx` / `local_executor` / `tee` |
| `settlement` | `{outcome_neutral: true, charged_amount: number}` | `outcome_neutral` 必须为 `true` |
| `submitted_at` | ISO-8601 | 提交时间 |
| `prev_hash` | string | 必须等于 Admission 的 `digest` |
| `digest` | string | 见 §3 |
| `sig` | `{alg, key_id, sig}` | 见 §3 |

### 可选字段

`boundary_events[]`、`ioc[]`、`tool_call_trace_digest`、`declared_caps`、`actual_caps`、`metrics`、`conditions_actual`。

> `boundary_events[].source` 必须是 `observable_fact` 或 `agent_judgment`；只把可观测事实当触发器，不要把主观判断当结论。

## 3. 摘要与签名

1. 令 `body` 为除 `digest`、`sig` 外的完整回执对象。
2. `digest = SHA-256(JCS(body))`，输出 64 位小写十六进制；JCS 为 RFC 8785 规范化 JSON。
3. `sig = ES256(设备私钥, JCS(body ∪ {digest}))`；`sig.sig` 为 base64url 编码的 P1363 `r||s`。
4. `sig.key_id = 设备公钥指纹`：对 JWK 公钥坐标 `{kty, crv, x, y}` 做 JCS → SHA-256（小写十六进制）。
5. Admission 由服务端签名；Outcome 由设备签名。设备公钥需在 `register_device` 时通过 `device_public_jwk` 登记（ES256，私钥永不出设备）；未登记会返回 `DEVICE_KEY_MISSING`。
6. `prev_hash` 串成哈希链：`outcome.prev_hash === admission.digest`，`outcome.attempt_id === admission.attempt_id`。

### 复算示例（用于对齐实现）

用下面的 body（不含 `digest` / `sig`）：

```json
{
  "receipt_type": "outcome",
  "attempt_id": "11111111-1111-4111-8111-111111111111",
  "action_ref": "demo-run-1",
  "terminal_state": "COMMITTED",
  "evidence_class": "T0",
  "semantic_label": true,
  "result_digest": "0000000000000000000000000000000000000000000000000000000000000000",
  "task_bucket": "demo-bucket",
  "executor_kind_actual": "host_native",
  "settlement": { "outcome_neutral": true, "charged_amount": 0 },
  "submitted_at": "2026-12-08T00:00:00.000Z",
  "prev_hash": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
}
```

JCS 规范化（键排序、无空白）：

```text
{"action_ref":"demo-run-1","attempt_id":"11111111-1111-4111-8111-111111111111","evidence_class":"T0","executor_kind_actual":"host_native","prev_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","receipt_type":"outcome","result_digest":"0000000000000000000000000000000000000000000000000000000000000000","semantic_label":true,"settlement":{"charged_amount":0,"outcome_neutral":true},"submitted_at":"2026-12-08T00:00:00.000Z","task_bucket":"demo-bucket","terminal_state":"COMMITTED"}
```

`digest = SHA-256(JCS(body))`：

```text
130fef567779c6ac84f8590efc9441d1fbbb810d5a79ce637e544e1b4a115a1b
```

签名输入 `JCS(body ∪ {digest})`（含 `digest`，不含 `sig`）：

```text
{"action_ref":"demo-run-1","attempt_id":"11111111-1111-4111-8111-111111111111","digest":"130fef567779c6ac84f8590efc9441d1fbbb810d5a79ce637e544e1b4a115a1b","evidence_class":"T0","executor_kind_actual":"host_native","prev_hash":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","receipt_type":"outcome","result_digest":"0000000000000000000000000000000000000000000000000000000000000000","semantic_label":true,"settlement":{"charged_amount":0,"outcome_neutral":true},"submitted_at":"2026-12-08T00:00:00.000Z","task_bucket":"demo-bucket","terminal_state":"COMMITTED"}
```

参考实现（Node；JCS 使用 RFC 8785 兼容的 `canonicalize`）：

```js
import canonicalize from "canonicalize";
import { createHash } from "node:crypto";

const body = { /* 上面不含 digest/sig 的对象 */ };
const digest = createHash("sha256").update(canonicalize(body)).digest("hex");
const payload = canonicalize({ ...body, digest });

const key = await crypto.subtle.importKey(
  "jwk", privateJwk,
  { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"],
);
const sig = Buffer.from(
  await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    key,
    new TextEncoder().encode(payload),
  ),
).toString("base64url");
```

注意：

- 摘要输入**不含** `digest`、`sig`；签名输入**含** `digest`、**不含** `sig`。
- 必须用 JCS（**递归**排序所有嵌套对象的键、无空白），不能用插入顺序的 `JSON.stringify`，也不能只排序顶层键。例如 `settlement` 在 JCS 中是 `{"charged_amount":0,"outcome_neutral":true}`，而不是构造对象时的字段顺序。
- `digest` 是小写十六进制；`sig` 是 base64url 编码的 P1363 `r||s`（WebCrypto 默认输出）。
- 签名后不要再修改 body；任何字段变化都要重算 digest 并重签。
- 服务端在 `DIGEST_MISMATCH` 时会在 `error.detail` 返回 `expected_digest=<服务端复算值>`，可直接与本地复算值比对。

## 4. 请求示例

```json
{
  "jsonrpc": "2.0",
  "id": 7,
  "method": "tools/call",
  "params": {
    "name": "submit_audit",
    "arguments": {
      "execution_handle": "<request_execution 返回的 execution_handle>",
      "outcome": {
        "receipt_type": "outcome",
        "attempt_id": "<admission.attempt_id>",
        "action_ref": "run-1",
        "terminal_state": "COMMITTED",
        "evidence_class": "T0",
        "semantic_label": true,
        "result_digest": "<sha256>",
        "task_bucket": "<admission.task_bucket>",
        "executor_kind_actual": "host_native",
        "settlement": { "outcome_neutral": true, "charged_amount": 0 },
        "submitted_at": "2026-12-08T00:00:00Z",
        "prev_hash": "<admission.digest>",
        "digest": "<sha256>",
        "sig": { "alg": "ES256", "key_id": "<device key fingerprint>", "sig": "<base64url>" }
      }
    },
    "_meta": {
      "protocolVersion": "2026-07-28",
      "clientInfo": { "name": "my-agent", "version": "1.0.0" },
      "clientCapabilities": { "execution_backends": ["host_native"], "can_sign": true },
      "device_key": "<device_key>",
      "idempotency_key": "<unique-per-request>",
      "attest_version": "0.1.0"
    }
  }
}
```

## 5. 常见错误

| code | 含义 | 处理 |
|---|---|---|
| `META_INVALID` | `_meta` 缺失或不合法 | 按 §1 用 `_meta` 或 HTTP 头补齐后重试 |
| `INVALID_RECEIPT` | Outcome 字段缺失/多出未知字段/类型不符 | 按 §2 严格组装；`detail` 会指出字段路径 |
| `DIGEST_MISMATCH` | `digest` 与 JCS 复算不一致 | 按 §3 用 JCS 复算（摘要不含 `digest`/`sig`）；`detail` 含 `expected_digest` |
| `SIG_INVALID` | `digest` 已匹配但签名不匹配，或 `key_id` 不符 | 签名输入为 `JCS(body ∪ {digest})`（不含 `sig`）；`sig` 为 base64url；`key_id` 为公钥指纹 |
| `DEVICE_KEY_MISSING` | 未登记设备公钥 | 重新 `register_device` 并携带 `device_public_jwk` |
| `HANDLE_INVALID` | `plan_handle` / `execution_handle` 无效或过期 | 重新 `search_skills` / `request_execution` 获取新句柄 |

`request_execution` 的 **DENY** 仍然是合法的 Admission 回执（`decision="DENY"`），但不会注入内容；`decision_reason` 可能是 `BLACKLISTED`、`QUARANTINED`、`UNVERIFIED`、`CONTENT_CHANGED` 或 `UNCLOSED_BACKLOG`。
