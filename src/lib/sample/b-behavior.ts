import type { DiagramSample, GridCell } from "../atlas-types";

export const stateGraph: DiagramSample = {
  diagram: {
    kind: "graph",
    width: 1240,
    height: 500,
    nodes: [
      { id: "created", label: "待支付", shape: "pill", x: 120, y: 130, w: 112 },
      { id: "paid", label: "已支付", shape: "pill", x: 330, y: 130, w: 112 },
      { id: "packing", label: "备货中", shape: "pill", x: 540, y: 130, w: 112 },
      { id: "shipped", label: "已发货", shape: "pill", x: 750, y: 130, w: 112 },
      { id: "delivered", label: "已签收", shape: "pill", x: 960, y: 130, w: 112 },
      { id: "done", label: "已完成", shape: "pill", x: 1150, y: 130, w: 112 },
      { id: "cancelled", label: "已取消", shape: "pill", x: 120, y: 360, w: 112 },
      { id: "frozen", label: "风控冻结", shape: "pill", x: 330, y: 360, w: 112 },
      { id: "refunding", label: "退款中", shape: "pill", x: 580, y: 360, w: 112 },
      { id: "refunded", label: "已退款", shape: "pill", x: 800, y: 360, w: 112 },
      { id: "partial", label: "部分发货", shape: "pill", x: 1040, y: 360, w: 112 },
    ],
    edges: [
      { id: "t-pay", from: "created", to: "paid", label: "支付成功" },
      { id: "t-cancel", from: "created", to: "cancelled", label: "取消 / 超时" },
      { id: "t-pack", from: "paid", to: "packing", label: "开始备货" },
      { id: "t-freeze", from: "paid", to: "frozen", label: "风控命中" },
      { id: "t-refund", from: "paid", to: "refunding", label: "申请退款" },
      { id: "t-ship", from: "packing", to: "shipped", label: "发货" },
      { id: "t-deliver", from: "shipped", to: "delivered", label: "签收" },
      { id: "t-done", from: "delivered", to: "done", label: "7 天后" },
      { id: "t-refunded", from: "refunding", to: "refunded", label: "退款成功" },
      { id: "t-partial", from: "partial", to: "shipped", label: "补发完成" },
      { id: "t-missing", from: "shipped", to: "refunding", label: "缺失：拒收 / 退货", dashed: true },
    ],
  },
  issues: [
    {
      id: "dead",
      severity: "critical",
      title: "“风控冻结”进得去出不来",
      why: "这个状态只有进入的箭头，没有离开的箭头。订单一旦被冻结就永远卡住，钱已经收了却既不能发货也不能退款。",
      location: "order/state-machine.ts:34  frozen: {}",
      fix: "补上两条流转：人工审核通过 → 备货中；审核拒绝 → 退款中。",
      targets: ["frozen", "t-freeze"],
    },
    {
      id: "missing",
      severity: "warn",
      title: "“已发货”之后无法退款",
      why: "用户拒收或退货是常见情况，但图上从“已发货”出发只有“签收”一条路，客服只能手工改数据库。",
      location: "order/state-machine.ts:41  shipped: { DELIVER }",
      fix: "增加 已发货 → 退款中（事件：拒收 / 退货入库）。",
      targets: ["t-missing", "shipped"],
    },
    {
      id: "unreachable",
      severity: "warn",
      title: "“部分发货”永远到不了",
      why: "没有任何箭头指向它。代码里定义了这个状态和它的出口，却没有任何地方会把订单变成它。",
      location: "order/state-machine.ts:52  partial: { COMPLETE_SHIP }",
      fix: "如果需要拆单发货，补上 备货中 → 部分发货；否则删除这个状态。",
      targets: ["partial", "t-partial"],
    },
    {
      id: "refund-fail",
      severity: "info",
      title: "“退款中”只考虑了成功",
      why: "退款被银行拒绝时没有对应的去向，订单会一直停在“退款中”。",
      location: "order/state-machine.ts:47",
      fix: "增加 退款中 → 已支付（事件：退款失败），并通知客服。",
      targets: ["refunding", "t-refunded"],
    },
  ],
};

