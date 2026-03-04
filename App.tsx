import React, { useState, useEffect, useRef, useCallback } from 'react';
import { Mic, MicOff, Users, Radio, Volume2, VolumeX, Signal, Share2 } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { User, Message } from './types';

const WS_URL = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}`;
const APP_URL = process.env.APP_URL || window.location.origin;

export default function App() {
  const [userId, setUserId] = useState<string | null>(null);
  const [users, setUsers] = useState<User[]>([]);
  const [isTalking, setIsTalking] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [activeSpeaker, setActiveSpeaker] = useState<string | null>(null);
  const [micError, setMicError] = useState<string | null>(null);
  const [hasMicPermission, setHasMicPermission] = useState(false);
  
  const wsRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const isMutedRef = useRef(isMuted);
  const activeSpeakerRef = useRef(activeSpeaker);

  // Sync refs with state
  useEffect(() => { isMutedRef.current = isMuted; }, [isMuted]);
  useEffect(() => { activeSpeakerRef.current = activeSpeaker; }, [activeSpeaker]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const audioQueueRef = useRef<{ userId: string; data: string }[]>([]);
  const isPlayingRef = useRef(false);

  // Initialize Audio Context on first interaction
  const initAudio = useCallback(() => {
    if (!audioContextRef.current) {
      audioContextRef.current = new (window.AudioContext || (window as any).webkitAudioContext)();
    }
  }, []);

  const playAudioChunk = useCallback(async (base64Data: string, speakerId: string) => {
    if (isMuted || !audioContextRef.current) return;

    try {
      const binaryString = window.atob(base64Data);
      const bytes = new Uint8Array(binaryString.length);
      for (let i = 0; i < binaryString.length; i++) {
        bytes[i] = binaryString.charCodeAt(i);
      }

      const audioBuffer = await audioContextRef.current.decodeAudioData(bytes.buffer);
      const source = audioContextRef.current.createBufferSource();
      source.buffer = audioBuffer;
      source.connect(audioContextRef.current.destination);
      
      source.onended = () => {
        isPlayingRef.current = false;
        processQueue();
      };

      isPlayingRef.current = true;
      source.start();
    } catch (e) {
      console.error("Error playing audio chunk", e);
      isPlayingRef.current = false;
      processQueue();
    }
  }, [isMuted]);

  const processQueue = useCallback(() => {
    if (isPlayingRef.current || audioQueueRef.current.length === 0) return;
    const next = audioQueueRef.current.shift();
    if (next) {
      playAudioChunk(next.data, next.userId);
    }
  }, [playAudioChunk]);

  const requestMicPermission = async () => {
    try {
      setMicError(null);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      setHasMicPermission(true);
      return stream;
    } catch (err: any) {
      console.error("Failed to get microphone", err);
      const msg = err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError' 
        ? "Permission denied. Please allow microphone access in your browser settings."
        : err.message || "Could not access microphone.";
      setMicError(msg);
      setHasMicPermission(false);
      return null;
    }
  };

  useEffect(() => {
    const connect = () => {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => setIsConnected(true);
      ws.onclose = () => {
        setIsConnected(false);
        setTimeout(connect, 2000);
      };

      ws.onmessage = (event) => {
        const msg: Message = JSON.parse(event.data);
        switch (msg.type) {
          case 'init':
            setUserId(msg.userId);
            setUsers(msg.users);
            break;
          case 'user_joined':
            setUsers(prev => {
              if (prev.some(u => u.id === msg.user.id)) return prev;
              return [...prev, msg.user];
            });
            break;
          case 'user_left':
            setUsers(prev => prev.filter(u => u.id !== msg.userId));
            setActiveSpeaker(prev => prev === msg.userId ? null : prev);
            break;
          case 'talk_start':
            setUsers(prev => prev.map(u => u.id === msg.userId ? { ...u, isTalking: true } : u));
            setActiveSpeaker(msg.userId);
            break;
          case 'talk_stop':
            setUsers(prev => prev.map(u => u.id === msg.userId ? { ...u, isTalking: false } : u));
            setActiveSpeaker(prev => prev === msg.userId ? null : prev);
            break;
          case 'audio_chunk':
            if (!isMutedRef.current) {
              audioQueueRef.current.push({ userId: msg.userId, data: msg.data });
              processQueue();
            }
            break;
        }
      };
    };

    connect();
    return () => {
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [processQueue]); // Removed isMuted and activeSpeaker to prevent reconnect loops

  const startTalking = async () => {
    initAudio();
    if (!isConnected || isTalking) return;

    let stream = streamRef.current;
    if (!stream || !stream.active) {
      stream = await requestMicPermission();
    }

    if (!stream) return;

    try {
      setMicError(null);
      const mediaRecorder = new MediaRecorder(stream);
      mediaRecorderRef.current = mediaRecorder;

      mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0 && wsRef.current?.readyState === WebSocket.OPEN) {
          const reader = new FileReader();
          reader.onloadend = () => {
            const base64data = (reader.result as string).split(',')[1];
            wsRef.current?.send(JSON.stringify({
              type: 'audio_chunk',
              userId,
              data: base64data
            }));
          };
          reader.readAsDataURL(event.data);
        }
      };

      mediaRecorder.start(200); // Send chunks every 200ms
      setIsTalking(true);
      wsRef.current?.send(JSON.stringify({ type: 'talk_start', userId }));
    } catch (err: any) {
      console.error("MediaRecorder error", err);
      setMicError("Failed to start recording.");
      setIsTalking(false);
    }
  };

  const stopTalking = () => {
    if (!isTalking) return;
    
    mediaRecorderRef.current?.stop();
    // We don't stop the tracks here to keep the stream alive for the next PTT
    setIsTalking(false);
    wsRef.current?.send(JSON.stringify({ type: 'talk_stop', userId }));
  };

  const handleShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: 'VoxLink Walkie-Talkie',
          text: 'Únete a mi canal de Walkie-Talkie para hablar en tiempo real.',
          url: APP_URL,
        });
      } catch (err) {
        console.log('Error sharing', err);
      }
    } else {
      navigator.clipboard.writeText(APP_URL);
      alert('Enlace copiado al portapapeles. ¡Envíalo a tus amigos!');
    }
  };

  const currentUser = users.find(u => u.id === userId);
  const otherUsers = users.filter(u => u.id !== userId);

  return (
    <div className="min-h-screen bg-[#E6E6E6] flex items-center justify-center p-4 font-mono">
      {/* Main Walkie-Talkie Device */}
      <div className="w-full max-w-[380px] bg-[#151619] rounded-[40px] shadow-2xl border-4 border-[#2A2B2F] overflow-hidden relative">
        
        {/* Antenna */}
        <div className="absolute top-0 right-12 w-4 h-12 bg-[#151619] -translate-y-full rounded-t-lg border-x-2 border-t-2 border-[#2A2B2F]" />

        {/* Top Section: Status Bar */}
        <div className="p-6 pb-2 flex justify-between items-center border-b border-white/5">
          <div className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${isConnected ? 'bg-green-500 animate-pulse' : 'bg-red-500'}`} />
            <span className="text-[10px] text-white/40 uppercase tracking-widest">
              {isConnected ? 'System Online' : 'Offline'}
            </span>
          </div>
          <div className="flex items-center gap-3">
            <button 
              onClick={handleShare}
              className="text-white/40 hover:text-white transition-colors"
              title="Share Link"
            >
              <Share2 size={16} />
            </button>
            <Signal size={14} className="text-white/40" />
            <button 
              onClick={() => setIsMuted(!isMuted)}
              className="text-white/40 hover:text-white transition-colors"
            >
              {isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
            </button>
          </div>
        </div>

        {/* Display Screen */}
        <div className="p-6">
          <div className="bg-[#1D1E22] rounded-2xl p-4 border border-white/5 shadow-inner min-h-[180px] flex flex-col">
            <div className="flex justify-between items-start mb-4">
              <div>
                <h2 className="text-[10px] text-white/30 uppercase tracking-widest mb-1">Channel 01</h2>
                <p className="text-white font-bold text-lg tracking-tight">VOXLINK-V1</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] text-white/30 uppercase tracking-widest mb-1">Users</p>
                <div className="flex items-center gap-1 text-white/80">
                  <Users size={12} />
                  <span className="text-xs font-bold">{users.length}</span>
                </div>
              </div>
            </div>

            {/* Active Speaker / Status Area */}
            <div className="flex-1 flex flex-col items-center justify-center py-4">
              <AnimatePresence mode="wait">
                {micError ? (
                  <motion.div
                    key="error"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center text-center px-4"
                  >
                    <div className="w-12 h-12 rounded-full bg-red-500/20 flex items-center justify-center mb-2">
                      <MicOff className="text-red-500" size={24} />
                    </div>
                    <p className="text-red-500 text-[10px] font-bold uppercase tracking-wider">
                      Mic Error
                    </p>
                    <p className="text-white/40 text-[8px] mt-1 leading-tight">
                      {micError === "Permission denied" ? "Please allow microphone access in your browser settings." : micError}
                    </p>
                    <button 
                      onClick={requestMicPermission}
                      className="mt-3 px-3 py-1 bg-red-500 text-white text-[8px] font-bold uppercase rounded-full hover:bg-red-600 transition-colors"
                    >
                      Retry Access
                    </button>
                  </motion.div>
                ) : !hasMicPermission ? (
                  <motion.div
                    key="no-permission"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center text-center px-4"
                  >
                    <div className="w-12 h-12 rounded-full bg-white/5 flex items-center justify-center mb-2">
                      <Mic size={24} className="text-white/40" />
                    </div>
                    <p className="text-white/40 text-[10px] font-bold uppercase tracking-wider">
                      Mic Required
                    </p>
                    <button 
                      onClick={requestMicPermission}
                      className="mt-3 px-4 py-2 bg-white/10 text-white text-[10px] font-bold uppercase rounded-full hover:bg-white/20 transition-colors border border-white/10"
                    >
                      Enable Microphone
                    </button>
                  </motion.div>
                ) : activeSpeaker ? (
                  <motion.div
                    key="speaker"
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.9 }}
                    className="flex flex-col items-center"
                  >
                    <div className="relative">
                      <motion.div 
                        animate={{ scale: [1, 1.2, 1] }}
                        transition={{ repeat: Infinity, duration: 1.5 }}
                        className="absolute inset-0 rounded-full bg-green-500/20 blur-xl"
                      />
                      <div className="w-16 h-16 rounded-full bg-green-500 flex items-center justify-center shadow-lg shadow-green-500/20 relative z-10">
                        <Radio className="text-black" size={32} />
                      </div>
                    </div>
                    <p className="mt-4 text-green-500 text-xs font-bold uppercase tracking-[0.2em]">
                      Receiving: {users.find(u => u.id === activeSpeaker)?.name}
                    </p>
                  </motion.div>
                ) : isTalking ? (
                  <motion.div
                    key="talking"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center"
                  >
                    <div className="w-16 h-16 rounded-full bg-red-500 flex items-center justify-center shadow-lg shadow-red-500/20">
                      <Mic className="text-white" size={32} />
                    </div>
                    <p className="mt-4 text-red-500 text-xs font-bold uppercase tracking-[0.2em] animate-pulse">
                      Transmitting...
                    </p>
                  </motion.div>
                ) : (
                  <motion.div
                    key="idle"
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    className="flex flex-col items-center opacity-30"
                  >
                    <div className="w-16 h-16 rounded-full border-2 border-dashed border-white/20 flex items-center justify-center">
                      <MicOff size={32} className="text-white" />
                    </div>
                    <p className="mt-4 text-white text-[10px] uppercase tracking-[0.2em]">
                      Standby Mode
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* User List Overlay (Horizontal Scroll) */}
        <div className="px-6 mb-6">
          <div className="flex gap-2 overflow-x-auto pb-2 scrollbar-hide">
            {users.map((u) => (
              <div 
                key={u.id}
                className={`flex-shrink-0 px-3 py-1 rounded-full border text-[10px] font-bold uppercase tracking-wider transition-all
                  ${u.id === userId ? 'border-white/40 text-white' : 'border-white/10 text-white/40'}
                  ${u.isTalking ? 'bg-green-500/20 border-green-500 text-green-500' : ''}
                `}
              >
                {u.id === userId ? 'You' : u.name}
              </div>
            ))}
          </div>
        </div>

        {/* PTT Button Section */}
        <div className="p-8 pt-0 flex flex-col items-center gap-6">
          <div className="relative group">
            {/* Button Shadow/Depth */}
            <div className="absolute inset-0 bg-black/40 rounded-full translate-y-2" />
            
            <motion.button
              onMouseDown={startTalking}
              onMouseUp={stopTalking}
              onMouseLeave={stopTalking}
              onTouchStart={startTalking}
              onTouchEnd={stopTalking}
              whileTap={{ y: 4 }}
              className={`
                w-32 h-32 rounded-full border-8 border-[#2A2B2F] flex flex-col items-center justify-center gap-2 relative z-10 transition-colors
                ${isTalking ? 'bg-red-600' : 'bg-[#2A2B2F] hover:bg-[#35363B]'}
                ${!isConnected ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}
              `}
            >
              <div className={`w-12 h-12 rounded-full flex items-center justify-center ${isTalking ? 'bg-white/20' : 'bg-black/20'}`}>
                <Mic size={24} className={isTalking ? 'text-white' : 'text-white/40'} />
              </div>
              <span className={`text-[10px] font-black uppercase tracking-widest ${isTalking ? 'text-white' : 'text-white/40'}`}>
                {isTalking ? 'Talking' : 'Push'}
              </span>
            </motion.button>
          </div>

          <div className="grid grid-cols-3 gap-8 w-full">
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#1D1E22] border border-white/5 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-white/20" />
              </div>
              <span className="text-[8px] text-white/20 uppercase font-bold">Vol</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#1D1E22] border border-white/5 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-white/20" />
              </div>
              <span className="text-[8px] text-white/20 uppercase font-bold">Ch</span>
            </div>
            <div className="flex flex-col items-center gap-2">
              <div className="w-8 h-8 rounded-lg bg-[#1D1E22] border border-white/5 flex items-center justify-center">
                <div className="w-1 h-1 rounded-full bg-white/20" />
              </div>
              <span className="text-[8px] text-white/20 uppercase font-bold">Menu</span>
            </div>
          </div>
        </div>

        {/* Speaker Grille Pattern */}
        <div className="p-6 bg-[#1D1E22] border-t border-white/5">
          <div className="grid grid-cols-8 gap-2 opacity-10">
            {Array.from({ length: 32 }).map((_, i) => (
              <div key={i} className="w-1 h-1 rounded-full bg-white" />
            ))}
          </div>
        </div>
      </div>

      {/* Background Decorative Elements */}
      <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-green-500/5 rounded-full blur-[120px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-red-500/5 rounded-full blur-[120px]" />
      </div>
    </div>
  );
}
