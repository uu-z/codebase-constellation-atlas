# 示例与第三方来源

- `shopcore.graph.json`：Atlas 虚构演示。测试、覆盖率、耗时、依赖和业务规则均为示例数据，不代表真实线上系统。
- `zustand.graph.json` / `zustand.agent.json`：来源 https://github.com/pmndrs/zustand ，固定提交 `e76346b36c1e29e4de747996748fda3b22cda6d9`。文件路径、度量和关系是采集快照，不包含完整上游源码。上游的 MIT 许可与署名归上游作者；Atlas 的许可不取代它。重新采集时应使用该提交或更新并记录版本。
- `atlas.graph.json` / `atlas.agent.json`：本项目自身的采集与声明，可能暴露本项目的问题，不是自动“全部通过”的背书。

离线生成页只内嵌 Atlas 内核、模板与输入图谱，不加载 CDN 或第三方代码。

## Zustand 原始许可

以下为上述固定提交的 LICENSE 原文（保留原署名）：

```text
MIT License

Copyright (c) 2019 Paul Henschel

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
