"use client";

import { CircleAlert, CircleCheck, Ellipsis, X, type LucideIcon } from "lucide-react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { cx } from "@/lib/utils";
import { Button, IconButton, TextInput } from "./ui";

/* ───────────── Toasts ───────────── */

export interface ToastInput {
  message: string;
  tone?: "default" | "success" | "error";
  action?: { label: string; onClick: () => void };
}
interface ToastItem extends ToastInput {
  id: number;
}

const ToastContext = createContext<(toast: ToastInput) => void>(() => undefined);

export function useToast(): (toast: ToastInput) => void {
  return useContext(ToastContext);
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const lastStorageWarning = useRef(0);

  const dismiss = useCallback((id: number) => {
    setToasts((list) => list.filter((t) => t.id !== id));
  }, []);

  const push = useCallback(
    (toast: ToastInput) => {
      const id = nextId.current++;
      setToasts((list) => [...list.slice(-2), { ...toast, id }]);
      window.setTimeout(() => dismiss(id), toast.action ? 8000 : toast.tone === "error" ? 7000 : 4000);
    },
    [dismiss],
  );

  useEffect(() => {
    function onStorageError() {
      const now = Date.now();
      if (now - lastStorageWarning.current < 10_000) return;
      lastStorageWarning.current = now;
      push({
        tone: "error",
        message: "Your browser's storage is full, so the last change was not saved. Clear network logs or saved sessions to free space.",
      });
    }
    window.addEventListener("risk:storage-error", onStorageError);
    return () => window.removeEventListener("risk:storage-error", onStorageError);
  }, [push]);

  return (
    <ToastContext.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end"
      >
        {toasts.map((toast) => (
          <div
            key={toast.id}
            role="status"
            className="fade-up pointer-events-auto flex w-full max-w-sm items-start gap-2.5 rounded-lg border border-line-strong bg-raised py-2.5 pl-3 pr-1.5 text-ink shadow-pop"
          >
            {toast.tone === "error" ? (
              <CircleAlert size={18} className="mt-0.5 shrink-0 text-err" aria-hidden="true" />
            ) : toast.tone === "success" ? (
              <CircleCheck size={18} className="mt-0.5 shrink-0 text-ok" aria-hidden="true" />
            ) : null}
            <p className="min-w-0 flex-1 py-0.5 text-[13px] leading-5">{toast.message}</p>
            {toast.action ? (
              <button
                type="button"
                className="h-7 shrink-0 rounded px-2 text-[13px] font-medium text-accent-text hover:bg-surface"
                onClick={() => {
                  toast.action?.onClick();
                  dismiss(toast.id);
                }}
              >
                {toast.action.label}
              </button>
            ) : null}
            <IconButton label="Dismiss" icon={X} className="size-7" onClick={() => dismiss(toast.id)} />
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

/* ───────────── Modal & drawer (native <dialog>: focus trap + Esc for free) ───────────── */

export function Modal({
  open,
  onClose,
  title,
  children,
  footer,
  variant = "center",
  wide,
}: {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  variant?: "center" | "drawer";
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
      className={cx(
        "bg-surface p-0 text-ink shadow-pop",
        variant === "center"
          ? cx("m-auto w-[calc(100%-2rem)] rounded-xl border border-line", wide ? "max-w-2xl" : "max-w-md")
          : "m-0 ml-auto h-dvh max-h-dvh w-full max-w-2xl border-l border-line",
      )}
    >
      {open ? (
        <div className={cx("flex flex-col", variant === "drawer" ? "h-dvh" : "max-h-[85dvh]")}>
          <div className="flex items-start justify-between gap-3 border-b border-line py-3 pl-5 pr-3">
            <h2 id={titleId} className="min-w-0 py-1 text-[16px] font-medium leading-6">
              {title}
            </h2>
            <IconButton label="Close" icon={X} onClick={onClose} />
          </div>
          <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
          {footer ? <div className="flex flex-wrap justify-end gap-2 border-t border-line px-5 py-3">{footer}</div> : null}
        </div>
      ) : null}
    </dialog>
  );
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  children,
  confirmLabel,
  danger,
}: {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  title: string;
  children: ReactNode;
  confirmLabel: string;
  danger?: boolean;
}) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={title}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            onClick={() => {
              onConfirm();
              onClose();
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="text-ink-2">{children}</div>
    </Modal>
  );
}

export function PromptDialog({
  open,
  onClose,
  onSubmit,
  title,
  label,
  initialValue = "",
  placeholder,
  confirmLabel,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (value: string) => void;
  title: string;
  label: string;
  initialValue?: string;
  placeholder?: string;
  confirmLabel: string;
}) {
  return (
    <Modal open={open} onClose={onClose} title={title}>
      <PromptForm
        key={initialValue}
        label={label}
        initialValue={initialValue}
        placeholder={placeholder}
        confirmLabel={confirmLabel}
        onCancel={onClose}
        onSubmit={(value) => {
          onSubmit(value);
          onClose();
        }}
      />
    </Modal>
  );
}

function PromptForm({
  label,
  initialValue,
  placeholder,
  confirmLabel,
  onCancel,
  onSubmit,
}: {
  label: string;
  initialValue: string;
  placeholder?: string;
  confirmLabel: string;
  onCancel: () => void;
  onSubmit: (value: string) => void;
}) {
  const [value, setValue] = useState(initialValue);
  const inputId = useId();
  function submit(event: FormEvent) {
    event.preventDefault();
    if (value.trim()) onSubmit(value.trim());
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <label htmlFor={inputId} className="text-[13px] font-medium text-ink-2">
          {label}
        </label>
        <TextInput
          id={inputId}
          autoFocus
          value={value}
          placeholder={placeholder}
          maxLength={80}
          onChange={(event) => setValue(event.target.value)}
        />
      </div>
      <div className="flex justify-end gap-2">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button variant="primary" type="submit" disabled={!value.trim()}>
          {confirmLabel}
        </Button>
      </div>
    </form>
  );
}

/* ───────────── Dropdown menu ───────────── */

export interface MenuItem {
  label: string;
  icon?: LucideIcon;
  onSelect: () => void;
  danger?: boolean;
  disabled?: boolean;
}

export function Menu({
  label,
  items,
  icon = Ellipsis,
}: {
  label: string;
  items: Array<MenuItem | "divider">;
  icon?: LucideIcon;
}) {
  const [position, setPosition] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const open = position !== null;

  function toggle() {
    if (open) {
      setPosition(null);
      return;
    }
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimatedHeight = items.length * 36 + 12;
    const right = Math.max(8, window.innerWidth - rect.right);
    if (rect.bottom + estimatedHeight > window.innerHeight && rect.top > estimatedHeight) {
      setPosition({ bottom: window.innerHeight - rect.top + 4, right });
    } else {
      setPosition({ top: rect.bottom + 4, right });
    }
  }

  useEffect(() => {
    if (!open) return;
    function close() {
      setPosition(null);
    }
    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (menuRef.current?.contains(target) || buttonRef.current?.contains(target)) return;
      close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        close();
        buttonRef.current?.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const buttons = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)") ?? []);
        if (!buttons.length) return;
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "ArrowDown" ? (index + 1) % buttons.length : (index - 1 + buttons.length) % buttons.length;
        buttons[next].focus();
      }
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    menuRef.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <>
      <IconButton
        ref={buttonRef}
        label={label}
        icon={icon}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={(event) => {
          event.stopPropagation();
          toggle();
        }}
      />
      {open
        ? createPortal(
            <div
              ref={menuRef}
              role="menu"
              aria-label={label}
              style={position ?? undefined}
              className="fixed z-[90] min-w-48 max-w-[calc(100vw-16px)] rounded-lg border border-line-strong bg-raised p-1 shadow-pop"
            >
              {items.map((item, index) =>
                item === "divider" ? (
                  <div key={`divider-${index}`} className="my-1 h-px bg-line" role="separator" />
                ) : (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    disabled={item.disabled}
                    onClick={(event) => {
                      event.stopPropagation();
                      setPosition(null);
                      item.onSelect();
                    }}
                    className={cx(
                      "flex h-9 w-full items-center gap-2.5 rounded px-2.5 text-left text-[13px] transition-colors hover:bg-surface disabled:opacity-40",
                      item.danger ? "text-err" : "text-ink",
                    )}
                  >
                    {item.icon ? <item.icon size={15} aria-hidden="true" className="shrink-0" /> : null}
                    <span className="truncate">{item.label}</span>
                  </button>
                ),
              )}
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
