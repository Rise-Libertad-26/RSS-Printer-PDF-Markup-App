export type PrintOptions = {
  color: "color" | "bw";
  sides: "one-sided" | "two-sided";
  paper: "A4" | "A3";
  copies: number;
};

export type ScanOptions = {
  source: "platen" | "adf";
  color: "color" | "bw";
  paper: "A4" | "A3";
};

export type JobOptions = PrintOptions & Partial<ScanOptions>;

export type DocumentSummary = {
  id: string;
  documentName: string;
  revision: number;
  filename: string;
  source: string;
  pageCount: number | null;
  createdByName: string | null;
  createdAt: string;
};

export type BridgeInfo = {
  computerName: string;
  lastHeartbeat: string;
  online: boolean;
  printerIp: string | null;
};

export type PairedBridge = {
  id: string;
  label: string;
  computerName: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  online: boolean;
};

export type JobSummary = {
  id: string;
  jobType: "print" | "scan" | "copy";
  status: string;
  documentName: string;
  documentId: string | null;
  resultDocumentId: string | null;
  errorMessage: string | null;
  claimedBy: string | null;
  claimedByPairingId: string | null;
  createdBySub: string | null;
  createdAt: string;
  updatedAt: string;
  options: JobOptions;
};

export type AppStatus = {
  ok?: boolean;
  revision: string;
  staff?: boolean;
  ownerOverrideAvailable?: boolean;
  diagnostic?: {
    signedIn: boolean;
    reason?: string;
    kind?: string;
    email?: string;
    name?: string;
    appVisibility?: string;
    teamRole?: string;
    userId?: number;
  };
  viewer?: { name: string; email: string; admin: boolean; staff?: boolean; simulated: boolean };
  bridges?: BridgeInfo[];
  pairings?: PairedBridge[];
  settings?: { phoneCaptureEnabled: boolean; printerIp: string };
  integrations?: { email: boolean; monday: boolean };
};
