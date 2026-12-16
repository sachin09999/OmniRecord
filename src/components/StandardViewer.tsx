import React, { useEffect, useRef, useState } from 'react';
import type { Camera, RecordingItem } from '../types/camera';
import { PlaybackTimeline } from './PlaybackTimeline';
import { ModernLoadingSpinner } from './ModernLoadingSpinner';
import { fetchNvrRecordings } from '../services/nvrService';
import { getAppConfig, buildNvrRtspCredentials } from '../services/configService';
import {
  ChevronLeft,
  FileText,
  CheckCircle,
  Clock
} from 'lucide-react';

interface StandardViewerProps {
  camera: Camera;
  activeRecording: RecordingItem | null;
  onClose: () => void;
  onBackToRecordings: () => void;
  currentDate: string;
  onOpenStickyNotes: () => void;
  apiBaseUrl?: string;
  authToken?: string;
}

export const StandardViewer: React.FC<StandardViewerProps> = ({
  camera,
  activeRecording,
  onClose,
  onBackToRecordings,
  currentDate,
  onOpenStickyNotes,
}) => {
  const [viewDate] = useState<string>(currentDate);
  const [notification, setNotification] = useState<string | null>(null);
  const [isLiveMode, setIsLiveMode] = useState<boolean>(!activeRecording);
  const [isWebRTCPlaying, setIsWebRTCPlaying] = useState<boolean>(false);
  const [streamError, setStreamError] = useState<string | null>(null);
  
  const [recordings, setRecordings] = useState<RecordingItem[]>([]);
  const [selectedRecording, setSelectedRecording] = useState<RecordingItem | null>(activeRecording);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);
  
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const seekSeqRef = useRef<number>(0);

  const triggerToast = (msg: string) => {
    setNotification(msg);
    setTimeout(() => setNotification(null), 3000);
  };

  // Fetch NVR recordings on mount
  useEffect(() => {
    const loadRecordings = async () => {
      if (!camera.nvrChannelId) return;
      
      const startOfDay = new Date(viewDate);
      startOfDay.setHours(0, 0, 0, 0);
      const endOfDay = new Date(viewDate);
      endOfDay.setHours(23, 59, 59, 999);
      
      const items = await fetchNvrRecordings(camera.nvrChannelId, startOfDay, endOfDay);
      setRecordings(items);
      
      if (!isLiveMode && !selectedRecording && items.length > 0) {
        setSelectedRecording(items[0]);
      }
    };
    
    loadRecordings();
  }, [camera.nvrChannelId, viewDate]);

  // Handle WebRTC Streaming via go2rtc for BOTH Live and Historical
  useEffect(() => {
    if (!videoRef.current) return;
    const video = videoRef.current;

    let isCancelled = false;
    const pc = new RTCPeerConnection();
    pcRef.current = pc;
    let activeDynamicStreamName: string | null = null;
    
    const formatRtspUtc = (d: Date): string => {
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      const hh = String(d.getUTCHours()).padStart(2, '0');
      const mi = String(d.getUTCMinutes()).padStart(2, '0');
      const ss = String(d.getUTCSeconds()).padStart(2, '0');
      return `${yyyy}${mm}${dd}T${hh}${mi}${ss}Z`;
    };

    const startStream = async () => {
      try {
        setIsWebRTCPlaying(false);
        setStreamError(null);
        
        // Hikvision RTSP channels usually require '01' suffix for main stream (e.g., '4' -> '401')
        const rawChan = camera.nvrChannelId || '1';
        const rtspChan = rawChan.length < 3 ? `${rawChan}01` : rawChan;
        
        const cfg = getAppConfig();
        const creds = buildNvrRtspCredentials(cfg);
        const nvrHost = cfg.nvrIp || '10.10.12.2';
        const rtspPort = cfg.nvrRtspPort || '554';

        let rtspUrl = '';
        if (isLiveMode) {
          // Live NVR stream
          rtspUrl = `rtsp://${creds}@${nvrHost}:${rtspPort}/Streaming/Channels/${rtspChan}`;
        } else if (selectedRecording && selectedRecording.startTime) {
          // Historical NVR playback stream - use exact UTC timestamps expected by Hikvision RTSP
          const startDate = new Date(selectedRecording.startTime);
          const endDate = new Date(startDate.getTime() + 6 * 3600 * 1000);
          const startStr = formatRtspUtc(startDate);
          const endStr = formatRtspUtc(endDate);
          rtspUrl = `rtsp://${creds}@${nvrHost}:${rtspPort}/Streaming/tracks/${rtspChan}?starttime=${startStr}&endtime=${endStr}`;
        } else {
          return;
        }

        // 2. Register stream with go2rtc dynamically (unique key for playback seeks avoids stale RTSP frames)
        seekSeqRef.current += 1;
        const streamName = isLiveMode
          ? `nvr_${rawChan}_live`
          : `nvr_${rawChan}_playback_${seekSeqRef.current}`;
        if (!isLiveMode) {
          activeDynamicStreamName = streamName;
        }
        if (isCancelled) return;
        const putRes = await fetch(`/api/streams?src=${encodeURIComponent(rtspUrl)}&name=${encodeURIComponent(streamName)}`, {
          method: 'PUT'
        });
        if (!putRes.ok) {
          console.error('[NVR Viewer] Failed to register stream with go2rtc:', await putRes.text());
        }
        if (isCancelled) return;

        // 3. Negotiate WebRTC connection
        pc.addTransceiver('video', { direction: 'recvonly' });

        pc.ontrack = (event) => {
          if (isCancelled) return;
          const mediaStream = event.streams?.[0] ?? new MediaStream([event.track]);
          if (video.srcObject !== mediaStream) {
            video.srcObject = mediaStream;
            video.play().catch(e => console.warn('Autoplay prevented:', e));
          }
        };

        video.onplaying = () => {
          if (!isCancelled) setIsWebRTCPlaying(true);
        };

        const offer = await pc.createOffer();
        if (isCancelled) return;
        await pc.setLocalDescription(offer);

        const res = await fetch(`/api/webrtc?src=${encodeURIComponent(streamName)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ type: offer.type, sdp: offer.sdp || '' })
        });
        if (isCancelled) return;

        if (!res.ok) {
          throw new Error(`go2rtc returned HTTP ${res.status}: ${await res.text()}`);
        }
        
        const resText = await res.text();
        let sdpAnswer = resText;
        try {
          const json = JSON.parse(resText);
          if (json && json.sdp) sdpAnswer = json.sdp;
        } catch (e) {
          // ignore
        }
        
        if (isCancelled) return;
        await pc.setRemoteDescription({ type: 'answer', sdp: sdpAnswer });
      } catch (err) {
        if (!isCancelled) {
          const message = err instanceof Error ? err.message : 'WebRTC stream connection failed';
          console.error('[NVR Viewer] Connection failed:', err);
          setStreamError(message);
        }
      }
    };

    startStream();

    return () => {
      isCancelled = true;
      pc.close();
      video.pause();
      video.srcObject = null;
      if (activeDynamicStreamName) {
        fetch(`/api/streams?src=${encodeURIComponent(activeDynamicStreamName)}`, {
          method: 'DELETE'
        }).catch(() => {});
      }
    };
  }, [isLiveMode, selectedRecording, camera]);

  let currentHourLabel: string | null = null;
  if (selectedRecording?.startTime) {
    const d = new Date(selectedRecording.startTime);
    if (!isNaN(d.getTime())) {
      currentHourLabel = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-[#0F1115] text-white flex flex-col h-screen w-screen overflow-hidden select-none font-sans">
      {/* Sleek Dark Top Bar */}
      <div className="h-13 bg-[#181B20] border-b border-[#262A34] px-5 py-2.5 flex items-center justify-between z-30 shrink-0">
        <div className="flex items-center gap-4">
          <button
            onClick={onBackToRecordings}
            className="px-3 py-1.5 rounded-lg bg-[#242832] hover:bg-[#2E3442] text-gray-200 border border-[#343B4B] transition text-xs font-semibold flex items-center gap-1.5 shadow-sm"
          >
            <ChevronLeft className="w-4 h-4" />
            <span>Recordings</span>
          </button>

          <div className="h-4 w-px bg-[#262A34]"></div>

          <div className="flex items-center gap-3">
            <h1 className="font-bold text-sm text-white tracking-wide">{camera.name}</h1>
            <span className="font-mono text-xs font-bold text-indigo-300 bg-indigo-950/80 px-2.5 py-0.5 rounded border border-indigo-800/60">
              {currentDate}
            </span>
            {isLiveMode ? (
              <span className="font-mono text-xs font-extrabold text-red-300 bg-red-950/80 px-2.5 py-0.5 rounded border border-red-800/60 flex items-center gap-1.5 shadow-sm animate-pulse">
                <span className="w-2 h-2 rounded-full bg-red-500 animate-ping"></span>
                <span>LIVE STREAM (REAL-TIME)</span>
              </span>
            ) : currentHourLabel ? (
              <span className="font-mono text-xs font-extrabold text-emerald-300 bg-emerald-950/80 px-2.5 py-0.5 rounded border border-emerald-800/60 flex items-center gap-1.5 shadow-sm">
                <Clock className="w-3.5 h-3.5 text-emerald-400" />
                <span>{currentHourLabel}</span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={onClose}
            className="px-3 py-1.5 rounded-lg bg-red-950/40 hover:bg-red-900/60 text-red-300 border border-red-800/50 transition text-xs font-semibold"
          >
            Exit
          </button>
        </div>
      </div>

      {/* Main 2D Video Player */}
      <div className="relative flex-1 min-h-0 bg-black flex items-center justify-center">
        <video 
          ref={(el) => {
            videoRef.current = el;
            setVideoElement(el);
          }}
          className="w-full h-full object-contain"
          muted 
          playsInline 
        />

        {!isWebRTCPlaying && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-[#0A0C0E]/40 backdrop-blur-sm pointer-events-none">
            {streamError ? (
              <div className="bg-[#181B20]/95 border border-red-500/40 text-red-300 rounded-xl px-5 py-3 text-xs font-semibold shadow-2xl max-w-md text-center">
                <div>Stream connection failed</div>
                <div className="mt-1 text-[11px] font-mono text-red-200/80 break-all">{streamError}</div>
              </div>
            ) : (
              <ModernLoadingSpinner label="Loading Stream..." sublabel="" />
            )}
          </div>
        )}

        {notification && (
          <div className="absolute top-6 right-6 z-40 bg-[#181B20]/95 border border-emerald-500/40 text-emerald-300 rounded-xl px-4 py-2 text-xs font-semibold shadow-2xl flex items-center gap-2 backdrop-blur-md">
            <CheckCircle className="w-4 h-4 text-emerald-400" />
            <span>{notification}</span>
          </div>
        )}

        {/* Floating Dark Glassmorphism Toolbar */}
        <div className="absolute bottom-8 left-1/2 -translate-x-1/2 z-30 bg-[#14171D]/90 border border-[#2A2F3D] rounded-xl p-1.5 shadow-2xl flex items-center gap-1.5 backdrop-blur-lg">
          <button
            onClick={onOpenStickyNotes}
            className="px-3 py-1.5 rounded-lg text-gray-300 hover:bg-[#222733] hover:text-white transition flex items-center gap-1.5 text-xs font-semibold"
            title="Sticky Notes & Annotations"
          >
            <FileText className="w-4 h-4 text-amber-400" />
            <span>Notes & Annotations</span>
          </button>
        </div>

        {/* Floating Bottom-Right Live/Recorded Toggle Badge */}
        <button
          onClick={() => {
            if (isLiveMode) {
              if (!selectedRecording && recordings.length > 0) {
                setSelectedRecording(recordings[0]);
              }
              setIsLiveMode(false);
            } else {
              setIsLiveMode(true);
              triggerToast('Switched to Live Camera Stream');
            }
          }}
          className={`absolute bottom-6 right-6 z-40 px-3.5 py-1.5 rounded-full text-[11px] font-extrabold transition-all duration-200 shadow-2xl flex items-center gap-1.5 backdrop-blur-md cursor-pointer border ${
            isLiveMode
              ? 'bg-red-600 text-white border-red-400 ring-2 ring-red-500/80 shadow-red-600/50 animate-pulse'
              : 'bg-[#4F46E5] text-white border-indigo-400 shadow-indigo-600/50 hover:bg-indigo-500'
          }`}
        >
          <span className={`w-2 h-2 rounded-full ${isLiveMode ? 'bg-white animate-ping' : 'bg-white'}`} />
          <span>{isLiveMode ? 'LIVE' : 'RECORDED'}</span>
        </button>
      </div>

      {/* Docked Timeline */}
      {!isLiveMode && (
        <div className="relative z-30 border-t border-[#262A34] bg-[#121418] shrink-0">
          <PlaybackTimeline
            currentDate={viewDate}
            recordings={recordings}
            neighbors={{ previous: null, next: null }}
            onSelectRecording={(rec) => {
              setSelectedRecording(rec);
              setIsLiveMode(false);
            }}
            activeRecording={selectedRecording}
            videoElement={videoElement}
            camera={camera}
          />
        </div>
      )}
    </div>
  );
};
