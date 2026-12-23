"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import hljs from "highlight.js/lib/core";
import typescript from "highlight.js/lib/languages/typescript";
import cssLang from "highlight.js/lib/languages/css";
import {
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ExternalLink,
  FileCode2,
  FileText,
  FolderClosed,
  FolderOpen,
  LoaderCircle,
  Pencil,
  Sparkles,
  XCircle,
} from "lucide-react";
import { normalizeSteps, type RunStep } from "@/lib/agent/steps";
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

interface WorkbenchMessage {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}

interface RunView {
  id: string;
  status: string;
  steps: RunStep[];
  error: string | null;
}

interface Props {
  project: { id: string; name: string };
  version: { id: string; seq: number; name: string } | null;
  files: Record<string, string>;
  run: RunView | null;
  messages: WorkbenchMessage[];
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

export function ProjectWorkbench({ project, version, files, run: initialRun, messages }: Props) {
  const previewUrl = version ? `/preview/${version.id}` : null;
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const [run, setRun] = useState<RunView | null>(initialRun);
  const [draftFiles, setDraftFiles] = useState<Record<string, string> | null>(null);
  const [editing, setEditing] = useState(false);
  const [draftHtml, setDraftHtml] = useState<string | null>(null);
  const [previewingDraft, setPreviewingDraft] = useState(false);
  const [draftErrors, setDraftErrors] = useState<string[]>([]);
  const [savingDraft, setSavingDraft] = useState(false);
  const filePaths = Object.keys(files).sort();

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
  const isRunning = run?.status === "running";

  useEffect(() => {
    setRun(initialRun);
  }, [initialRun]);

  useEffect(() => {
    setSelectedFile(null);
  }, [version?.id]);

  useEffect(() => {
    if (!run || run.status !== "running") return;
    const runId = run.id;
    let active = true;
    const timer = setInterval(async () => {
      try {
        const response = await fetch(`/api/runs/${runId}`);
        if (!response.ok) return;
        const data: unknown = await response.json();
        if (!active || !data || typeof data !== "object") return;
        if (!("id" in data) || !("status" in data) || typeof data.status !== "string") return;
        const steps = normalizeSteps("steps" in data ? data.steps : []);
        const nextError = "error" in data && typeof data.error === "string" ? data.error : null;
        setRun({ id: runId, status: data.status, steps, error: nextError });
        if (data.status !== "running") {
          clearInterval(timer);
          router.refresh();
        }
      } catch {
        // 轮询失败下一轮继续
      }
    }, 1000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [run?.id, run?.status, router]);

  async function send() {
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
          <span className={styles.versionBadge}>{version ? `v${version.seq}` : isRunning ? "生成中" : "未生成"}</span>
        </div>
        {previewUrl && (
          <a href={previewUrl} target="_blank" rel="noreferrer" className={styles.openLink}>
            新窗口打开预览
            <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
          </a>
        )}
      </header>

      <div className={styles.body}>
        <aside className={styles.chat} aria-label="对话">
          <div className={styles.chatScroll}>
            {messages.map((message) => (
              <div
                key={message.id}
                className={message.role === "user" ? styles.userMessage : styles.assistantMessage}
              >
                <span className={styles.messageRole}>{message.role === "user" ? "你" : "Atom"}</span>
                <p className={styles.messageContent}>{message.content}</p>
              </div>
            ))}
            {run && run.steps.length > 0 && (
              <div className={styles.stepsCard} role="status" aria-live="polite">
                <div className={styles.stepsHead}>
                  {isRunning ? (
                    <LoaderCircle size={14} className={styles.spin} aria-hidden="true" />
                  ) : (
                    <Sparkles size={14} aria-hidden="true" />
                  )}
                  <span>{isRunning ? "正在生成…" : "本次生成步骤"}</span>
                </div>
                <ul className={styles.stepsList}>
                  {run.steps.map((step, index) => (
                    <li key={`${step.kind}-${index}`} className={styles.stepItem}>
                      {step.status === "error" ? (
                        <XCircle size={13} className={styles.stepErrorIcon} aria-hidden="true" />
                      ) : (
                        <CheckCircle2 size={13} className={styles.stepOkIcon} aria-hidden="true" />
                      )}
                      <div className={styles.stepBody}>
                        <span className={styles.stepTitle}>{step.title}</span>
                        {step.detail && <span className={styles.stepDetail}>{step.detail}</span>}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {run && run.steps.length === 0 && isRunning && (
              <div className={styles.statusCard} role="status">
                <LoaderCircle size={15} className={styles.spin} aria-hidden="true" />
                <span>正在理解需求并调用模型…</span>
              </div>
            )}
          </div>
          <div className={styles.composer}>
            <textarea
              className={styles.composerInput}
              rows={2}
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
              placeholder="继续描述要修改的内容…"
              aria-label="继续描述要修改的内容"
            />
            <div className={styles.composerFooter}>
              <span className={styles.composerError} role="status" aria-live="polite">
                {error}
              </span>
              <button
                type="button"
                className={styles.sendButton}
                disabled={!prompt.trim() || submitting}
                onClick={() => void send()}
                aria-label="发送修改需求"
              >
                <ArrowUp size={16} strokeWidth={2.2} aria-hidden="true" />
              </button>
            </div>
          </div>
        </aside>

        <aside className={styles.filesPane} aria-label="文件">
          <div className={styles.filesHead}>
            <span>文件</span>
            <span className={styles.filesCount}>{filePaths.length}</span>
          </div>
          <div className={styles.filesScroll}>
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
          </div>
        </aside>

        <section className={styles.previewPane} aria-label={selectedFile ? "文件详情" : "预览"}>
          {previewingDraft && draftHtml ? (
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
          ) : !version ? (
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
                  {draftFiles && draftFiles[selectedFile] !== files[selectedFile] ? "（已修改）" : ""}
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
                      <button type="button" className={styles.primaryButton} onClick={startEditing}>
                        <Pencil size={12} aria-hidden="true" />
                        编辑
                      </button>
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
              {editing && draftFiles ? (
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
                  className={`${styles.codeView} ${styles.codeEditable}`}
                  tabIndex={0}
                  role="button"
                  title="点击编辑代码"
                  aria-label={`${selectedFile} 内容，点击编辑`}
                  onClick={startEditing}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") startEditing();
                  }}
                >
                  <pre className={styles.viewHighlight} aria-hidden="true">
                    <code
                      dangerouslySetInnerHTML={{
                        __html: `${highlightToHtml(files[selectedFile] ?? "", selectedFile)}\n`,
                      }}
                    />
                  </pre>
                </div>
              )}
            </>
          ) : (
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
          )}
        </section>
      </div>
    </div>
  );
}
