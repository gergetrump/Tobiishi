import { createRoot } from "react-dom/client";
import App from "./App";
import "./shell/transitions.impl";
import "@fontsource-variable/geist";
import "@fontsource-variable/newsreader";
import "./prototype/tokens.css";
import "./landing.css";
import "./shell/glass.css";
import { timeOfDay } from "./shell/timeOfDay";

document.documentElement.dataset.tod = timeOfDay();

createRoot(document.getElementById("root")!).render(<App />);
