import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ArrowLeft,
  BookOpen,
  Bot,
  Check,
  Clock,
  Copy,
  Crown,
  Link2,
  Play,
  Plus,
  Trash2,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import type {
  BotDifficulty,
  EndConditionMode,
  LobbySettings,
  RoomNotice,
  RoomSnapshot,
  TrickPauseMode,
  TurnTimerSeconds,
} from '@scommessata/engine';

interface LobbyScreenProps {
  room: RoomSnapshot;
  playerId: string | null;
  isHost: boolean;
  connectionStatus: 'connecting' | 'connected' | 'reconnecting' | 'disconnected';
  notice: RoomNotice | null;
  onDismissNotice: () => void;
  onUpdateSettings: (partial: Partial<LobbySettings>) => void;
  onAddBot: () => void;
  onRemoveBot: (botId: string) => void;
  onSetBotDifficulty: (botId: string, difficulty: BotDifficulty) => void;
  onRemoveDisconnected: (playerId: string) => void;
  onStartGame: () => void;
  onOpenRules: () => void;
  onLeave: () => void;
}

const DIFFICULTY_CYCLE: readonly BotDifficulty[] = ['easy', 'medium', 'hard'];

const DIFFICULTY_BADGE: Record<
  BotDifficulty,
  { label: string; badgeClass: string }
> = {
  easy: {
    label: 'Facile',
    badgeClass: 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200 hover:bg-emerald-500/30',
  },
  medium: {
    label: 'Medio',
    badgeClass: 'bg-amber-400/20 border-amber-300/50 text-amber-200 hover:bg-amber-400/30',
  },
  hard: {
    label: 'Difficile',
    badgeClass: 'bg-rose-500/20 border-rose-400/50 text-rose-200 hover:bg-rose-500/30',
  },
};

function nextDifficulty(current: BotDifficulty): BotDifficulty {
  const idx = DIFFICULTY_CYCLE.indexOf(current);
  return DIFFICULTY_CYCLE[(idx + 1) % DIFFICULTY_CYCLE.length];
}

const DIFFICULTY_OPTIONS: Array<{ value: BotDifficulty; label: string }> = [
  { value: 'easy', label: 'Facile' },
  { value: 'medium', label: 'Medio' },
  { value: 'hard', label: 'Difficile' },
];

const END_MODE_OPTIONS: Array<{ value: EndConditionMode; label: string }> = [
  { value: 'first_out', label: 'Primo eliminato' },
  { value: 'fixed_cycles', label: 'Giri fissi' },
  { value: 'last_standing', label: 'Ultimo in piedi' },
];

const TURN_TIMER_OPTIONS: Array<{ value: TurnTimerSeconds; label: string }> = [
  { value: null, label: 'Nessuno' },
  { value: 20, label: '20s' },
  { value: 30, label: '30s' },
  { value: 45, label: '45s' },
];

const TRICK_PAUSE_OPTIONS: Array<{ value: TrickPauseMode; label: string }> = [
  { value: '3s', label: '3s' },
  { value: '5s', label: '5s' },
  { value: 'host', label: 'Conferma Host' },
];