const states = ["待支付", "已支付", "风控冻结", "备货中", "已发货", "已签收", "退款中", "已完成", "已取消"];
const events = ["支付成功", "用户取消", "支付超时", "风控命中", "发货", "签收", "申请退款", "退款成功", "退款失败"];
// One row per state: a target state, "-" for an explicit ignore, "" for undefined.
const table: string[][] = [
  ["已支付", "已取消", "已取消", "-", "-", "-", "-", "-", "-"],
  ["", "-", "-", "风控冻结", "-", "-", "退款中", "-", "-"],
  ["", "", "", "", "", "", "", "", ""],
  ["-", "-", "-", "-", "已发货", "-", "-", "-", "-"],
  ["-", "-", "-", "-", "-", "已签收", "", "-", "-"],
  ["-", "-", "-", "-", "-", "-", "-", "-", "-"],
  ["-", "-", "-", "-", "-", "-", "-", "已退款", ""],
  ["-", "-", "-", "-", "-", "-", "-", "-", "-"],
  ["", "-", "-", "-", "-", "-", "-", "-", "-"],
];
const stateCells: Record<string, GridCell> = {};
table.forEach((row, r) =>
  row.forEach((v, c) => {
    if (v === "-") stateCells[`${r}:${c}`] = { text: "忽略", tone: "mute" };
    else if (v !== "") stateCells[`${r}:${c}`] = { text: `→ ${v}`, tone: "on" };
  }),
);

export const stateMatrix: DiagramSample = {
  diagram: {
    kind: "grid",
    rowTitle: "当前状态",
    colTitle: "发生事件",
    rows: states,
    cols: events,
    cells: stateCells,
    emptyText: "?",
    cellW: 108,
  },
  issues: [
    {
      id: "late-pay",
      severity: "critical",
      title: "已取消的订单又收到“支付成功”：没人管",
      why: "用户在超时前一秒付款、回调晚到，是真实会发生的情况。这一格是空的，意味着钱收了但订单仍是已取消，不会自动退款。",
      location: "order/state-machine.ts — cancelled 未处理 PAY_SUCCESS",
      fix: "已取消 + 支付成功 → 自动发起原路退款，并记录告警。",
      targets: ["8:0"],
    },
    {
      id: "dead-row",
      severity: "critical",
      title: "“风控冻结”整行都是空的",
      why: "一整行为空表示这个状态对任何事件都没有反应，是一个死状态。",
      location: "order/state-machine.ts:34",
      fix: "为审核通过、审核拒绝两个事件补上去向。",
      targets: ["row:2"],
    },
    {
      id: "dup-pay",
      severity: "warn",
      title: "已支付再次收到“支付成功”：未定义",
      why: "支付渠道会重复发送回调。没有明确写“忽略”，实际行为取决于代码碰巧怎么写，可能重复加积分或重复发通知。",
      location: "payment/callback.ts:22",
      fix: "明确标记为忽略，并用支付流水号做幂等判断。",
      targets: ["1:0"],
    },
    {
      id: "ship-refund",
      severity: "warn",
      title: "已发货 + 申请退款：未定义",
      why: "发货后的退款请求没有处理路径，与状态流转图上缺失的那条线是同一个问题。",
      location: "order/state-machine.ts:41",
      fix: "已发货 + 申请退款 → 退款中（需退货入库后再打款）。",
      targets: ["4:6"],
    },
    {
      id: "refund-fail",
      severity: "info",
      title: "退款中 + 退款失败：未定义",
      why: "退款被拒后订单没有去向。",
      location: "order/state-machine.ts:47",
      fix: "退款中 + 退款失败 → 已支付，并通知客服。",
      targets: ["6:8"],
    },
  ],
};

