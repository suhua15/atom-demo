import { useState } from "react";
import { FeatureCard } from "./components/index.ts";
import styles from "./App.module.css";
import "./styles.css";

export default function App() {
  const [count, setCount] = useState(0);

  return (
    <main className={styles.page}>
      <header className={styles.header}>
        <span className={styles.badge}>Scaffold Demo</span>
        <h1 className={styles.title}>运行时编译预览</h1>
        <p className={styles.subtitle}>
          index.html 固定不变，Agent 只写 src 下的 TSX 与 CSS 业务代码。
        </p>
      </header>

      <section className={styles.grid}>
        <FeatureCard title="Importmap" desc="react / react-dom 直接映射到 esm.sh，无需打包。" />
        <FeatureCard title="Babel Standalone" desc="浏览器内把 TSX 编译成 ES Module。" />
        <FeatureCard title="Blob URL Loader" desc="相对路径 import 递归编译并重写成 Blob URL。" />
      </section>

      <section className={styles.counter}>
        <span>交互验证：点击次数</span>
        <strong className={styles.count}>{count}</strong>
        <button className={styles.button} onClick={() => setCount((value) => value + 1)}>
          点我 +1
        </button>
      </section>
    </main>
  );
}
