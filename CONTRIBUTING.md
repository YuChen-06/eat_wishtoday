# 贡献指南

## 开发环境

从 [GitHub 仓库](https://github.com/YuChen-06/eat_wishtoday) 克隆。

在仓库根目录运行 npm ci，然后执行一次 `git config core.hooksPath .githooks`，让 push 前自动运行 npm run check。本机私有配置、密钥及生成目录不提交。

## 分支与提交

main 始终保持可运行，不在其上做大量实验。短期分支按工作性质使用 feat/*、fix/*、refactor/*、docs/*、chore/*，无需长期 develop。提交信息使用 feat:、fix:、refactor:、docs: 或 chore: 前缀，并说明具体变更。

复杂任务先在 plans/active/ 维护一份 ExecPlan，完成后移到 plans/archive/。ROADMAP.md 只记录阶段，不重复任务步骤。优先做一个可验证的端到端切片；不加旧实现兼容层或预防性抽象。

## 本地开发流程

1. 从 main 创建短期本地分支；涉及并行工作或本机配置时使用独立 worktree。
2. 实现并运行 npm run check；改动 API 或界面行为时再运行 npm test 和受影响的 npm run test:e2e。
3. 审阅相对 main 的 diff，确认不含私有配置、密钥或 refs/repos/ 克隆。
4. 推送短期分支，向 `main` 发起 GitHub pull request。通过 `Check` 并完成评审后，在 GitHub 合并。
5. 不要 force push 或改写共享历史。

GitHub Actions 在面向 `main` 的 pull request 和 `main` 推送上运行 `npm ci` 和 `npm run check`。PostgreSQL 集成和浏览器测试保留为本地评审证据。详见 [GitHub 工作流](docs/github-workflow.md)。

## 文档

项目阶段见 ROADMAP.md，文档入口见 docs/README.md，重要架构理由记入 docs/decisions.md。第三方研究资料见 refs/README.md；复制代码或素材前必须核查许可证。