export function LobbyScreen({
  room,
  playerId,
  isHost,
  connectionStatus,
  notice,
  onDismissNotice,
  onUpdateSettings,
  onAddBot,
  onRemoveBot,
  onSetBotDifficulty,
  onRemoveDisconnected,
  onStartGame,
  onOpenRules,
  onLeave,
}: LobbyScreenProps) {
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);

  const canStart = isHost && room.members.length >= 2 && room.members.length <= 8;
  const canAddBot = isHost && room.members.length < 8;
  const settings = room.settings;

  const copyText = async (value: string, kind: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'code') {
        setCopiedCode(true);
        window.setTimeout(() => setCopiedCode(false), 1800);
      } else {
        setCopiedLink(true);
        window.setTimeout(() => setCopiedLink(false), 1800);
      }
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const inviteLink = `${window.location.origin}${window.location.pathname}?room=${room.roomCode}`;

  return (
    <div className="min-h-[100dvh] w-full overflow-y-auto overflow-x-hidden flex flex-col justify-between px-3 sm:px-5 py-2 sm:py-3 max-w-5xl mx-auto">
      {/* Top Bar */}
      <header className="shrink-0 flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onLeave}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-xs font-semibold text-amber-100 transition cursor-pointer"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Esci</span>
        </button>

        <div className="flex items-center gap-1.5 sm:gap-2 px-3 py-1.5 rounded-2xl bg-black/40 border border-amber-300/35 shadow-inner">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              connectionStatus === 'connected'
                ? 'bg-emerald-400'
                : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
                  ? 'bg-amber-400 animate-pulse'
                  : 'bg-rose-400'
            }`}
            title={connectionStatus}
          />
          <span className="text-[10px] sm:text-xs font-semibold text-amber-100/70 uppercase tracking-wider">
            Stanza
          </span>
          <span className="font-mono text-base sm:text-lg font-black tracking-[0.22em] text-amber-300 pl-0.5">
            {room.roomCode}
          </span>
        </div>

        <button
          type="button"
          onClick={onOpenRules}
          className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/18 text-xs font-semibold text-amber-100 transition cursor-pointer"
        >
          <BookOpen className="w-3.5 h-3.5 text-amber-300" />
          <span className="hidden sm:inline">Regole</span>
        </button>
      </header>

      {/* Transient Notice Toast */}
      <AnimatePresence>
        {notice && (
          <motion.div
            initial={{ opacity: 0, y: -12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -12 }}
            className="fixed top-14 left-1/2 -translate-x-1/2 z-40 max-w-md w-[90vw] flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#10261e]/95 border border-amber-300/45 text-amber-100 shadow-2xl backdrop-blur-md"
          >
            <p className="text-xs font-semibold flex-1 leading-snug">{notice.message}</p>
            <button
              type="button"
              onClick={onDismissNotice}
              className="p-1 rounded-lg hover:bg-white/10 text-amber-200/70 hover:text-white transition cursor-pointer"
              aria-label="Chiudi avviso"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Content Panel */}
      <main className="flex-1 flex items-center justify-center py-2 sm:py-3">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          className="parlor-panel w-full rounded-3xl p-3.5 sm:p-5 flex flex-col gap-3 sm:gap-4"
        >
          {/* Invite Action Strip */}
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-amber-200/12">
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-2xl font-bold text-amber-50 leading-tight">
                Sala d&apos;attesa
              </h1>
              <p className="text-[11px] sm:text-xs text-amber-100/65">
                {isHost
                  ? 'Condividi il codice, aggiungi bot se vuoi e avvia la partita.'
                  : 'Attendi che l’host configuri le regole e avvii la partita.'}
              </p>
            </div>
            <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
              <button
                type="button"
                onClick={() => copyText(room.roomCode, 'code')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-black/30 hover:bg-white/10 border border-amber-200/20 text-[11px] sm:text-xs font-bold text-amber-100 transition cursor-pointer"
              >
                {copiedCode ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-300" />
                    Copiato!
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-amber-300" />
                    Copia codice
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => copyText(inviteLink, 'link')}
                className="flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 sm:py-2 rounded-xl bg-emerald-800/75 hover:bg-emerald-700/80 border border-amber-300/30 text-[11px] sm:text-xs font-bold text-amber-50 transition cursor-pointer"
              >
                {copiedLink ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-200" />
                    Link copiato!
                  </>
                ) : (
                  <>
                    <Link2 className="w-3.5 h-3.5 text-amber-200" />
                    Copia link invito
                  </>
                )}
              </button>
            </div>
          </div>

          {/* Balanced 2-Column Lobby Body */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 sm:gap-5 min-h-0">
            {/* Players List */}
            <section className="flex flex-col gap-2 min-h-0">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                  Giocatori al tavolo ({room.members.length}/8)
                </span>
                {isHost && (
                  <button
                    type="button"
                    disabled={!canAddBot}
                    onClick={onAddBot}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-bold border transition ${
                      canAddBot
                        ? 'bg-amber-400/18 hover:bg-amber-400/28 border-amber-300/45 text-amber-200 cursor-pointer'
                        : 'bg-black/20 border-white/10 text-amber-100/35 cursor-not-allowed'
                    }`}
                  >
                    <Plus className="w-3 h-3" />
                    Aggiungi Bot
                  </button>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:gap-2">
                {room.members.map((member) => {
                  const isMe = member.id === playerId;
                  return (
                    <div
                      key={member.id}
                      className={`flex items-center justify-between gap-1.5 px-2.5 py-2 rounded-xl border min-w-0 ${
                        isMe
                          ? 'bg-amber-400/12 border-amber-300/40'
                          : !member.connected
                            ? 'bg-black/35 border-rose-400/30 opacity-75'
                            : 'bg-black/25 border-amber-100/12'
                      }`}
                    >
                      <div className="min-w-0 flex flex-col gap-0.5">
                        <div className="flex items-center gap-1 min-w-0">
                          {member.isHost && (
                            <Crown className="w-3 h-3 text-amber-300 shrink-0" aria-label="Host" />
                          )}
                          {member.isBot && (
                            <Bot className="w-3 h-3 text-emerald-300 shrink-0" aria-label="Bot" />
                          )}
                          <span className="text-xs font-bold text-amber-50 truncate">
                            {member.name}
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-[9px] font-bold uppercase tracking-wide leading-none flex-wrap">
                          {member.isHost && <span className="text-amber-300">Host</span>}
                          {isMe && <span className="text-emerald-300">Tu</span>}
                          {member.isBot && (() => {
                            const diff: BotDifficulty =
                              member.botDifficulty ?? settings.botDifficulty;
                            const badge = DIFFICULTY_BADGE[diff];
                            return isHost ? (
                              <button
                                type="button"
                                onClick={() => onSetBotDifficulty(member.id, nextDifficulty(diff))}
                                title="Clicca per cambiare difficoltà del bot"
                                className={`px-1.5 py-0.5 rounded-md border text-[9px] font-extrabold tracking-wide transition cursor-pointer ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </button>
                            ) : (
                              <span
                                className={`px-1.5 py-0.5 rounded-md border text-[9px] font-extrabold tracking-wide ${badge.badgeClass}`}
                              >
                                {badge.label}
                              </span>
                            );
                          })()}
                          {!member.isBot && !member.connected && (
                            <span className="inline-flex items-center gap-0.5 text-rose-300">
                              <WifiOff className="w-2.5 h-2.5" />
                              Disconnesso
                            </span>
                          )}
                          {!member.isBot && member.connected && !member.isHost && !isMe && (
                            <span className="inline-flex items-center gap-0.5 text-emerald-300/80">
                              <Wifi className="w-2.5 h-2.5" />
                              Pronto
                            </span>
                          )}
                        </div>
                      </div>

                      {isHost && member.isBot && (
                        <button
                          type="button"
                          onClick={() => onRemoveBot(member.id)}
                          className="p-1 rounded-lg text-rose-300/75 hover:text-rose-200 hover:bg-rose-500/15 transition shrink-0 cursor-pointer"
                          title={`Rimuovi ${member.name}`}
                          aria-label={`Rimuovi ${member.name}`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                      {isHost && !member.isBot && !member.connected && !isMe && (
                        <button
                          type="button"
                          onClick={() => onRemoveDisconnected(member.id)}
                          className="p-1 rounded-lg text-rose-300/75 hover:text-rose-200 hover:bg-rose-500/15 transition shrink-0 cursor-pointer"
                          title={`Rimuovi ${member.name}`}
                          aria-label={`Rimuovi ${member.name}`}
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>

            {/* Rules Configuration (editable for Host, read-only for Guests) */}
            <section className="flex flex-col gap-2 sm:gap-2.5">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold uppercase tracking-wider text-amber-200/80">
                  Regole della partita
                </span>
                {!isHost && (
                  <span className="text-[10px] font-semibold text-amber-100/50">
                    Solo lettura
                  </span>
                )}
              </div>

              {/* Lives + Bot Difficulty */}
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="font-semibold text-amber-100/80">Vite</span>
                    <span className="font-extrabold text-amber-300 tabular-nums">
                      {settings.initialLives}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={1}
                    max={15}
                    disabled={!isHost}
                    value={settings.initialLives}
                    onChange={(e) => onUpdateSettings({ initialLives: Number(e.target.value) })}
                    className={`w-full accent-amber-400 ${isHost ? 'cursor-pointer' : 'opacity-60 cursor-not-allowed'}`}
                  />
                </div>

                <div className="space-y-1">
                  <span className="block text-[11px] font-semibold text-amber-100/80">
                    Default nuovi Bot
                  </span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-black/30 border border-amber-100/12">
                    {DIFFICULTY_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ botDifficulty: opt.value })}
                        className={`py-1 rounded-md text-[10px] font-bold transition ${
                          settings.botDifficulty === opt.value
                            ? 'bg-emerald-700/90 text-amber-50 border border-amber-300/35'
                            : 'text-amber-100/65'
                        } ${isHost ? 'cursor-pointer hover:text-amber-50' : 'cursor-not-allowed opacity-85'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* End Mode */}
              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold text-amber-100/80">
                    Fine partita
                  </span>
                  {settings.endMode === 'fixed_cycles' && (
                    <div className="flex items-center gap-1">
                      <span className="text-[10px] font-bold uppercase text-amber-200/70">
                        Giri:
                      </span>
                      {[1, 2, 3, 4].map((c) => (
                        <button
                          key={c}
                          type="button"
                          disabled={!isHost}
                          onClick={() => onUpdateSettings({ fixedCyclesCount: c })}
                          className={`w-5 h-5 rounded text-[10px] font-bold transition ${
                            settings.fixedCyclesCount === c
                              ? 'bg-amber-400 text-amber-950'
                              : 'bg-black/30 text-amber-100/70 border border-amber-100/12'
                          } ${isHost ? 'cursor-pointer' : 'cursor-not-allowed opacity-80'}`}
                        >
                          {c}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-black/30 border border-amber-100/12">
                  {END_MODE_OPTIONS.map((mode) => (
                    <button
                      key={mode.value}
                      type="button"
                      disabled={!isHost}
                      onClick={() => onUpdateSettings({ endMode: mode.value })}
                      className={`py-1.5 px-1 rounded-md text-[10px] sm:text-[11px] font-bold leading-tight transition ${
                        settings.endMode === mode.value
                          ? 'bg-gradient-to-b from-amber-300/95 to-amber-500/90 text-amber-950 shadow'
                          : 'text-amber-100/65'
                      } ${isHost ? 'cursor-pointer hover:text-amber-50' : 'cursor-not-allowed opacity-85'}`}
                    >
                      {mode.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Turn Timer & Trick Pause */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="flex items-center gap-1 text-[11px] font-semibold text-amber-100/80">
                    <Clock className="w-3 h-3 text-amber-300" />
                    Timer per turno
                  </span>
                  <div className="grid grid-cols-4 gap-0.5 p-0.5 rounded-lg bg-black/30 border border-amber-100/12">
                    {TURN_TIMER_OPTIONS.map((opt) => (
                      <button
                        key={String(opt.value)}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ turnTimerSeconds: opt.value })}
                        className={`py-1 rounded-md text-[10px] font-bold transition ${
                          settings.turnTimerSeconds === opt.value
                            ? 'bg-amber-400 text-amber-950 shadow'
                            : 'text-amber-100/65'
                        } ${isHost ? 'cursor-pointer hover:text-amber-50' : 'cursor-not-allowed opacity-85'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="space-y-1">
                  <span className="block text-[11px] font-semibold text-amber-100/80">
                    Pausa fine presa
                  </span>
                  <div className="grid grid-cols-3 gap-0.5 p-0.5 rounded-lg bg-black/30 border border-amber-100/12">
                    {TRICK_PAUSE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={!isHost}
                        onClick={() => onUpdateSettings({ trickPauseMode: opt.value })}
                        className={`py-1 px-1 rounded-md text-[10px] font-bold leading-tight transition ${
                          settings.trickPauseMode === opt.value
                            ? 'bg-emerald-700/90 text-amber-50 border border-amber-300/35'
                            : 'text-amber-100/65'
                        } ${isHost ? 'cursor-pointer hover:text-amber-50' : 'cursor-not-allowed opacity-85'}`}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Footer Action */}
          <div className="pt-2 border-t border-amber-200/12">
            {isHost ? (
              <div className="flex flex-col sm:flex-row items-center gap-2">
                <button
                  type="button"
                  disabled={!canStart}
                  onClick={onStartGame}
                  className={`w-full flex items-center justify-center gap-2 py-2.5 sm:py-3 rounded-xl font-extrabold text-sm sm:text-base transition ${
                    canStart
                      ? 'bg-gradient-to-b from-amber-300 via-amber-400 to-amber-500 hover:from-amber-200 hover:to-amber-400 text-amber-950 shadow-[0_8px_24px_rgba(217,154,36,0.34)] cursor-pointer'
                      : 'bg-black/30 border border-white/10 text-amber-100/40 cursor-not-allowed'
                  }`}
                >
                  <Play className="w-4 h-4 fill-current" />
                  Avvia Partita
                </button>
                {room.members.length < 2 && (
                  <p className="text-[11px] font-medium text-amber-200/75 whitespace-nowrap shrink-0">
                    Servono almeno 2 giocatori (o bot).
                  </p>
                )}
              </div>
            ) : (
              <div className="w-full py-2.5 rounded-xl bg-black/25 border border-amber-200/12 text-center text-xs font-semibold text-amber-100/75">
                In attesa che l&apos;host avvii la partita…
              </div>
            )}
          </div>
        </motion.div>
      </main>
    </div>
  );
}
