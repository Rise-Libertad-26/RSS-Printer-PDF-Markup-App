import type { JobSummary } from "@/lib/types";

const QUEUE_TIMEOUT_MS = 18000;

type TrafficKind = "print" | "scan" | "copy";

function timedOut(job: JobSummary) {
  if (job.status !== "queued") return false;
  return Date.now() - new Date(job.createdAt).getTime() >= QUEUE_TIMEOUT_MS;
}

function copyFor(kind: TrafficKind) {
  if (kind === "scan") {
    return {
      waiting: "Attempting to scan…",
      active: "Connected — Scanning…",
      done: "Scanned — Completed",
      failed: "Could not connect — Scan failed",
    };
  }
  if (kind === "copy") {
    return {
      waiting: "Attempting to copy…",
      active: "Connected — Copying…",
      done: "Copied — Completed",
      failed: "Could not connect — Copy failed",
    };
  }
  return {
    waiting: "Attempting to print…",
    active: "Connected — Printing…",
    done: "Printed — Completed",
    failed: "Could not connect — Print failed",
  };
}

export function JobTrafficLight({
  job,
  filename,
}: {
  job: JobSummary;
  filename?: string | null;
}) {
  const labels = copyFor(job.jobType);
  const failed = job.status === "error" || timedOut(job);
  const done = job.status === "done";
  const active = job.status === "claimed" || job.status === "printing" || job.status === "scanning";
  const tone = failed ? "failed" : done ? "done" : active ? "connected" : "amber";
  const title = failed ? labels.failed : done ? labels.done : active ? labels.active : labels.waiting;
  const detail = failed
    ? job.errorMessage || "Office printer bridge is offline or did not respond"
    : done
      ? filename || job.documentName
      : active
        ? job.claimedBy
          ? `${job.claimedBy} is sending this to the office Brother.`
          : "The office printer bridge has the job."
        : "Waiting for an online office printer bridge.";

  return (
    <div className={`traffic ${tone}`} role="status" aria-live="polite">
      <span className="traffic-dot" aria-hidden="true" />
      <div>
        <strong>
          {done ? "✓ " : ""}
          {title}
        </strong>
        <span>{detail}</span>
      </div>
    </div>
  );
}
