import React, { useState, useRef, useEffect } from 'react';
import { QrCode, Camera, X, CheckCircle2, AlertCircle } from 'lucide-react';
import api from '../../api/axios';
import Button from '../common/Button';

export const LocationQrPunchModal = ({ isOpen, onClose, eventType = 'CHECK_IN', onSuccess }) => {
  const [qrToken, setQrToken] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [scanningCamera, setScanningCamera] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState(null);
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const detectorTimerRef = useRef(null);

  const stopCamera = () => {
    if (detectorTimerRef.current) {
      clearInterval(detectorTimerRef.current);
      detectorTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setScanningCamera(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      setQrToken('');
      setPhotoUrl('');
      setError(null);
    }
    return () => stopCamera();
  }, [isOpen]);

  const startQrScanner = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Camera access unavailable. Paste the Location QR code token directly below.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
      });
      streamRef.current = stream;
      setScanningCamera(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 50);

      if ('BarcodeDetector' in window) {
        const detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        detectorTimerRef.current = setInterval(async () => {
          if (!videoRef.current || videoRef.current.readyState < 2) return;
          try {
            const codes = await detector.detect(videoRef.current);
            if (codes.length > 0 && codes[0].rawValue) {
              setQrToken(codes[0].rawValue);
              // Snap optional frame as selfie/check reference
              const canvas = document.createElement('canvas');
              canvas.width = 320;
              canvas.height = 240;
              canvas.getContext('2d').drawImage(videoRef.current, 0, 0, 320, 240);
              setPhotoUrl(canvas.toDataURL('image/jpeg', 0.7));
              stopCamera();
            }
          } catch {}
        }, 450);
      }
    } catch {
      setError('Could not open camera. You can still paste a scanned QR code payload below.');
    }
  };

  const handleCaptureSelfie = () => {
    if (!videoRef.current) return;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    canvas.getContext('2d').drawImage(videoRef.current, 0, 0, 320, 240);
    setPhotoUrl(canvas.toDataURL('image/jpeg', 0.75));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!qrToken.trim()) {
      setError('Scan or paste a Location QR code first.');
      return;
    }
    setSubmitting(true);
    setError(null);

    let gps = {};
    if (navigator.geolocation) {
      try {
        const pos = await new Promise((resolve, reject) => {
          navigator.geolocation.getCurrentPosition(resolve, reject, {
            enableHighAccuracy: true,
            timeout: 4000,
          });
        });
        gps = {
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: Math.round(pos.coords.accuracy || 10),
        };
      } catch {
        // Location QR allows optional GPS unless that site mandates GPS check
      }
    }

    try {
      const res = await api.post('/attendance/qr-punch', {
        qrToken: qrToken.trim(),
        eventType,
        photoUrl,
        ...gps,
      });
      if (res.data.success) {
        onSuccess?.(res.data);
        onClose();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Location QR punch failed.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-md overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/70">
          <div className="flex items-center gap-2">
            <QrCode className="w-5 h-5 text-brand-600" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">Scan Location QR ({eventType.replace('_', ' ')})</h3>
              <p className="text-[11px] text-slate-500">Scan the official GridNest Location QR at your site.</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          {error && (
            <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {scanningCamera ? (
            <div className="space-y-2">
              <video ref={videoRef} autoPlay playsInline className="w-full h-48 object-cover rounded-xl bg-black" />
              <div className="flex gap-2">
                <Button type="button" size="sm" variant="outline" onClick={handleCaptureSelfie} className="flex-1">
                  Snap Photo Reference
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={stopCamera}>
                  Stop Camera
                </Button>
              </div>
            </div>
          ) : (
            <Button type="button" variant="outline" size="sm" icon={Camera} onClick={startQrScanner} className="w-full">
              Open Camera QR Scanner
            </Button>
          )}

          <div>
            <label className="block font-semibold uppercase text-slate-600 mb-1">
              Location QR Payload *
            </label>
            <textarea
              rows={3}
              required
              placeholder="Detected automatically by scanner or paste Location QR code string..."
              value={qrToken}
              onChange={(e) => setQrToken(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 font-mono text-[11px]"
            />
          </div>

          {photoUrl && (
            <div className="flex items-center gap-2 text-emerald-700 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl">
              <CheckCircle2 className="w-4 h-4" />
              <span>Photo capture attached</span>
            </div>
          )}

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" size="sm" isLoading={submitting}>
              Submit QR {eventType.replace('_', ' ')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
};

export default LocationQrPunchModal;
