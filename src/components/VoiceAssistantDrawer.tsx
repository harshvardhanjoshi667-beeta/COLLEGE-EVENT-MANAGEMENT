import React, { useEffect, useRef, useState, useCallback } from 'react';
import {
  Mic,
  MicOff,
  PhoneOff,
  Send,
  Volume2,
  X,
  Loader2,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { getStoredToken } from '../services/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import {
  LIVE_INPUT_SAMPLE_RATE,
  LIVE_OUTPUT_SAMPLE_RATE,
  computeRmsLevel,
  decodePcm24kToAudioBuffer,
  float32ToPcm16Base64,
} from '../utils/pcmAudio.ts';

interface VoiceAssistantDrawerProps {
  onDataUpdated: () => void;
  isOpen?: boolean;
  hideLauncher?: boolean;
  onOpen?: () => void;
  onClose?: () => void;
}

interface TranscriptEntry {
  id: string;
  role: 'user' | 'assistant' | 'action';
  text: string;
}

const VOICE_OPTIONS = ['Zephyr', 'Kore', 'Puck', 'Charon', 'Fenrir'] as const;
type VoiceOption = (typeof VOICE_OPTIONS)[number];

type ConnectionState = 'idle' | 'connecting' | 'connected';

export function VoiceAssistantDrawer({
  onDataUpdated,
  isOpen: controlledIsOpen,
  hideLauncher = false,
  onOpen,
  onClose,
}: VoiceAssistantDrawerProps) {
  const { user } = useAuth();
  const [uncontrolledIsOpen, setUncontrolledIsOpen] = useState(false);
  const isOpen = controlledIsOpen !== undefined ? controlledIsOpen : uncontrolledIsOpen;
  const [connectionState, setConnectionState] = useState<ConnectionState>('idle');
  const [isMuted, setIsMuted] = useState(false);
  const [isAssistantSpeaking, setIsAssistantSpeaking] = useState(false);
  const [voiceName, setVoiceName] = useState<VoiceOption>('Zephyr');
  const [micLevel, setMicLevel] = useState(0);
  const [error, setError] = useState('');
  const [textInput, setTextInput] = useState('');
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);

  // Refs used inside audio/WebSocket callbacks to avoid stale closures
  const wsRef = useRef<WebSocket | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const inputAudioCtxRef = useRef<AudioContext | null>(null);
  const outputAudioCtxRef = useRef<AudioContext | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const sourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());
  const isMutedRef = useRef<boolean>(false);
  const isConnectedRef = useRef<boolean>(false);
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    isMutedRef.current = isMuted;
  }, [isMuted]);

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript]);

  const stopQueuedPlayback = useCallback(() => {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Source may already be stopped
      }
    }
    activeSourcesRef.current.clear();
    nextStartTimeRef.current = 0;
    setIsAssistantSpeaking(false);
  }, []);

  const cleanupSession = useCallback(() => {
    isConnectedRef.current = false;
    stopQueuedPlayback();

    if (processorRef.current) {
      processorRef.current.onaudioprocess = null;
      try {
        processorRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      processorRef.current = null;
    }

    if (sourceNodeRef.current) {
      try {
        sourceNodeRef.current.disconnect();
      } catch {
        // Ignore disconnect errors
      }
      sourceNodeRef.current = null;
    }

    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        track.stop();
      }
      mediaStreamRef.current = null;
    }

    if (inputAudioCtxRef.current) {
      inputAudioCtxRef.current.close().catch(() => {});
      inputAudioCtxRef.current = null;
    }

    if (outputAudioCtxRef.current) {
      outputAudioCtxRef.current.close().catch(() => {});
      outputAudioCtxRef.current = null;
    }

    if (wsRef.current) {
      const ws = wsRef.current;
      wsRef.current = null;
      if (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING) {
        ws.close();
      }
    }

    setMicLevel(0);
    setIsMuted(false);
    setIsAssistantSpeaking(false);
    setConnectionState('idle');
  }, [stopQueuedPlayback]);

  // Ensure hardware resources are released on unmount
  useEffect(() => {
    return () => {
      cleanupSession();
    };
  }, [cleanupSession]);

  const appendTranscript = useCallback((role: TranscriptEntry['role'], text: string) => {
    const trimmed = text;
    if (!trimmed) return;
    setTranscript((prev) => {
      const last = prev[prev.length - 1];
      if (last && last.role === role && role !== 'action') {
        const needsSpace =
          last.text.length > 0 &&
          !last.text.endsWith(' ') &&
          !trimmed.startsWith(' ') &&
          !/^[.,!?;:'")\]}]/.test(trimmed);
        return [
          ...prev.slice(0, -1),
          { ...last, text: `${last.text}${needsSpace ? ' ' : ''}${trimmed}` },
        ];
      }
      return [
        ...prev,
        {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          role,
          text: trimmed.trimStart(),
        },
      ];
    });
  }, []);

  const scheduleAudioChunk = useCallback((base64Pcm: string) => {
    const outputCtx = outputAudioCtxRef.current;
    if (!outputCtx) return;

    if (outputCtx.state === 'suspended') {
      outputCtx.resume().catch(() => {});
    }

    const buffer = decodePcm24kToAudioBuffer(outputCtx, base64Pcm);
    const source = outputCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(outputCtx.destination);

    const now = outputCtx.currentTime;
    const startTime = Math.max(now + 0.02, nextStartTimeRef.current);
    nextStartTimeRef.current = startTime + buffer.duration;

    activeSourcesRef.current.add(source);
    setIsAssistantSpeaking(true);

    source.onended = () => {
      activeSourcesRef.current.delete(source);
      if (activeSourcesRef.current.size === 0) {
        setIsAssistantSpeaking(false);
      }
    };

    source.start(startTime);
  }, []);

  const startConversation = async () => {
    setError('');
    setConnectionState('connecting');

    try {
      // 1. Request microphone access
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      // 2. Initialize separate 16kHz input and 24kHz output AudioContexts
      const inputCtx = new AudioContext({ sampleRate: LIVE_INPUT_SAMPLE_RATE });
      const outputCtx = new AudioContext({ sampleRate: LIVE_OUTPUT_SAMPLE_RATE });
      inputAudioCtxRef.current = inputCtx;
      outputAudioCtxRef.current = outputCtx;

      if (inputCtx.state === 'suspended') await inputCtx.resume();
      if (outputCtx.state === 'suspended') await outputCtx.resume();

      // 3. Connect WebSocket to our Express /api/live-voice bridge
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${protocol}//${window.location.host}/api/live-voice`);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'init',
            token: getStoredToken(),
            voiceName,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        } catch {
          return;
        }

        if (msg.type === 'ready') {
          isConnectedRef.current = true;
          setConnectionState('connected');

          // Start streaming 16kHz PCM audio from microphone
          const sourceNode = inputCtx.createMediaStreamSource(stream);
          const processor = inputCtx.createScriptProcessor(4096, 1, 1);
          sourceNodeRef.current = sourceNode;
          processorRef.current = processor;

          // Mute local monitor output while keeping ScriptProcessor active
          const silentGain = inputCtx.createGain();
          silentGain.gain.value = 0;

          processor.onaudioprocess = (audioEvent) => {
            if (!isConnectedRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
              return;
            }
            if (isMutedRef.current) {
              setMicLevel(0);
              return;
            }

            const channelData = audioEvent.inputBuffer.getChannelData(0);
            setMicLevel(computeRmsLevel(channelData));
            const base64Audio = float32ToPcm16Base64(channelData, inputCtx.sampleRate);
            wsRef.current.send(JSON.stringify({ type: 'audio', audio: base64Audio }));
          };

          sourceNode.connect(processor);
          processor.connect(silentGain);
          silentGain.connect(inputCtx.destination);
          return;
        }

        if (msg.type === 'audio' && typeof msg.audio === 'string') {
          scheduleAudioChunk(msg.audio);
          return;
        }

        if (msg.type === 'interrupted') {
          stopQueuedPlayback();
          return;
        }

        if (msg.type === 'input_transcript' && typeof msg.text === 'string') {
          appendTranscript('user', msg.text);
          return;
        }

        if (msg.type === 'output_transcript' && typeof msg.text === 'string') {
          appendTranscript('assistant', msg.text);
          return;
        }

        if (msg.type === 'action' && typeof msg.summary === 'string') {
          appendTranscript('action', msg.summary);
          onDataUpdated();
          return;
        }

        if (msg.type === 'error') {
          const message =
            typeof msg.message === 'string' ? msg.message : 'Voice session encountered an error.';
          setError(message);
          cleanupSession();
          return;
        }

        if (msg.type === 'closed') {
          cleanupSession();
        }
      };

      ws.onerror = () => {
        setError(
          isConnectedRef.current
            ? 'Live voice connection was interrupted. Please try again.'
            : 'Live voice requires a persistent WebSocket server and is unavailable on serverless hosts like Vercel. Use Campus Chat instead.'
        );
        cleanupSession();
      };

      ws.onclose = () => {
        if (isConnectedRef.current) {
          cleanupSession();
        }
      };
    } catch (err) {
      const msg =
        err instanceof Error && err.name === 'NotAllowedError'
          ? 'Microphone permission was denied. Please allow microphone access in your browser to use voice chat.'
          : err instanceof Error
            ? err.message
            : 'Unable to start voice conversation.';
      setError(msg);
      cleanupSession();
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;

    wsRef.current.send(JSON.stringify({ type: 'text', text: trimmed }));
    appendTranscript('user', trimmed);
    setTextInput('');
  };

  const handleOpenDrawer = () => {
    if (onOpen) {
      onOpen();
    } else {
      setUncontrolledIsOpen(true);
    }
  };

  const handleCloseDrawer = () => {
    if (connectionState !== 'idle') {
      cleanupSession();
    }
    if (onClose) {
      onClose();
    } else {
      setUncontrolledIsOpen(false);
    }
  };

  const levelBars = [0.45, 0.75, 1.0, 0.85, 0.6, 0.9, 0.5];

  return (
    <>
      {/* Compact Floating Circular Voice Launcher with Hover Tooltip */}
      {!isOpen && !hideLauncher && (
        <div className="fixed bottom-5 right-5 z-40 group">
          <button
            type="button"
            onClick={handleOpenDrawer}
            aria-label="Voice Assistant"
            className="w-12 h-12 rounded-full bg-blue-700 text-white shadow-lg hover:bg-blue-800 hover:shadow-xl transition-[background-color,box-shadow,transform] duration-150 hover:scale-105 flex items-center justify-center focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600"
          >
            <Mic className="w-5 h-5" aria-hidden="true" />
          </button>
          <span
            role="tooltip"
            className="pointer-events-none absolute right-full mr-3 top-1/2 -translate-y-1/2 px-2.5 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium whitespace-nowrap opacity-0 translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 group-focus-within:opacity-100 group-focus-within:translate-x-0 transition-[opacity,transform] duration-150 shadow-md"
          >
            Voice Assistant
          </span>
        </div>
      )}

      {/* Slide-Over Voice Conversation Panel */}
      {isOpen && (
        <div
          role="dialog"
          aria-modal="false"
          aria-label="Campus Voice Assistant"
          className="fixed bottom-4 right-4 z-50 w-[calc(100vw-2rem)] sm:w-[410px] max-h-[82vh] bg-white border border-slate-200 rounded-xl shadow-2xl flex flex-col overflow-hidden"
        >
          {/* Header */}
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-3 bg-white">
            <div className="min-w-0">
              <h2 className="font-display text-base font-bold text-slate-900 truncate">
                Campus Voice Assistant
              </h2>
              <p className="text-xs text-slate-500 truncate mt-0.5">
                {connectionState === 'connected'
                  ? isAssistantSpeaking
                    ? 'Speaking response...'
                    : isMuted
                      ? 'Microphone muted'
                      : 'Listening in real time'
                  : connectionState === 'connecting'
                    ? 'Connecting live audio...'
                    : user
                      ? `Signed in as ${user.name}`
                      : 'Ask about campus events & dates'}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Select assistant voice"
                value={voiceName}
                disabled={connectionState !== 'idle'}
                onChange={(e) => setVoiceName(e.target.value as VoiceOption)}
                className="px-2.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg disabled:opacity-60 focus:outline-none focus:border-blue-600"
              >
                {VOICE_OPTIONS.map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={handleCloseDrawer}
                aria-label="Close voice assistant"
                className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Live Audio Activity Bar */}
          <div className="px-5 py-4 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center border transition-colors ${
                  connectionState === 'connected'
                    ? isAssistantSpeaking
                      ? 'bg-blue-700 border-blue-700 text-white'
                      : isMuted
                        ? 'bg-slate-100 border-slate-300 text-slate-500'
                        : 'bg-blue-50 border-blue-200 text-blue-700'
                    : 'bg-white border-slate-200 text-slate-500'
                }`}
              >
                {connectionState === 'connecting' ? (
                  <Loader2 className="w-5 h-5 animate-spin text-blue-700" />
                ) : isAssistantSpeaking ? (
                  <Volume2 className="w-5 h-5" />
                ) : isMuted ? (
                  <MicOff className="w-5 h-5" />
                ) : (
                  <Mic className="w-5 h-5" />
                )}
              </div>

              {/* Real-time amplitude bars */}
              <div className="flex items-center gap-1 h-8" aria-hidden="true">
                {levelBars.map((weight, idx) => {
                  const activeHeight =
                    connectionState !== 'connected'
                      ? 4
                      : isAssistantSpeaking
                        ? 8 + Math.round(((idx * 17) % 18) + 6)
                        : Math.max(4, Math.round(micLevel * 28 * weight));
                  return (
                    <span
                      key={idx}
                      className={`w-1 rounded-full transition-transform duration-100 ${
                        connectionState === 'connected' ? 'bg-blue-700' : 'bg-slate-300'
                      }`}
                      style={{
                        height: '28px',
                        transform: `scaleY(${Math.min(1, activeHeight / 28)})`,
                      }}
                    />
                  );
                })}
              </div>
            </div>

            {/* Primary Call Controls */}
            <div className="flex items-center gap-2 shrink-0">
              {connectionState === 'idle' ? (
                <button
                  type="button"
                  onClick={startConversation}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap"
                >
                  <Mic className="w-3.5 h-3.5" />
                  Start Talking
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={connectionState !== 'connected'}
                    onClick={() => setIsMuted((prev) => !prev)}
                    aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                    className={`p-2 rounded-lg border transition-colors ${
                      isMuted
                        ? 'bg-amber-50 border-amber-300 text-amber-800'
                        : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  </button>
                  <button
                    type="button"
                    onClick={cleanupSession}
                    aria-label="End voice conversation"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-red-700 rounded-lg hover:bg-red-800 transition-colors whitespace-nowrap"
                  >
                    <PhoneOff className="w-3.5 h-3.5" />
                    End
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Error Banner */}
          {error && (
            <div className="mx-4 mt-4 px-3.5 py-2.5 rounded-lg border border-red-200 bg-red-50 flex items-start gap-2 text-xs text-red-800">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-700" />
              <span className="leading-relaxed">{error}</span>
            </div>
          )}

          {/* Live Transcript Area */}
          <div className="flex-1 overflow-y-auto p-4 space-y-3 min-h-[220px] max-h-[340px] bg-white">
            {transcript.length === 0 ? (
              <div className="py-6 text-center space-y-3">
                <p className="text-sm font-semibold text-slate-900">
                  Have a live conversation about campus events
                </p>
                <p className="text-xs text-slate-600 leading-relaxed max-w-xs mx-auto">
                  Press <span className="font-semibold text-slate-800">Start Talking</span> and try
                  asking:
                </p>
                <div className="space-y-1.5 text-xs text-slate-600 max-w-xs mx-auto text-left border border-slate-200 rounded-lg p-3 bg-slate-50">
                  <p>&ldquo;What technical events are coming up this week?&rdquo;</p>
                  <p>&ldquo;How many seats are left in the UI/UX workshop?&rdquo;</p>
                  <p>&ldquo;Register me for the HackCampus Buildathon.&rdquo;</p>
                </div>
              </div>
            ) : (
              transcript.map((entry) => {
                if (entry.role === 'action') {
                  return (
                    <div
                      key={entry.id}
                      className="flex items-start gap-2 px-3 py-2 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
                      <span>{entry.text}</span>
                    </div>
                  );
                }

                const isUser = entry.role === 'user';
                return (
                  <div
                    key={entry.id}
                    className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                  >
                    <span className="text-[11px] font-medium text-slate-500 mb-1 px-1">
                      {isUser ? 'You' : 'CampusPulse'}
                    </span>
                    <div
                      className={`max-w-[85%] px-3.5 py-2.5 rounded-xl text-sm leading-relaxed ${
                        isUser
                          ? 'bg-blue-700 text-white'
                          : 'bg-slate-100 text-slate-900 border border-slate-200'
                      }`}
                    >
                      {entry.text}
                    </div>
                  </div>
                );
              })
            )}
            <div ref={transcriptEndRef} />
          </div>

          {/* Optional Text Follow-Up While Connected */}
          <form
            onSubmit={handleSendText}
            className="p-3 border-t border-slate-200 bg-slate-50 flex items-center gap-2"
          >
            <input
              type="text"
              value={textInput}
              disabled={connectionState !== 'connected'}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                connectionState === 'connected'
                  ? 'Or type a message to the live session...'
                  : 'Start talking to enable live conversation'
              }
              aria-label="Type a message during live voice conversation"
              className="flex-1 px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg disabled:bg-slate-100 disabled:text-slate-400 focus:outline-none focus:border-blue-600"
            />
            <button
              type="submit"
              disabled={connectionState !== 'connected' || !textInput.trim()}
              aria-label="Send message"
              className="p-2 text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-40 transition-colors"
            >
              <Send className="w-4 h-4" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
