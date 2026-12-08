import { SynapseRunner } from '../runner';
import { createRunSummary } from './reportSummary';
import { RunStore } from './runStore';
import { RunOptionsInput } from './types';

export class JobQueue {
  private queue: string[] = [];
  private active = 0;

  constructor(
    private readonly store: RunStore,
    private readonly maxConcurrent: number = 1
  ) {}

  enqueue(runId: string): void {
    this.queue.push(runId);
    this.pump();
  }

  get depth(): number {
    return this.queue.length;
  }

  get running(): number {
    return this.active;
  }

  private pump(): void {
    while (this.active < this.maxConcurrent && this.queue.length > 0) {
      const id = this.queue.shift()!;
      this.active++;
      void this.execute(id).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private async execute(id: string): Promise<void> {
    this.store.updateStatus(id, 'running', {
      startedAt: new Date().toISOString()
    });
    const meta = this.store.get(id);
    if (!meta) return;

    const runner = new SynapseRunner();
    const result = await runner.run(this.store.configPath(id), {
      outputDir: this.store.outputDir(id),
      dryRun: meta.options.dryRun,
      keepScript: meta.options.keepScript,
      enableComparison: meta.options.compare,
      comparisonOnly: meta.options.compareOnly,
      saveScreenshots: meta.options.saveScreenshots
    });

    const summary = createRunSummary(this.store.outputDir(id));
    if (result.success) {
      this.store.setResult(id, 'succeeded', result.artifacts, summary);
    } else {
      this.store.setResult(id, 'failed', result.artifacts, summary, result.error);
    }
  }
}

export function parseRunOptions(query: Record<string, unknown>): RunOptionsInput {
  const truthy = (v: unknown) =>
    v === true || v === 'true' || v === '1' || v === 'yes';

  return {
    compare: truthy(query.compare),
    compareOnly: truthy(query.compareOnly),
    saveScreenshots: truthy(query.saveScreenshots),
    dryRun: truthy(query.dryRun),
    keepScript: truthy(query.keepScript)
  };
}
