"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Fragment, useEffect, useRef, useState } from "react";
import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import cssLang from "highlight.js/lib/languages/css";
import {
  ArrowLeft,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileText,
  FolderClosed,
  FolderOpen,
  Copy,
  GitCompare,
  Globe,
  Rocket,
  LoaderCircle,
  Pencil,
  Sparkles,
  Square,
  Wrench,
  XCircle,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { normalizeSteps, type RunStep } from "@/lib/agent/steps";
import type { FileDiff } from "@/lib/version-diff";
import styles from "./project-workbench.module.css";

hljs.registerLanguage("typescript", typescript);
hljs.registerLanguage("css", cssLang);

function highlightToHtml(code: string, filePath: string): string {
  const language = filePath.endsWith(".css") ? "css" : "typescript";
  return hljs.highlight(code, { language, ignoreIllegals: true }).value;
}

/** 叠加式代码编辑器：透明 textarea 负责输入，底层 pre 实时渲染高亮。 */
function CodeEditor({
  value,
  filePath,
  onPreview,
  onChange,
}: {
  value: string;
  filePath: string;
  onPreview: () => void;
  onChange: (next: string) => void;
}) {
  const highlightRef = useRef<HTMLPreElement>(null);
  const html = highlightToHtml(value, filePath);

  return (
    <div className={styles.editorWrap}>
      <pre className={styles.editorHighlight} aria-hidden="true" ref={highlightRef}>
        <code dangerouslySetInnerHTML={{ __html: `${html}\n` }} />
      </pre>
      <textarea
        className={`${styles.codeEditor} ${styles.editorInput}`}
        value={value}
        spellCheck={false}
        autoFocus
        aria-label={`编辑 ${filePath}`}
        onScroll={(event) => {
          const pre = highlightRef.current;
          if (!pre) return;
          pre.scrollTop = event.currentTarget.scrollTop;
          pre.scrollLeft = event.currentTarget.scrollLeft;
        }}
        onKeyDown={(event) => {
          if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "s") {
            event.preventDefault();
            onPreview();
          }
        }}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}

const THINKING_PREVIEW_CHARS = 72;

function MarkdownContent({ text, compact }: { text: string; compact?: boolean }) {
  return (
    <div className={compact ? `${styles.markdown} ${styles.markdownCompact}` : styles.markdown}>
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{text}</ReactMarkdown>
    </div>
  );
}

function ThinkingBlock({ text, running }: { text: string; running?: boolean }) {
  const [userExpanded, setUserExpanded] = useState<boolean | null>(null);
  const [copied, setCopied] = useState(false);
  const expanded = userExpanded ?? Boolean(running);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // 复制失败不影响阅读
    }
  }

  return (
    <div className={styles.traceBlock}>
      <button
        type="button"
        className={styles.traceRow}
        aria-expanded={expanded}
        onClick={() => setUserExpanded(!expanded)}
      >
        <ChevronRight
          size={13}
          strokeWidth={2}
          className={`${styles.traceChevron} ${expanded ? styles.traceChevronOpen : ""}`}
          aria-hidden="true"
        />
        <span className={styles.traceBadge}>
          <Brain size={12} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={styles.traceLabel}>{running ? "正在思考" : "思考过程"}</span>
        {!expanded && <span className={styles.tracePreview}>{text.slice(0, THINKING_PREVIEW_CHARS)}</span>}
        <span className={styles.traceMeta}>{text.length} 字</span>
      </button>
      {expanded && (
        <>
          <pre className={styles.thinkingText}>{text}</pre>
          <div className={styles.traceFooter}>
            <span>思考过程不属于回答内容，仅作过程展示</span>
            <button type="button" className={styles.traceCopyButton} onClick={() => void copy()}>
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copied ? "已复制" : "复制"}</span>
            </button>
          </div>
        </>
      )}
    </div>
  );
}

