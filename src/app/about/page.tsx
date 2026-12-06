import type { Metadata } from "next";
import Link from "next/link";
import { BrandMark } from "../brand-mark.tsx";

export const metadata: Metadata = {
  title: "关于 Curve",
  description: "Curve 日语课程的编写、参考资料与许可。",
};

export default function AboutPage() {
  return (
    <div className="app-shell">
      <header className="top-bar">
        <Link className="brand" href="/" aria-label="Curve 今日"><BrandMark /></Link>
      </header>
      <main className="dashboard">
        <header className="dashboard-title"><h1>关于 Curve</h1></header>
        <section id="course-sources" className="panel stack" aria-labelledby="course-sources-heading">
          <h2 id="course-sources-heading">课程来源与许可</h2>
          <p>
            N5 到 N1 的词形、读音、句型和分级参考 <a className="kana-nav-link" href="https://github.com/evanclan/OpenJLPT/blob/0d1d3410bec90bd4098a7c72de820543cb4f707c/NOTICE.md">OpenJLPT 0.3.0</a>。
            感谢 OpenJLPT 贡献者，以及提供词汇和汉字分级参考的 <a className="kana-nav-link" href="https://www.tanos.co.uk/jlpt/">Jonathan Waller</a>。
          </p>
          <p>
            OpenJLPT 用 James William Breen 和 <a className="kana-nav-link" href="https://www.edrdg.org/edrdg/licence.html">EDRDG</a> 的 JMdict、KANJIDIC2 核对词形和读音，
            并使用 <a className="kana-nav-link" href="https://tatoeba.org/">Tatoeba</a> 提供的上游词汇例句。
            N5 部分词中读音的切分参考 Doublevil 与贡献者的 <a className="kana-nav-link" href="https://github.com/Doublevil/JmdictFurigana">JmdictFurigana</a>。
          </p>
          <p>
            Curve 核对读音、拆分用法，并按教学目标调整课次和优先级。课内中文讲解、例句、短文和练习由 Curve 编写。
            派生索引沿用 <a className="kana-nav-link" href="https://creativecommons.org/licenses/by-sa/4.0/deed.zh-hans">CC BY-SA 4.0</a>。
          </p>
          <p>
            课程安排参考社区分级和官方样题。各级能力要求与题型可查阅 <a className="kana-nav-link" href="https://www.jpf.go.jp/j/project/japanese/test/">国际交流基金的 JLPT 说明</a>。
          </p>
        </section>
      </main>
    </div>
  );
}
