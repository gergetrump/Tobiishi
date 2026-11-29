/* Offline mock manifest (dev builds with ?mock=1 only; reached through mockApi). The dashboards are harmless inline
 * pages shown through `srcDoc`, so nothing has to be hosted. */
import type { CommunityDashboard } from "./community";

const page = (heading: string, body: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{font:16px/1.5 system-ui,sans-serif;margin:0;padding:24px;background:#f7f3ea;color:#2b2118}button{font:inherit;padding:8px 14px;border-radius:10px;border:0;background:#0e7490;color:#fff;cursor:pointer}</style>
<h1>${heading}</h1><p>${body}</p><p><button id="b">Count</button> <output id="o">0</output></p>
<script>var n=0;document.getElementById("b").onclick=function(){document.getElementById("o").textContent=++n}</script>`;

/** The mock course the ships sail around: an island of the mock map, named exactly like it. */
const COURSE = "Introduction to Algorithms";

export const MOCK_COMMUNITY: CommunityDashboard[] = [
  {
    id: "mock-sorting-race", title: "Sorting algorithms race", description: "A small interactive comparison of sorting algorithms.",
    course: COURSE, author: "Community upload", status: "vetted", entry: "/community/mock-sorting-race/index.html", version: "1",
    srcDoc: page("Sorting algorithms race", "Mock community dashboard running in a sandboxed frame."),
  },
  {
    id: "mock-complexity-cheatsheet", title: "Complexity cheat sheet with a very long name that must wrap inside the tooltip", description: "Big-O summary.",
    course: COURSE.toUpperCase() + "  ", author: "Community upload", status: "vetted", entry: "/community/mock-complexity-cheatsheet/index.html", version: "1",
    srcDoc: page("Complexity cheat sheet", "Second mock dashboard, also in a sandbox."),
  },
];
