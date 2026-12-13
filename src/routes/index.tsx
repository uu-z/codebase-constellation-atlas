import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Atlas — 项目的全景投影" },
      { name: "description", content: "一份图谱，任意投影：从全景到每个对象的结构、行为与结论。" },
      { property: "og:title", content: "Atlas — 项目的全景投影" },
      { property: "og:description", content: "一份图谱，任意投影：从全景到每个对象的结构、行为与结论。" },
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
      title="Atlas"
      allow="clipboard-write"
      className="block h-screen w-screen border-0"
    />
  );
}
