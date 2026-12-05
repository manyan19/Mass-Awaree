import React, { useEffect, useRef, useState } from 'react';
import { Mic, Square, Send, Volume2, MessageSquare, Trash2, AlertCircle } from 'lucide-react';
import { apiFetch, formatTimeShort, speakInstruction } from '../lib/api';
import { CommunicationItem, UserProfile, VenueOverview } from '../types';

interface VoiceCommsPageProps {
  user: UserProfile;
  overview: VenueOverview;
}

export const VoiceCommsPage: React.FC<VoiceCommsPageProps> = ({ user, overview }) => {
  const isHead = user.role === 'management_head';

  const [messages, setMessages] = useState<CommunicationItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [recipientUserId, setRecipientUserId] = useState<string>('');
  const [textInput, setTextInput] = useState('');
  const [sendingText, setSendingText] = useState(false);

  // Voice recording state
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSec, setRecordSec] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedUrl, setRecordedUrl] = useState<string | null>(null);
  const [voiceNoteCaption, setVoiceNoteCaption] = useState('');
  const [sendingVoice, setSendingVoice] = useState(false);

  const loadMessages = async () => {
    try {
      const list = await apiFetch<CommunicationItem[]>(
        `/api/comms?venue_id=${encodeURIComponent(overview.venue.id)}`
      );
      setMessages(list);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadMessages();
    const id = window.setInterval(loadMessages, 4000);
    return () => {
      window.clearInterval(id);
      if (timerRef.current) window.clearInterval(timerRef.current);
      if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    };
  }, [overview.venue.id]);

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!textInput.trim()) return;
    setSendingText(true);
    setError(null);
    try {
      const selectedVol = overview.volunteers.find((v) => v.user_id === recipientUserId);
      await apiFetch('/api/comms/text', {
        method: 'POST',
        body: JSON.stringify({
          venue_id: overview.venue.id,
          text_content: textInput,
          recipient_id: isHead && recipientUserId ? recipientUserId : null,
          recipient_name: isHead ? selectedVol?.full_name || 'All Venue Volunteers' : 'Management Control Head',
        }),
      });
      setTextInput('');
      loadMessages();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSendingText(false);
    }
  };

  const startRecording = async () => {
    setError(null);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setError('Audio recording API unavailable. Use localhost or HTTPS.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      mr.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || 'audio/webm' });
        if (recordedUrl) URL.revokeObjectURL(recordedUrl);
        setRecordedBlob(blob);
        setRecordedUrl(URL.createObjectURL(blob));
        stream.getTracks().forEach((t) => t.stop());
      };
      mr.start();
      mediaRecorderRef.current = mr;
      setRecordSec(0);
      setIsRecording(true);
      timerRef.current = window.setInterval(() => {
        setRecordSec((s) => s + 1);
      }, 1000);
    } catch (err: any) {
      setError(err?.name === 'NotAllowedError' ? 'Microphone permission denied.' : err.message);
    }
  };

  const stopRecording = () => {
    if (timerRef.current) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
  };

  const discardRecording = () => {
    if (recordedUrl) URL.revokeObjectURL(recordedUrl);
    setRecordedBlob(null);
    setRecordedUrl(null);
    setRecordSec(0);
  };

  const handleSendVoice = async () => {
    if (!recordedBlob) return;
    setSendingVoice(true);
    setError(null);
    try {
      const selectedVol = overview.volunteers.find((v) => v.user_id === recipientUserId);
      const form = new FormData();
      form.append('venue_id', overview.venue.id);
      form.append('duration_sec', String(Math.max(1, recordSec)));
      if (isHead && recipientUserId) {
        form.append('recipient_id', recipientUserId);
        if (selectedVol) form.append('recipient_name', selectedVol.full_name);
      } else if (!isHead) {
        form.append('recipient_name', 'Management Control Head');
      }
      if (voiceNoteCaption.trim()) {
        form.append('text_note', voiceNoteCaption.trim());
      }
      form.append('audio', recordedBlob, 'voice_note.webm');

      await apiFetch('/api/comms/voice', {
        method: 'POST',
        body: form,
      });
      discardRecording();
      setVoiceNoteCaption('');
      loadMessages();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSendingVoice(false);
    }
  };

  const fmtSec = (s: number) => `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-bold text-white flex items-center gap-2">
          <Mic className="w-5 h-5 text-cyan-400" />
          Voice & Text Communication Channel
        </h1>
        <p className="text-xs text-slate-400">
          Asynchronous voice notes & operational text messaging between Management Head and venue Volunteers.
        </p>
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-center gap-2">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Left: Recorder & Text Composer */}
        <div className="lg:col-span-5 space-y-4">
          {isHead && (
            <div className="glass-panel rounded-2xl p-4 border border-white/10 text-xs">
              <label className="block text-slate-300 font-medium mb-1.5">Target Recipient</label>
              <select
                value={recipientUserId}
                onChange={(e) => setRecipientUserId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-white"
              >
                <option value="">All Venue Volunteers (Broadcast)</option>
                {overview.volunteers
                  .filter((v) => v.user_id)
                  .map((v) => (
                    <option key={v.id} value={v.user_id!}>
                      {v.full_name} ({v.volunteer_code})
                    </option>
                  ))}
              </select>
            </div>
          )}

          {/* Voice Note Recorder */}
          <div className="glass-panel rounded-2xl p-5 border border-white/10 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">
                {isHead ? 'Record Voice Instruction' : 'Record Voice Message to Management'}
              </h2>
              <span className="font-mono text-xs text-cyan-300">{fmtSec(recordSec)}</span>
            </div>

            <div className="p-4 rounded-xl bg-slate-950/70 border border-white/10 flex flex-col items-center justify-center gap-3">
              {isRecording ? (
                <>
                  <div className="w-12 h-12 rounded-full bg-red-500/25 border border-red-400 flex items-center justify-center animate-pulse">
                    <Mic className="w-6 h-6 text-red-400" />
                  </div>
                  <div className="text-xs text-red-300 font-mono">RECORDING · {fmtSec(recordSec)}</div>
                  <button
                    onClick={stopRecording}
                    className="px-4 py-2 rounded-xl bg-red-500 hover:bg-red-400 text-white text-xs font-bold flex items-center gap-1.5"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Stop Recording
                  </button>
                </>
              ) : recordedUrl ? (
                <div className="w-full space-y-3">
                  <audio src={recordedUrl} controls className="w-full h-9" />
                  <input
                    value={voiceNoteCaption}
                    onChange={(e) => setVoiceNoteCaption(e.target.value)}
                    placeholder="Optional short label (e.g. West Gate Diversion)..."
                    className="w-full px-3 py-1.5 rounded-lg bg-slate-900 border border-white/10 text-xs text-white"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      onClick={discardRecording}
                      className="px-3 py-2 rounded-xl bg-white/5 hover:bg-white/10 text-slate-300 text-xs flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" /> Discard
                    </button>
                    <button
                      onClick={handleSendVoice}
                      disabled={sendingVoice}
                      className="flex-1 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {sendingVoice ? 'Uploading...' : 'Send Voice Note'}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <button
                    onClick={startRecording}
                    className="w-14 h-14 rounded-full bg-gradient-to-br from-cyan-500 to-violet-600 hover:brightness-110 flex items-center justify-center shadow-glow transition-all"
                  >
                    <Mic className="w-6 h-6 text-white" />
                  </button>
                  <span className="text-xs text-slate-400">Click microphone to record voice note</span>
                </>
              )}
            </div>
          </div>

          {/* Text Messaging */}
          <form onSubmit={handleSendText} className="glass-panel rounded-2xl p-5 border border-white/10 space-y-3">
            <h2 className="text-sm font-semibold text-white flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-cyan-400" />
              Text Message
            </h2>
            <textarea
              rows={3}
              value={textInput}
              onChange={(e) => setTextInput(e.target.value)}
              placeholder={
                isHead ? 'Type operational instruction for volunteers...' : 'Type status update for Management Head...'
              }
              className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-white/10 text-xs text-white focus:outline-none focus:border-cyan-400"
            />
            <button
              type="submit"
              disabled={sendingText || !textInput.trim()}
              className="w-full py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-400/40 text-cyan-200 text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              {sendingText ? 'Sending...' : 'Send Text Message'}
            </button>
          </form>
        </div>

        {/* Right: Channel Feed */}
        <div className="lg:col-span-7 glass-panel rounded-2xl p-5 border border-white/10 flex flex-col">
          <div className="flex items-center justify-between mb-3">
            <h2 className="text-sm font-semibold text-white">Venue Communication Log</h2>
            <span className="text-[11px] font-mono text-slate-400">{messages.length} messages</span>
          </div>

          {loading ? (
            <div className="py-12 text-center text-xs text-slate-500">Loading messages...</div>
          ) : messages.length === 0 ? (
            <div className="py-12 text-center text-xs text-slate-500">No messages recorded yet.</div>
          ) : (
            <div className="space-y-3 max-h-[540px] overflow-y-auto pr-1">
              {messages.map((m) => {
                const isMine = m.sender_id === user.id;
                return (
                  <div
                    key={m.id}
                    className={`p-3.5 rounded-xl border ${
                      isMine
                        ? 'bg-cyan-500/10 border-cyan-400/30'
                        : 'bg-slate-950/70 border-white/10'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white">{m.sender_name}</span>
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-mono bg-white/5 text-slate-300 uppercase">
                          {m.sender_role.replace('_', ' ')}
                        </span>
                        {m.recipient_name && (
                          <span className="text-[10px] text-cyan-300">→ {m.recipient_name}</span>
                        )}
                      </div>
                      <span className="text-[10px] font-mono text-slate-400">{formatTimeShort(m.created_at)}</span>
                    </div>

                    {m.text_content && (
                      <div className="flex items-start justify-between gap-2">
                        <p className="text-xs text-slate-200 leading-relaxed">{m.text_content}</p>
                        <button
                          onClick={() => speakInstruction(m.text_content!)}
                          className="p-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-cyan-300 shrink-0"
                          title="Read aloud (TTS)"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}

                    {m.message_type === 'voice' && m.audio_url && (
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <audio src={m.audio_url} controls className="h-8 flex-1 min-w-[200px]" />
                        <span className="text-[11px] font-mono text-violet-300">
                          Voice Note · {m.duration_sec ? `${m.duration_sec}s` : 'Audio'}
                        </span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
