"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { ArrowLeft, ArrowUp, ChevronDown, ChevronRight, ExternalLink, FileCode2, FileText, FolderClosed, FolderOpen, Sparkles } from "lucide-react";
import styles from "./project-workbench.module.css";

interface WorkbenchMessage {
  id: string;
  role: string;
  content: string;
  createdAt: string;
}

interface Props {
  project: { id: string; name: string };
  version: { id: string; seq: number; name: string };
  highlightedFiles: Record<string, string>;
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

export function ProjectWorkbench({ project, version, highlightedFiles, messages }: Props) {
  const previewUrl = `/preview/${version.id}`;
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [selectedFile, setSelectedFile] = useState<string | null>(null);
  const filePaths = Object.keys(highlightedFiles).sort();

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
          <span className={styles.versionBadge}>v{version.seq}</span>
        </div>
        <a href={previewUrl} target="_blank" rel="noreferrer" className={styles.openLink}>
          新窗口打开预览
          <ExternalLink size={14} strokeWidth={1.8} aria-hidden="true" />
        </a>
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
            <div className={styles.statusCard} role="status">
              <Sparkles size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>已用内置模板生成 v{version.seq}，模型接入后这里会显示生成步骤。</span>
            </div>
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
            <FileTree paths={filePaths} selectedPath={selectedFile} onSelect={setSelectedFile} />
          </div>
        </aside>

        <section className={styles.previewPane} aria-label={selectedFile ? "文件详情" : "预览"}>
          {selectedFile ? (
            <>
              <div className={styles.previewBar}>
                <span className={styles.previewTitle}>
                  <FileCode2 size={14} strokeWidth={1.8} aria-hidden="true" />
                  {selectedFile}
                </span>
                <button type="button" className={styles.backToPreview} onClick={() => setSelectedFile(null)}>
                  返回预览
                </button>
              </div>
              <div
                className={styles.codeView}
                tabIndex={0}
                aria-label={`${selectedFile} 内容`}
                dangerouslySetInnerHTML={{ __html: highlightedFiles[selectedFile] ?? "" }}
              />
            </>
          ) : (
            <>
              <div className={styles.previewBar}>
                <span className={styles.previewTitle}>预览 · {version.name}</span>
                <span className={styles.previewUrl}>{previewUrl}</span>
              </div>
              <iframe
                key={version.id}
                src={previewUrl}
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
