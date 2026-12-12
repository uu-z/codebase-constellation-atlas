import type { DomainId, Form } from "./atlas-types";

export interface Domain {
  id: DomainId;
  name: string;
}

export interface MatrixCell {
  id: string;
  domain: DomainId;
  paradigm: string;
  form: Form;
  chart: string;
  reveals: string;
  /** True when the prototype has an interactive diagram for this cell. */
  drawn?: true;
  /** Id of the cell that shows the same paradigm in another form. */
  pair?: string;
}

export const DOMAINS: Domain[] = [
  { id: "A", name: "结构" },
  { id: "B", name: "行为" },
  { id: "C", name: "数据" },
  { id: "D", name: "性能" },
  { id: "E", name: "可靠性与安全" },
  { id: "F", name: "演进与工程" },
  { id: "G", name: "产品与界面" },
];

export const FORMS: { form: Form; sees: string; examples: string }[] = [
  { form: "网", sees: "谁连着谁、有没有环、谁是中心", examples: "节点连线图 · 拓扑图 · 弦图" },
  { form: "层", sees: "谁包含谁、有没有越界", examples: "分层带 · 同心环 · 嵌套框" },
  { form: "轴", sees: "先后顺序、谁慢、谁在等", examples: "时序图 · 瀑布图 · 泳道" },
  { form: "格", sees: "两个维度交叉处缺什么、多什么", examples: "矩阵 · 决策表 · 热力格" },
  { form: "流", sees: "从哪来到哪去、哪里漏、哪里堵", examples: "流程图 · 桑基图 · 管线图" },
  { form: "树", sees: "大小占比、层级深度、热点在哪枝", examples: "树图 · 火焰图 · 组件树" },
];

type Row = [id: string, paradigm: string, form: Form, chart: string, reveals: string, pair?: string];

const DRAWN = new Set([
  "dep-graph",
  "dep-matrix",
  "onion",
  "state-graph",
  "state-matrix",
  "flow",
  "decision",
  "sequence",
  "erd",
  "waterfall",
  "flame",
  "blast",
  "permission",
  "hotspot",
  "routes",
]);

