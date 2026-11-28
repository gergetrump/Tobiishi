/* The lesson engine typesets through the globals KaTeX's auto-render exposes. */
import katex from "katex";
import renderMathInElement from "katex/contrib/auto-render";

window.katex = katex;
window.renderMathInElement = renderMathInElement;
