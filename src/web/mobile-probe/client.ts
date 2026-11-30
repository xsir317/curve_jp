import { bindJapaneseInput } from "../japanese-input.ts";

const form = document.querySelector<HTMLFormElement>("#answer-form")!;
const input = document.querySelector<HTMLInputElement>("#answer")!;
const preview = document.querySelector<HTMLOutputElement>("#preview")!;
const submission = document.querySelector<HTMLElement>("#submission")!;
const events = document.querySelector<HTMLElement>("#events")!;
const audio = document.querySelector<HTMLAudioElement>("#sample")!;
const audioStatus = document.querySelector<HTMLElement>("#audio-status")!;
const slow = document.querySelector<HTMLButtonElement>("#slow")!;

const log: string[] = [];
function record(message: string) {
  log.push(`${new Date().toLocaleTimeString()} ${message}`);
  if (log.length > 45) log.shift();
  events.textContent = log.join("\n");
  events.scrollTop = events.scrollHeight;
}

let submitCount = 0;
bindJapaneseInput({ form, input, preview, onSubmit({ kana }) {
  submitCount += 1;
  submission.textContent = `已提交 ${submitCount} 次 · ${kana}`;
  record(`答题提交 ${submitCount}`);
} });

for (const type of ["compositionstart", "compositionupdate", "compositionend"]) {
  input.addEventListener(type, () => record(type));
}
input.addEventListener("keydown", (event) => {
  if (event.key === "Enter" || event.keyCode === 229) {
    record(`keydown ${event.key} · composing=${event.isComposing} · code=${event.keyCode}`);
  }
});
input.addEventListener("input", (event: Event) => {
  const inputEvent = event as InputEvent;
  record(`input ${inputEvent.inputType ?? ""} · composing=${inputEvent.isComposing}`);
});

let clipIndex = 0;
let playbackRate = 1;
let playRequest = 0;

async function play(label: string, restart = true) {
  const request = ++playRequest;
  const clip = clipIndex + 1;
  const rate = playbackRate;
  try {
    if (restart && audio.readyState > 0) audio.currentTime = 0;
    audio.playbackRate = rate;
    await audio.play();
    record(`${label} · 音频 ${clip} · ${rate}× · 播放成功`);
    if (request === playRequest) audioStatus.textContent = `已播放音频 ${clip} · ${rate} 倍速`;
  } catch (error) {
    const reason = error instanceof Error ? error.name : "未知错误";
    record(`${label} · 音频 ${clip} · ${reason}`);
    if (request === playRequest) audioStatus.textContent = `播放未开始（${reason}），可以点播放重试。`;
  }
}

document.querySelector("#play")!.addEventListener("click", () => void play("点击播放"));
slow.addEventListener("click", () => {
  playbackRate = playbackRate === 1 ? 0.75 : 1;
  slow.setAttribute("aria-pressed", String(playbackRate !== 1));
  void play("调整倍速");
});
document.querySelector("#next")!.addEventListener("click", () => {
  clipIndex = 1 - clipIndex;
  audio.src = clipIndex === 0 ? "/audio/short.mp3" : "/audio/long.mp3";
  void play("切换音频", false);
});
document.addEventListener("visibilitychange", () => record(`页面 ${document.visibilityState}`));
void play("页面启动", false);
