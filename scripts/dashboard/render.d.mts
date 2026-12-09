// Types for render.mjs, so TypeScript (tests/unit/framework/dashboard.spec.ts) can import the plain-Node module.
import type { DashboardModel, RunRecord, TestOutcome } from './model.mjs';

export function esc(value: unknown): string;
export function safeHref(url: unknown): string;
export function formatDuration(ms: number | undefined): string;
export function reportLink(reportHref: string, t: Pick<TestOutcome, 'testId' | 'project' | 'file'>): string;
export function renderDashboard(
  model: DashboardModel,
  history: RunRecord[],
  options: { title: string; subtitle?: string; reportHref: string; summaryHref: string; commitUrl?: string; generatedAt?: string },
): string;
