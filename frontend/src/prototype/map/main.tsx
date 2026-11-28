import { createRoot } from "react-dom/client";
import "@fontsource-variable/newsreader";
import "@fontsource-variable/geist";
import "../tokens.css";
import "./map.css";
import StudyMapPage from "./StudyMapPage";

createRoot(document.getElementById("root")!).render(<StudyMapPage />);
