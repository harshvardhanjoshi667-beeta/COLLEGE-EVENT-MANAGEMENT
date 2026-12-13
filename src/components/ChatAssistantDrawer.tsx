import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import {
  MessageSquare,
  Send,
  X,
  RotateCcw,
  Square,
  AlertCircle,
  ArrowUpRight,
  RefreshCw,
} from 'lucide-react';
import { getStoredToken } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { AppRoute } from '../types/index.ts';

type ChatbotRole = 'guide' | 'planner' | 'organizer';
type ChatSpeedMode = 'standard' | 'fast';

interface ReferencedEvent {
  id: number;
  title: string;
  category: string;
  date: string;
  time: string;
  venue: string;
  seats_left: number;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  timestamp: number;
  persona?: ChatbotRole;
  referencedEvents?: ReferencedEvent[];
}

interface ChatAssistantDrawerProps {
  isOpen: boolean;
  hideLauncher?: boolean;
  onOpen: () => void;
  onClose: () => void;
  onNavigate: (route: AppRoute) => void;
}

interface RoleConfig {
  id: ChatbotRole;
  label: string;
  fullTitle: string;
  description: string;
  starters: string[];
}

const ROLE_CONFIGS: RoleConfig[] = [
  {
    id: 'guide',
    label: 'Guide',
    fullTitle: 'Campus Guide',
    description: 'Discover upcoming events, check open seats, and get tailored recommendations.',
    starters: [
      'What technical events have seats open right now?',
      'Recommend a workshop or cultural event for me this week.',
      'Which upcoming events are filling up the fastest?',
    ],
  },
  {
    id: 'planner',
    label: 'Planner',
    fullTitle: 'Schedule Planner',
    description: 'Build a conflict-free campus event itinerary sorted by dates and priorities.',
    starters: [
      'Build a conflict-free schedule of the best events coming up.',
      'Are there any events happening on the same day?',
      'Which events should I prioritize registering for first?',
    ],
  },
  {
    id: 'organizer',
    label: 'Organizer',
    fullTitle: 'Organizer Coach',
    description: 'Draft event descriptions, pick open calendar slots, and plan smooth check-ins.',
    starters: [
      'Help me write a concise event description for an AI Workshop.',
      'Which dates have the fewest competing campus events?',
      'Share a quick checklist for smooth QR check-in at our venue.',
    ],
  },
];

const ROLE_MAP: Record<ChatbotRole, RoleConfig> = {
  guide: ROLE_CONFIGS[0],
  planner: ROLE_CONFIGS[1],
  organizer: ROLE_CONFIGS[2],
};

function getStorageKey(userId?: number): string {
  return `campuspulse_chat_thread_v1_${userId ?? 'guest'}`;
}

function loadSavedMessages(userId?: number): ChatMessage[] {
  try {
    const raw = localStorage.getItem(getStorageKey(userId));
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (m): m is ChatMessage =>
          Boolean(m) &&
          typeof m === 'object' &&
          typeof (m as ChatMessage).id === 'string' &&
          ((m as ChatMessage).role === 'user' || (m as ChatMessage).role === 'model') &&
          typeof (m as ChatMessage).text === 'string'
      )
      .slice(-40);
  } catch {
    return [];
  }
}

function formatMessageTime(ts: number): string {
  try {
    return new Date(ts).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  } catch {
    return '';
  }
}

/**
 * Safely renders inline bold (**text**) and inline code (`code`) as React nodes.
 * Never uses dangerouslySetInnerHTML.
 */
