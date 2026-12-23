import type { RunStep } from "@/lib/agent/steps";

/** 运行时进行中任务的状态（不落库）：取消控制器 + 流式步骤缓存，对齐博客的 SSE/内存态。 */
const controllers = new Map<string, AbortController>();
const liveSteps = new Map<string, RunStep[]>();

export function turnKey(projectId: string, turn: number): string {
  return `${projectId}:${turn}`;
}

export function registerController(key: string, controller: AbortController): void {
  controllers.set(key, controller);
}

export function getController(key: string): AbortController | undefined {
  return controllers.get(key);
}

export function clearController(key: string): void {
  controllers.delete(key);
}

export function setLiveSteps(key: string, steps: RunStep[]): void {
  liveSteps.set(key, steps);
}

export function getLiveSteps(key: string): RunStep[] | undefined {
  return liveSteps.get(key);
}

export function clearLiveSteps(key: string): void {
  liveSteps.delete(key);
}
