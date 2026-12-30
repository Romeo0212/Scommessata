import { useEffect, useRef, type RefObject } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'area[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

/** Stack of currently mounted modal dialogs so stacked modals (e.g. Stats over GameOver) never conflict. */
const activeDialogStack: symbol[] = [];

function getFocusableElements(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter((el) => {
    if (el.getAttribute('aria-hidden') === 'true') return false;
    const style = window.getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    return el.getClientRects().length > 0;
  });
}

export interface UseDialogAccessibilityOptions {
  /** Optional handler invoked when the user presses Escape on a dismissible modal. */
  onClose?: () => void;
  /**
   * When true, pauses focus trapping and focus stealing (for example while a companion
   * non-modal overlay such as the room chat is open above the dialog).
   */
  paused?: boolean;
}

/**
 * Provides WCAG 2.1 AA dialog keyboard accessibility:
 * - Moves focus into the dialog on open
 * - Traps Tab / Shift+Tab inside the topmost active dialog
 * - Handles Escape dismissal when `onClose` is provided
 * - Restores focus to the triggering element on close
 */
export function useDialogAccessibility(
  containerRef: RefObject<HTMLElement | null>,
  options: UseDialogAccessibilityOptions = {},
): void {
  const { onClose, paused = false } = options;
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return undefined;

    const dialogId = Symbol('dialog');
    activeDialogStack.push(dialogId);

    const previouslyFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    // Move focus inside the dialog if it isn't already there (unless paused by an overlay)
    const focusInitial = () => {
      if (pausedRef.current || !container.isConnected) return;
      if (container.contains(document.activeElement) && document.activeElement !== container) {
        return;
      }
      const focusables = getFocusableElements(container);
      if (focusables.length > 0) {
        focusables[0].focus({ preventScroll: true });
      } else {
        container.focus({ preventScroll: true });
      }
    };

    const rafId = window.requestAnimationFrame(focusInitial);
    focusInitial();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (pausedRef.current) return;
      // Only the topmost stacked modal should intercept keyboard events
      if (activeDialogStack[activeDialogStack.length - 1] !== dialogId) return;

      if (e.key === 'Escape' && onCloseRef.current) {
        e.preventDefault();
        e.stopPropagation();
        onCloseRef.current();
        return;
      }

      if (e.key !== 'Tab') return;

      const focusables = getFocusableElements(container);
      if (focusables.length === 0) {
        e.preventDefault();
        container.focus({ preventScroll: true });
        return;
      }

      const first = focusables[0];
      const last = focusables[focusables.length - 1];
      const active = document.activeElement as HTMLElement | null;

      if (!active || !container.contains(active)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus({ preventScroll: true });
        return;
      }

      if (e.shiftKey) {
        if (active === first || active === container) {
          e.preventDefault();
          last.focus({ preventScroll: true });
        }
      } else if (active === last) {
        e.preventDefault();
        first.focus({ preventScroll: true });
      }
    };

    document.addEventListener('keydown', handleKeyDown, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      document.removeEventListener('keydown', handleKeyDown, true);

      const idx = activeDialogStack.lastIndexOf(dialogId);
      if (idx !== -1) {
        activeDialogStack.splice(idx, 1);
      }

      if (!pausedRef.current && previouslyFocused && previouslyFocused.isConnected) {
        previouslyFocused.focus({ preventScroll: true });
      }
    };
  }, [containerRef]);
}
