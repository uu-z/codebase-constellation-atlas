import type { DiagramSample, GraphNode, GridCell } from "../atlas-types";

const CX = 440;
const CY = 400;
const at = (id: string, label: string, r: number, deg: number, sub?: string): GraphNode => ({
  id,
  label,
  ...(sub ? { sub, h: 52 } : {}),
  w: 128,
  x: Math.round(CX + r * Math.cos((deg * Math.PI) / 180)),
  y: Math.round(CY + r * Math.sin((deg * Math.PI) / 180)),
});

export const blast: DiagramSample = {
  diagram: {
    kind: "graph",
    width: 880,
    height: 800,
    rings: [
      { cx: CX, cy: CY, r: 375, label: "不受影响" },
      { cx: CX, cy: CY, r: 285, label: "间接受影响" },
      { cx: CX, cy: CY, r: 165, label: "直接受影响" },
    ],
    nodes: [
      { id: "redis", label: "Redis 会话缓存", sub: "单实例 · 无副本", x: CX, y: CY, w: 156, h: 56 },
      at("login", "登录服务", 125, 200),
      at("cart", "购物车服务", 125, 320),
      at("limiter", "限流器", 125, 90, "故障时全部拒绝"),
      at("gateway", "API 网关", 230, 100),
      at("order", "订单服务", 230, 335, "可降级却没做"),
      at("pay", "支付服务", 230, 285),
      at("admin", "后台管理", 230, 190),
      at("report", "报表服务", 335, 30),
      at("search", "搜索服务", 335, 150),
    ],
    edges: [
      { id: "b-login", from: "login", to: "redis" },
      { id: "b-cart", from: "cart", to: "redis" },
      { id: "b-limiter", from: "limiter", to: "redis" },
      { id: "b-gateway", from: "gateway", to: "limiter" },
      { id: "b-order", from: "order", to: "cart" },
      { id: "b-pay", from: "pay", to: "cart", label: "只为读购物车金额" },
      { id: "b-admin", from: "admin", to: "login" },
    ],
  },
  issues: [
    {
      id: "spof",
      severity: "critical",
      title: "Redis 挂掉会带倒 9 个服务中的 7 个",
      why: "它是单实例、没有副本，却坐在图的正中心。一次重启就会让登录、购物车、下单、支付同时不可用。",
      location: "infra/redis.tf — replicas = 0",
      fix: "启用主从副本和自动切换；会话读取失败时回退到签名令牌。",
      targets: ["redis", "b-login", "b-cart", "b-limiter"],
    },
    {
      id: "fail-closed",
      severity: "critical",
      title: "限流器读不到 Redis 时拒绝所有请求",
      why: "这让一个缓存故障升级成了全站不可用：网关的每个请求都被限流器挡住，连不依赖 Redis 的页面也打不开。",
      location: "gateway/rate-limit.ts:27  catch { return deny() }",
      fix: "故障时改为放行并打告警，或退回到网关本机的内存计数。",
      targets: ["limiter", "gateway", "b-gateway"],
    },
    {
      id: "needless",
      severity: "warn",
      title: "支付服务因为一个金额字段被拖进爆炸范围",
      why: "支付只是为了读购物车里的金额才依赖购物车服务，而这个金额在订单里已经有了。",
      location: "payment/charge.ts:19  cart.getTotal(userId)",
      fix: "改为使用订单上的金额，去掉对购物车服务的依赖。",
      targets: ["pay", "b-pay"],
    },
    {
      id: "no-fallback",
      severity: "info",
      title: "订单服务可以降级但没有做",
      why: "购物车内容在数据库里也有一份，缓存不可用时本可以直接读库。",
      location: "order/cart-reader.ts:8",
      fix: "缓存读取失败时回退到数据库查询。",
      targets: ["order", "b-order"],
    },
  ],
};

const roles = ["访客", "买家", "客服", "仓库", "运营", "财务", "管理员"];
const resources = [
  "查看商品",
  "下单",
  "查看他人订单",
  "修改订单金额",
  "退款",
  "导出用户数据",
  "改库存",
  "配置优惠",
  "管理账号",
];
const grants: Record<string, string[]> = {
  访客: ["查看商品"],
  买家: ["查看商品", "下单"],
  客服: ["查看商品", "查看他人订单", "修改订单金额", "退款"],
  仓库: ["查看商品", "查看他人订单", "退款", "改库存"],
  运营: ["查看商品", "导出用户数据", "配置优惠"],
  财务: ["查看商品", "查看他人订单"],
  管理员: resources,
};
const key = (role: string, res: string) => `${roles.indexOf(role)}:${resources.indexOf(res)}`;
const permCells: Record<string, GridCell> = {};
for (const role of roles)
  for (const res of grants[role] ?? []) permCells[key(role, res)] = { text: "✓", tone: "on" };

export const permission: DiagramSample = {
  diagram: {
    kind: "grid",
    rowTitle: "角色",
    colTitle: "能做什么",
    rows: roles,
    cols: resources,
    cells: permCells,
    cellW: 112,
  },
  issues: [
    {
      id: "cs-amount",
      severity: "critical",
      title: "客服可以修改订单金额",
      why: "客服既能改金额又能退款，一个人就能把订单改成 0 元再退全款，没有第二个人复核。",
      location: "auth/policies.ts:44  support: ['order:amount:write']",
      fix: "收回客服的改金额权限；确需改价时走运营审批。",
      targets: [key("客服", "修改订单金额")],
    },
    {
      id: "warehouse-refund",
      severity: "warn",
      title: "仓库角色有退款权限",
      why: "仓库的工作不涉及资金，这个勾很可能是复制客服配置时带过来的。",
      location: "auth/policies.ts:51",
      fix: "移除仓库的退款权限。",
      targets: [key("仓库", "退款")],
    },
    {
      id: "ops-export",
      severity: "warn",
      title: "运营可以导出全部用户数据",
      why: "导出包含手机号和地址，目前没有脱敏、没有数量上限，也没有留下操作记录。",
      location: "admin/export.ts:12",
      fix: "导出时脱敏，单次限制条数，并写入审计日志。",
      targets: [key("运营", "导出用户数据")],
    },
    {
      id: "finance-gap",
      severity: "warn",
      title: "财务反而不能退款",
      why: "这一格是空的：最应该处理退款的角色没有权限，所以大家才把退款权限发给了客服和仓库。",
      location: "auth/policies.ts:58",
      fix: "给财务加上退款权限，再回收其他角色的。",
      targets: [key("财务", "退款")],
    },
  ],
};
