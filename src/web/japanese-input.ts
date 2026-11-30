import { toKana } from "wanakana";

type EnterEvent = Pick<KeyboardEvent, "key" | "isComposing" | "keyCode">;

type JapaneseInputOptions = {
  form: HTMLFormElement;
  input: HTMLInputElement;
  preview: Pick<HTMLElement, "textContent">;
  onSubmit: (answer: { raw: string; kana: string }) => void;
};

export function isImeEnter(event: EnterEvent, composing: boolean): boolean {
  return event.key === "Enter" && (composing || event.isComposing || event.keyCode === 229);
}

export function transliterateJapaneseInput(value: string, preview = false): string {
  return value.replace(/[a-z][a-z'-]*/gi, (romaji: string, offset: number) => {
    return toKana(romaji.toLowerCase(), { IMEMode: preview && offset + romaji.length === value.length });
  });
}

export function bindJapaneseInput({ form, input, preview, onSubmit }: JapaneseInputOptions): () => void {
  let composing = false;
  let submissionGuard: ReturnType<typeof setTimeout> | undefined;

  function renderPreview(event?: Event) {
    const composingInput = event && "isComposing" in event && event.isComposing;
    preview.textContent = composing || composingInput ? "" : transliterateJapaneseInput(input.value, true);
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

    onSubmit({ raw, kana: transliterateJapaneseInput(raw.trim()) });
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