function renderInlineFormatting(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-inherit">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="px-1 py-0.5 rounded bg-slate-200/70 font-mono text-[12px] text-slate-900"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

/**
 * Safely renders assistant multi-paragraph & bulleted markdown as clean React elements.
 */
function FormattedMessageBody({ text, isUser }: { text: string; isUser: boolean }) {
  if (isUser) {
    return <p className="whitespace-pre-wrap break-words">{text}</p>;
  }

  const lines = text.split('\n');
  const blocks: React.ReactNode[] = [];
  let listItems: string[] = [];
  let listType: 'ul' | 'ol' | null = null;

  const flushList = (keyPrefix: number) => {
    if (listItems.length === 0 || !listType) return;
    const ListTag = listType;
    blocks.push(
      <ListTag
        key={`list-${keyPrefix}`}
        className={`space-y-1 pl-4 my-1.5 ${
          listType === 'ul' ? 'list-disc' : 'list-decimal'
        } marker:text-slate-400`}
      >
        {listItems.map((item, i) => (
          <li key={i} className="leading-relaxed">
            {renderInlineFormatting(item)}
          </li>
        ))}
      </ListTag>
    );
    listItems = [];
    listType = null;
  };

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    const bulletMatch = /^[-*•]\s+(.+)$/.exec(trimmed);
    const orderedMatch = /^\d+\.\s+(.+)$/.exec(trimmed);

    if (bulletMatch) {
      if (listType === 'ol') flushList(index);
      listType = 'ul';
      listItems.push(bulletMatch[1]);
      return;
    }

    if (orderedMatch) {
      if (listType === 'ul') flushList(index);
      listType = 'ol';
      listItems.push(orderedMatch[1]);
      return;
    }

    flushList(index);

    if (!trimmed) {
      return;
    }

    blocks.push(
      <p key={`p-${index}`} className="leading-relaxed break-words">
        {renderInlineFormatting(trimmed)}
      </p>
    );
  });

  flushList(lines.length);

  return <div className="space-y-1.5">{blocks}</div>;
}

