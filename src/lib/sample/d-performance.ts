import type { DiagramSample, WaterfallDiagram } from "../atlas-types";

const skuQueries: WaterfallDiagram["spans"] = Array.from({ length: 12 }, (_, i) => ({
  id: `sku-${i}`,
  label: `SELECT * FROM skus WHERE id = ?  #${i + 1}`,
  depth: 2,
  start: 300 + i * 60,
  dur: 58,
}));

export const waterfall: DiagramSample = {
  diagram: {
    kind: "waterfall",
    total: 1840,
    spans: [
      { id: "root", label: "POST /orders", depth: 0, start: 0, dur: 1840 },
      { id: "auth", label: "auth.verify", depth: 1, start: 0, dur: 40 },
      { id: "user", label: "users.get", depth: 1, start: 40, dur: 30 },
      { id: "coupon", label: "coupons.get", depth: 1, start: 70, dur: 110 },
      { id: "address", label: "address.get", depth: 1, start: 180, dur: 120 },
      { id: "stock", label: "checkStock（循环 12 件商品）", depth: 1, start: 300, dur: 720 },
      ...skuQueries,
      { id: "price", label: "pricing.calc", depth: 1, start: 1020, dur: 60 },
      { id: "gateway", label: "paymentGateway.charge", depth: 1, start: 1080, dur: 620 },
      { id: "insert", label: "INSERT INTO orders", depth: 1, start: 1700, dur: 60 },
      { id: "mail", label: "smtp.send 下单邮件", depth: 1, start: 1760, dur: 80 },
    ],
  },
  issues: [
    {
      id: "n-plus-1",
      severity: "critical",
      title: "循环里逐件查商品：12 次查询花了 720 毫秒",
      why: "图上那一排阶梯状的小条就是特征：每件商品单独查一次数据库。购物车越大越慢，占了整个请求 39% 的时间。",
      location: "order/check-stock.ts:14  for (const item of items) await db.sku(item.id)",
      fix: "改成一次查询：WHERE id IN (...)，预计从 720 毫秒降到 60 毫秒左右。",
      targets: ["stock", ...skuQueries.map((s) => s.id)],
    },
    {
      id: "serial",
      severity: "warn",
      title: "三次互不相关的查询排着队执行",
      why: "查用户、查优惠券、查地址彼此没有依赖，却一个等一个，共 260 毫秒；同时发出只需要最慢那个的 120 毫秒。",
      location: "order/checkout.ts:31-33",
      fix: "用 Promise.all 同时发起这三个查询。",
      targets: ["user", "coupon", "address"],
    },
    {
      id: "slow-gateway",
      severity: "warn",
      title: "最慢的一段：同步等待支付网关 620 毫秒",
      why: "这是单段最长的条。用户一直看着转圈，而网关偶尔会慢到 5 秒以上。",
      location: "order/checkout.ts:58",
      fix: "先返回“支付处理中”，由网关回调更新结果。",
      targets: ["gateway"],
    },
    {
      id: "sync-mail",
      severity: "info",
      title: "发邮件挡在响应前面",
      why: "用户不需要等邮件发完才看到下单成功。",
      location: "order/checkout.ts:74",
      fix: "放到后台任务里发送。",
      targets: ["mail"],
    },
  ],
};

export const flame: DiagramSample = {
  diagram: {
    kind: "flame",
    frames: [
      { id: "handle", label: "handleRequest", depth: 0, start: 0, width: 100 },
      { id: "build", label: "buildReport", depth: 1, start: 0, width: 92 },
      { id: "respond", label: "respond", depth: 1, start: 92, width: 8 },
      { id: "load", label: "loadOrders", depth: 2, start: 0, width: 18 },
      { id: "format", label: "formatRows", depth: 2, start: 18, width: 60 },
      { id: "csv", label: "writeCsv", depth: 2, start: 78, width: 14 },
      { id: "query", label: "db.query", depth: 3, start: 0, width: 14 },
      { id: "hydrate", label: "hydrate", depth: 3, start: 14, width: 4 },
      { id: "date", label: "formatDate", depth: 3, start: 18, width: 34 },
      { id: "totals", label: "calcTotals", depth: 3, start: 52, width: 14 },
      { id: "escape", label: "escapeCell", depth: 3, start: 66, width: 12 },
      { id: "concat", label: "字符串 +=", depth: 3, start: 78, width: 12 },
      { id: "intl", label: "new Intl.DateTimeFormat", depth: 4, start: 18, width: 31 },
      { id: "clone", label: "JSON.parse(JSON.stringify)", depth: 4, start: 52, width: 11 },
    ],
  },
  issues: [
    {
      id: "intl",
      severity: "critical",
      title: "每一行都新建一次日期格式化器，占 31% 的时间",
      why: "最宽的那块就是热点。创建格式化器很贵，报表有 5 万行就创建了 5 万次，而它们的配置完全相同。",
      location: "report/format.ts:9  new Intl.DateTimeFormat('zh-CN', opts).format(d)",
      fix: "在函数外创建一次并复用，这一块会从 31% 降到 1% 以下。",
      targets: ["intl", "date"],
    },
    {
      id: "clone",
      severity: "warn",
      title: "用序列化再解析的方式做深拷贝，占 11%",
      why: "为了“不改到原数据”把每个订单整个拷贝了一遍，但后面只读了两个字段。",
      location: "report/totals.ts:21",
      fix: "直接读取需要的字段，不做拷贝。",
      targets: ["clone", "totals"],
    },
    {
      id: "concat",
      severity: "info",
      title: "用 += 拼接整份文件，占 12%",
      why: "字符串越拼越长，每次追加都要重新分配内存。",
      location: "report/csv.ts:33",
      fix: "把每行放进数组，最后 join 一次；或改为流式写出。",
      targets: ["concat", "csv"],
    },
  ],
};
