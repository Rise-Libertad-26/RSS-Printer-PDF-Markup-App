"use client";

import { useEffect, useRef, useState } from "react";
import { api, downloadUrl } from "@/lib/client";
import { OPEN_FILE_ACCEPT } from "@/lib/file-kinds";
import { suggestedDocumentName } from "@/lib/naming";
import { pdfFileFromBytes, preparePdfFile } from "@/lib/prepare-file";
import { APP_REVISION } from "@/lib/revision";
import type { AppStatus, DocumentSummary, JobSummary } from "@/lib/types";
import { EmailModal, MondayModal } from "./ActionModals";
import { HeroSlogan } from "./HeroSlogan";
import { JobTrafficLight } from "./JobTrafficLight";
import { MarkupEditor } from "./MarkupEditor";
import { RssLogo } from "./RssLogo";

type Tab = "print" | "markup" | "history";

function Choice({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button className={`choice-btn ${active ? "active" : ""}`} onClick={onClick}>
      {children}
    </button>
  );
}

function ago(iso: string) {
  const seconds = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000));
  if (seconds < 5) return "just now";
  if (seconds < 60) return `${seconds}s ago`;
  return `${Math.round(seconds / 60)} min ago`;
}

export function AppShell() {
  const [tab, setTab] = useState<Tab>("print");
  const [status, setStatus] = useState<AppStatus | null>(null);
  const [error, setError] = useState("");
  const [markupDoc, setMarkupDoc] = useState<DocumentSummary | null>(null);
  const [navOpen, setNavOpen] = useState(false);
  const [latestRev, setLatestRev] = useState<number | null>(null);

  async function refreshStatus() {
    try {
      const data = await api<AppStatus>("/api/status");
      setStatus(data);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load the app.");
    }
  }

  useEffect(() => {
    void refreshStatus();
    const timer = setInterval(() => void refreshStatus(), 3000);
    return () => clearInterval(timer);
  }, []);

  const online = status?.bridges?.filter((bridge) => bridge.online) ?? [];
  const staff = Boolean(status?.viewer?.staff);

  useEffect(() => {
    if (!staff) return;
    api<{ documents: DocumentSummary[] }>("/api/documents")
      .then((data) => setLatestRev(data.documents[0]?.revision ?? null))
      .catch(() => undefined);
  }, [tab, staff]);
  const tabLabel = tab === "print" ? "Print & Scan" : tab === "markup" ? "PDF Markup" : "History & Setup";
  const initials = (status?.viewer?.name || "DV")
    .split(" ")
    .map((part) => part[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  function go(next: Tab) {
    setTab(next);
    setNavOpen(false);
  }

  if (status && !staff) {
    return <StaffOnlyScreen status={status} onUnlocked={() => void refreshStatus()} />;
  }

  return (
    <div className={`app-shell ${tab === "markup" ? "markup-mode" : ""} ${navOpen ? "nav-open" : ""}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <RssLogo />
          <div className="brand-copy">
            <strong>Print & Markup</strong>
            <span>Rise Specialised Services</span>
          </div>
        </div>
        <div className="nav-label">YOUR WORKSPACE</div>
        <nav className="side-nav">
          <button className={`nav-item ${tab === "print" ? "active" : ""}`} onClick={() => go("print")} aria-label="Print & Scan">
            <PrinterIcon />
            <span>Print & Scan</span>
          </button>
          <button className={`nav-item ${tab === "markup" ? "active" : ""}`} onClick={() => go("markup")} aria-label="PDF Markup">
            <MarkupIcon />
            <span>PDF Markup</span>
          </button>
          <button className={`nav-item ${tab === "history" ? "active" : ""}`} onClick={() => go("history")} aria-label="History & Setup">
            <HistoryIcon />
            <span>History & Setup</span>
          </button>
        </nav>
        <div className="sidebar-foot">
          <span className="app-rev-pill">{APP_REVISION}</span>
          <span className={`bridge-pill ${online.length ? "on" : "off"}`}>
            {online.length ? `${online[0].computerName} online` : "Bridge offline"}
          </span>
        </div>
      </aside>
      {navOpen ? <button className="nav-backdrop" aria-label="Close menu" onClick={() => setNavOpen(false)} /> : null}
      <div className="main-col">
        {tab !== "markup" ? (
          <header className="top-header">
            <div className="header-left">
              <button className="ghost-btn menu-btn" onClick={() => setNavOpen((value) => !value)}>
                Menu
              </button>
              <div className="breadcrumb">
                <span className="crumb-root">RSS Print & Markup</span>
                <span className="crumb-sep"> / </span>
                <strong>{tabLabel}</strong>
              </div>
            </div>
            <div className="header-pills">
              <span className="app-rev-pill">{status?.revision || APP_REVISION}</span>
              {latestRev ? <span className="rev-pill">Rev{latestRev}</span> : null}
              <span className={`bridge-pill ${online.length ? "on" : "off"}`}>
                <span className="bridge-full">{online.length ? `${online[0].computerName} online` : "Bridge offline"}</span>
                <span className="bridge-short">{online.length ? "Online" : "Offline"}</span>
              </span>
              <span className="avatar-pill">
                <span className="avatar-dot">{initials}</span>
                <span className="avatar-name">
                  {status?.viewer?.name || "Staff"}
                  {status?.viewer?.simulated ? " · preview" : ""}
                </span>
              </span>
            </div>
          </header>
        ) : null}
        {error ? <p className="error" style={{ padding: 16 }}>{error}</p> : null}
        {tab === "print" ? (
          <PrintScanTab
            status={status}
            onlineCount={online.length}
            onOpenEditor={(document) => {
              setMarkupDoc(document);
              setTab("markup");
            }}
          />
        ) : null}
        {tab === "markup" ? (
          <MarkupEditor
            phoneCaptureEnabled={status?.settings?.phoneCaptureEnabled ?? true}
            defaultEmail={status?.viewer?.email ?? ""}
            initialDocument={markupDoc}
            onPrinted={() => undefined}
            onToggleNav={() => setNavOpen((value) => !value)}
            onLeaveMarkup={() => setTab("print")}
          />
        ) : null}
        {tab === "history" ? (
          <HistoryTab
            status={status}
            onOpenEditor={(document) => {
              setMarkupDoc(document);
              setTab("markup");
            }}
            onStatus={refreshStatus}
          />
        ) : null}
      </div>
    </div>
  );
}

function PrinterIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 8V4h10v4" />
      <rect x="4" y="8" width="16" height="9" rx="2" />
      <path d="M7 17h10v3H7z" />
    </svg>
  );
}

function MarkupIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 20l4.5-1.2L19 8.3 15.7 5 5.2 15.5 4 20z" />
      <path d="M13.8 6.8l3.4 3.4" />
    </svg>
  );
}

function StaffOnlyScreen({ status, onUnlocked }: { status: AppStatus; onUnlocked: () => void }) {
  const [showOverride, setShowOverride] = useState(false);
  const [code, setCode] = useState("");
  const [message, setMessage] = useState("");
  const diagnostic = status.diagnostic;
  const signedIn = diagnostic?.signedIn
    ? `Signed in as ${diagnostic.email || diagnostic.name || "an account with no email"}`
    : `Identity could not be read${diagnostic?.reason ? ` (${diagnostic.reason})` : ""}`;

  async function submitOverride() {
    setMessage("");
    try {
      await api("/api/owner-override", { method: "POST", body: JSON.stringify({ code }) });
      setCode("");
      onUnlocked();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not check that code.");
    }
  }

  return (
    <main className="staff-only">
      <RssLogo />
      <h1>RSS staff only. Ask Matt for access.</h1>
      <p className="help">This office app is only for Rise Specialised Services staff.</p>
      <p className="help">{signedIn}</p>
      {diagnostic?.signedIn ? (
        <p className="help">
          kind {diagnostic.kind || "unknown"}
          {diagnostic.appVisibility ? ` · ${diagnostic.appVisibility}` : ""}
          {diagnostic.teamRole ? ` · ${diagnostic.teamRole}` : ""}
        </p>
      ) : null}
      {status.ownerOverrideAvailable ? (
        showOverride ? (
          <form className="owner-override" onSubmit={(event) => { event.preventDefault(); void submitOverride(); }}>
            <label htmlFor="owner-override-code">Owner override code</label>
            <input id="owner-override-code" type="password" autoComplete="off" value={code} onChange={(event) => setCode(event.target.value)} />
            <button className="big-btn" type="submit">Unlock</button>
          </form>
        ) : (
          <button className="ghost-btn" type="button" onClick={() => setShowOverride(true)}>Owner override</button>
        )
      ) : null}
      {message ? <p className="error">{message}</p> : null}
      <span className="app-rev-pill">{status.revision || APP_REVISION}</span>
    </main>
  );
}

function HistoryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="8" />
      <path d="M12 8v5l3 2" />
    </svg>
  );
}

function PrintScanTab({
  status,
  onlineCount,
  onOpenEditor,
}: {
  status: AppStatus | null;
  onlineCount: number;
  onOpenEditor: (document: DocumentSummary) => void;
}) {
  const [recent, setRecent] = useState<DocumentSummary[]>([]);
  const [printName, setPrintName] = useState("");
  const [printFile, setPrintFile] = useState<File | null>(null);
  const [printDocId, setPrintDocId] = useState("");
  const [color, setColor] = useState<"color" | "bw">("bw");
  const [sides, setSides] = useState<"one-sided" | "two-sided">("one-sided");
  const [paper, setPaper] = useState<"A4" | "A3">("A4");
  const [copies, setCopies] = useState(1);
  const [scanName, setScanName] = useState("");
  const [scanSource, setScanSource] = useState<"platen" | "adf">("platen");
  const [scanColor, setScanColor] = useState<"color" | "bw">("color");
  const [scanPaper, setScanPaper] = useState<"A4" | "A3">("A4");
  const [copyName, setCopyName] = useState("");
  const [job, setJob] = useState<JobSummary | null>(null);
  const [result, setResult] = useState<DocumentSummary | null>(null);
  const [printMessage, setPrintMessage] = useState("");
  const [printDropActive, setPrintDropActive] = useState(false);
  const [printFileLabel, setPrintFileLabel] = useState("");
  const printDragDepth = useRef(0);
  const [scanMessage, setScanMessage] = useState("");
  const [copyMessage, setCopyMessage] = useState("");
  const [emailId, setEmailId] = useState<string | null>(null);
  const [mondayId, setMondayId] = useState<string | null>(null);

  useEffect(() => {
    api<{ documents: DocumentSummary[] }>("/api/documents")
      .then((data) => setRecent(data.documents))
      .catch(() => undefined);
  }, [result]);

  useEffect(() => {
    if (!job || job.status === "done" || job.status === "error") return;
    const timer = setInterval(() => {
      api<{ job: JobSummary; document: DocumentSummary | null }>(`/api/jobs/${job.id}`)
        .then((data) => {
          setJob(data.job);
          if (data.document) setResult(data.document);
        })
        .catch(() => undefined);
    }, 1500);
    return () => clearInterval(timer);
  }, [job]);

  async function acceptPrintFile(file: File) {
    setPrintMessage("");
    setPrintFileLabel("Opening file…");
    try {
      const bytes = await preparePdfFile(file);
      setPrintFile(pdfFileFromBytes(bytes, file.name));
      setPrintDocId("");
      setPrintFileLabel(
        file.name.toLowerCase().endsWith(".pdf") ? file.name : `Converted ${file.name} to PDF`,
      );
      if (!printName.trim()) {
        const suggested = suggestedDocumentName(file.name);
        if (suggested) setPrintName(suggested);
      }
    } catch (error) {
      setPrintFile(null);
      setPrintFileLabel("");
      setPrintMessage(error instanceof Error ? error.message : "Could not open that file.");
    }
  }

  async function printNow() {
    setPrintMessage("");
    try {
      const form = new FormData();
      form.set("documentName", printName);
      form.set("color", color);
      form.set("sides", sides);
      form.set("paper", paper);
      form.set("copies", String(copies));
      if (printFile) form.set("file", printFile);
      if (printDocId) form.set("documentId", printDocId);
      const data = await api<{ job: JobSummary; document: DocumentSummary }>("/api/jobs/print", {
        method: "POST",
        body: form,
      });
      setJob(data.job);
      setResult(data.document);
    } catch (error) {
      setPrintMessage(error instanceof Error ? error.message : "Could not queue print.");
    }
  }

  async function scanNow() {
    setScanMessage("");
    try {
      const data = await api<{ job: JobSummary }>("/api/jobs/scan", {
        method: "POST",
        body: JSON.stringify({
          documentName: scanName,
          source: scanSource,
          color: scanColor,
          paper: scanPaper,
        }),
      });
      setJob(data.job);
      setResult(null);
    } catch (error) {
      setScanMessage(error instanceof Error ? error.message : "Could not queue scan.");
    }
  }

  async function copyNow() {
    setCopyMessage("");
    try {
      const data = await api<{ job: JobSummary }>("/api/jobs/copy", {
        method: "POST",
        body: JSON.stringify({
          documentName: copyName,
          source: scanSource,
          color,
          paper,
          sides,
          copies,
        }),
      });
      setJob(data.job);
      setResult(null);
    } catch (error) {
      setCopyMessage(error instanceof Error ? error.message : "Could not queue copy.");
    }
  }

  return (
    <main className="page">
      <section className="hero hero-with-slogan">
        <span className="hero-orbit" />
        <div className="hero-copy">
          <p className="hero-kicker">THE RSS OFFICE PRINTER</p>
          <h2>Print, scan, and mark up with less fuss.</h2>
          <p>Give the document a real name, choose the simple printer options, and send it to the office Brother.</p>
        </div>
        <HeroSlogan />
      </section>

      <div className="stat-row">
        <div className="stat-tile">
          <div className="icon-badge"><PrinterIcon /></div>
          <div>
            <strong>{onlineCount}</strong>
            <span>Office bridges online</span>
          </div>
        </div>
        <div className="stat-tile">
          <div className="icon-badge"><MarkupIcon /></div>
          <div>
            <strong>300</strong>
            <span>DPI office scans</span>
          </div>
        </div>
        <div className="stat-tile">
          <div className="icon-badge"><HistoryIcon /></div>
          <div>
            <strong>A4 / A3</strong>
            <span>Brother MFC-J6740DW</span>
          </div>
        </div>
      </div>

      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Office Bridge Status</h2>
        </div>
        <div className="bridge-bar">
          {status?.bridges?.length ? (
            status.bridges.map((bridge) => (
              <span key={bridge.computerName} className={`bridge-pill ${bridge.online ? "on" : "off"}`}>
                {bridge.computerName} · {bridge.online ? "Online" : "Offline"} · {ago(bridge.lastHeartbeat)}
              </span>
            ))
          ) : (
            <span className="bridge-pill off">No office PC is running the printer bridge yet</span>
          )}
        </div>
        <p className="help">
          {onlineCount
            ? "An awake office PC will pick up the next job."
            : "Start the Office Printer Bridge on Matt's PC or Darren's PC."}
        </p>
      </section>

      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Print</h2>
        </div>
        <div
          className={`dropzone ${printDropActive ? "drop-active" : ""}`}
          onDragEnter={(event) => {
            event.preventDefault();
            printDragDepth.current += 1;
            setPrintDropActive(true);
          }}
          onDragOver={(event) => {
            event.preventDefault();
            event.dataTransfer.dropEffect = "copy";
          }}
          onDragLeave={(event) => {
            event.preventDefault();
            printDragDepth.current = Math.max(0, printDragDepth.current - 1);
            if (printDragDepth.current === 0) setPrintDropActive(false);
          }}
          onDrop={(event) => {
            event.preventDefault();
            printDragDepth.current = 0;
            setPrintDropActive(false);
            const file = event.dataTransfer.files[0];
            if (file) void acceptPrintFile(file);
          }}
        >
          {printDropActive
            ? "Drop PDF, Word, JPG, or PNG to open"
            : "Drop a PDF, Word doc, JPG, or PNG here, or choose a file"}
          <div>
            <label className="ghost-btn file-pick">
              Open File
              <input
                type="file"
                accept={OPEN_FILE_ACCEPT}
                hidden
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void acceptPrintFile(file);
                }}
              />
            </label>
          </div>
          {printFileLabel ? <p className="ok">{printFileLabel}</p> : null}
        </div>
        <div className="field">
          <label htmlFor="recent-print">Or pick a recent document</label>
          <select
            id="recent-print"
            value={printDocId}
            onChange={(event) => {
              setPrintDocId(event.target.value);
              const found = recent.find((item) => item.id === event.target.value);
              if (found) setPrintName(found.documentName);
            }}
          >
            <option value="">Choose a recent document</option>
            {recent.map((item) => (
              <option key={item.id} value={item.id}>
                {item.filename}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="print-name">Document Name</label>
          <input
            id="print-name"
            value={printName}
            onChange={(event) => setPrintName(event.target.value)}
            placeholder="Example: Site Plan North"
          />
        </div>
        <div className="segment">
          <Choice active={color === "color"} onClick={() => setColor("color")}>Colour</Choice>
          <Choice active={color === "bw"} onClick={() => setColor("bw")}>Black & White</Choice>
        </div>
        <div className="segment">
          <Choice active={sides === "one-sided"} onClick={() => setSides("one-sided")}>1-Sided</Choice>
          <Choice active={sides === "two-sided"} onClick={() => setSides("two-sided")}>2-Sided</Choice>
        </div>
        <div className="segment">
          <Choice active={paper === "A4"} onClick={() => setPaper("A4")}>A4</Choice>
          <Choice active={paper === "A3"} onClick={() => setPaper("A3")}>A3</Choice>
        </div>
        <div className="stepper">
          <strong>Copies</strong>
          <button className="step-btn" onClick={() => setCopies((value) => Math.max(1, value - 1))}>-</button>
          <span>{copies}</span>
          <button className="step-btn" onClick={() => setCopies((value) => Math.min(20, value + 1))}>+</button>
        </div>
        <button className="big-btn" onClick={() => void printNow()}>Print to Office Brother</button>
        {job?.jobType === "print" ? <JobTrafficLight job={job} filename={result?.filename} /> : null}
        {printMessage ? <p className="error">{printMessage}</p> : null}
      </section>

      <div className="split-cards">
      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><MarkupIcon /></div>
          <h2>Scan (300 DPI)</h2>
        </div>
        <div className="field">
          <label htmlFor="scan-name">Document Name</label>
          <input
            id="scan-name"
            value={scanName}
            onChange={(event) => setScanName(event.target.value)}
            placeholder="Example: Delivery Docket"
          />
        </div>
        <div className="segment">
          <Choice active={scanSource === "platen"} onClick={() => setScanSource("platen")}>Glass</Choice>
          <Choice active={scanSource === "adf"} onClick={() => setScanSource("adf")}>Top Feeder</Choice>
        </div>
        <div className="segment">
          <Choice active={scanColor === "color"} onClick={() => setScanColor("color")}>Colour</Choice>
          <Choice active={scanColor === "bw"} onClick={() => setScanColor("bw")}>Black & White</Choice>
        </div>
        <div className="segment">
          <Choice active={scanPaper === "A4"} onClick={() => setScanPaper("A4")}>A4</Choice>
          <Choice active={scanPaper === "A3"} onClick={() => setScanPaper("A3")}>A3</Choice>
        </div>
        <button className="big-btn secondary" onClick={() => void scanNow()}>Scan from Printer</button>
        {job?.jobType === "scan" ? <JobTrafficLight job={job} filename={result?.filename} /> : null}
        {scanMessage ? <p className="error">{scanMessage}</p> : null}
      </section>

      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><HistoryIcon /></div>
          <h2>Copy</h2>
        </div>
        <p className="help">Uses the print settings above, and scans at 300 DPI.</p>
        <div className="field">
          <label htmlFor="copy-name">Document Name</label>
          <input
            id="copy-name"
            value={copyName}
            onChange={(event) => setCopyName(event.target.value)}
            placeholder="Example: Permit Copy"
          />
        </div>
        <button className="big-btn green" onClick={() => void copyNow()}>Copy</button>
        {job?.jobType === "copy" ? <JobTrafficLight job={job} filename={result?.filename} /> : null}
        {copyMessage ? <p className="error">{copyMessage}</p> : null}
      </section>
      </div>

      {job ? (
        <section className="card">
          <h2>Job Status</h2>
          <JobTrafficLight job={job} filename={result?.filename} />
          {result ? (
            <>
              <p className="ok">{result.filename}</p>
              <div className="quick-actions">
                <button className="ghost-btn" onClick={() => onOpenEditor(result)}>Open in PDF Editor</button>
                <button className="ghost-btn" onClick={() => setMondayId(result.id)}>Save to Monday.com</button>
                <button className="ghost-btn" onClick={() => setEmailId(result.id)}>Email to Myself</button>
                <button
                  className="ghost-btn"
                  onClick={() => {
                    setPrintDocId(result.id);
                    setPrintName(result.documentName);
                  }}
                >
                  Print
                </button>
                <a className="ghost-btn" href={downloadUrl(result.id)} style={{ textAlign: "center", textDecoration: "none" }}>
                  Download
                </a>
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {emailId ? <EmailModal documentId={emailId} defaultEmail={status?.viewer?.email ?? ""} onClose={() => setEmailId(null)} /> : null}
      {mondayId ? <MondayModal documentId={mondayId} onClose={() => setMondayId(null)} /> : null}
    </main>
  );
}

function HistoryTab({
  status,
  onOpenEditor,
  onStatus,
}: {
  status: AppStatus | null;
  onOpenEditor: (document: DocumentSummary) => void;
  onStatus: () => Promise<void>;
}) {
  const [query, setQuery] = useState("");
  const [documents, setDocuments] = useState<DocumentSummary[]>([]);
  const [phoneCaptureEnabled, setPhoneCaptureEnabled] = useState(status?.settings?.phoneCaptureEnabled ?? true);
  const [printerIp, setPrinterIp] = useState(status?.settings?.printerIp ?? "192.168.0.215");
  const [staffEmails, setStaffEmails] = useState<string[]>([]);
  const [staffEmail, setStaffEmail] = useState("");
  const [message, setMessage] = useState("");
  const [emailId, setEmailId] = useState<string | null>(null);
  const [mondayId, setMondayId] = useState<string | null>(null);
  const [appApiKey, setAppApiKey] = useState("");
  const [downloadingBridge, setDownloadingBridge] = useState(false);

  async function downloadBridge() {
    setDownloadingBridge(true);
    try {
      const response = await fetch("/api/bridge/download", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ appApiKey: appApiKey.trim() }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(data?.error || "Could not download the printer bridge.");
      }
      const blob = await response.blob();
      const disposition = response.headers.get("content-disposition") || "";
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] || "RSS-Printer-Bridge.zip";
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      setMessage("Office Printer Bridge downloaded.");
      await onStatus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not download the printer bridge.");
    } finally {
      setDownloadingBridge(false);
    }
  }

  useEffect(() => {
    if (!status?.viewer?.admin) return;
    api<{ emails: string[] }>("/api/staff")
      .then((data) => setStaffEmails(data.emails))
      .catch(() => undefined);
  }, [status?.viewer?.admin]);

  useEffect(() => {
    api<{ documents: DocumentSummary[] }>(`/api/documents?q=${encodeURIComponent(query)}`)
      .then((data) => setDocuments(data.documents))
      .catch(() => undefined);
  }, [query]);

  useEffect(() => {
    if (!status?.settings) return;
    setPhoneCaptureEnabled(status.settings.phoneCaptureEnabled);
    setPrinterIp(status.settings.printerIp);
  }, [status]);

  async function saveSettings() {
    try {
      await api("/api/settings", {
        method: "POST",
        body: JSON.stringify({ phoneCaptureEnabled, printerIp }),
      });
      setMessage("Settings saved.");
      await onStatus();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not save settings.");
    }
  }

  async function reprint(document: DocumentSummary) {
    try {
      await api("/api/jobs/print", {
        method: "POST",
        body: JSON.stringify({
          documentName: document.documentName,
          documentId: document.id,
          color: "bw",
          sides: "one-sided",
          paper: "A4",
          copies: 1,
        }),
      });
      setMessage(`Print queued for ${document.documentName}`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "Could not queue print.");
    }
  }

  return (
    <main className="page">
      <section className="hero">
        <span className="hero-orbit" />
        <p className="hero-kicker">OFFICE RECORDS</p>
        <h2>Find a saved scan, markup, or print.</h2>
        <p>Every file keeps its document name, Perth date, and revision number.</p>
      </section>

      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><HistoryIcon /></div>
          <h2>Document History</h2>
        </div>
        <input
          className="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search by document name"
        />
        {documents.map((document) => (
          <div className="history-item" key={document.id}>
            <strong>{document.filename}</strong>
            <p className="help">
              {document.source} · Rev {document.revision} · {new Date(document.createdAt).toLocaleString("en-AU")}
            </p>
            <div className="history-actions">
              <button className="ghost-btn" onClick={() => onOpenEditor(document)}>Open in Editor</button>
              <button className="ghost-btn" onClick={() => void reprint(document)}>Print</button>
              <button className="ghost-btn" onClick={() => setEmailId(document.id)}>Email</button>
              <button className="ghost-btn" onClick={() => setMondayId(document.id)}>Save to Monday</button>
              <a className="ghost-btn" href={downloadUrl(document.id)} style={{ textAlign: "center", textDecoration: "none" }}>
                Download
              </a>
            </div>
          </div>
        ))}
        {!documents.length ? <p className="help">No documents yet.</p> : null}
      </section>

      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Admin Settings</h2>
        </div>
        {status?.viewer?.admin ? (
          <>
            <div className="segment">
              <Choice active={phoneCaptureEnabled} onClick={() => setPhoneCaptureEnabled(true)}>
                Phone Capture On
              </Choice>
              <Choice active={!phoneCaptureEnabled} onClick={() => setPhoneCaptureEnabled(false)}>
                Phone Capture Off
              </Choice>
            </div>
            <div className="field">
              <label htmlFor="printer-ip">Default printer IP</label>
              <input id="printer-ip" value={printerIp} onChange={(event) => setPrinterIp(event.target.value)} />
            </div>
            <button className="big-btn secondary" onClick={() => void saveSettings()}>Save Settings</button>
          </>
        ) : (
          <p className="help">Only an office admin can change these settings.</p>
        )}
      </section>

      {status?.viewer?.admin ? (
      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Staff access</h2>
        </div>
        <p className="help">Type a staff email to add it. The list stays visible here, and the owner email is always allowed.</p>
        <div className="field">
          <label htmlFor="staff-email">Staff email</label>
          <input id="staff-email" value={staffEmail} onChange={(event) => setStaffEmail(event.target.value)} placeholder="darren@example.com" />
        </div>
        <button className="big-btn secondary" type="button" onClick={() => {
          void api<{ emails: string[] }>("/api/staff", { method: "POST", body: JSON.stringify({ email: staffEmail }) })
            .then((data) => { setStaffEmails(data.emails); setStaffEmail(""); setMessage("Staff email added."); })
            .catch((error) => setMessage(error instanceof Error ? error.message : "Could not add that email."));
        }}>Add staff email</button>
        <div className="pairing-list">
          {staffEmails.map((email) => (
            <div className="pairing-row" key={email}>
              <span>{email}</span>
              {email === "matt.willis@rsswa.com.au" ? null : (
                <button className="ghost-btn" type="button" onClick={() => {
                  void api<{ emails: string[] }>("/api/staff", { method: "DELETE", body: JSON.stringify({ email }) })
                    .then((data) => { setStaffEmails(data.emails); setMessage("Staff email removed."); })
                    .catch((error) => setMessage(error instanceof Error ? error.message : "Could not remove that email."));
                }}>Remove</button>
              )}
            </div>
          ))}
        </div>
      </section>
      ) : null}

      {status?.viewer?.admin ? (
      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Office Printer Bridge</h2>
        </div>
        <p className="help">
          Set this up once on Matt&apos;s PC or Darren&apos;s PC. Keep that PC on the office RSSWA Wi-Fi.
        </p>
        <p className="help">1. Download and unzip the file.</p>
        <p className="help">2. Double-click Install-RSS-Printer-Bridge.bat. Leave the window open until it prints CONNECTED & RUNNING or an error.</p>
        <div className="field">
          <label htmlFor="app-api-key">Private App API Key (optional — paste if keeping this app Private)</label>
          <input
            id="app-api-key"
            type="password"
            autoComplete="off"
            value={appApiKey}
            onChange={(event) => setAppApiKey(event.target.value)}
            placeholder="Paste the Grok Build App API Key"
          />
        </div>
        <button className="big-btn" type="button" disabled={downloadingBridge} onClick={() => void downloadBridge()}>
          {downloadingBridge ? "Preparing download…" : "Download Office Printer Bridge"}
        </button>
        <p className="help" style={{ marginTop: 12 }}>
          To remove it later, double-click Uninstall-RSS-Printer-Bridge.bat.
        </p>
        <div className="pairing-list">
          <strong>Paired office PCs</strong>
          {status?.pairings?.length ? (
            status.pairings.map((pairing) => (
              <div className="pairing-row" key={pairing.id}>
                <div>
                  <span>{pairing.computerName || pairing.label}</span>
                  <p className="help">
                    {pairing.label}
                    {" · "}
                    {pairing.online ? "Online" : pairing.lastSeenAt ? `Last seen ${ago(pairing.lastSeenAt)}` : "Not connected yet"}
                  </p>
                </div>
                <button
                  className="ghost-btn"
                  onClick={() => {
                    void api(`/api/bridge/pairings/${pairing.id}/revoke`, { method: "POST" })
                      .then(() => onStatus())
                      .then(() => setMessage("That office PC was disconnected."))
                      .catch((error) => setMessage(error instanceof Error ? error.message : "Could not disconnect that PC."));
                  }}
                >
                  Revoke
                </button>
              </div>
            ))
          ) : (
            <p className="help">No office PC has been paired yet. Download the bridge to pair one.</p>
          )}
        </div>
        <p className="help" style={{ marginTop: 12 }}>
          Email setup: {status?.integrations?.email ? "ready" : "not set up yet — download still works"}
        </p>
        <p className="help">
          Monday.com setup: {status?.integrations?.monday ? "ready" : "not set up yet — download still works"}
        </p>
      </section>
      ) : (
      <section className="card">
        <div className="card-head">
          <div className="icon-badge"><PrinterIcon /></div>
          <h2>Office Printer Bridge</h2>
        </div>
        <p className="help">Only an office admin can download or manage the printer bridge.</p>
      </section>
      )}
      {message ? <p className={message.startsWith("Could") ? "error" : "ok"}>{message}</p> : null}
      {emailId ? <EmailModal documentId={emailId} defaultEmail={status?.viewer?.email ?? ""} onClose={() => setEmailId(null)} /> : null}
      {mondayId ? <MondayModal documentId={mondayId} onClose={() => setMondayId(null)} /> : null}
    </main>
  );
}
