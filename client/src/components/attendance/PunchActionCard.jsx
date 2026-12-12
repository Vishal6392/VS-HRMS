import React, { useState } from 'react';
import {
  LogIn,
  LogOut,
  Coffee,
  CheckCircle2,
  MapPin,
  Camera,
  AlertCircle,
  Clock,
  ShieldCheck,
  QrCode,
} from 'lucide-react';
import Card from '../common/Card';
import Button from '../common/Button';
import PunchVerificationModal from './PunchVerificationModal';
import LocationQrPunchModal from './LocationQrPunchModal';
import { useAuth } from '../../context/AuthContext';

export const PunchActionCard = ({ summary, shift, onPunchSuccess, onQrComplete }) => {
  const { features } = useAuth();
  const [activePunchType, setActivePunchType] = useState(null); // 'CHECK_IN' | 'CHECK_OUT'
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [isBreakSubmitting, setIsBreakSubmitting] = useState(false);
  const [breakError, setBreakError] = useState(null);

  const currentStatus = summary?.status || 'ABSENT';
  const hasCheckedIn = summary && summary.firstCheckIn;
  const isWorking = currentStatus === 'WORKING';
  const isOnBreak = currentStatus === 'ON_BREAK';
  const isCheckedOut =
    currentStatus === 'CHECKED_OUT' ||
    (summary && summary.lastCheckOut && shift?.shiftType !== 'SPLIT');

  const handleOpenVerification = (type) => {
    setActivePunchType(type);
  };

  const handleCloseVerification = () => {
    setActivePunchType(null);
  };

  // Lunch break punch (1-Click instant punch with live GPS, NO selfie camera required)
  const handleBreakPunch = async (eventType) => {
    setIsBreakSubmitting(true);
    setBreakError(null);

    if (!navigator.geolocation) {
      setBreakError('Geolocation is not supported by your browser.');
      setIsBreakSubmitting(false);
      return;
    }

    let coords;
    try {
      const pos = await new Promise((resolve, reject) => {
        navigator.geolocation.getCurrentPosition(resolve, reject, {
          enableHighAccuracy: true,
          timeout: 8000,
          maximumAge: 0,
        });
      });
      coords = {
        latitude: pos.coords.latitude,
        longitude: pos.coords.longitude,
        accuracy: Math.round(pos.coords.accuracy || 10),
      };
    } catch (e) {
      let friendlyError = 'Unable to determine your current location. Please try again.';
      if (e.code === 1) {
        friendlyError = 'Location permission is required to record break attendance.';
      } else if (e.code === 2) {
        friendlyError = 'Unable to determine your location. Please check device GPS and try again.';
      } else if (e.code === 3) {
        friendlyError = 'Location request timed out. Please try again.';
      }
      setBreakError(friendlyError);
      setIsBreakSubmitting(false);
      return;
    }

    try {
      const result = await onPunchSuccess({
        eventType,
        latitude: coords.latitude,
        longitude: coords.longitude,
        accuracy: coords.accuracy,
        photoUrl: '', // No selfie needed for lunch breaks
        breakType: 'LUNCH',
      });
      if (result && !result.success) {
        setBreakError(result.message || 'Failed to record break.');
      }
    } catch (err) {
      setBreakError(err.response?.data?.message || err.message || 'Failed to record break.');
    } finally {
      setIsBreakSubmitting(false);
    }
  };

  return (
    <>
      <Card className="p-5 md:p-6 border-slate-200 relative overflow-hidden shadow-card">
        {/* Header indicator */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Attendance Action
            </span>
          </div>
          <span className="text-xs font-mono text-slate-500 font-medium">
            {new Date().toLocaleDateString('en-US', {
              weekday: 'short',
              month: 'short',
              day: 'numeric',
            })}
          </span>
        </div>

        {/* State description */}
        <div className="mb-5 text-center sm:text-left">
          {!hasCheckedIn && (
            <div>
              <h3 className="text-lg font-bold text-slate-900">You have not checked in yet</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Mark your check-in with GPS and live photo verification to begin your shift.
              </p>
            </div>
          )}

          {isWorking && (
            <div>
              <h3 className="text-lg font-bold text-emerald-700 flex items-center justify-center sm:justify-start gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse" />
                You are currently on duty
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Take a lunch break or check out when your shift concludes.
              </p>
            </div>
          )}

          {isOnBreak && (
            <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200/80 mb-3">
              <h3 className="text-base font-bold text-blue-800 flex items-center justify-center sm:justify-start gap-2">
                <Coffee className="w-4 h-4 text-blue-600" />
                Lunch Break Active
              </h3>
              <p className="text-xs text-blue-600 mt-0.5">
                Click below to resume your working session when you return.
              </p>
            </div>
          )}

          {isCheckedOut && (
            <div className="bg-slate-50 p-4 rounded-xl border border-slate-200 text-center">
              <CheckCircle2 className="w-8 h-8 text-emerald-600 mx-auto mb-1.5" />
              <h3 className="text-base font-bold text-slate-800">Shift Completed for Today</h3>
              <p className="text-xs text-slate-500 mt-0.5">
                All daily attendance requirements have been successfully recorded.
              </p>
            </div>
          )}
        </div>

        {/* Main Action Buttons Area */}
        <div className="flex flex-col sm:flex-row gap-3">
          {/* 1. If not checked in: [ CHECK IN ] + optional Location QR */}
          {!hasCheckedIn && (
            <>
              {features?.mobilePunch !== false && (
                <Button
                  variant="success"
                  size="xl"
                  onClick={() => handleOpenVerification('CHECK_IN')}
                  icon={LogIn}
                  className="flex-1 text-base py-4 shadow-emerald-500/20 shadow-lg font-bold"
                >
                  CHECK IN NOW
                </Button>
              )}
              {features?.locationQrPunch !== false && (
                <Button
                  variant="outline"
                  size="xl"
                  onClick={() => setQrModalOpen(true)}
                  icon={QrCode}
                  className="sm:w-auto text-sm py-4 border-brand-300 text-brand-700 hover:bg-brand-50 font-semibold"
                >
                  Scan Location QR
                </Button>
              )}
              {features?.mobilePunch === false && (
                <div className="w-full p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs font-medium text-center space-y-1">
                  <div>
                    Mobile GPS Punch is disabled by your company plan.{' '}
                    {features?.locationQrPunch !== false
                      ? 'Please scan the Office Location QR or use your Biometric terminal.'
                      : 'Please use your Biometric terminal.'}
                  </div>
                  <div className="text-[11px] text-amber-700">
                    मोबाइल GPS पंच बंद है।{' '}
                    {features?.locationQrPunch !== false
                      ? 'कृपया ऑफिस QR स्कैन करें या बायोमेट्रिक मशीन का उपयोग करें।'
                      : 'कृपया बायोमेट्रिक मशीन का उपयोग करें।'}
                  </div>
                </div>
              )}
            </>
          )}

          {/* 2. If working: [ START BREAK ] and [ CHECK OUT ] */}
          {isWorking && (
            <>
              {features?.mobilePunch !== false && (
                <>
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => handleBreakPunch('BREAK_START')}
                    isLoading={isBreakSubmitting}
                    icon={Coffee}
                    className="flex-1 py-3.5 bg-blue-600 hover:bg-blue-700 shadow-blue-500/20 font-bold"
                  >
                    START LUNCH
                  </Button>

                  <Button
                    variant="danger"
                    size="lg"
                    onClick={() => handleOpenVerification('CHECK_OUT')}
                    icon={LogOut}
                    className="flex-1 py-3.5 shadow-rose-500/20 font-bold"
                  >
                    CHECK OUT
                  </Button>
                </>
              )}

              {features?.locationQrPunch !== false && (
                <Button
                  variant="outline"
                  size="lg"
                  onClick={() => setQrModalOpen(true)}
                  icon={QrCode}
                  className="py-3.5 border-brand-300 text-brand-700 hover:bg-brand-50 font-semibold"
                >
                  QR Out
                </Button>
              )}
            </>
          )}

          {/* 3. If on break: only [ END BREAK ] enabled */}
          {isOnBreak && (
            <Button
              variant="primary"
              size="xl"
              onClick={() => handleBreakPunch('BREAK_END')}
              isLoading={isBreakSubmitting}
              icon={CheckCircle2}
              className="w-full text-base py-4 bg-indigo-600 hover:bg-indigo-700 shadow-indigo-500/20 shadow-lg font-bold"
            >
              END LUNCH BREAK
            </Button>
          )}
        </div>

        {breakError && (
          <div className="mt-3 p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700">
            {breakError}
          </div>
        )}

        {/* Verification badges */}
        <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-400">
          <span className="flex items-center gap-1">
            <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
            GPS Geofence Audited
          </span>
          <span className="flex items-center gap-1">
            <Camera className="w-3.5 h-3.5 text-brand-600" />
            Live Photo Verified
          </span>
          <span className="flex items-center gap-1">
            <Clock className="w-3.5 h-3.5 text-slate-500" />
            Server Timestamp
          </span>
        </div>
      </Card>

      <PunchVerificationModal
        isOpen={!!activePunchType}
        onClose={handleCloseVerification}
        actionType={activePunchType || 'CHECK_IN'}
        onSubmitPunch={onPunchSuccess}
      />

      <LocationQrPunchModal
        isOpen={qrModalOpen}
        onClose={() => setQrModalOpen(false)}
        eventType={hasCheckedIn ? 'CHECK_OUT' : 'CHECK_IN'}
        onSuccess={() => {
          onQrComplete?.();
        }}
      />
    </>
  );
};

export default PunchActionCard;
