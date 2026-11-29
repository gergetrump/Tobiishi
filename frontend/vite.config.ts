import { defineConfig } from "vite";

export default defineConfig({
  esbuild: { jsx: "automatic" },
  build: {
    rollupOptions: {
      // The study prototype ships as two extra standalone pages next to the app; the login app stays untouched.
      input: {
        main: "index.html",
        prototype: "prototype.html",
        prototypeLesson: "prototype-lesson.html",
        // The hex isles map page, until it is mounted inside the app shell.
        studymapIsles: "studymap-f.html",
        // Demo of the mountable map module with mock data.
        studymapMount: "studymap-mount.html",
        // Demo of the landing hero scene (mountHero) with a placeholder form card.
        hero: "hero.html",
        // Demo of the screen transitions (landing scene -> map, settings dip, unfog, island changes).
        transitions: "transitions.html",
      },
    },
  },
});
