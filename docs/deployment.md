# Cloudflare 部署说明

## 架构

- Web/App/API：Next.js App Router，通过 OpenNext 输出 Cloudflare Worker。
- API：`app/api/**/route.ts`，业务逻辑收敛到 `features/*`。
- 数据库/Auth：Cloudflare D1 通过 `GG_FUND_DB` 保存组合、验证码 challenge 和登录 session。
- 缓存：Cloudflare KV 可作为行情短缓存，访问封装在 market service 中。
- 邮件：Resend 发送登录验证码。
- Secret：所有服务端 key 通过 Cloudflare Secret 或本地 `.env.local` 注入，不进入前端 bundle。

## 本地测试

执行与 CI 尽量一致的测试流水线：

```bash
bun run lint
bun run test
bun run coverage
bun run build
bun run test:e2e
```

如需验证 Midscene：

```bash
bun run test:midscene
```

## 首次配置

登录 Cloudflare：

```bash
bunx wrangler login
```

配置本地 `.env.local`：

```bash
RESEND_API_KEY=re_your_key
AUTH_EMAIL_FROM="GG Fund <onboarding@resend.dev>"
DEEPSEEK_API_KEY=sk_your_key
OCR_SPACE_API_KEY=your_ocr_space_key # 可选；未配置时使用 OCR.space 公共 demo key
```

如需继续使用现有 Cloudflare D1/KV 资源：

```bash
bunx wrangler d1 create gg-fund-db
bunx wrangler kv namespace create GG_FUND_CACHE
bunx wrangler kv namespace create GG_FUND_CACHE --preview
```

将生成的 D1/KV id 同步写入 `wrangler.jsonc`。

## 手动部署

```bash
bun run deploy:cloudflare
bun run verify:cloudflare
```

`scripts/deploy-cloudflare.sh` 现在按以下顺序执行：

1. `bun run build`
2. `bunx --package @opennextjs/cloudflare opennextjs-cloudflare build`
3. `bunx wrangler d1 migrations apply "$CF_D1_DATABASE" --remote --config wrangler.jsonc`
4. `bunx wrangler deploy --config wrangler.jsonc --name "$CF_WORKER_NAME"`

默认值：

- `CF_WORKER_NAME=gg-fund`
- `CF_D1_DATABASE=gg-fund-db`
- `CF_VERIFY_BASE_URL` 未设置时使用 `https://$CF_WORKER_NAME.workers.dev`

默认验证目标：

```bash
curl https://gg-fund.workers.dev/api/health
curl https://gg-fund.workers.dev/api/market/indices
curl https://gg-fund.workers.dev/api/funds/000001
```

## GitHub CI/CD

`.github/workflows/cloudflare-deploy.yml` 使用 `actions/setup-node` + `scripts/ci-install.sh` 执行 `npm ci --include=optional --ignore-scripts`，并通过根级 `optionalDependencies` 锁定 Linux `workerd`、esbuild、Lightning CSS、Tailwind Oxide 与 ast-grep 平台包，确保 Linux runner 安装 OpenNext / Wrangler / CSS 构建依赖的二进制文件，再通过 `setup-bun` 固定 Bun 1.3.10 运行构建和部署命令，然后执行 Worker 构建、远程 D1 迁移、部署与验证：

- `bash scripts/ci-install.sh`
- `bun run build`
- `bunx --package @opennextjs/cloudflare opennextjs-cloudflare build`
- `bunx wrangler d1 migrations apply "$CF_D1_DATABASE" --remote --config wrangler.jsonc`
- `bunx wrangler deploy --config wrangler.jsonc --name "$CF_WORKER_NAME"`
- `bun run verify:cloudflare`

推送到 `master` 后不要依赖全局 `gh` 命令观察部署；当前 devbox 的 `/usr/local/bin/gh` 是内部主机查询工具，不是 GitHub CLI。使用仓库内置的 GitHub Actions API 包装脚本，必要时通过 `GH_TOKEN` 或 `GITHUB_TOKEN` 提升 API 额度：

```bash
npm run actions:list
npm run actions:watch -- <run-id>
npm run actions:view -- <run-id>
```

## 可配置环境变量

- `RESEND_API_KEY`
- `AUTH_EMAIL_FROM`
- `DEEPSEEK_API_KEY`
- `OCR_SPACE_API_KEY`（可选，用于提升截图导入的 OCR.space 额度与稳定性）
- `CF_WORKER_NAME`
- `CF_D1_DATABASE`
- `CF_VERIFY_BASE_URL`

## 注意事项

- `app/api/portfolio/default/route.ts` 会优先读取 OpenNext Cloudflare runtime context 中的 `GG_FUND_DB`，并保留对 dev/test 全局 binding 的兼容；部署前需确保 `wrangler.jsonc` 与实际 Worker binding 保持一致。组合全量同步会保留客户端持仓 `createdAt` / `updatedAt` 和 `shares`；累计盈亏的实时口径只能使用真实持有份额乘以最新净值/单价，不能再用截图持有金额和历史净值反推估算份额。
- Resend 登录依赖 `RESEND_API_KEY` 与 `AUTH_EMAIL_FROM`；缺失时本地开发会返回 `devCode`，生产环境应配置 Cloudflare Secret。
- 基金智能分析依赖 `DEEPSEEK_API_KEY`；Next Route Handlers 会优先从 OpenNext Cloudflare runtime context 读取该 secret。缺失时 `/api/ai/analyze-fund` 与 `/api/ai/analyze-fund/stream` 都会保留行情、历史走势和公开网页抓取步骤，但最终明确回退到本地确定性指标报告；`/api/health` 的 `ai` 字段会返回 `local-fallback` 而不是伪装成 `ready`。
- 截图导入的云端 OCR 优先读取 `OCR_SPACE_API_KEY` 调用 OCR.space；未配置时使用公共 demo key，适合低频试用但频控更严格。生产环境建议配置 Cloudflare Secret：`bunx wrangler secret put OCR_SPACE_API_KEY`。
- Secret 泄露后必须立即在提供商控制台吊销并重新配置。
