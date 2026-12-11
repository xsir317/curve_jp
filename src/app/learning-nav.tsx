import Link from "next/link";

export type LearningNavScreen = "today" | "progress" | "media" | "settings" | "starter" | "starter-review" | "katakana" | "regular";

const learningLinks = [
  ["/", "今日", "today"],
  ["/progress", "进度", "progress"],
  ["/media", "影视推荐", "media"],
] as const;

export function LearningNav({ screen, placement }: { screen: LearningNavScreen; placement: "desktop" | "mobile" }) {
  return (
    <nav className={`learning-nav learning-nav-${placement}`} aria-label="学习导航">
      {learningLinks.map(([href, label, id]) => (
        <Link href={href} key={href} aria-current={screen === id ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
