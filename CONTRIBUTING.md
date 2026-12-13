# 贡献 Atlas

运行时只需要 Node 22/24；不要为技能引入第三方运行依赖。改采集器、内核或模板，不能手改生成的 HTML。

## 验证

```sh
node --test atlas-skill/test/cli-e2e.test.cjs atlas-skill/test/install.test.cjs
bun install
bunx vitest run --maxWorkers=2
```

浏览器回归为开发工具：Python 3，`python3 -m pip install playwright`，`python3 -m playwright install chromium`，然后 `python3 atlas-skill/test/offline-e2e.py`。它直接打开临时生成的离线页面，截图写临时目录，不需要网站服务。

新规则需具体输入与失败断言；脚本不运行被分析项目的测试。提交时附环境、复现步骤、验证结果和证据边界，不把静态推断写成实测。

源码打包：`python3 atlas-skill/scripts/pack.py --format source --out /tmp/atlas-source.zip`。可安装 skill 打包：`python3 atlas-skill/scripts/pack.py --format skill --out /tmp/atlas-agent-skill.zip`。解压到干净目录，重新执行 README 的示例与 CLI 测试。
