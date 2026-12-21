import { useEffect, useState } from "react";
import { EdgeLabView } from "./components/EdgeLabView";
import { EvalHarnessView } from "./components/EvalHarnessView";
import { LilyRoomView } from "./components/LilyRoomView";
import { AuditView } from "./components/AuditView";

type TabId = "edge" | "eval" | "room" | "audit";

const TABS: Array<{ id: TabId; num: string; label: string }> = [
  { id: "edge", num: "01", label: "edge-connector Lab" },
  { id: "eval", num: "02", label: "Rollback-Contract & Null-Band Eval" },
  { id: "room", num: "03", label: "Lily Room, Skeptic & Brain" },
  { id: "audit", num: "04", label: "Field Audit Notes" },
];

export function App() {
  const [activeTab, setActiveTab] = useState<TabId>("edge");
  const [theme, setTheme] = useState<"light" | "dark">("light");

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="topbar-inner">
          <div className="brand">
            <div className="brand-mark" aria-hidden="true">
              EV
            </div>
            <div>
              <h1 className="brand-title">edge-verify</h1>
              <p className="brand-sub">
                Multi-replica failover &amp; dial-budget fixes for{" "}
                <code>Instalily/edge-connector@93e1056</code>, plus Rollback-Contract Eval &amp;
                Lily Room verification
              </p>
            </div>
          </div>

          <div className="topbar-meta">
            <span className="badge badge-ok">Go -race Patch Verified</span>
            <span className="badge badge-accent">52 Deterministic Tests</span>
            <a
              className="btn btn-sm"
              href="https://github.com/RobOHt/edge-verify"
              target="_blank"
              rel="noreferrer"
            >
              GitHub Repo
            </a>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => setTheme((t) => (t === "light" ? "dark" : "light"))}
              aria-label="Toggle color theme"
            >
              {theme === "light" ? "Dark Mode" : "Light Mode"}
            </button>
          </div>
        </div>

        <nav className="tab-bar" role="tablist" aria-label="Workbench sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={activeTab === tab.id}
              className={`tab-btn${activeTab === tab.id ? " active" : ""}`}
              onClick={() => setActiveTab(tab.id)}
              data-tab={tab.id}
            >
              <span className="tab-num">{tab.num}</span>
              {tab.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="main-container">
        {activeTab === "edge" && <EdgeLabView />}
        {activeTab === "eval" && <EvalHarnessView />}
        {activeTab === "room" && <LilyRoomView />}
        {activeTab === "audit" && <AuditView />}
      </main>

      <footer className="footer">
        <div className="footer-inner">
          <span>
            Independent engineering prototype by Robin Zhong. Not affiliated with InstaLILY, Inc.
          </span>
          <span>
            Targets audited Dec 21, 2026: <code>Instalily/edge-connector@93e1056</code>,{" "}
            <code>instalily.ai</code>,{" "}
            <code>build-the-environment-optimize-the-harness</code>
          </span>
        </div>
      </footer>
    </div>
  );
}