export const flow: DiagramSample = {
  diagram: {
    kind: "graph",
    width: 1160,
    height: 980,
    nodes: [
      { id: "start", label: "calcDiscount(order, user)", shape: "pill", x: 540, y: 50, w: 240 },
      { id: "d-coupon", label: "有优惠券？", shape: "diamond", x: 540, y: 160 },
      { id: "d-expired", label: "券已过期？", shape: "diamond", x: 280, y: 290 },
      { id: "n-err", label: "抛错：券已失效", x: 100, y: 430, w: 150 },
      { id: "d-min", label: "金额 ≥ 券门槛？", shape: "diamond", x: 360, y: 430, w: 190 },
      { id: "n-sub", label: "减去券面额", x: 260, y: 570 },
      { id: "n-void", label: "未处理", sub: "落空，返回 undefined", x: 470, y: 570, w: 170, h: 52, ghost: true },
      { id: "d-level", label: "会员等级？", shape: "diamond", x: 800, y: 290 },
      { id: "n-vip", label: "VIP：9 折", x: 640, y: 430, w: 110 },
      { id: "n-svip", label: "SVIP：8 折", x: 780, y: 430, w: 116 },
      { id: "n-norm", label: "普通：不打折", x: 920, y: 430, w: 120 },
      { id: "n-black", label: "黑金", sub: "没有对应分支", x: 1070, y: 430, w: 130, h: 52, ghost: true },
      { id: "d-neg", label: "折后价 < 0？", shape: "diamond", x: 600, y: 700 },
      { id: "n-zero", label: "置为 0", x: 400, y: 820, w: 100 },
      { id: "d-big", label: "金额 > 1000 且 < 500？", shape: "diamond", x: 800, y: 820, w: 250 },
      { id: "n-big", label: "大额立减 50", x: 1020, y: 920, w: 130 },
      { id: "end", label: "返回折后价", shape: "pill", x: 600, y: 930, w: 140 },
    ],
    edges: [
      { id: "f1", from: "start", to: "d-coupon" },
      { id: "f2", from: "d-coupon", to: "d-expired", label: "是" },
      { id: "f3", from: "d-coupon", to: "d-level", label: "否" },
      { id: "f4", from: "d-expired", to: "n-err", label: "是" },
      { id: "f5", from: "d-expired", to: "d-min", label: "否" },
      { id: "f6", from: "d-min", to: "n-sub", label: "是" },
      { id: "f7", from: "d-min", to: "n-void", label: "否", dashed: true },
      { id: "f8", from: "d-level", to: "n-vip" },
      { id: "f9", from: "d-level", to: "n-svip" },
      { id: "f10", from: "d-level", to: "n-norm" },
      { id: "f11", from: "d-level", to: "n-black", dashed: true },
      { id: "f12", from: "n-sub", to: "d-neg" },
      { id: "f13", from: "n-vip", to: "d-neg" },
      { id: "f14", from: "n-svip", to: "d-neg" },
      { id: "f15", from: "n-norm", to: "d-neg" },
      { id: "f16", from: "d-neg", to: "n-zero", label: "是" },
      { id: "f17", from: "d-neg", to: "d-big", label: "否" },
      { id: "f18", from: "n-zero", to: "end" },
      { id: "f19", from: "d-big", to: "n-big", label: "是" },
      { id: "f20", from: "d-big", to: "end", label: "否" },
      { id: "f21", from: "n-big", to: "end" },
    ],
  },
  issues: [
    {
      id: "no-else",
      severity: "critical",
      title: "有券但金额不够门槛时，函数什么都不返回",
      why: "“金额 ≥ 券门槛”只写了“是”的分支。走“否”时落空返回 undefined，结算页会显示 NaN，订单金额写入数据库为空。",
      location: "pricing/discount.ts:48  if (total >= coupon.min) { ... }",
      fix: "补上 else：不使用优惠券，继续走会员折扣分支。",
      targets: ["n-void", "f7", "d-min"],
    },
    {
      id: "contradiction",
      severity: "critical",
      title: "“金额 > 1000 且 < 500”永远不成立",
      why: "两个条件互相矛盾，“大额立减 50”这段代码从上线起一次都没有执行过，运营以为活动在生效。",
      location: "pricing/discount.ts:71  if (total > 1000 && total < 500)",
      fix: "与运营确认本意（很可能是 > 500 且 < 1000），修正条件并补一条测试。",
      targets: ["d-big", "n-big", "f19", "f21"],
    },
    {
      id: "no-default",
      severity: "warn",
      title: "会员等级没有兜底分支",
      why: "上个月新增的“黑金”等级在这里没有对应分支，黑金会员目前拿不到任何折扣，也不会报错。",
      location: "pricing/discount.ts:56  switch (user.level)",
      fix: "增加黑金分支，并加 default 抛出“未知等级”，新增等级时能第一时间发现。",
      targets: ["n-black", "f11", "d-level"],
    },
    {
      id: "exclusive",
      severity: "info",
      title: "有券就完全跳过会员折扣",
      why: "图上两条路在顶部就分开了，用券的会员反而比不用券更贵的情况会出现。",
      location: "pricing/discount.ts:44",
      fix: "确认产品规则；若可叠加，把会员折扣移到汇合点之后。",
      targets: ["d-coupon", "f2", "f3"],
    },
  ],
};

const conds = ["会员", "金额 ≥ 99", "偏远地区", "生鲜", "→ 运费"];
const rules: [string, string[]][] = [
  ["R1", ["是", "任意", "否", "任意", "免运费"]],
  ["R2", ["否", "是", "否", "否", "免运费"]],
  ["R3", ["否", "是", "是", "任意", "15 元"]],
  ["R4", ["否", "否", "否", "否", "8 元"]],
  ["R5", ["任意", "是", "是", "是", "免运费"]],
  ["R6", ["否", "是", "否", "否", "免运费"]],
  ["R7", ["是", "任意", "是", "任意", "10 元"]],
  ["R8", ["否", "否", "否", "是", "12 元"]],
  ["缺口", ["否", "否", "是", "任意", ""]],
];
const ruleCells: Record<string, GridCell> = {};
rules.forEach(([, vals], r) =>
  vals.forEach((v, c) => {
    if (v === "") return;
    ruleCells[`${r}:${c}`] = v === "任意" ? { text: "任意", tone: "mute" } : { text: v, tone: "on" };
  }),
);

