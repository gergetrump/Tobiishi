/* "Add MCP": what the Tobiishi MCP server does and how to connect it to an AI client. Opened from Settings.
 * It can copy each command and the member's current access token; the token never leaves the clipboard. */
import { fetchAuthSession } from "aws-amplify/auth";
import { useEffect, useRef, useState } from "react";

/** The MCP server's source until it is merged to main. */
const REPO = "https://github.com/gergetrump/Tobiishi.git";
const BRANCH = "feature/mcp-integration";

type Client = "claude-code" | "other";

async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { return false; }
}

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [state, setState] = useState<"idle" | "done" | "failed">("idle");
  const timer = useRef<number>();
  useEffect(() => () => window.clearTimeout(timer.current), []);
  async function onCopy() {
    setState(await copy(code) ? "done" : "failed");
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setState("idle"), 2000);
  }
  return (
    <div className="mcp-code">
      <pre tabIndex={0} aria-label={label}><code>{code}</code></pre>
      <button type="button" onClick={onCopy} aria-label={`Copy: ${label}`}>
        {state === "done" ? "Copied" : state === "failed" ? "Select and copy" : "Copy"}
      </button>
    </div>
  );
}

export default function McpView({ onClose }: { onClose(): void }) {
  const [client, setClient] = useState<Client>("claude-code");
  const [tokenState, setTokenState] = useState<"idle" | "busy" | "done" | "failed">("idle");
  const apiUrl = `${location.origin}/api`;

  async function copyToken() {
    setTokenState("busy");
    try {
      const token = (await fetchAuthSession({ forceRefresh: true })).tokens?.accessToken?.toString();
      setTokenState(token && await copy(token) ? "done" : "failed");
    } catch { setTokenState("failed"); }
  }

  const clone = `git clone -b ${BRANCH} ${REPO}\ncd Tobiishi/mcp\npython3 -m venv .venv && .venv/bin/pip install -e .`;
  const saveToken = "umask 077; pbpaste > ~/.tobiishi-token";
  const claudeCode = `claude mcp add tobiishi \\\n  -e TOBIISHI_TOKEN_FILE=~/.tobiishi-token \\\n  -e TOBIISHI_API_URL=${apiUrl} \\\n  -- "$PWD/.venv/bin/tobiishi-mcp"`;
  const otherJson = JSON.stringify({ mcpServers: { tobiishi: {
    command: "/ABSOLUTE/PATH/TO/Tobiishi/mcp/.venv/bin/tobiishi-mcp",
    env: { TOBIISHI_TOKEN_FILE: "~/.tobiishi-token", TOBIISHI_API_URL: apiUrl },
  } } }, null, 2);

  return (
    <div className="workspace-overlay">
      <div className="workspace-panel shell-settings mcp-page" role="region" aria-labelledby="mcp-title">
        <div className="panel-controls">
          <button type="button" onClick={onClose}>Back to settings</button>
        </div>
        <h1 id="mcp-title" tabIndex={-1}>Connect your AI (MCP)</h1>
        <p className="mcp-lead">
          MCP lets an AI assistant you already use, such as Claude Code or Claude Desktop, work with your study
          groups directly. It runs on your computer and acts as you: it can only see and do what you can here.
        </p>

        <section aria-labelledby="mcp-does">
          <h2 id="mcp-does">What it can do</h2>
          <ul className="mcp-list">
            <li><strong>Read the study graph.</strong> Search and open published knowledge with its sources, or export the whole graph as a file.</li>
            <li><strong>Upload and download.</strong> Send a PDF from your computer to a course, or save an original back to disk.</li>
            <li><strong>Update the shared graph.</strong> Review, edit and publish drafts from uploads. The assistant asks before it publishes.</li>
            <li><strong>Your own documents.</strong> Read and update your profile, learning personality and personal graph.</li>
            <li><strong>Use the course AI.</strong> Ask the cited course assistant, or the lesson tutor, from your own tools.</li>
            <li><strong>Adapt to me.</strong> Ask your assistant to explain a topic for how you learn; it gets your learning profile plus the cited material.</li>
          </ul>
        </section>

        <section aria-labelledby="mcp-setup">
          <h2 id="mcp-setup">Set it up</h2>
          <p className="mcp-note">You need Python 3.12 or newer and git. Commands are for macOS and Linux.</p>

          <h3>1. Install</h3>
          <CodeBlock label="Install command" code={clone} />

          <h3>2. Give it your sign-in</h3>
          <p>Copy your access token, then save it to a private file. It expires after about an hour; repeat this step when it does.</p>
          <div className="auth-actions">
            <button type="button" disabled={tokenState === "busy"} onClick={copyToken}>
              {tokenState === "done" ? "Token copied" : tokenState === "busy" ? "Copying…" : "Copy access token"}
            </button>
          </div>
          <p role="status" className="mcp-note">
            {tokenState === "done" && "Copied. Run the command below next, and do not paste the token anywhere else."}
            {tokenState === "failed" && "Could not copy a token. Sign in again, or allow clipboard access for this site."}
          </p>
          <CodeBlock label="Save token command" code={saveToken} />
          <p className="mcp-note">On Linux, use <code>xclip -selection clipboard -o</code> instead of <code>pbpaste</code>.</p>

          <h3>3. Add it to your AI client</h3>
          <div className="mcp-tabs" role="group" aria-label="AI client">
            <button type="button" aria-pressed={client === "claude-code"} onClick={() => setClient("claude-code")}>Claude Code</button>
            <button type="button" aria-pressed={client === "other"} onClick={() => setClient("other")}>Other clients</button>
          </div>
          {client === "claude-code"
            ? <>
                <p>Run this in the same folder (<code>Tobiishi/mcp</code>).</p>
                <CodeBlock label="Claude Code command" code={claudeCode} />
              </>
            : <>
                <p>Add this to the client's MCP settings (for Claude Desktop, <code>claude_desktop_config.json</code>) and replace the path with where you cloned it.</p>
                <CodeBlock label="MCP client configuration" code={otherJson} />
              </>}

          <h3>4. Try it</h3>
          <p>Ask your assistant: “List my study groups”, “Search my course for the Kalman gain”, or “Explain the update step adapted to me”.</p>
        </section>

        <section aria-labelledby="mcp-safety">
          <h2 id="mcp-safety">Good to know</h2>
          <ul className="mcp-list">
            <li>Your token is a key to your account. Keep the file private and never share it.</li>
            <li>Only PDFs up to 50 MB can be uploaded, and files are saved only to <code>~/tobiishi-mcp</code>.</li>
            <li>Changes to the shared graph affect your whole group, so check a draft before you say publish.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
