// Messages shown in the camera window, in its shape: what is wrong with the
// camera while it is not working, or a short notice that goes away by itself.
export interface Message {
  title: string;
  hint?: string;
  actions?: { label: string; action: () => void }[];
}

const box = document.getElementById("status") as HTMLDivElement;
let cameraMessage: Message | null = null;
let noticeTimer: ReturnType<typeof setTimeout> | undefined;

function render(message: Message | null): void {
  clearTimeout(noticeTimer);
  box.hidden = !message;
  box.replaceChildren();
  if (!message) return;
  const title = document.createElement("strong");
  title.textContent = message.title;
  box.append(title);
  if (message.hint) {
    const hint = document.createElement("span");
    hint.className = "hint";
    hint.textContent = message.hint;
    box.append(hint);
  }
  for (const { label, action } of message.actions ?? []) {
    const button = document.createElement("button");
    button.textContent = label;
    button.addEventListener("click", action);
    box.append(button);
  }
}

export function setCameraMessage(message: Message | null): void {
  // Each retry repeats the message; rendering it again would swallow a click
  // in progress on its buttons (JSON leaves the actions out, their labels in)
  if (JSON.stringify(message) === JSON.stringify(cameraMessage)) return;
  cameraMessage = message;
  render(message);
}

// Returns whether it was shown
export function showNotice(message: Message, ms = 4000): boolean {
  if (cameraMessage) return false; // the camera not working matters more
  render(message);
  noticeTimer = setTimeout(() => render(null), ms);
  return true;
}

export function closeNotice(): void {
  if (!cameraMessage) render(null);
}
