export type StudyShortcutTarget = {
  tagName?: string;
  isContentEditable?: boolean;
};

export type StudyShortcutEvent = {
  key: string;
  altKey: boolean;
  ctrlKey: boolean;
  metaKey: boolean;
  repeat: boolean;
  isComposing?: boolean;
  keyCode?: number;
  target?: StudyShortcutTarget | EventTarget | null;
};

export type StudyShortcutState = {
  canAdvance: boolean;
  optionCount: number;
  canReplayAudio: boolean;
};

export type StudyShortcutAction =
  | { type: "advance" }
  | { type: "choice"; index: number }
  | { type: "replay" };

const TEXT_INPUT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const ENTER_INTERACTIVE_TAGS = new Set(["BUTTON", "A", "SUMMARY", "INPUT", "TEXTAREA", "SELECT"]);

export function focusDesktopStudyAnswer(
  field: Pick<HTMLInputElement, "disabled" | "focus" | "isConnected" | "readOnly"> | null,
  desktop = window.matchMedia("(hover: hover) and (pointer: fine)").matches,
): boolean {
  if (!desktop || !field?.isConnected || field.readOnly || field.disabled) return false;
  field.focus();
  return true;
}

function targetInfo(target: StudyShortcutEvent["target"]): StudyShortcutTarget {
  if (!target || typeof target !== "object") return {};
  return {
    tagName: "tagName" in target && typeof target.tagName === "string" ? target.tagName.toUpperCase() : undefined,
    isContentEditable: "isContentEditable" in target ? Boolean(target.isContentEditable) : false,
  };
}

export function resolveStudyShortcut(
  event: StudyShortcutEvent,
  state: StudyShortcutState,
): StudyShortcutAction | null {
  if (event.repeat || event.altKey || event.ctrlKey || event.metaKey || event.isComposing || event.keyCode === 229) {
    return null;
  }

  const { tagName, isContentEditable } = targetInfo(event.target);
  if (isContentEditable || (tagName && TEXT_INPUT_TAGS.has(tagName))) {
    return null;
  }

  if (event.key === "Enter") {
    if (!state.canAdvance || (tagName && ENTER_INTERACTIVE_TAGS.has(tagName))) return null;
    return { type: "advance" };
  }

  if (state.optionCount > 0 && /^[1-4]$/u.test(event.key)) {
    const index = Number(event.key) - 1;
    if (index < state.optionCount) return { type: "choice", index };
  }

  if (state.canReplayAudio && (event.key === "r" || event.key === "R")) {
    return { type: "replay" };
  }

  return null;
}

export function triggerPrimaryAudioReplay(container: ParentNode | null = typeof document !== "undefined" ? document : null): boolean {
  if (!container) return false;
  const button = container.querySelector<HTMLButtonElement>('button[data-primary-audio="true"]');
  if (!button || button.disabled) return false;
  button.click();
  return true;
}
