import Link from "next/link";

export function OutsideInputReminder() {
  return <p className="muted">Curve 帮你记忆和巩固。要听懂、读懂日语，还需要多接触真实日语内容。{" "}
    <Link href="/media">看看日语影视推荐</Link>
  </p>;
}