export function ChatAssistantDrawer({
  isOpen,
  hideLauncher = false,
  onOpen,
  onClose,
  onNavigate,
}: ChatAssistantDrawerProps) {
  const { user } = useAuth();
  const [messages, setMessages] = useState<ChatMessage[]>(() => loadSavedMessages(user?.id));
  const [role, setRole] = useState<ChatbotRole>('guide');
  const [speedMode, setSpeedMode] = useState<ChatSpeedMode>('standard');
  const [input, setInput] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [error, setError] = useState('');
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);

  const threadEndRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);
  const previousUserIdRef = useRef<number | undefined>(user?.id);

  // Switch stored thread cleanly if signed-in user changes
  useEffect(() => {
    if (previousUserIdRef.current !== user?.id) {
      previousUserIdRef.current = user?.id;
      abortControllerRef.current?.abort();
      setIsStreaming(false);
      setError('');
      setLastFailedPrompt(null);
      setMessages(loadSavedMessages(user?.id));
    }
  }, [user?.id]);

  // Persist completed chat turns to localStorage
  useEffect(() => {
    if (isStreaming) return;
    try {
      const nonEmpty = messages.filter((m) => m.text.trim().length > 0).slice(-40);
      localStorage.setItem(getStorageKey(user?.id), JSON.stringify(nonEmpty));
    } catch {
      // Ignore storage quota or private mode issues
    }
  }, [messages, isStreaming, user?.id]);

  // Keep latest message scrolled into view
  useEffect(() => {
    if (isOpen) {
      threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  }, [messages, isOpen, isStreaming]);

  // Focus composer when opening drawer
  useEffect(() => {
    if (isOpen) {
      const timer = setTimeout(() => textareaRef.current?.focus(), 80);
      return () => clearTimeout(timer);
    }
  }, [isOpen]);

  // Escape key closes drawer when open
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Abort in-flight stream on unmount
  useEffect(() => {
    return () => {
      abortControllerRef.current?.abort();
    };
  }, []);

  // Auto-resize textarea height up to 112px
  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 112)}px`;
  }, [input]);

  const activeRoleConfig = useMemo(() => ROLE_MAP[role], [role]);

  const stopGeneration = useCallback(() => {
    abortControllerRef.current?.abort();
    abortControllerRef.current = null;
    setIsStreaming(false);
  }, []);

  const sendMessage = useCallback(
    async (rawText: string) => {
      const trimmed = rawText.trim();
      if (!trimmed || isStreaming) return;

      setError('');
      setLastFailedPrompt(null);
      setInput('');

      // Snapshot history BEFORE adding the new user turn
      const historyPayload = messages
        .filter((m) => m.text.trim().length > 0)
        .slice(-30)
        .map((m) => ({ role: m.role, text: m.text }));

      const now = Date.now();
      const userMessage: ChatMessage = {
        id: `user-${now}-${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        text: trimmed,
        timestamp: now,
      };
      const assistantId = `model-${now + 1}-${Math.random().toString(36).slice(2, 6)}`;
      const placeholderAssistant: ChatMessage = {
        id: assistantId,
        role: 'model',
        text: '',
        timestamp: now + 1,
        persona: role,
      };

      setMessages((prev) => [...prev, userMessage, placeholderAssistant]);
      setIsStreaming(true);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        const token = getStoredToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) {
          headers.Authorization = `Bearer ${token}`;
        }

        const response = await fetch('/api/chat/stream', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            message: trimmed,
            history: historyPayload,
            role,
            mode: speedMode,
          }),
          signal: controller.signal,
        });

        if (!response.ok) {
          let errMessage = `Request failed with status ${response.status}`;
          try {
            const errJson = (await response.json()) as { error?: string };
            if (errJson.error) errMessage = errJson.error;
          } catch {
            // Keep default status error
          }
          throw new Error(errMessage);
        }

        if (!response.body) {
          throw new Error('Streaming response is not supported in this browser.');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let receivedAnyText = false;

        while (true) {
          const { value, done } = await reader.read();
          if (done) break;

          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split('\n\n');
          buffer = frames.pop() ?? '';

          for (const frame of frames) {
            const dataLine = frame
              .split('\n')
              .find((line) => line.startsWith('data: '));
            if (!dataLine) continue;

            let payload: Record<string, unknown>;
            try {
              payload = JSON.parse(dataLine.slice(6)) as Record<string, unknown>;
            } catch {
              continue;
            }

            if (payload.type === 'delta' && typeof payload.text === 'string') {
              receivedAnyText = true;
              const delta = payload.text;
              setMessages((prev) =>
                prev.map((msg) =>
                  msg.id === assistantId ? { ...msg, text: `${msg.text}${delta}` } : msg
                )
              );
            } else if (payload.type === 'done') {
              const referencedEvents = Array.isArray(payload.referencedEvents)
                ? (payload.referencedEvents as ReferencedEvent[])
                : undefined;
              if (referencedEvents && referencedEvents.length > 0) {
                setMessages((prev) =>
                  prev.map((msg) =>
                    msg.id === assistantId ? { ...msg, referencedEvents } : msg
                  )
                );
              }
            } else if (payload.type === 'error') {
              const errMsg =
                typeof payload.error === 'string'
                  ? payload.error
                  : 'Unable to complete response.';
              throw new Error(errMsg);
            }
          }
        }

        if (!receivedAnyText) {
          setMessages((prev) => prev.filter((msg) => msg.id !== assistantId));
          setError('No response text was returned. Please try asking again.');
          setLastFailedPrompt(trimmed);
        }
      } catch (err) {
        if (err instanceof Error && err.name === 'AbortError') {
          // Remove empty assistant placeholder if user cancelled before first token
          setMessages((prev) =>
            prev.filter((msg) => msg.id !== assistantId || msg.text.trim().length > 0)
          );
        } else {
          const msgText =
            err instanceof Error ? err.message : 'Something went wrong while chatting.';
          setError(msgText);
          setLastFailedPrompt(trimmed);
          setMessages((prev) =>
            prev.filter((msg) => msg.id !== assistantId || msg.text.trim().length > 0)
          );
        }
      } finally {
        abortControllerRef.current = null;
        setIsStreaming(false);
      }
    },
    [isStreaming, messages, role, speedMode]
  );

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage(input);
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void sendMessage(input);
    }
  };

  const handleClearConversation = () => {
    stopGeneration();
    setMessages([]);
    setError('');
    setLastFailedPrompt(null);
    try {
      localStorage.removeItem(getStorageKey(user?.id));
    } catch {
      // Ignore storage errors
    }
  };

  const handleRetry = () => {
    if (!lastFailedPrompt || isStreaming) return;
    // Remove the trailing failed user message so retrying does not duplicate it
    setMessages((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === 'user' && last.text === lastFailedPrompt) {
        return prev.slice(0, -1);
      }
      return prev;
    });
    const promptToRetry = lastFailedPrompt;
    setLastFailedPrompt(null);
    setError('');
    // Defer slightly so state settles before snapshotting history
    setTimeout(() => {
      void sendMessage(promptToRetry);
    }, 0);
  };

  const handleOpenEvent = (eventId: number) => {
    onNavigate({ name: 'event-detail', eventId });
    onClose();
  };

  return (
    <>
      {/* Compact Floating Circular Chat Launcher stacked cleanly above Voice Launcher */}
      {!isOpen && !hideLauncher && (
        <div className="fixed bottom-20 right-5 z-40 group">
          <button
            type="button"
            onClick={onOpen}
            aria-label="Open Campus Chat"
            className="w-12 h-12 rounded-full bg-slate-900 text-white shadow-lg hover:bg-slate-800 hover:shadow-xl transition-[background-color,box-shadow,transform] duration-150 hover:scale-105 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <MessageSquare className="w-5 h-5" aria-hidden="true" />
          </button>
          <span
            role="tooltip"
            className="pointer-events-none absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 transition-[opacity,transform] duration-150 shadow-md"
          >
            Campus Chat
          </span>
        </div>
      )}

      {/* Slide-Up Multi-Turn Chat Drawer */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="CampusPulse Chat Assistant"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[420px] h-[min(620px,82vh)] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-4 py-3.5 border-b border-slate-200 flex items-center justify-between gap-3 bg-white shrink-0">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 truncate">
                CampusPulse Chat
              </h2>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {activeRoleConfig.fullTitle}
                <span aria-hidden="true"> · </span>
                {user ? user.name : 'Guest session'}
              </p>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              {messages.length > 0 && (
                <button
                  type="button"
                  onClick={handleClearConversation}
                  title="New conversation"
                  aria-label="Clear chat history"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  New
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Close chat assistant"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Role & Speed Controls */}
          <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 shrink-0">
            <div
              role="group"
              aria-label="Assistant role"
              className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg"
            >
              {ROLE_CONFIGS.map((cfg) => {
                const active = role === cfg.id;
                return (
                  <button
                    key={cfg.id}
                    type="button"
                    disabled={isStreaming}
                    onClick={() => setRole(cfg.id)}
                    className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                      active
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {cfg.label}
                  </button>
                );
              })}
            </div>

            <div
              role="group"
              aria-label="Response speed"
              className="flex items-center gap-1 p-0.5 bg-slate-200/70 rounded-lg shrink-0"
            >
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => setSpeedMode('standard')}
                title="Balanced answers (Gemini 4 Hydrogen)"
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                  speedMode === 'standard'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                disabled={isStreaming}
                onClick={() => setSpeedMode('fast')}
                title="Faster replies (Gemini 3.1 Flash Lite)"
                className={`px-2 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap disabled:opacity-60 ${
                  speedMode === 'fast'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Fast
              </button>
            </div>
          </div>

          {/* Scrollable Message Thread */}
          <div
            role="log"
            aria-live="polite"
            aria-label="Chat conversation thread"
            className="flex-1 overflow-y-auto px-4 py-4 space-y-4 bg-white"
          >
            {messages.length === 0 ? (
              <div className="py-4 space-y-4">
                <div className="space-y-1">
                  <p className="text-sm font-semibold text-slate-900">
                    {activeRoleConfig.fullTitle}
                  </p>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    {activeRoleConfig.description}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-xs font-medium text-slate-500">Try asking</p>
                  {activeRoleConfig.starters.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="w-full text-left px-3 py-2.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 hover:border-slate-300 text-xs text-slate-800 transition-colors leading-relaxed"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              messages.map((msg, idx) => {
                const isUser = msg.role === 'user';
                const isActiveStreamTarget =
                  !isUser && isStreaming && idx === messages.length - 1;
                const senderLabel = isUser
                  ? 'You'
                  : ROLE_MAP[msg.persona ?? role].fullTitle;

                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <div className="flex items-center gap-1.5 text-[11px] text-slate-500 mb-1 px-0.5 tabular-nums">
                      <span className="font-medium text-slate-600">{senderLabel}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatMessageTime(msg.timestamp)}</span>
                    </div>

                    <div
                      className={`max-w-[88%] px-3.5 py-2.5 rounded-xl text-sm ${
                        isUser
                          ? 'bg-blue-700 text-white rounded-br-sm'
                          : 'bg-slate-100 text-slate-900 border border-slate-200 rounded-bl-sm'
                      }`}
                    >
                      {msg.text ? (
                        <FormattedMessageBody text={msg.text} isUser={isUser} />
                      ) : isActiveStreamTarget ? (
                        <span className="text-xs text-slate-500">Thinking...</span>
                      ) : null}
                    </div>

                    {/* Quick-open links for campus events referenced in the reply */}
                    {!isUser && msg.referencedEvents && msg.referencedEvents.length > 0 && (
                      <div className="mt-2 max-w-[88%] w-full space-y-1.5">
                        {msg.referencedEvents.map((ev) => (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={() => handleOpenEvent(ev.id)}
                            className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 bg-white hover:border-blue-300 hover:bg-blue-50/50 text-left transition-colors group"
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-900 group-hover:text-blue-700 truncate">
                                {ev.title}
                              </p>
                              <p className="text-[11px] text-slate-500 truncate tabular-nums">
                                {ev.date} · {ev.time} · {ev.seats_left} seats left
                              </p>
                            </div>
                            <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-blue-700 shrink-0" />
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {/* Inline Error Banner */}
            {error && (
              <div className="px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 flex items-start justify-between gap-2 text-xs text-red-800">
                <div className="flex items-start gap-2 min-w-0">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
                  <span className="leading-relaxed break-words">{error}</span>
                </div>
                {lastFailedPrompt && (
                  <button
                    type="button"
                    onClick={handleRetry}
                    className="inline-flex items-center gap-1 px-2 py-1 text-xs font-semibold text-red-800 hover:bg-red-100 rounded-md shrink-0 whitespace-nowrap"
                  >
                    <RefreshCw className="w-3 h-3" />
                    Retry
                  </button>
                )}
              </div>
            )}

            <div ref={threadEndRef} />
          </div>

          {/* Message Composer */}
          <form
            onSubmit={handleFormSubmit}
            className="p-3 border-t border-slate-200 bg-slate-50 flex items-end gap-2 shrink-0"
          >
            <textarea
              ref={textareaRef}
              rows={1}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleTextareaKeyDown}
              placeholder={`Ask ${activeRoleConfig.fullTitle}...`}
              aria-label="Message CampusPulse Chat"
              disabled={isStreaming}
              className="flex-1 resize-none px-3 py-2 text-sm text-slate-900 bg-white border border-slate-300 rounded-lg placeholder:text-slate-400 focus:outline-none focus:border-blue-600 focus:ring-2 focus:ring-blue-600/15 disabled:bg-slate-100 disabled:text-slate-500 max-h-28 leading-snug"
            />
            {isStreaming ? (
              <button
                type="button"
                onClick={stopGeneration}
                aria-label="Stop generating response"
                className="h-9 px-3 inline-flex items-center justify-center gap-1 text-xs font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 transition-colors shrink-0 whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop
              </button>
            ) : (
              <button
                type="submit"
                disabled={!input.trim()}
                aria-label="Send message"
                className="h-9 w-9 inline-flex items-center justify-center text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40 transition-colors shrink-0"
              >
                <Send className="w-4 h-4" />
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
