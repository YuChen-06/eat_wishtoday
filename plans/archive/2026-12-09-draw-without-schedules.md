# 抽选资格与供餐时段

- 让共享规则接纳启用的 `unknown` 餐品，沿用学校、目录范围和排除条件。
- Web 候选计数、抽选和重抽采用同一规则。API 保存前按当前时间和会话范围重新校验。
- 验证目录 `available=true`、保存、重抽、供餐时段、关闭例外、范围、今日排除和近期软权重。

共享规则已用于 Web 候选和 API 抽选。API 保存时复用会话范围查询并重新计算供应状态。`npm run check`、`npm test` 的 135 项测试，以及使用本机 Chrome 运行的 `vertical-slice`、`personal-loop`、`personal-ux` 共 36 项浏览器测试均通过。