const ROWS: Record<DomainId, Row[]> = {
  A: [
    ["a-layers", "分层架构", "层", "分层带状图", "越层调用、反向依赖"],
    ["dep-graph", "模块依赖", "网", "依赖图", "循环依赖、上帝模块、孤岛模块", "dep-matrix"],
    ["dep-matrix", "模块依赖（大规模）", "格", "依赖矩阵", "对角线上方的反向依赖、耦合团块", "dep-graph"],
    ["onion", "六边形 / 洋葱 / 整洁架构", "层", "同心环图", "核心业务依赖了外层技术细节"],
    ["a-services", "微服务", "网", "服务拓扑图", "分布式单体、链路过长、共享数据库"],
    ["a-ddd", "领域划分（DDD）", "层", "上下文地图", "边界模糊、概念跨界泄漏"],
    ["a-plugin", "插件 / 微内核", "网", "核心加卫星图", "插件之间私下互相依赖"],
    ["a-class", "类与继承", "树", "类图", "继承过深、巨型类、接口臃肿"],
    ["a-size", "代码体量", "树", "树图（面积=代码量）", "巨型文件、重复代码块"],
  ],
  B: [
    ["flow", "函数控制流", "流", "分支流程图", "走不到的分支、漏处理的情况、嵌套过深"],
    ["decision", "业务规则", "格", "决策表", "条件组合缺口、互相矛盾的规则、重复规则"],
    ["state-graph", "状态机", "网", "状态流转图", "死状态、到不了的状态、缺失的流转", "state-matrix"],
    ["state-matrix", "状态机（完备性）", "格", "状态 × 事件矩阵", "哪些“状态+事件”组合没人管", "state-graph"],
    ["sequence", "服务间调用", "轴", "时序图", "往返过多、没有超时的等待、重复调用"],
    ["b-saga", "长事务 / Saga", "轴", "泳道加补偿箭头图", "某一步失败后没有回滚路径"],
    ["b-events", "事件驱动", "网", "发布订阅图", "没人订阅的事件、事件成环、隐式顺序依赖"],
    ["b-pipeline", "管道 / 中间件", "流", "管线图", "顺序错误、某一环吞掉错误"],
    ["b-threads", "并发与锁", "轴", "线程泳道时间线", "竞态窗口、长时间持锁"],
    ["b-deadlock", "并发与锁（死锁）", "网", "锁等待图", "等待成环即死锁"],
    ["b-retry", "重试与幂等", "轴", "带重试环的时序图", "重复扣款、重试风暴"],
    ["b-cron", "定时与后台任务", "轴", "日程时间线", "任务重叠、同一时刻扎堆"],
  ],
  C: [
    ["erd", "表关系", "网", "表关系图", "缺索引的关联、孤立表、没人用的字段"],
    ["c-lineage", "数据流向", "流", "数据血缘图", "多处写同一份数据、来源不明的字段"],
    ["c-cqrs", "读写分离", "流", "读写分叉图", "读到旧数据的窗口、写路径绕过校验"],
    ["c-cache", "缓存", "流", "层级命中漏斗", "命中率低、失效时无人更新、击穿点"],
    ["c-store", "前端状态", "树", "状态树加流向", "同一数据多份副本、层层透传、双向乱流"],
    ["c-life", "数据生命周期", "轴", "生命周期带", "只增不删、敏感数据留存过久"],
    ["c-contract", "接口契约", "格", "提供方 × 使用方矩阵", "没人用的接口、破坏性变更波及面"],
  ],
  D: [
    ["waterfall", "单次请求", "轴", "调用瀑布图", "循环内重复查询、可并行却串行、最慢一段"],
    ["flame", "运行耗时", "树", "火焰图", "最宽的那块就是热点"],
    ["d-sankey", "耗时去向", "流", "桑基图", "时间主要花在哪个下游"],
    ["d-plan", "数据库查询", "树", "查询计划树", "全表扫描、缺索引的连接"],
    ["d-render", "页面渲染", "树", "组件树重绘热力", "不必要的重复渲染"],
    ["d-load", "页面加载", "轴", "资源加载瀑布", "阻塞首屏的资源、过大的包"],
    ["d-memory", "内存", "轴", "占用曲线加对象树", "只涨不跌的泄漏"],
    ["d-capacity", "容量", "格", "模块 × 指标热力格", "最先撑不住的瓶颈"],
  ],
  E: [
    ["blast", "故障传播", "网", "爆炸半径图", "一处挂掉波及多少、单点故障"],
    ["e-timeout", "熔断 / 降级 / 超时", "轴", "超时预算链", "下游超时比上游长、没有降级出口"],
    ["e-errors", "错误处理", "流", "错误冒泡路径图", "被吞掉的错误、没人接的异常"],
    ["e-trust", "信任边界", "层", "边界分区图", "未校验就跨界的输入、暴露的入口"],
    ["permission", "权限", "格", "角色 × 资源矩阵", "越权格、漏配格"],
    ["e-pii", "敏感数据", "流", "敏感字段流向图", "流进日志、流向第三方"],
    ["e-deps", "外部依赖", "树", "依赖版本树", "有漏洞的包、版本冲突、无人维护的包"],
  ],
  F: [
    ["hotspot", "变更热点", "格", "改动频率 × 复杂度散点", "又乱又常改的高危文件"],
    ["f-cochange", "隐性耦合", "网", "共同修改弦图", "没有依赖却总是一起改的文件"],
    ["f-coverage", "测试覆盖", "层", "覆盖叠加在架构图上", "关键路径无测试"],
    ["f-ci", "构建与发布", "流", "流水线图", "最慢环节、可并行却串行的步骤"],
    ["f-deploy", "部署", "网", "部署拓扑图", "环境不一致、单可用区"],
    ["f-flags", "配置与开关", "格", "开关 × 环境矩阵", "遗忘的开关、环境间漂移"],
    ["f-owners", "所有权", "树", "归属树图", "无人负责的区域、只有一人懂的模块"],
    ["f-debt", "技术债", "树", "代码城市（高度=复杂度）", "最高最旧的“危楼”"],
  ],
  G: [
    ["routes", "路由", "树", "路由地图", "到不了的页面、没有保护的页面"],
    ["g-journey", "页面流", "流", "用户旅程图", "死胡同、没有返回路径、步骤过多"],
    ["g-components", "组件结构", "树", "组件树", "巨型组件、重复组件"],
    ["g-forms", "表单与校验", "格", "字段 × 规则矩阵", "前后端校验不一致"],
  ],
};

export const CELLS: MatrixCell[] = DOMAINS.flatMap((d) =>
  ROWS[d.id].map(([id, paradigm, form, chart, reveals, pair]) => ({
    id,
    domain: d.id,
    paradigm,
    form,
    chart,
    reveals,
    ...(DRAWN.has(id) ? { drawn: true as const } : {}),
    ...(pair ? { pair } : {}),
  })),
);

export function findCell(id: string): MatrixCell | undefined {
  return CELLS.find((c) => c.id === id);
}

export function domainName(id: DomainId): string {
  return DOMAINS.find((d) => d.id === id)?.name ?? id;
}