function ToolStepBlock({ step }: { step: RunStep }) {
  const [expanded, setExpanded] = useState(false);
  const isError = step.status === "error";

  return (
    <div className={`${styles.traceBlock} ${isError ? styles.traceBlockError : ""}`}>
      <button
        type="button"
        className={styles.traceRow}
        aria-expanded={expanded}
        onClick={() => setExpanded((open) => !open)}
      >
        <ChevronRight
          size={13}
          strokeWidth={2}
          className={`${styles.traceChevron} ${expanded ? styles.traceChevronOpen : ""}`}
          aria-hidden="true"
        />
        <span className={styles.traceBadge}>
          <Wrench size={12} strokeWidth={2} aria-hidden="true" />
        </span>
        <span className={styles.traceLabel}>{step.title}</span>
        {step.argsSummary && <span className={styles.tracePreview}>{step.argsSummary}</span>}
        <span className={styles.traceMeta}>
          <span className={isError ? styles.metaDotError : styles.metaDotOk} />
          {isError ? "失败" : "成功"}
        </span>
      </button>
      {expanded && (
        <div className={styles.toolDetails}>
          {step.argsSummary && (
            <div className={styles.toolDetailSection}>
              <span className={styles.toolDetailLabel}>入参</span>
              <pre className={styles.toolDetailPre}>{step.argsSummary}</pre>
            </div>
          )}
          {step.detail && (
            <div className={styles.toolDetailSection}>
              <span className={styles.toolDetailLabel}>结果</span>
              <pre className={styles.toolDetailPre}>{step.detail}</pre>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function ModelStepBlock({ step }: { step: RunStep }) {
  const running = step.status === "running";
  return (
    <div className={styles.modelStep}>
      <div className={styles.modelStepHead}>
        <span className={running ? styles.modelStepDotLive : styles.modelStepDot} aria-hidden="true" />
        {step.title}
      </div>
      {step.reasoning && <ThinkingBlock text={step.reasoning} running={running} />}
      {step.detail && <MarkdownContent text={step.detail} compact />}
      {running && !step.reasoning && !step.detail && (
        <div className={styles.waitingLine}>
          <LoaderCircle size={13} className={styles.spin} aria-hidden="true" />
          <span>正在请求模型…</span>
        </div>
      )}
      {step.toolCalls?.map((call, index) => (
        <div key={`${call.name}-${index}`} className={styles.requestedToolRow}>
          <span className={styles.traceBadge}>
            <Wrench size={12} strokeWidth={2} aria-hidden="true" />
          </span>
          <span className={styles.traceLabel}>请求工具</span>
          <code className={styles.toolName}>{call.name}</code>
          {call.argsSummary && <span className={styles.tracePreview}>{call.argsSummary}</span>}
        </div>
      ))}
    </div>
  );
}

function StepView({ step }: { step: RunStep }) {
  if (step.kind === "model") return <ModelStepBlock step={step} />;
  if (step.kind === "tool") return <ToolStepBlock step={step} />;
  return (
    <div className={step.status === "error" ? styles.noticeBlockError : styles.noticeBlock}>
      {step.status === "error" ? (
        <XCircle size={13} className={styles.stepErrorIcon} aria-hidden="true" />
      ) : (
        <CheckCircle2 size={13} className={styles.stepOkIcon} aria-hidden="true" />
      )}
      <div className={styles.stepBody}>
        <span className={styles.stepTitle}>{step.title}</span>
        {step.detail && <span className={styles.stepDetail}>{step.detail}</span>}
      </div>
    </div>
  );
}

interface TurnMessage {
  id: string;
  content: string;
  createdAt: string;
}

interface TurnView {
  turn: number;
  user: TurnMessage | null;
  assistant: TurnMessage | null;
  steps: RunStep[];
  status: string;
  error: string | null;
}

interface RunView {
  turn: number;
  status: string;
  steps: RunStep[];
  error: string | null;
}

interface VersionSummary {
  id: string;
  seq: number;
  name: string;
  parentVersionId: string | null;
  createdAt: string;
}

interface DeploymentView {
  slug: string;
  status: string;
  liveVersionId: string | null;
  liveSeq: number | null;
}

interface VersionDiffView {
  baseSeq: number | null;
  files: FileDiff[];
}

interface Props {
  project: { id: string; name: string };
  version: { id: string; seq: number; name: string } | null;
  currentVersionSeq: number | null;
  viewingHistorical: boolean;
  versions: VersionSummary[];
  files: Record<string, string>;
  diff: VersionDiffView | null;
  deployment: DeploymentView | null;
  run: RunView | null;
  turns: TurnView[];
}

interface FileNode {
  name: string;
  path: string;
  children: FileNode[] | null;
}

function buildFileTree(paths: string[]): FileNode[] {
  const root: FileNode[] = [];
  for (const filePath of paths) {
    const parts = filePath.split("/");
    let level = root;
    for (let i = 0; i < parts.length; i++) {
      const isLeaf = i === parts.length - 1;
      const name = parts[i];
      const currentPath = parts.slice(0, i + 1).join("/");
      let node = level.find((item) => item.name === name && (item.children !== null) !== isLeaf);
      if (!node) {
        node = { name, path: currentPath, children: isLeaf ? null : [] };
        level.push(node);
      }
      if (!isLeaf && node.children) level = node.children;
    }
  }
  const sortNodes = (nodes: FileNode[]): void => {
    nodes.sort((a, b) => {
      const aDir = a.children !== null;
      const bDir = b.children !== null;
      if (aDir !== bDir) return aDir ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const node of nodes) if (node.children) sortNodes(node.children);
  };
  sortNodes(root);
  return root;
}

function FileTree({
  paths,
  selectedPath,
  onSelect,
}: {
  paths: string[];
  selectedPath: string | null;
  onSelect: (path: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = buildFileTree(paths);

  function toggle(path: string) {
    setCollapsed((previous) => {
      const next = new Set(previous);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }

  function renderNodes(nodes: FileNode[], depth: number) {
    return nodes.map((node) => {
      const isDir = node.children !== null;
      const isCollapsed = collapsed.has(node.path);
      const indent = 10 + depth * 14;
      if (isDir && node.children) {
        return (
          <div key={node.path} role="treeitem" aria-expanded={!isCollapsed}>
            <button
              type="button"
              className={styles.treeRow}
              style={{ paddingLeft: indent }}
              onClick={() => toggle(node.path)}
            >
              {isCollapsed ? (
                <ChevronRight size={12} aria-hidden="true" />
              ) : (
                <ChevronDown size={12} aria-hidden="true" />
              )}
              {isCollapsed ? (
                <FolderClosed size={14} strokeWidth={1.8} aria-hidden="true" />
              ) : (
                <FolderOpen size={14} strokeWidth={1.8} aria-hidden="true" />
              )}
              <span>{node.name}</span>
            </button>
            {!isCollapsed && renderNodes(node.children, depth + 1)}
          </div>
        );
      }
      const Icon = /\.(tsx|ts)$/.test(node.name) ? FileCode2 : FileText;
      const active = selectedPath === node.path;
      return (
        <button
          key={node.path}
          type="button"
          role="treeitem"
          aria-selected={active}
          className={`${styles.treeRow} ${styles.treeFile} ${active ? styles.treeFileActive : ""}`}
          style={{ paddingLeft: indent + 12 }}
          onClick={() => onSelect(node.path)}
        >
          <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>{node.name}</span>
        </button>
      );
    });
  }

  return (
    <div role="tree" aria-label="版本文件">
      {renderNodes(tree, 0)}
    </div>
  );
}

const DIFF_STATUS_LABEL: Record<FileDiff["status"], string> = {
  added: "新增",
  removed: "删除",
  modified: "修改",
};

function diffStatusClass(status: FileDiff["status"]): string {
  if (status === "added") return styles.diffStatusAdded;
  if (status === "removed") return styles.diffStatusRemoved;
  return styles.diffStatusModified;
}

function DiffViewer({
  diff,
  targetSeq,
  selectedPath,
  onExit,
}: {
  diff: VersionDiffView;
  targetSeq: number | null;
  selectedPath: string | null;
  onExit: () => void;
}) {
  const file = diff.files.find((item) => item.path === selectedPath) ?? diff.files[0] ?? null;
  const additions = diff.files.reduce((sum, item) => sum + item.additions, 0);
  const deletions = diff.files.reduce((sum, item) => sum + item.deletions, 0);

  return (
    <>
      <div className={styles.previewBar}>
        <span className={styles.previewTitle}>
          <GitCompare size={14} strokeWidth={1.8} aria-hidden="true" />
          变更对比 · {diff.baseSeq != null ? `v${diff.baseSeq}` : "初始"} → v{targetSeq ?? "-"}
        </span>
        <div className={styles.editActions}>
          <span className={styles.diffSummary}>
            {diff.files.length} 个文件
            {additions > 0 && <span className={styles.diffStatAdd}>+{additions}</span>}
            {deletions > 0 && <span className={styles.diffStatDel}>−{deletions}</span>}
          </span>
          <button type="button" className={styles.backToPreview} onClick={onExit}>
            退出对比
          </button>
        </div>
      </div>
      {!file ? (
        <div className={styles.emptyPreview}>
          <p>与父版本没有文件差异。</p>
        </div>
      ) : (
        <div className={styles.diffPane}>
          <div className={styles.diffFileHead}>
            <span className={styles.diffFilePathFull} title={file.path}>
              {file.path}
            </span>
            <span className={`${styles.diffFileStatus} ${diffStatusClass(file.status)}`}>
              {DIFF_STATUS_LABEL[file.status]}
            </span>
            <span className={styles.diffFileStats}>
              {file.additions > 0 && <span className={styles.diffStatAdd}>+{file.additions}</span>}
              {file.deletions > 0 && <span className={styles.diffStatDel}>−{file.deletions}</span>}
            </span>
          </div>
          <div className={styles.diffScroll}>
            {file.hunks.map((hunk, hunkIndex) => (
              <div key={hunkIndex} className={styles.diffHunk}>
                <div className={styles.diffHunkHeader}>
                  @@ -{hunk.oldStart} +{hunk.newStart} @@
                </div>
                {hunk.lines.map((line, lineIndex) => (
                  <div
                    key={lineIndex}
                    className={`${styles.diffLine} ${
                      line.kind === "add"
                        ? styles.diffLineAdd
                        : line.kind === "del"
                          ? styles.diffLineDel
                          : styles.diffLineContext
                    }`}
                  >
                    <span className={styles.diffSign} aria-hidden="true">
                      {line.kind === "add" ? "+" : line.kind === "del" ? "−" : " "}
                    </span>
                    <span className={styles.diffLineNo}>{line.oldLine ?? ""}</span>
                    <span className={styles.diffLineNo}>{line.newLine ?? ""}</span>
                    <code className={styles.diffLineText}>{line.text || " "}</code>
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </>
  );
}

export function ProjectWorkbench({
  project,
  version,
  currentVersionSeq,
  viewingHistorical,
  versions,
  files,
  diff,
  deployment,
  run: initialRun,
  turns,
}: Props) {
  const previewUrl = version ? `/preview/${version.id}` : null;
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [selectedDiffFile, setSelectedDiffFile] = useState<string | null>(null);
  const [run, setRun] = useState<RunView | null>(initialRun);
  const [draftFiles, setDraftFiles] = useState<Record<string, string> | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftHtml, setDraftHtml] = useState<string | null>(null);
  const [previewingDraft, setPreviewingDraft] = useState(false);
  const [draftErrors, setDraftErrors] = useState<string[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);
  const [versionPanelOpen, setVersionPanelOpen] = useState(false);
  const [switchingVersion, setSwitchingVersion] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [publishPanelOpen, setPublishPanelOpen] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [unpublishing, setUnpublishing] = useState(false);
  const [publishError, setPublishError] = useState("");
  const [copiedPublicLink, setCopiedPublicLink] = useState(false);
  const [followingBottom, setFollowingBottom] = useState(true);
  const [liveFiles, setLiveFiles] = useState<Record<string, string> | null>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const stickToBottomRef = useRef(true);
  const versionWrapRef = useRef<HTMLDivElement>(null);
  const publishWrapRef = useRef<HTMLDivElement>(null);
  const FOLLOW_THRESHOLD_PX = 80;
  const isRunning = run?.status === "running";
  const displayFiles = isRunning && liveFiles ? liveFiles : files;
  const filePaths = Object.keys(displayFiles).sort();

  async function switchCurrentVersion(versionId: string, continueFrom: boolean) {
    if (switchingVersion) return;
    setSwitchingVersion(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/current-version`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ versionId }),
      });
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        setError(
          data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error
            : "切换版本失败",
        );
        return;
      }
      setVersionPanelOpen(false);
      router.push(`/project/${project.id}`);
      router.refresh();
      if (continueFrom) {
        window.setTimeout(() => composerRef.current?.focus(), 500);
      }
    } catch {
      setError("网络错误，切换版本失败");
    } finally {
      setSwitchingVersion(false);
    }
  }

  const isLive = deployment?.status === "live";
  const isOutdatedLive = isLive && deployment?.liveSeq != null && deployment.liveSeq !== currentVersionSeq;

  async function publishVersion(versionId?: string) {
    if (publishing) return;
    setPublishing(true);
    setPublishError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/publish`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(versionId ? { versionId } : {}),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setPublishError(
          data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error
            : "发布失败，请重试",
        );
        return;
      }
      router.refresh();
    } catch {
      setPublishError("网络错误，发布失败");
    } finally {
      setPublishing(false);
    }
  }

  async function unpublishSite() {
    if (unpublishing) return;
    setUnpublishing(true);
    setPublishError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/unpublish`, { method: "POST" });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setPublishError(
          data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error
            : "下线失败，请重试",
        );
        return;
      }
      router.refresh();
    } catch {
      setPublishError("网络错误，下线失败");
    } finally {
      setUnpublishing(false);
    }
  }

  async function copyPublicLink() {
    if (!deployment) return;
    try {
      const url = `${window.location.origin}/p/${deployment.slug}`;
      await navigator.clipboard.writeText(url);
      setCopiedPublicLink(true);
      window.setTimeout(() => setCopiedPublicLink(false), 2000);
    } catch {
      // 复制失败不影响手动复制
    }
  }

  function extractDraftErrors(data: unknown, fallback: string): string[] {
    if (data && typeof data === "object") {
      if ("errors" in data && Array.isArray(data.errors)) {
        const list = data.errors.filter((item): item is string => typeof item === "string");
        if (list.length > 0) return list;
      }
      if ("error" in data && typeof data.error === "string") return [data.error];
    }
    return [fallback];
  }

  function startEditing() {
    if (isRunning) return;
    if (!draftFiles) setDraftFiles({ ...files });
    setEditing(true);
    setPreviewingDraft(false);
    setDraftErrors([]);
  }

  function discardDraft() {
    setDraftFiles(null);
    setDraftHtml(null);
    setPreviewingDraft(false);
    setEditing(false);
    setDraftErrors([]);
  }

  function exitDiff() {
    if (viewingHistorical && version) {
      router.push(`/project/${project.id}?version=${version.id}`);
    } else {
      router.push(`/project/${project.id}`);
    }
  }

  async function previewDraft() {
    if (!draftFiles) return;
    setDraftErrors([]);
    try {
      const response = await fetch("/api/preview-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: draftFiles }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setDraftErrors(extractDraftErrors(data, "预览失败：代码未通过校验"));
        return;
      }
      if (data && typeof data === "object" && "html" in data && typeof data.html === "string") {
        setDraftHtml(data.html);
        setPreviewingDraft(true);
        setSelectedFile(null);
        setEditing(false);
      } else {
        setDraftErrors(["预览失败"]);
      }
    } catch {
      setDraftErrors(["网络错误，无法预览"]);
    }
  }

  async function saveDraft() {
    if (!draftFiles || savingDraft) return;
    setSavingDraft(true);
    setDraftErrors([]);
    try {
      const response = await fetch(`/api/projects/${project.id}/versions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ files: draftFiles }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setDraftErrors(extractDraftErrors(data, "保存失败"));
        return;
      }
      discardDraft();
      router.refresh();
    } catch {
      setDraftErrors(["网络错误，保存失败"]);
    } finally {
      setSavingDraft(false);
    }
  }
  useEffect(() => {
    setRun(initialRun);
  }, [initialRun]);

  useEffect(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    // 只有处于“跟随底部”状态时才自动滚动；用户上滑后不再干扰其位置
    if (!stickToBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [turns, run?.steps, isRunning]);

  function handleChatScroll() {
    const el = chatScrollRef.current;
    if (!el) return;
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight;
    const atBottom = distance <= FOLLOW_THRESHOLD_PX;
    stickToBottomRef.current = atBottom;
    setFollowingBottom(atBottom);
  }

  function scrollToBottom() {
    const el = chatScrollRef.current;
    if (!el) return;
    stickToBottomRef.current = true;
    setFollowingBottom(true);
    el.scrollTop = el.scrollHeight;
  }

  useEffect(() => {
    setSelectedFile(null);
  }, [version?.id]);

  useEffect(() => {
    setSelectedDiffFile(diff && diff.files.length > 0 ? diff.files[0].path : null);
  }, [diff]);

  useEffect(() => {
    if (selectedFile && displayFiles[selectedFile] === undefined) setSelectedFile(null);
  }, [displayFiles, selectedFile]);

  useEffect(() => {
    if (!versionPanelOpen && !publishPanelOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node | null;
      if (!target) return;
      if (versionPanelOpen && versionWrapRef.current && !versionWrapRef.current.contains(target)) {
        setVersionPanelOpen(false);
      }
      if (publishPanelOpen && publishWrapRef.current && !publishWrapRef.current.contains(target)) {
        setPublishPanelOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setVersionPanelOpen(false);
        setPublishPanelOpen(false);
      }
    }
    // 预览区是跨文档 iframe，点击不会冒泡到主文档，只能在窗口失焦时收起
    function handleWindowBlur() {
      setVersionPanelOpen(false);
      setPublishPanelOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    window.addEventListener("blur", handleWindowBlur);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("blur", handleWindowBlur);
    };
  }, [versionPanelOpen, publishPanelOpen]);

  useEffect(() => {
    if (!run || run.status !== "running") return;
    const turn = run.turn;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/projects/${project.id}/turns/${turn}`);
        if (!response.ok) return;
        const data: unknown = await response.json();
        if (!active || !data || typeof data !== "object") return;
        if (!("status" in data) || typeof data.status !== "string") return;
        const steps = normalizeSteps("steps" in data ? data.steps : []);
        const nextError = "error" in data && typeof data.error === "string" ? data.error : null;
        if ("files" in data && data.files && typeof data.files === "object" && !Array.isArray(data.files)) {
          const nextFiles = Object.fromEntries(
            Object.entries(data.files).filter((entry): entry is [string, string] => typeof entry[1] === "string"),
          );
          setLiveFiles(nextFiles);
        }
        setRun({ turn, status: data.status, steps, error: nextError });
        if (data.status !== "running") {
          setLiveFiles(null);
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        // 轮询失败下一轮继续
      }
    }, 500);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [run?.turn, run?.status, project.id, router]);

  async function stopRun() {
    if (!run || run.status !== "running" || cancelling) return;
    setCancelling(true);
    try {
      await fetch(`/api/projects/${project.id}/turns/${run.turn}/cancel`, { method: "POST" });
    } catch {
      // 下一轮轮询会继续反映真实状态
    } finally {
      setCancelling(false);
    }
  }

  async function send() {
    if (viewingHistorical || isRunning) return;
    const trimmed = prompt.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    setError("");
    try {
      const response = await fetch(`/api/projects/${project.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: trimmed }),
      });
      if (!response.ok) {
        const data: unknown = await response.json().catch(() => null);
        setError(
          data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error
            : "发送失败，请重试",
        );
        return;
      }
      setPrompt("");
      stickToBottomRef.current = true;
      setFollowingBottom(true);
      router.refresh();
    } catch {
      setError("网络错误，请重试");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.page}>
      <header className={styles.topbar}>
        <div className={styles.topbarLeft}>
          <Link href="/" className={styles.backLink} aria-label="返回首页">
            <ArrowLeft size={16} strokeWidth={1.8} aria-hidden="true" />
          </Link>
          <span className={styles.projectName}>{project.name}</span>
          <div className={styles.versionWrap} ref={versionWrapRef}>
            <button
              type="button"
              className={styles.versionBadge}
              aria-haspopup="menu"
              aria-expanded={versionPanelOpen}
              onClick={() => setVersionPanelOpen((open) => !open)}
              disabled={versions.length === 0}
            >
              {version ? `v${version.seq}` : isRunning ? "生成中" : "未生成"}
              {versions.length > 0 && <ChevronDown size={12} aria-hidden="true" />}
            </button>
            {versionPanelOpen && (
              <div className={styles.versionPanel} role="menu">
                <div className={styles.versionPanelHead}>版本历史</div>
                <ul className={styles.versionList}>
                  {versions.map((item) => {
                    const parent = item.parentVersionId
                      ? versions.find((candidate) => candidate.id === item.parentVersionId)
                      : null;
                    const isCurrent = item.id === version?.id;
                    const isLiveVersion = isLive && item.id === deployment?.liveVersionId;
                    return (
                      <li key={item.id} className={styles.versionItemRow}>
                        <button
                          type="button"
                          className={`${styles.versionItem} ${isCurrent ? styles.versionItemActive : ""}`}
                          onClick={() => {
                            setVersionPanelOpen(false);
                            router.push(
                              item.id === versions.find((v) => v.seq === currentVersionSeq)?.id
                                ? `/project/${project.id}`
                                : `/project/${project.id}?version=${item.id}`,
                            );
                          }}
                        >
                          <span className={styles.versionItemHead}>
                            <strong>v{item.seq}</strong>
                            <span>{item.name}</span>
                            {item.seq === currentVersionSeq && <em>当前</em>}
                            {isLiveVersion && <em className={styles.versionLiveBadge}>线上</em>}
                          </span>
                          <span className={styles.versionItemMeta}>
                            {parent ? `基于 v${parent.seq} · ` : ""}
                            {new Date(item.createdAt).toLocaleString("zh-CN", { hour12: false })}
                          </span>
                        </button>
                        <button
                          type="button"
                          className={styles.versionDiffAction}
                          onClick={() => {
                            setVersionPanelOpen(false);
                            router.push(`/project/${project.id}?version=${item.id}&diff=1`);
                          }}
                        >
                          变更
                        </button>
                        {!isLiveVersion && (
                          <button
                            type="button"
                            className={styles.versionPublishAction}
                            disabled={publishing}
                            onClick={() => void publishVersion(item.id)}
                          >
                            {isLive ? "设为线上" : "发布"}
                          </button>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </div>
        </div>
        <div className={styles.topbarRight}>
          {previewUrl && (
            <a href={previewUrl} target="_blank" rel="noreferrer" className={styles.openLink}>
              新窗口打开预览
              <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
            </a>
          )}
          <div className={styles.publishWrap} ref={publishWrapRef}>
            <button
              type="button"
              className={`${styles.publishButton} ${isLive ? styles.publishButtonLive : ""}`}
              aria-haspopup="dialog"
              aria-expanded={publishPanelOpen}
              onClick={() => {
                setPublishPanelOpen((open) => !open);
                setPublishError("");
              }}
            >
              {isLive ? (
                <>
                  <Globe size={13} strokeWidth={1.9} aria-hidden="true" />
                  已发布 v{deployment?.liveSeq ?? "-"}
                </>
              ) : (
                <>
                  <Rocket size={13} strokeWidth={1.9} aria-hidden="true" />
                  发布
                </>
              )}
              <ChevronDown size={12} aria-hidden="true" />
            </button>
            {publishPanelOpen && (
              <div className={styles.publishPanel} role="dialog" aria-label="发布与公开访问">
                <div className={styles.publishPanelHead}>发布与公开访问</div>
                {publishError && <p className={styles.publishError}>{publishError}</p>}
                {isLive && deployment ? (
                  <>
                    <div className={styles.publishStatusRow}>
                      <span>线上版本</span>
                      <strong>v{deployment.liveSeq ?? "-"}</strong>
                      {isOutdatedLive ? (
                        <span className={styles.publishLag}>落后于当前版本 v{currentVersionSeq}</span>
                      ) : (
                        <span className={styles.publishSynced}>与当前版本一致</span>
                      )}
                    </div>
                    <div className={styles.publishLinkRow}>
                      <a
                        href={`/p/${deployment.slug}`}
                        target="_blank"
                        rel="noreferrer"
                        className={styles.publicLink}
                      >
                        <Globe size={13} strokeWidth={1.8} aria-hidden="true" />
                        <span>/p/{deployment.slug}</span>
                      </a>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => void copyPublicLink()}
                      >
                        {copiedPublicLink ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                        {copiedPublicLink ? "已复制" : "复制链接"}
                      </button>
                    </div>
                    <div className={styles.publishActions}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={currentVersionSeq == null || !isOutdatedLive || publishing}
                        onClick={() => void publishVersion()}
                      >
                        {publishing ? "发布中…" : `更新到当前版本 v${currentVersionSeq ?? "-"}`}
                      </button>
                      <button
                        type="button"
                        className={styles.dangerButton}
                        disabled={unpublishing}
                        onClick={() => void unpublishSite()}
                      >
                        {unpublishing ? "下线中…" : "下线"}
                      </button>
                    </div>
                  </>
                ) : deployment ? (
                  <>
                    <p className={styles.publishHint}>
                      公开页面已下线（/p/{deployment.slug}）。重新发布会复用同一链接。
                    </p>
                    <div className={styles.publishActions}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={currentVersionSeq == null || publishing}
                        onClick={() => void publishVersion()}
                      >
                        {publishing ? "发布中…" : `重新发布当前版本 v${currentVersionSeq ?? "-"}`}
                      </button>
                    </div>
                  </>
                ) : (
                  <>
                    <p className={styles.publishHint}>
                      发布后会生成一个公开访问链接，线上版本不会随继续生成自动更新，需要手动更新。
                    </p>
                    <div className={styles.publishActions}>
                      <button
                        type="button"
                        className={styles.primaryButton}
                        disabled={currentVersionSeq == null || publishing}
                        onClick={() => void publishVersion()}
                      >
                        {publishing ? "发布中…" : `发布当前版本 v${currentVersionSeq ?? "-"}`}
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      </header>

      {viewingHistorical && version && (
        <div className={styles.historyBanner} role="status">
          <span>
            正在查看历史版本 v{version.seq}（当前工作版本 v{currentVersionSeq ?? "-"}），文件与预览为只读。
          </span>
          <div className={styles.editActions}>
            <button type="button" className={styles.secondaryButton} onClick={() => router.push(`/project/${project.id}`)}>
              返回当前版本
            </button>
            <button
              type="button"
              className={styles.primaryButton}
              disabled={switchingVersion}
              onClick={() => void switchCurrentVersion(version.id, true)}
            >
              基于此版本继续
            </button>
          </div>
        </div>
      )}

      <div className={styles.body}>
        <aside className={styles.chat} aria-label="对话">
          <div className={styles.chatScroll} ref={chatScrollRef} onScroll={handleChatScroll}>
            {turns.map((item) => {
              const liveRun = run && run.turn === item.turn ? run : null;
              const steps = liveRun ? liveRun.steps : item.steps;
              const status = liveRun ? liveRun.status : item.status;
              const running = status === "running";
              return (
                <Fragment key={item.turn}>
                  {item.user && (
                    <div className={styles.userMessage}>
                      <span className={styles.messageRole}>你</span>
                      <p className={styles.messageContent}>{item.user.content}</p>
                    </div>
                  )}
                  {steps.length > 0 && (
                    <div className={styles.stepsCard} role="status" aria-live="polite">
                      <div className={styles.stepsHead}>
                        {running ? (
                          <LoaderCircle size={14} className={styles.spin} aria-hidden="true" />
                        ) : (
                          <Sparkles size={14} aria-hidden="true" />
                        )}
                        <span>{running ? "正在生成…" : "本次生成步骤"}</span>
                      </div>
                      <div className={styles.stepsList}>
                        {steps.map((step, index) => (
                          <StepView key={`${step.kind}-${index}`} step={step} />
                        ))}
                      </div>
                    </div>
                  )}
                  {steps.length === 0 && running && (
                    <div className={styles.statusCard} role="status">
                      <LoaderCircle size={15} className={styles.spin} aria-hidden="true" />
                      <span>正在理解需求并调用模型…</span>
                    </div>
                  )}
                  {item.assistant && (
                    <div className={styles.assistantMessage}>
                      <span className={styles.messageRole}>Atom</span>
                      <MarkdownContent text={item.assistant.content} />
                    </div>
                  )}
                </Fragment>
              );
            })}
          </div>
          {!followingBottom && (
            <button type="button" className={styles.scrollToBottomButton} onClick={scrollToBottom}>
              <ChevronDown size={14} aria-hidden="true" />
              回到底部{isRunning ? "并跟随生成" : ""}
            </button>
          )}
          <div className={styles.composer}>
            <textarea
              ref={composerRef}
              className={styles.composerInput}
              rows={2}
              disabled={viewingHistorical || isRunning}
              value={prompt}
              onChange={(event) => {
                setPrompt(event.target.value);
                if (error) setError("");
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void send();
                }
              }}
              placeholder={
                viewingHistorical
                  ? "正在查看历史版本，请先点击「基于此版本继续」"
                  : isRunning
                    ? "正在生成中…点击右下角按钮可中断"
                    : "继续描述要修改的内容…"
              }
              aria-label="继续描述要修改的内容"
            />
            <div className={styles.composerFooter}>
              <span className={styles.composerError} role="status" aria-live="polite">
                {error}
              </span>
              {isRunning ? (
                <button
                  type="button"
                  className={styles.stopButton}
                  disabled={cancelling}
                  onClick={() => void stopRun()}
                  aria-label="停止生成"
                  title="停止生成"
                >
                  <Square size={13} fill="currentColor" aria-hidden="true" />
                </button>
              ) : (
                <button
                  type="button"
                  className={styles.sendButton}
                  disabled={viewingHistorical || !prompt.trim() || submitting}
                  onClick={() => void send()}
                  aria-label="发送修改需求"
                >
                  <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        </aside>

        <aside className={styles.filesPane} aria-label="文件">
          <div className={styles.filesHead}>
            <span>{diff ? "变更文件" : "文件"}</span>
            {isRunning && liveFiles && !diff && <span className={styles.filesLive}>实时</span>}
            <span className={styles.filesCount}>{diff ? diff.files.length : filePaths.length}</span>
          </div>
          <div className={styles.filesScroll}>
            {diff ? (
              diff.files.length === 0 ? (
                <p className={styles.diffEmptyFiles}>无文件变更</p>
              ) : (
                diff.files.map((file) => {
                  const active = selectedDiffFile === file.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      className={`${styles.diffFileRow} ${active ? styles.diffFileRowActive : ""}`}
                      aria-pressed={active}
                      title={file.path}
                      onClick={() => setSelectedDiffFile(file.path)}
                    >
                      <span className={`${styles.diffFileStatus} ${diffStatusClass(file.status)}`}>
                        {DIFF_STATUS_LABEL[file.status]}
                      </span>
                      <span className={styles.diffFilePath}>{file.path.replace(/^src\//, "")}</span>
                      <span className={styles.diffFileStats}>
                        {file.additions > 0 && <span className={styles.diffStatAdd}>+{file.additions}</span>}
                        {file.deletions > 0 && <span className={styles.diffStatDel}>−{file.deletions}</span>}
                      </span>
                    </button>
                  );
                })
              )
            ) : (
              <FileTree
                paths={filePaths}
                selectedPath={selectedFile}
                onSelect={(path) => {
                  setSelectedFile(path);
                  setPreviewingDraft(false);
                  setEditing(false);
                  setDraftErrors([]);
                }}
              />
            )}
          </div>
        </aside>

        <section
          className={styles.previewPane}
          aria-label={diff ? "版本变更对比" : selectedFile ? "文件详情" : "预览"}
        >
          {diff ? (
            <DiffViewer
              diff={diff}
              targetSeq={version?.seq ?? null}
              selectedPath={selectedDiffFile}
              onExit={exitDiff}
            />
          ) : previewingDraft && draftHtml ? (
            <>
              <div className={styles.previewBar}>
                <span className={styles.previewTitle}>预览 · 未保存的修改</span>
                <div className={styles.editActions}>
                  <button type="button" className={styles.secondaryButton} onClick={discardDraft}>
                    放弃
                  </button>
                  <button
                    type="button"
                    className={styles.primaryButton}
                    disabled={savingDraft}
                    onClick={() => void saveDraft()}
                  >
                    {savingDraft ? "保存中…" : "保存为版本"}
                  </button>
                </div>
              </div>
              {draftErrors.length > 0 && (
                <ul className={styles.draftErrors} role="alert">
                  {draftErrors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
              <iframe
                key="draft"
                srcDoc={draftHtml}
                title="草稿预览"
                className={styles.iframe}
                sandbox="allow-scripts allow-forms"
              />
            </>
          ) : !version && !selectedFile ? (
            <div className={styles.emptyPreview}>
              {isRunning ? (
                <>
                  <LoaderCircle size={20} className={styles.spin} aria-hidden="true" />
                  <p>正在生成第一个版本，请稍候…</p>
                </>
              ) : (
                <>
                  <p>还没有可用版本。</p>
                  <p className={styles.emptyPreviewHint}>
                    {run?.error ?? "在下方向模型描述你的需求后重试。"}
                  </p>
                </>
              )}
            </div>
          ) : selectedFile ? (
            <>
              <div className={styles.previewBar}>
                <span className={styles.previewTitle}>
                  <FileCode2 size={14} strokeWidth={1.8} aria-hidden="true" />
                  {selectedFile}
                  {draftFiles && draftFiles[selectedFile] !== displayFiles[selectedFile] ? "（已修改）" : ""}
                </span>
                <div className={styles.editActions}>
                  {editing ? (
                    <>
                      <button
                        type="button"
                        className={styles.secondaryButton}
                        onClick={() => {
                          setEditing(false);
                          setDraftErrors([]);
                        }}
                      >
                        取消编辑
                      </button>
                      <button type="button" className={styles.primaryButton} onClick={() => void previewDraft()}>
                        预览修改
                      </button>
                    </>
                  ) : (
                    <>
                      {!viewingHistorical && !isRunning && (
                        <button type="button" className={styles.primaryButton} onClick={startEditing}>
                          <Pencil size={12} aria-hidden="true" />
                          编辑
                        </button>
                      )}
                      <button type="button" className={styles.backToPreview} onClick={() => setSelectedFile(null)}>
                        返回预览
                      </button>
                    </>
                  )}
                </div>
              </div>
              {draftErrors.length > 0 && (
                <ul className={styles.draftErrors} role="alert">
                  {draftErrors.map((message) => (
                    <li key={message}>{message}</li>
                  ))}
                </ul>
              )}
              {editing && draftFiles && !isRunning ? (
                <CodeEditor
                  value={draftFiles[selectedFile] ?? ""}
                  filePath={selectedFile}
                  onPreview={() => void previewDraft()}
                  onChange={(value) => {
                    setDraftFiles((previous) => ({ ...(previous ?? files), [selectedFile]: value }));
                  }}
                />
              ) : (
                <div
                  className={`${styles.codeView} ${isRunning ? "" : styles.codeEditable}`}
                  tabIndex={isRunning ? -1 : 0}
                  role={isRunning ? undefined : "button"}
                  title={isRunning ? "生成中，实时只读" : "点击编辑代码"}
                  aria-label={isRunning ? `${selectedFile} 内容，生成中只读` : `${selectedFile} 内容，点击编辑`}
                  onClick={isRunning ? undefined : startEditing}
                  onKeyDown={
                    isRunning
                      ? undefined
                      : (event) => {
                          if (event.key === "Enter") startEditing();
                        }
                  }
                >
                  <pre className={styles.viewHighlight} aria-hidden="true">
                    <code
                      dangerouslySetInnerHTML={{
                        __html: `${highlightToHtml(displayFiles[selectedFile] ?? "", selectedFile)}\n`,
                      }}
                    />
                  </pre>
                </div>
              )}
            </>
          ) : version ? (
            <>
              <div className={styles.previewBar}>
                <span className={styles.previewTitle}>预览 · {version.name}</span>
                <div className={styles.editActions}>
                  {draftFiles && (
                    <button type="button" className={styles.secondaryButton} onClick={() => void previewDraft()}>
                      预览未保存的修改
                    </button>
                  )}
                  <span className={styles.previewUrl}>/preview/{version.id}</span>
                </div>
              </div>
              <iframe
                key={version.id}
                src={`/preview/${version.id}`}
                title="应用预览"
                className={styles.iframe}
                sandbox="allow-scripts allow-forms"
              />
            </>
          ) : null}
        </section>
      </div>
    </div>
  );
}
