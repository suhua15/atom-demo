"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUp,
  AudioLines,
  Check,
  ChevronDown,
  ChevronRight,
  Compass,
  FolderClosed,
  LayoutTemplate,
  Plus,
} from "lucide-react";
import styles from "./home-workbench.module.css";

interface ProjectSummary {
  id: string;
  name: string;
}

const DOCK_TABS = [
  { label: "发现", icon: Compass },
  { label: "项目", icon: FolderClosed },
  { label: "模板", icon: LayoutTemplate },
] as const;

const DISCOVER_ITEMS = [
  { title: "产品发布页", desc: "单页落地页，含特性介绍与行动按钮", prompt: "做一个产品发布落地页，包含主视觉、三个核心特性、用户评价和行动按钮。" },
  { title: "个人作品集", desc: "作品网格与详情弹层", prompt: "做一个个人作品集页面，用网格展示作品并支持按标签筛选。" },
  { title: "在线记账本", desc: "记录收支并汇总月度数据", prompt: "做一个记账本应用，可以新增收支记录并汇总本月数据。" },
];

const TEMPLATE_ITEMS = [
  { title: "空白应用", desc: "从最小 React 页面开始", prompt: "创建一个带标题和按钮的最小 React 页面。" },
  { title: "待办清单", desc: "增删改查与本地状态", prompt: "做一个待办清单应用，支持新增、完成与删除事项。" },
];

function SceneIllustration() {
  return (
    <svg
      className={styles.illustration}
      viewBox="0 0 320 140"
      role="img"
      aria-label="暖色调的小屋插画"
    >
      <ellipse cx="160" cy="122" rx="132" ry="12" fill="#e9e4da" />
      <ellipse cx="160" cy="120" rx="96" ry="7" fill="#dcd4c6" opacity="0.7" />
      {/* tree */}
      <rect x="52" y="98" width="7" height="18" rx="3" fill="#9a6b45" />
      <path d="M55.5 30 L78 68 H33 Z" fill="#5f8f6b" />
      <path d="M55.5 50 L84 96 H27 Z" fill="#4f7f5d" />
      <circle cx="50" cy="60" r="2.4" fill="#f2c14e" />
      <circle cx="63" cy="78" r="2.4" fill="#f2c14e" />
      <circle cx="44" cy="88" r="2.4" fill="#e2574c" />
      {/* house body */}
      <rect x="108" y="62" width="104" height="58" rx="8" fill="#f4e4cf" />
      <rect x="108" y="62" width="104" height="58" rx="8" fill="none" stroke="#d9bfa0" strokeWidth="2" />
      {/* roof */}
      <path d="M100 66 L160 30 L220 66 Z" fill="#c9744d" />
      <path d="M100 66 L160 30 L220 66" fill="none" stroke="#a8563a" strokeWidth="3" strokeLinejoin="round" />
      <path d="M160 30 V22" stroke="#a8563a" strokeWidth="3" strokeLinecap="round" />
      <circle cx="160" cy="20" r="5" fill="#e2574c" />
      {/* door */}
      <rect x="148" y="88" width="26" height="32" rx="13" fill="#7a5a3e" />
      <circle cx="167" cy="104" r="2.4" fill="#f2c14e" />
      {/* windows */}
      <rect x="120" y="78" width="20" height="18" rx="4" fill="#f7d27a" stroke="#c9744d" strokeWidth="2" />
      <path d="M130 78 V96 M120 87 H140" stroke="#c9744d" strokeWidth="1.6" />
      <rect x="180" y="78" width="20" height="18" rx="4" fill="#f7d27a" stroke="#c9744d" strokeWidth="2" />
      <path d="M190 78 V96 M180 87 H200" stroke="#c9744d" strokeWidth="1.6" />
      {/* awning */}
      <path d="M104 96 H216 L206 108 H114 Z" fill="#e2574c" />
      <path d="M118 96 L128 108 M134 96 L144 108 M150 96 L160 108 M166 96 L176 108 M182 96 L192 108 M198 96 L208 108" stroke="#f4e4cf" strokeWidth="3" />
      {/* gingerbread figure right */}
      <circle cx="250" cy="82" r="10" fill="#b97a4e" />
      <rect x="243" y="92" width="14" height="20" rx="6" fill="#b97a4e" />
      <circle cx="246" cy="80" r="1.6" fill="#3d2a1d" />
      <circle cx="254" cy="80" r="1.6" fill="#3d2a1d" />
      <path d="M243 98 L233 104 M257 98 L267 104" stroke="#b97a4e" strokeWidth="5" strokeLinecap="round" />
      <path d="M247 112 V124 M253 112 V124" stroke="#b97a4e" strokeWidth="5" strokeLinecap="round" />
      {/* snow dots */}
      <circle cx="88" cy="42" r="2" fill="#ffffff" opacity="0.9" />
      <circle cx="232" cy="46" r="2" fill="#ffffff" opacity="0.9" />
      <circle cx="272" cy="66" r="1.6" fill="#ffffff" opacity="0.9" />
      <circle cx="30" cy="60" r="1.6" fill="#ffffff" opacity="0.9" />
    </svg>
  );
}

