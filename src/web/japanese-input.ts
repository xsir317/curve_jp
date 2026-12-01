import { toKatakana } from "wanakana";
import { transliterateJapaneseInput } from "../domain/japanese-input.ts";

type EnterEvent = Pick<KeyboardEvent, "key" | "isComposing" | "keyCode">;

type JapaneseInputOptions = {
  form: HTMLFormElement;
  input: HTMLInputElement;
  preview: Pick<HTMLElement, "textContent">;
  script?: "katakana";
  onSubmit: (answer: { raw: string; kana: string }) => void;
};

export function isImeEnter(event: EnterEvent, composing: boolean): boolean {
  return event.key === "Enter" && (composing || event.isComposing || event.keyCode === 229);
}

export function bindJapaneseInput({ form, input, preview, script, onSubmit }: JapaneseInputOptions): () => void {
  let composing = false;
  let submissionGuard: ReturnType<typeof setTimeout> | undefined;

  function kana(value: string, editing = false) {
    const transliterated = transliterateJapaneseInput(value, editing);
    return script === "katakana" ? toKatakana(transliterated, { passRomaji: true }) : transliterated;
  }

  function renderPreview(event?: Event) {
    const composingInput = event && "isComposing" in event && event.isComposing;
    preview.textContent = composing || composingInput ? "" : kana(input.value, true);
  }

  function blockSubmitForInteraction() {
    // Keep the IME's key event intact and ignore any form submit it triggers in this turn.
    clearTimeout(submissionGuard);
    submissionGuard = setTimeout(() => {
      submissionGuard = undefined;
    }, 0);
  }

  function startComposition() {
    composing = true;
    renderPreview();
  }

  function endComposition() {
    composing = false;
    blockSubmitForInteraction();
    renderPreview();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (isImeEnter(event, composing)) {
      blockSubmitForInteraction();
    } else if (event.key === "Enter" && event.repeat) {
      event.preventDefault();
    }
  }

  function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    const raw = input.value;
    if (composing || submissionGuard !== undefined || !raw.trim()) return;

    onSubmit({ raw, kana: kana(raw.trim()) });
    renderPreview();
  }

  input.addEventListener("compositionstart", startComposition);
  input.addEventListener("compositionend", endComposition);
  input.addEventListener("input", renderPreview);
  form.addEventListener("keydown", onKeyDown);
  form.addEventListener("submit", handleSubmit);
  renderPreview();

  return () => {
    clearTimeout(submissionGuard);
    input.removeEventListener("compositionstart", startComposition);
    input.removeEventListener("compositionend", endComposition);
    input.removeEventListener("input", renderPreview);
    form.removeEventListener("keydown", onKeyDown);
    form.removeEventListener("submit", handleSubmit);
  };
}
