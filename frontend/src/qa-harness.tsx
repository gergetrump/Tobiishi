import { createRoot } from "react-dom/client";
import { useEffect, useState } from "react";
import "@fontsource-variable/geist";
import "@fontsource-variable/newsreader";
import "./prototype/tokens.css";
import "./landing.css";
import "./shell/glass.css";
import "./shell/shell.css";
import { createMapApi } from "./map";
import LessonView from "./shell/views/LessonView";
const api = createMapApi();
function Harness() {
  const [ids, setIds] = useState<[string, string]>();
  const want = new URLSearchParams(location.search).get("topic") ?? "Sorting";
  useEffect(() => { void api.loadMap().then(input => {
    for (const island of input.islands) for (const topic of island.topics) if (topic.title === want) { setIds([island.id, topic.id]); return; }
  }); }, []);
  return ids ? <div className="landing"><LessonView api={api} islandId={ids[0]} topicId={ids[1]} onClose={() => console.log("close")} /></div> : <p>loading</p>;
}
createRoot(document.getElementById("root")!).render(<Harness />);
