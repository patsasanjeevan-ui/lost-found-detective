import React, { useEffect, useRef, useState } from 'react';
import { Camera, RefreshCw, Upload, X } from 'lucide-react';

export default function CameraCaptureModal({
  open,
  onClose,
  onCaptureFile,
  onFallbackToFiles,
}) {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const [facingMode, setFacingMode] = useState('environment');
  const [cameraError, setCameraError] = useState('');
  const [starting, setStarting] = useState(false);
  const [ready, setReady] = useState(false);

  function stopStream() {
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setReady(false);
  }

  useEffect(() => {
    if (!open) {
      stopStream();
      return undefined;
    }

    let cancelled = false;

    async function startCamera() {
      setStarting(true);
      setCameraError('');
      setReady(false);
      stopStream();

      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        setCameraError('Live camera access is not supported in this browser context.');
        setStarting(false);
        return;
      }

      try {
        let stream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: { ideal: facingMode }, width: { ideal: 1280 }, height: { ideal: 720 } },
            audio: false,
          });
        } catch {
          // Fallback to default camera if facingMode constraint is rejected by laptop webcam
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }

        if (cancelled) {
          for (const t of stream.getTracks()) t.stop();
          return;
        }

        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
          setReady(true);
        }
      } catch (err) {
        const msg =
          err?.name === 'NotAllowedError'
            ? 'Camera permission was denied. Allow camera access in your browser address bar, or choose a photo from files.'
            : err?.name === 'NotFoundError'
              ? 'No camera device was found on this computer.'
              : 'Could not open camera right now. You can still choose a photo from files.';
        if (!cancelled) setCameraError(msg);
      } finally {
        if (!cancelled) setStarting(false);
      }
    }

    startCamera();

    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facingMode]);

  if (!open) return null;

  async function handleCapture() {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) return;

    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) return;

    const capturedFile = new File([blob], `camera-${Date.now()}.jpg`, {
      type: 'image/jpeg',
    });

    stopStream();
    onCaptureFile(capturedFile);
    onClose();
  }

  return (
    <div
      className="backdrop"
      onClick={() => {
        stopStream();
        onClose();
      }}
    >
      <div
        className="modal"
        style={{ maxWidth: 560 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
      >
        <div className="section-header" style={{ marginBottom: 12 }}>
          <h2 className="section-title">
            <Camera size={19} color="#0d9488" />
            Take Item Photo
          </h2>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              stopStream();
              onClose();
            }}
            aria-label="Close camera"
          >
            <X size={16} />
          </button>
        </div>

        {cameraError ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div className="alert error" style={{ marginBottom: 0 }}>
              {cameraError}
            </div>
            <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-soft-indigo"
                onClick={() => {
                  stopStream();
                  onClose();
                  onFallbackToFiles();
                }}
              >
                <Upload size={15} /> Choose Photo from Files
              </button>
              <button
                type="button"
                className="btn"
                onClick={() => setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))}
              >
                <RefreshCw size={15} /> Retry Camera
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <div
              style={{
                position: 'relative',
                borderRadius: 12,
                overflow: 'hidden',
                background: '#0f172a',
                border: '1px solid var(--border)',
                minHeight: 260,
                display: 'grid',
                placeItems: 'center',
              }}
            >
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                style={{ width: '100%', maxHeight: 360, objectFit: 'cover', display: 'block' }}
              />
              {starting && (
                <div style={{ position: 'absolute', color: '#f8fafc', fontSize: '0.88rem' }}>
                  Starting camera...
                </div>
              )}
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() =>
                  setFacingMode((m) => (m === 'environment' ? 'user' : 'environment'))
                }
              >
                <RefreshCw size={14} /> Switch Camera
              </button>

              <button
                type="button"
                className="btn btn-primary"
                onClick={handleCapture}
                disabled={!ready}
              >
                <Camera size={15} /> Capture Photo
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
