export const AGENT_STEP_LIMITS = {
  maxStepsPerRun: 8,
  maxErrorCodeChars: 64,
  toolArgumentsMaxChars: 200_000,
  toolResultMaxChars: 20_000,
} as const;

export function createClientGeneratedId(): string {
  return crypto.randomUUID();
}

export function truncateStepField(value: string, maxChars: number): { text: string; truncated: boolean } {
  const codePoints = Array.from(value);
  if (codePoints.length <= maxChars) return { text: value, truncated: false };
  const kept = maxChars > 1 ? codePoints.slice(0, maxChars - 1).join("") : "";
  return { text: `${kept}…`, truncated: true };
}

export function normalizeErrorCode(value: unknown): string | null {
  if (typeof value !== "string" || !value) return null;
  if (value.length > AGENT_STEP_LIMITS.maxErrorCodeChars) return null;
  return /^[a-z0-9_]+$/.test(value) ? value : null;
}
