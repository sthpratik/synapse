export type RunStatus = 'queued' | 'running' | 'succeeded' | 'failed';

export type TriggerSource = 'api-post' | 'api-get' | 'config-mount';

export interface RunOptionsInput {
  compare?: boolean;
  compareOnly?: boolean;
  saveScreenshots?: boolean;
  dryRun?: boolean;
  keepScript?: boolean;
}

export interface RunMeta {
  id: string;
  status: RunStatus;
  trigger: TriggerSource;
  configName: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
  error?: string;
  shareToken?: string;
  options: RunOptionsInput;
  artifacts: string[];
  summary?: RunSummary;
}

export interface RunSummary {
  totalArtifacts: number;
  csvReports: string[];
  jsonReports: string[];
  htmlReports: string[];
  screenshots: string[];
  comparisonRows?: number;
  successful?: number;
  failed?: number;
}

export interface CreateRunInput {
  trigger: TriggerSource;
  configName: string;
  configContent: string;
  options: RunOptionsInput;
}
