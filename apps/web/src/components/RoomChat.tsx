import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type Ref,
  type RefObject,
} from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, BellOff, ChevronDown, Eye, MessageCircle, Send, X } from 'lucide-react';
import { CHAT_MAX_LENGTH, type ChatMessage } from '@scommessata/engine';

const MUTE_PREVIEWS_STORAGE_KEY = 'scommessata_chat_mute_previews_v1';
const PREVIEW_DURATION_MS = 3_500;

const QUICK_REACTIONS: ReadonlyArray<{ text: string; ariaLabel: string }> = [
  { text: '👏', ariaLabel: 'Invia reazione applauso' },
  { text: '😂', ariaLabel: 'Invia reazione risata' },
  { text: '😱', ariaLabel: 'Invia reazione sorpresa' },
  { text: 'GG', ariaLabel: 'Invia messaggio rapido GG' },
  { text: 'Bella!', ariaLabel: 'Invia messaggio rapido Bella!' },
];

function loadMutePreviewsPreference(): boolean {
  try {
    return window.localStorage.getItem(MUTE_PREVIEWS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function saveMutePreviewsPreference(muted: boolean): void {
  try {
    window.localStorage.setItem(MUTE_PREVIEWS_STORAGE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage errors (e.g. private browsing)
  }
}

function formatMessageTime(timestamp: number): string {
  try {
    return new Date(timestamp).toLocaleTimeString('it-IT', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export interface RoomChatButtonControl {
  isOpen: boolean;
  unreadCount: number;
  onToggle: () => void;
  buttonRef?: Ref<HTMLButtonElement>;
}

export interface UseRoomChatStateResult {
  unreadCount: number;
  previewMessage: ChatMessage | null;
  mutePreviews: boolean;
  toggleMutePreviews: () => void;
}

/**
 * Tracks unread count and non-invasive flash preview pills for incoming messages
 * from other players while the chat panel is closed. Initial room snapshot history
 * never triggers unread badges or toast previews.
 */
export function useRoomChatState(params: {
  roomCode: string | null;
  messages: ChatMessage[];
  playerId: string | null;
  isOpen: boolean;
}): UseRoomChatStateResult {
  const { roomCode, messages, playerId, isOpen } = params;
  const [unreadCount, setUnreadCount] = useState(0);
  const [previewMessage, setPreviewMessage] = useState<ChatMessage | null>(null);
  const [mutePreviews, setMutePreviews] = useState<boolean>(() => loadMutePreviewsPreference());

  const activeRoomRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const previewTimerRef = useRef<number | null>(null);
  const isOpenRef = useRef(isOpen);
  const mutePreviewsRef = useRef(mutePreviews);

  isOpenRef.current = isOpen;
  mutePreviewsRef.current = mutePreviews;

  const clearPreviewTimer = useCallback(() => {
    if (previewTimerRef.current !== null) {
      window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = null;
    }
  }, []);

  const toggleMutePreviews = useCallback(() => {
    setMutePreviews((prev) => {
      const next = !prev;
      saveMutePreviewsPreference(next);
      if (next) {
        clearPreviewTimer();
        setPreviewMessage(null);
      }
      return next;
    });
  }, [clearPreviewTimer]);

  // Clear unread badge and active flash preview as soon as the panel opens
  useEffect(() => {
    if (isOpen) {
      setUnreadCount(0);
      clearPreviewTimer();
      setPreviewMessage(null);
    }
  }, [isOpen, clearPreviewTimer]);

  // Reset tracking when switching rooms or leaving online multiplayer
  useEffect(() => {
    if (activeRoomRef.current !== roomCode) {
      activeRoomRef.current = roomCode;
      seenIdsRef.current = new Set(messages.map((m) => m.id));
      setUnreadCount(0);
      clearPreviewTimer();
      setPreviewMessage(null);
      return;
    }

    if (!roomCode) return;

    const unseen: ChatMessage[] = [];
    for (const msg of messages) {
      if (!seenIdsRef.current.has(msg.id)) {
        seenIdsRef.current.add(msg.id);
        unseen.push(msg);
      }
    }

    if (unseen.length === 0) return;

    const fromOthers = unseen.filter((m) => m.senderId !== playerId);
    if (fromOthers.length === 0) return;

    if (!isOpenRef.current) {
      setUnreadCount((prev) => prev + fromOthers.length);
      if (!mutePreviewsRef.current) {
        const latest = fromOthers[fromOthers.length - 1];
        setPreviewMessage(latest);
        clearPreviewTimer();
        previewTimerRef.current = window.setTimeout(() => {
          setPreviewMessage(null);
          previewTimerRef.current = null;
        }, PREVIEW_DURATION_MS);
      }
    }
  }, [roomCode, messages, playerId, clearPreviewTimer]);

  useEffect(() => () => clearPreviewTimer(), [clearPreviewTimer]);

  return {
    unreadCount,
    previewMessage,
    mutePreviews,
    toggleMutePreviews,
  };
}

export function ChatToggleButton({
  isOpen,
  unreadCount,
  onToggle,
  buttonRef,
}: RoomChatButtonControl) {
  const ariaLabel = isOpen
    ? 'Chiudi chat'
    : unreadCount === 0
      ? 'Apri chat'
      : unreadCount === 1
        ? 'Apri chat (1 messaggio non letto)'
        : `Apri chat (${unreadCount} messaggi non letti)`;

  const badgeText = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onToggle}
      aria-label={ariaLabel}
      aria-expanded={isOpen}
      aria-controls="online-room-chat-panel"
      className={`relative flex items-center gap-1 sm:gap-1.5 px-2.5 py-1.5 rounded-xl border text-[11px] sm:text-xs font-semibold transition cursor-pointer shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
        isOpen
          ? 'bg-amber-400/20 border-amber-300/60 text-amber-50'
          : 'bg-black/30 hover:bg-white/10 border-amber-200/18 text-amber-100'
      }`}
    >
      <MessageCircle aria-hidden="true" className="w-3.5 h-3.5 text-amber-300" />
      <span className="hidden sm:inline">Chat</span>
      {!isOpen && unreadCount > 0 && (
        <span
          aria-hidden="true"
          className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-amber-400 text-amber-950 font-black text-[10px] leading-none flex items-center justify-center shadow border border-amber-100 tabular-nums"
        >
          {badgeText}
        </span>
      )}
    </button>
  );
}

interface MobileViewportBox {
  bottomOffsetPx: number;
  maxHeightPx: number;
}

function useMobileKeyboardLayout(active: boolean): {
  isMobile: boolean;
  box: MobileViewportBox | null;
} {
  const [isMobile, setIsMobile] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(max-width: 639px)').matches : false,
  );
  const [box, setBox] = useState<MobileViewportBox | null>(null);

  useEffect(() => {
    const mq = window.matchMedia('(max-width: 639px)');
    const onChange = () => setIsMobile(mq.matches);
    onChange();
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!active || !isMobile || typeof window === 'undefined') {
      setBox(null);
      return undefined;
    }

    const update = () => {
      const vv = window.visualViewport;
      if (!vv) {
        setBox({
          bottomOffsetPx: 8,
          maxHeightPx: Math.min(Math.round(window.innerHeight * 0.64), 400),
        });
        return;
      }
      const keyboardOffset = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      const availableHeight = Math.max(210, Math.round(vv.height - 16));
      const heightRatio = keyboardOffset > 80 ? 0.88 : 0.64;
      setBox({
        bottomOffsetPx: 8 + keyboardOffset,
        maxHeightPx: Math.min(Math.round(availableHeight * heightRatio), 400),
      });
    };

    update();
    const vv = window.visualViewport;
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    window.addEventListener('resize', update);
    return () => {
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
      window.removeEventListener('resize', update);
    };
  }, [active, isMobile]);

  return { isMobile, box };
}

export interface RoomChatOverlayProps {
  isOpen: boolean;
  messages: ChatMessage[];
  playerId: string;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  chatError: string | null;
  previewMessage: ChatMessage | null;
  mutePreviews: boolean;
  hasBlockingModal?: boolean;
  triggerRef?: RefObject<HTMLButtonElement | null>;
  onClose: () => void;
  onSendMessage: (text: string) => void;
  onToggleMutePreviews: () => void;
}

export function RoomChatOverlay({
  isOpen,
  messages,
  playerId,
  connectionStatus,
  chatError,
  previewMessage,
  mutePreviews,
  hasBlockingModal = false,
  triggerRef,
  onClose,
  onSendMessage,
  onToggleMutePreviews,
}: RoomChatOverlayProps) {
  const [draft, setDraft] = useState('');
  const [isScrolledUp, setIsScrolledUp] = useState(false);

  const panelRef = useRef<HTMLElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const wasOpenRef = useRef(false);

  const { isMobile, box: mobileBox } = useMobileKeyboardLayout(isOpen);
  const isConnected = connectionStatus === 'connected';
  const canSend = isConnected && draft.trim().length > 0;

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior });
    setIsScrolledUp(false);
  }, []);

  // Focus management on open/close:
  // - Desktop: focus input for immediate typing
  // - Mobile: focus panel container so opening chat or tapping quick reactions never forces keyboard open
  // - Close: return focus to the chat toggle button
  useEffect(() => {
    if (isOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      const rafId = window.requestAnimationFrame(() => {
        scrollToBottom('auto');
        if (isMobile) {
          panelRef.current?.focus({ preventScroll: true });
        } else {
          inputRef.current?.focus({ preventScroll: true });
        }
      });
      return () => window.cancelAnimationFrame(rafId);
    }

    if (!isOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      setIsScrolledUp(false);
      if (triggerRef?.current && triggerRef.current.isConnected) {
        triggerRef.current.focus({ preventScroll: true });
      }
    }

    return undefined;
  }, [isOpen, isMobile, scrollToBottom, triggerRef]);

  // Escape closes the chat panel cleanly when no blocking modal sits above it
  useEffect(() => {
    if (!isOpen || hasBlockingModal) return undefined;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, hasBlockingModal, onClose]);

  // Auto-scroll to latest message when new messages arrive and user is near bottom (or sent it themselves)
  useEffect(() => {
    if (!isOpen || messages.length === 0) return;
    const latest = messages[messages.length - 1];
    if (latest.senderId === playerId || !isScrolledUp) {
      const rafId = window.requestAnimationFrame(() => scrollToBottom('smooth'));
      return () => window.cancelAnimationFrame(rafId);
    }
    return undefined;
  }, [isOpen, messages, playerId, isScrolledUp, scrollToBottom]);

  const handleListScroll = () => {
    const el = listRef.current;
    if (!el) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    setIsScrolledUp(distanceFromBottom > 36);
  };

  const handleSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isConnected) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    onSendMessage(trimmed);
    setDraft('');
  };

  const handleQuickReaction = (text: string) => {
    if (!isConnected) return;
    onSendMessage(text);
  };

  return (
    <>
      {/* Non-invasive flash preview pill when chat is closed (top-right, pointer-events-none) */}
      <AnimatePresence>
        {!isOpen && !mutePreviews && previewMessage && (
          <motion.div
            key={previewMessage.id}
            aria-hidden="true"
            initial={{ opacity: 0, y: -6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.96 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            className="pointer-events-none fixed top-11 sm:top-12 right-2 sm:right-5 z-30 max-w-[min(264px,calc(100vw-1rem))] rounded-2xl bg-[#0c1f18]/92 border border-amber-300/35 px-3 py-1.5 shadow-[0_10px_28px_rgba(0,0,0,0.55)] backdrop-blur-md"
          >
            <div className="flex items-center gap-1.5 text-[11px] leading-snug text-amber-50 min-w-0">
              <MessageCircle className="w-3 h-3 text-amber-300 shrink-0" />
              <span className="font-bold text-amber-300 shrink-0 max-w-[96px] truncate">
                {previewMessage.senderName}
              </span>
              {previewMessage.isSpectator && (
                <span className="px-1 py-[0.5px] rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 text-[9px] font-bold shrink-0">
                  Spett.
                </span>
              )}
              <span className="text-amber-50/90 truncate">{previewMessage.text}</span>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Mobile-only light tap-outside backdrop for effortless 1-tap dismiss */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            aria-hidden="true"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={onClose}
            className="sm:hidden fixed inset-0 z-30 bg-black/25"
          />
        )}
      </AnimatePresence>

      {/* Floating Overlay Chat Panel (fixed, never resizes or shifts the game table) */}
      <AnimatePresence>
        {isOpen && (
          <motion.section
            ref={panelRef}
            id="online-room-chat-panel"
            role="region"
            aria-label="Chat della stanza"
            tabIndex={-1}
            initial={{ opacity: 0, y: 14, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.97 }}
            transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            style={
              isMobile && mobileBox
                ? {
                    bottom: `${mobileBox.bottomOffsetPx}px`,
                    maxHeight: `${mobileBox.maxHeightPx}px`,
                  }
                : undefined
            }
            className="parlor-panel fixed inset-x-2 bottom-2 sm:inset-x-auto sm:bottom-4 sm:right-5 z-40 sm:w-[344px] sm:max-w-[calc(100vw-2rem)] h-[62dvh] max-h-[400px] sm:h-[min(420px,calc(100dvh-5.5rem))] sm:max-h-none rounded-2xl flex flex-col overflow-hidden text-amber-50 outline-none select-text"
          >
            {/* Panel Header */}
            <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2 border-b border-amber-200/14 bg-black/20">
              <div className="flex items-center gap-1.5 min-w-0">
                <MessageCircle aria-hidden="true" className="w-4 h-4 text-amber-300 shrink-0" />
                <h2 className="font-display text-sm font-bold text-amber-50 truncate">Chat</h2>
              </div>

              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={onToggleMutePreviews}
                  aria-pressed={mutePreviews}
                  aria-label={
                    mutePreviews
                      ? 'Anteprime silenziate: attiva anteprime messaggi'
                      : 'Silenzia anteprime messaggi a chat chiusa'
                  }
                  title={
                    mutePreviews
                      ? 'Anteprime silenziate (clicca per riattivare)'
                      : 'Silenzia anteprime quando la chat è chiusa'
                  }
                  className={`flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] font-bold transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    mutePreviews
                      ? 'bg-amber-400/20 border-amber-300/50 text-amber-200'
                      : 'bg-black/25 hover:bg-white/10 border-amber-200/15 text-amber-100/80 hover:text-amber-50'
                  }`}
                >
                  {mutePreviews ? (
                    <BellOff aria-hidden="true" className="w-3 h-3 shrink-0" />
                  ) : (
                    <Bell aria-hidden="true" className="w-3 h-3 shrink-0" />
                  )}
                  <span>Silenzia anteprime</span>
                </button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Chiudi chat"
                  className="p-1.5 rounded-lg text-amber-100/80 hover:text-amber-50 hover:bg-white/10 transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <X aria-hidden="true" className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Scrollable Messages Area */}
            <div className="relative flex-1 min-h-0">
              <div
                ref={listRef}
                role="log"
                aria-live="polite"
                aria-relevant="additions"
                aria-label="Messaggi della chat"
                onScroll={handleListScroll}
                className="h-full overflow-y-auto parlor-scrollbar px-3 py-2.5 space-y-2"
              >
                {messages.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-center px-4 py-6 text-amber-100/65">
                    <MessageCircle
                      aria-hidden="true"
                      className="w-6 h-6 text-amber-300/45 mb-1.5"
                    />
                    <p className="text-xs font-medium leading-relaxed">
                      Nessun messaggio ancora. Saluta il tavolo o invia una reazione rapida!
                    </p>
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isMine = msg.senderId === playerId;
                    const timeStr = formatMessageTime(msg.timestamp);
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                      >
                        <div
                          className={`flex items-center gap-1.5 px-1 mb-0.5 text-[10px] leading-none ${
                            isMine ? 'flex-row-reverse' : 'flex-row'
                          }`}
                        >
                          <span
                            className={`font-bold truncate max-w-[140px] ${
                              isMine ? 'text-emerald-200' : 'text-amber-300'
                            }`}
                          >
                            {isMine ? 'Tu' : msg.senderName}
                          </span>
                          {msg.isSpectator && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-[1px] rounded-full bg-sky-500/20 border border-sky-400/35 text-sky-200 text-[9px] font-bold">
                              <Eye aria-hidden="true" className="w-2.5 h-2.5 shrink-0" />
                              Spettatore
                            </span>
                          )}
                          {timeStr && (
                            <span className="text-amber-100/45 tabular-nums">{timeStr}</span>
                          )}
                        </div>
                        <div
                          className={`max-w-[85%] px-2.5 py-1.5 rounded-2xl text-xs leading-snug break-words border shadow-xs ${
                            isMine
                              ? 'bg-emerald-800/70 border-amber-300/35 text-amber-50 rounded-br-sm'
                              : 'bg-black/40 border-amber-200/15 text-amber-50/95 rounded-bl-sm'
                          }`}
                        >
                          {msg.text}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              {isScrolledUp && messages.length > 0 && (
                <button
                  type="button"
                  onClick={() => scrollToBottom('smooth')}
                  aria-label="Vai agli ultimi messaggi"
                  className="absolute bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 px-2.5 py-1 rounded-full bg-[#102b21]/95 hover:bg-[#15392b] border border-amber-300/45 text-[10px] font-bold text-amber-200 shadow-lg transition cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400"
                >
                  <ChevronDown aria-hidden="true" className="w-3 h-3" />
                  Ultimi messaggi
                </button>
              )}
            </div>

            {/* Footer: Quick 1-Tap Reactions + Rate-Limit Notice + Input */}
            <div className="shrink-0 border-t border-amber-200/14 bg-black/25 px-2.5 py-2 space-y-1.5">
              {/* Quick 1-tap reaction strip */}
              <div
                role="group"
                aria-label="Reazioni rapide"
                className="flex items-center justify-between gap-1"
              >
                {QUICK_REACTIONS.map((reaction) => (
                  <button
                    key={reaction.text}
                    type="button"
                    disabled={!isConnected}
                    onClick={() => handleQuickReaction(reaction.text)}
                    aria-label={reaction.ariaLabel}
                    className={`flex-1 py-1 px-1.5 rounded-lg border text-xs font-bold leading-none transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                      isConnected
                        ? 'bg-black/30 hover:bg-amber-400/20 active:scale-95 border-amber-200/18 hover:border-amber-300/45 text-amber-100 cursor-pointer'
                        : 'bg-black/20 border-white/10 text-amber-100/40 cursor-not-allowed'
                    }`}
                  >
                    {reaction.text}
                  </button>
                ))}
              </div>

              {/* Discrete inline rate-limit / error feedback */}
              {chatError && (
                <p
                  role="status"
                  aria-live="polite"
                  className="text-[11px] font-semibold text-amber-200 bg-rose-950/60 border border-rose-400/35 rounded-lg px-2 py-1 leading-snug"
                >
                  {chatError}
                </p>
              )}

              {/* Message input form */}
              <form onSubmit={handleSubmit} className="flex items-center gap-1.5">
                <div className="relative flex-1 min-w-0">
                  <input
                    ref={inputRef}
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    maxLength={CHAT_MAX_LENGTH}
                    disabled={!isConnected}
                    placeholder={
                      isConnected ? 'Scrivi un messaggio…' : 'Riconnessione in corso…'
                    }
                    aria-label="Scrivi un messaggio in chat"
                    autoComplete="off"
                    enterKeyHint="send"
                    className={`w-full rounded-xl bg-black/40 border border-amber-200/20 focus:border-amber-300/60 px-2.5 py-1.5 text-base sm:text-xs text-amber-50 placeholder:text-amber-100/45 transition outline-none focus-visible:ring-2 focus-visible:ring-amber-400 disabled:opacity-60 ${
                      draft.length >= 120 ? 'pr-12' : ''
                    }`}
                  />
                  {draft.length >= 120 && (
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none absolute right-2 top-1/2 -translate-y-1/2 text-[9px] font-bold tabular-nums ${
                        draft.length >= CHAT_MAX_LENGTH ? 'text-rose-300' : 'text-amber-200/70'
                      }`}
                    >
                      {draft.length}/{CHAT_MAX_LENGTH}
                    </span>
                  )}
                </div>

                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="Invia messaggio"
                  className={`shrink-0 p-2 rounded-xl border transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 ${
                    canSend
                      ? 'bg-gradient-to-b from-amber-300 to-amber-500 hover:from-amber-200 hover:to-amber-400 border-amber-100/70 text-amber-950 shadow cursor-pointer'
                      : 'bg-black/30 border-white/10 text-amber-100/40 cursor-not-allowed'
                  }`}
                >
                  <Send aria-hidden="true" className="w-3.5 h-3.5" />
                </button>
              </form>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </>
  );
}