export function HomeWorkbench() {
  const [prompt, setPrompt] = useState("");
  const [mode, setMode] = useState<"build" | "plan">("build");
  const [modeOpen, setModeOpen] = useState(false);
  const [tab, setTab] = useState<(typeof DOCK_TABS)[number]["label"]>("发现");
  const [panelOpen, setPanelOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [projects, setProjects] = useState<ProjectSummary[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const modeRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/projects")
      .then((response) => (response.ok ? response.json() : null))
      .then((data: unknown) => {
        if (cancelled || !data || typeof data !== "object" || !("projects" in data)) return;
        const list = data.projects;
        if (Array.isArray(list)) {
          const valid = list.filter(
            (item): item is ProjectSummary =>
              typeof item === "object" &&
              item !== null &&
              "id" in item &&
              typeof item.id === "string" &&
              "name" in item &&
              typeof item.name === "string",
          );
          setProjects(valid);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [prompt]);

  useEffect(() => {
    if (!modeOpen) return;
    const onPointerDown = (event: MouseEvent) => {
      if (!modeRef.current?.contains(event.target as Node)) setModeOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setModeOpen(false);
    };
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [modeOpen]);

  const canSubmit = prompt.trim().length > 0 && !submitting;

  async function submit() {
    if (!canSubmit) return;
    setSubmitting(true);
    setNotice("");
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
      });
      const data: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const message =
          data && typeof data === "object" && "error" in data && typeof data.error === "string"
            ? data.error
            : "创建项目失败，请重试";
        setNotice(message);
        return;
      }
      if (data && typeof data === "object" && "projectId" in data && typeof data.projectId === "string") {
        router.push(`/project/${data.projectId}`);
        return;
      }
      setNotice("创建项目失败，请重试");
    } catch {
      setNotice("网络错误，无法创建项目");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className={styles.page}>
      <aside className={styles.sidebar} aria-label="项目导航">
        <Link href="/" className={styles.brand}>
          <span className={styles.brandMark} aria-hidden="true" />
          Atoms
        </Link>
        <nav className={styles.sideNav} aria-label="主导航">
          <Link href="/" className={styles.sideNavItem} aria-current="page">
            <Compass size={15} strokeWidth={1.8} aria-hidden="true" />
            首页
          </Link>
        </nav>
        <div className={styles.sideSection}>
          <span className={styles.sideSectionLabel}>项目</span>
          {projects.length === 0 ? (
            <p className={styles.sideEmpty}>还没有项目。发送一条需求即可创建第一个项目。</p>
          ) : (
            <ul className={styles.projectList}>
              {projects.map((project) => (
                <li key={project.id}>
                  <Link href={`/project/${project.id}`} className={styles.projectItem}>
                    <FolderClosed size={15} strokeWidth={1.8} aria-hidden="true" />
                    <span>{project.name}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </aside>

      <div className={styles.mainColumn}>
      <main className={styles.main}>
        <section className={styles.hero}>
          <SceneIllustration />
          <div className={styles.captionRow}>
            <span className={styles.caption}>灵感小屋</span>
            <button
              type="button"
              className={styles.captionButton}
              onClick={() =>
                setPrompt(DISCOVER_ITEMS[0].prompt)
              }
            >
              打开示例
              <ArrowRight size={13} aria-hidden="true" />
            </button>
          </div>

          <h1 className={styles.heading}>你想创造什么，访客？</h1>

          <div className={styles.composerShell}>
            <div className={styles.composerCard}>
              <textarea
                ref={textareaRef}
                className={styles.textarea}
                rows={2}
                value={prompt}
                onChange={(event) => {
                  setPrompt(event.target.value);
                  if (notice) setNotice("");
                }}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
                    event.preventDefault();
                    submit();
                  }
                }}
                placeholder="请描述你想构建的 Web 应用。"
                aria-label="描述你想构建的 Web 应用"
              />
              <div className={styles.composerFooter}>
                <button type="button" className={styles.iconButton} aria-label="添加附件">
                  <Plus size={19} strokeWidth={1.8} aria-hidden="true" />
                </button>
                <div className={styles.footerRight}>
                  <div className={styles.modeWrap} ref={modeRef}>
                    <button
                      type="button"
                      className={styles.modeButton}
                      aria-haspopup="menu"
                      aria-expanded={modeOpen}
                      onClick={() => setModeOpen((open) => !open)}
                    >
                      {mode === "build" ? "构建" : "计划"}
                      <ChevronDown size={14} aria-hidden="true" />
                    </button>
                    {modeOpen && (
                      <div className={styles.modeMenu} role="menu">
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={mode === "build"}
                          className={styles.modeItem}
                          onClick={() => {
                            setMode("build");
                            setModeOpen(false);
                          }}
                        >
                          <span>
                            <strong>构建</strong>
                            <small>直接生成可预览版本</small>
                          </span>
                          {mode === "build" && <Check size={15} aria-hidden="true" />}
                        </button>
                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={mode === "plan"}
                          className={styles.modeItem}
                          onClick={() => {
                            setMode("plan");
                            setModeOpen(false);
                          }}
                        >
                          <span>
                            <strong>计划</strong>
                            <small>先梳理范围再生成</small>
                          </span>
                          {mode === "plan" && <Check size={15} aria-hidden="true" />}
                        </button>
                      </div>
                    )}
                  </div>
                  <button type="button" className={styles.iconButton} aria-label="语音输入">
                    <AudioLines size={18} strokeWidth={1.8} aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className={styles.sendButton}
                    disabled={!canSubmit}
                    onClick={submit}
                    aria-label="发送需求"
                  >
                    <ArrowUp size={18} strokeWidth={2.2} aria-hidden="true" />
                  </button>
                </div>
              </div>
            </div>
          </div>

          <p className={styles.notice} role="status" aria-live="polite">
            {notice}
          </p>
        </section>
      </main>
      </div>

      {panelOpen && (
        <section className={styles.dockPanel} aria-label={`${tab}内容`}>
          {tab === "项目" ? (
            <p className={styles.dockEmpty}>还没有项目。在上方输入需求即可创建第一个项目。</p>
          ) : (
            <ul className={styles.dockList}>
              {(tab === "发现" ? DISCOVER_ITEMS : TEMPLATE_ITEMS).map((item) => (
                <li key={item.title}>
                  <button
                    type="button"
                    className={styles.dockItem}
                    onClick={() => {
                      setPrompt(item.prompt);
                      setPanelOpen(false);
                      textareaRef.current?.focus();
                    }}
                  >
                    <strong>{item.title}</strong>
                    <span>{item.desc}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      <nav className={styles.dock} aria-label="探索">
        <div className={styles.dockTabs}>
          {DOCK_TABS.map(({ label, icon: Icon }) => (
            <button
              key={label}
              type="button"
              className={styles.dockTab}
              aria-current={tab === label ? "page" : undefined}
              onClick={() => {
                if (tab === label && panelOpen) {
                  setPanelOpen(false);
                } else {
                  setTab(label);
                  setPanelOpen(true);
                }
              }}
            >
              <Icon size={15} strokeWidth={1.8} aria-hidden="true" />
              {label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className={styles.dockAll}
          aria-expanded={panelOpen}
          onClick={() => setPanelOpen((open) => !open)}
        >
          查看全部
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </nav>
    </div>
  );
}
