import React, { useState, useEffect, useRef } from 'react';
import {
  Camera,
  Upload,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ScanFace,
  ShieldCheck,
} from 'lucide-react';
import api from '../../api/axios';
import Modal from '../common/Modal';
import Button from '../common/Button';
import {
  detectLiveFaceFrame,
  ensureFaceModelsLoaded,
  extractFaceFromImageFile,
} from '../../utils/faceRecognition';

export const EmployeeFaceModal = ({ isOpen, onClose, employee, onUpdated }) => {
  const videoRef = useRef(null);
  const streamRef = useRef(null);
  const fileInputRef = useRef(null);

  const [loadingProfile, setLoadingProfile] = useState(true);
  const [profile, setProfile] = useState(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [modelsLoading, setModelsLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  const fetchFaceProfile = async () => {
    if (!employee?._id) return;
    setLoadingProfile(true);
    setError('');
    try {
      const res = await api.get(`/employees/${employee._id}/face-profile`);
      if (res.data.success) {
        setProfile(res.data.data);
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to load face lock status.');
    } finally {
      setLoadingProfile(false);
    }
  };

  useEffect(() => {
    if (isOpen && employee?._id) {
      setError('');
      setSuccess('');
      fetchFaceProfile();
    } else {
      stopCamera();
    }
    return () => stopCamera();
  }, [isOpen, employee?._id]);

  const handleStartWebcam = async () => {
    setError('');
    setSuccess('');
    setModelsLoading(true);
    try {
      await ensureFaceModelsLoaded();
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      }, 60);
    } catch (err) {
      setError(err.message || 'Unable to start camera or load AI face models.');
    } finally {
      setModelsLoading(false);
    }
  };

  const handleCaptureAndEnroll = async () => {
    if (!videoRef.current || !employee?._id) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const detected = await detectLiveFaceFrame(videoRef.current);
      if (!detected.detected || !detected.descriptor) {
        setError('No clear face detected. Ask employee to face the camera directly with good lighting.');
        setSaving(false);
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 240;
      canvas.height = 180;
      canvas.getContext('2d').drawImage(videoRef.current, 0, 0, 240, 180);
      const samplePhoto = canvas.toDataURL('image/jpeg', 0.78);

      const res = await api.post(`/employees/${employee._id}/face-enroll`, {
        descriptor: detected.descriptor,
        samplePhoto,
      });
      if (res.data.success) {
        setProfile(res.data.data);
        setSuccess(res.data.message);
        stopCamera();
        onUpdated?.();
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to enroll employee face.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadPhoto = async (e) => {
    const file = e.target.files?.[0];
    if (!file || !employee?._id) return;
    e.target.value = '';
    setSaving(true);
    setModelsLoading(true);
    setError('');
    setSuccess('');
    try {
      const { descriptor, samplePhoto } = await extractFaceFromImageFile(file);
      const res = await api.post(`/employees/${employee._id}/face-enroll`, {
        descriptor,
        samplePhoto,
      });
      if (res.data.success) {
        setProfile(res.data.data);
        setSuccess(res.data.message);
        stopCamera();
        onUpdated?.();
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Could not process face photo.');
    } finally {
      setModelsLoading(false);
      setSaving(false);
    }
  };

  const handleResetFace = async () => {
    if (!employee?._id) return;
    setSaving(true);
    setError('');
    setSuccess('');
    try {
      const res = await api.post(`/employees/${employee._id}/face-reset`);
      if (res.data.success) {
        setProfile(res.data.data);
        setSuccess(res.data.message);
        stopCamera();
        onUpdated?.();
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Failed to reset face lock.');
    } finally {
      setSaving(false);
    }
  };

  const isLocked = Boolean(profile?.faceEnrolled);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={`Mobile Face Lock — ${employee?.fullName || ''}`}
      subtitle={`Employee ID: ${employee?.employeeId || ''} • Prevent proxy mobile punches using on-device AI verification.`}
      maxWidth="max-w-lg"
    >
      <div className="space-y-4 text-xs">
        {loadingProfile ? (
          <div className="py-8 text-center text-slate-500 flex items-center justify-center gap-2">
            <Loader2 className="w-4 h-4 animate-spin text-brand-600" />
            Loading face profile...
          </div>
        ) : (
          <>
            {error && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            {success && (
              <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl flex items-start gap-2">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{success}</span>
              </div>
            )}

            {/* Status Summary */}
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3">
                {profile?.faceSamplePhoto ? (
                  <img
                    src={profile.faceSamplePhoto}
                    alt="Enrolled face"
                    className="w-12 h-12 rounded-xl object-cover border border-slate-300 shrink-0"
                  />
                ) : (
                  <div className="w-12 h-12 rounded-xl bg-slate-200 text-slate-500 flex items-center justify-center shrink-0">
                    <ScanFace className="w-6 h-6" />
                  </div>
                )}
                <div>
                  <div className="font-bold text-slate-900 flex items-center gap-1.5">
                    {isLocked ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-emerald-100 text-emerald-800 border border-emerald-200">
                        <ShieldCheck className="w-3 h-3" /> Face Locked
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-amber-100 text-amber-800 border border-amber-200">
                        {profile?.faceLockStatus === 'RESET_REQUIRED' ? 'Reset Pending' : 'Not Enrolled'}
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {isLocked
                      ? `Enrolled ${profile?.faceEnrolledAt ? new Date(profile.faceEnrolledAt).toLocaleString() : ''}. Only this face can punch on mobile.`
                      : 'Next mobile punch will auto-enroll employee face, or you can enroll right here.'}
                  </p>
                </div>
              </div>
              {isLocked && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={handleResetFace}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 font-semibold shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset Face
                </button>
              )}
            </div>

            {/* Live Webcam Area */}
            {cameraActive && (
              <div className="space-y-2">
                <div className="relative w-full aspect-4/3 bg-slate-950 rounded-xl overflow-hidden border border-slate-700">
                  <video
                    ref={videoRef}
                    autoPlay
                    playsInline
                    muted
                    className="w-full h-full object-cover transform -scale-x-100"
                  />
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-40 h-40 rounded-full border-2 border-dashed border-emerald-400/80" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    variant="success"
                    size="sm"
                    isLoading={saving}
                    onClick={handleCaptureAndEnroll}
                    icon={CheckCircle2}
                    className="flex-1"
                  >
                    Capture &amp; Lock Employee Face
                  </Button>
                  <Button type="button" variant="outline" size="sm" onClick={stopCamera}>
                    Stop Camera
                  </Button>
                </div>
              </div>
            )}

            {/* Admin Enrollment Controls */}
            {!cameraActive && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  isLoading={modelsLoading && !saving}
                  disabled={saving}
                  onClick={handleStartWebcam}
                  icon={Camera}
                >
                  {isLocked ? 'Re-Enroll via Camera' : 'Enroll via Camera'}
                </Button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleUploadPhoto}
                  className="hidden"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  isLoading={saving && modelsLoading}
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  icon={Upload}
                >
                  Upload Employee Photo
                </Button>
              </div>
            )}

            <div className="flex justify-end pt-2 border-t border-slate-100">
              <Button type="button" variant="secondary" size="sm" onClick={onClose}>
                Close
              </Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
};

export default EmployeeFaceModal;
