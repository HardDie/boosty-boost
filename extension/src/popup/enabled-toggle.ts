/** Label of the master switch (UC-14). */
export const ENABLED_LABEL = "Enabled on boosty.to";

export interface EnabledToggleDeps {
  /** Reads the stored `enabled` flag. */
  readonly load: () => Promise<boolean>;
  /** Writes the flag; open boosty.to tabs react at once. */
  readonly save: (enabled: boolean) => Promise<void>;
  /** The shortcut set at chrome://extensions/shortcuts; empty when unset. */
  readonly shortcut?: () => Promise<string | undefined>;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Renders the "Enabled on boosty.to" switch into `root`.
 * It is a real checkbox with `role="switch"` and a label.
 * The switch is disabled while a write runs, so rapid clicks never race.
 */
export async function mountEnabledToggle(
  root: HTMLElement,
  deps: EnabledToggleDeps,
): Promise<HTMLInputElement> {
  const doc = root.ownerDocument;

  const input = doc.createElement("input");
  input.type = "checkbox";
  input.id = "enabled-toggle";
  input.setAttribute("role", "switch");
  input.setAttribute("aria-describedby", "enabled-hint");
  input.disabled = true;

  const label = doc.createElement("label");
  label.htmlFor = input.id;
  label.className = "switch";
  const text = doc.createElement("span");
  text.className = "switch-text";
  text.textContent = ENABLED_LABEL;
  // The checkbox draws itself as a switch track (popup CSS).
  label.append(text, input);

  const hint = doc.createElement("p");
  hint.id = "enabled-hint";
  hint.className = "hint";

  const error = doc.createElement("p");
  error.id = "enabled-error";
  error.className = "error";
  error.setAttribute("role", "alert");
  error.hidden = true;

  root.replaceChildren(label, hint, error);

  const describe = (shortcut: string | undefined): void => {
    const keys =
      shortcut === undefined || shortcut === ""
        ? "set a shortcut at chrome://extensions/shortcuts"
        : `shortcut ${shortcut}`;
    hint.textContent = `Off brings back Boosty's player without a reload; ${keys}.`;
  };

  const [enabled, shortcut] = await Promise.all([
    deps.load(),
    (deps.shortcut?.() ?? Promise.resolve(undefined)).catch(() => undefined),
  ]);
  input.checked = enabled;
  input.disabled = false;
  describe(shortcut);

  input.addEventListener("change", () => {
    const wanted = input.checked;
    input.disabled = true;
    error.hidden = true;
    deps.save(wanted).then(
      () => {
        input.disabled = false;
      },
      (cause: unknown) => {
        input.checked = !wanted;
        input.disabled = false;
        error.textContent = `Could not save: ${errorMessage(cause)}`;
        error.hidden = false;
      },
    );
  });

  return input;
}
