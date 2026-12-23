export interface RunToolCallView {
  name: string;
  argsSummary: string;
}

export interface RunStep {
  kind: "model" | "tool" | "notice";
  step?: number;
  title: string;
  detail?: string;
  status?: "ok" | "error" | "running";
  /** 模型这一步的思考内容（reasoning） */
  reasoning?: string;
  /** 模型这一步请求的工具调用摘要 */
  toolCalls?: RunToolCallView[];
  /** 工具入参摘要 */
  argsSummary?: string;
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
