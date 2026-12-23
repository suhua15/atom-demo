export interface RunStep {
  kind: "model" | "tool" | "notice";
  step?: number;
  title: string;
  detail?: string;
  status?: "ok" | "error" | "running";
}

function isRunStep(item: unknown): item is RunStep {
  return (
    typeof item === "object" &&
    item !== null &&
    "kind" in item &&
    "title" in item &&
    (item.kind === "model" || item.kind === "tool" || item.kind === "notice") &&
    typeof item.title === "string"
  );
}

export function normalizeSteps(value: unknown): RunStep[] {
  return Array.isArray(value) ? value.filter(isRunStep) : [];
}

export function parseSteps(stepsJson: string): RunStep[] {
  try {
    return normalizeSteps(JSON.parse(stepsJson));
  } catch {
    return [];
  }
}