export const decision: DiagramSample = {
  diagram: {
    kind: "grid",
    rowTitle: "规则",
    colTitle: "条件",
    rows: rules.map(([name]) => name),
    cols: conds,
    cells: ruleCells,
    emptyText: "?",
    cellW: 116,
  },
  issues: [
    {
      id: "conflict",
      severity: "critical",
      title: "R3 与 R5 互相矛盾",
      why: "非会员、满 99、偏远地区、生鲜的订单同时满足两条规则：R3 收 15 元，R5 免运费。实际结果取决于代码里谁写在前面。",
      location: "shipping/rules.ts:18 与 :31",
      fix: "给 R3 加上“非生鲜”条件，或明确 R5 优先并在代码中按优先级排序。",
      targets: ["row:2", "row:4"],
    },
    {
      id: "gap",
      severity: "warn",
      title: "非会员、不满 99、偏远地区：没有任何规则",
      why: "这种组合落不进任何一行，目前运费按 0 计算，等于白送。",
      location: "shipping/rules.ts — 无匹配时返回 0",
      fix: "补一条规则（建议 20 元），并让“无匹配”抛错而不是返回 0。",
      targets: ["row:8"],
    },
    {
      id: "dup",
      severity: "info",
      title: "R6 与 R2 完全相同",
      why: "两行的条件和结果一模一样，改运费时容易只改其中一条。",
      location: "shipping/rules.ts:36",
      fix: "删除 R6。",
      targets: ["row:5", "row:1"],
    },
  ],
};

export const sequence: DiagramSample = {
  diagram: {
    kind: "sequence",
    actors: [
      { id: "user", label: "用户" },
      { id: "order", label: "订单服务" },
      { id: "stock", label: "库存服务" },
      { id: "pay", label: "支付服务" },
      { id: "bank", label: "银行网关" },
      { id: "mq", label: "消息队列" },
    ],
    messages: [
      { id: "m1", from: "user", to: "order", label: "提交订单" },
      { id: "m2", from: "order", to: "stock", label: "锁定库存" },
      { id: "m3", from: "stock", to: "order", label: "已锁定，返回余量", dashed: true },
      { id: "m4", from: "order", to: "pay", label: "发起扣款" },
      { id: "m5", from: "pay", to: "bank", label: "扣款请求（未设超时）" },
      { id: "m6", from: "order", to: "pay", label: "3 秒无响应，重试扣款" },
      { id: "m7", from: "pay", to: "bank", label: "扣款请求（第 2 次，无幂等号）" },
      { id: "m8", from: "bank", to: "pay", label: "扣款成功 × 2", dashed: true },
      { id: "m9", from: "pay", to: "order", label: "支付成功", dashed: true },
      { id: "m10", from: "order", to: "stock", label: "查询库存余量" },
      { id: "m11", from: "order", to: "mq", label: "发布“订单已支付”" },
      { id: "m12", from: "order", to: "user", label: "下单成功", dashed: true },
    ],
  },
  issues: [
    {
      id: "double-charge",
      severity: "critical",
      title: "重试会让用户被扣两次钱",
      why: "第一次扣款请求其实还在银行处理中，订单服务等了 3 秒就重发。两次请求没有带同一个幂等号，银行当成两笔交易，都成功了。",
      location: "order/checkout.ts:102  retry(() => pay.charge(order))",
      fix: "每个订单生成一个幂等号，重试时带同一个；支付服务收到重复幂等号直接返回上次结果。",
      targets: ["m6", "m7", "m8"],
    },
    {
      id: "no-timeout",
      severity: "warn",
      title: "调用银行网关没有设置超时",
      why: "银行变慢时，支付服务的连接会被全部占住，其他订单也无法支付。",
      location: "payment/bank-client.ts:15  fetch(url, { body })",
      fix: "设置 2 秒超时，并保证它短于上游订单服务的 3 秒。",
      targets: ["m5"],
    },
    {
      id: "lost-event",
      severity: "warn",
      title: "订单已改成“已支付”，但消息可能没发出去",
      why: "写库和发消息是分开的两步。消息队列短暂不可用时，订单状态已提交，仓库和通知却永远收不到事件。",
      location: "order/checkout.ts:118",
      fix: "把待发消息与订单写在同一个事务里，由后台任务可靠投递。",
      targets: ["m11"],
    },
    {
      id: "redundant",
      severity: "info",
      title: "库存余量查了第二次",
      why: "第 3 步的返回里已经带了余量，这次往返是多余的。",
      location: "order/checkout.ts:112",
      fix: "复用锁库存时返回的余量。",
      targets: ["m10"],
    },
  ],
};
