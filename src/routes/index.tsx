import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "图鉴 Atlas — 用图读懂项目" },
      { name: "description", content: "从项目目录浏览领域、模块与实体，自动查看相关关系、流程与问题。" },
      { property: "og:title", content: "图鉴 Atlas — 用图读懂项目" },
      { property: "og:description", content: "从项目目录浏览领域、模块与实体，自动查看相关关系、流程与问题。" },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Index,
});

// The prototype is the standalone file public/atlas.html; this page only frames it.
function Index() {
  return (
    <iframe
      src="/atlas.html"
      title="图鉴 Atlas"
      allow="clipboard-write"
      className="block h-screen w-screen border-0"
    />
  );
}
