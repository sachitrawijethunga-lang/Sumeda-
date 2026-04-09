
import React from 'react';
import { Appointment, AppointmentStatus, AdminConfig, DoctorSchedule } from '../../types';
import { 
    Calendar, 
    Plus, 
    X,
    Clock, 
    CheckCircle2,
    AlertCircle
} from 'lucide-react';
import { AppDialog } from '../AppDialog';

interface PortalAppointmentsProps {
    appointments: Appointment[];
    upcomingAppointments: Appointment[];
    patientAppointments: Appointment[];
    portalSettings: any;
    showAptModal: boolean;
    setShowAptModal: (show: boolean) => void;
    newApt: any;
    setNewApt: (apt: any) => void;
    availableTimes: string[];
    nextAvailableDates: { date: string, label: string }[];
    doctorWorkingDays: string[];
    doctorSchedules: DoctorSchedule[];
    adminConfig: AdminConfig;
    doctors: string[];
    onCancelAppointment: (id: string) => Promise<void> | void;
    onRequestAppointment: (apt: any) => Promise<void> | void;
}

export const PortalAppointments: React.FC<PortalAppointmentsProps> = ({ 
    appointments,
    upcomingAppointments,
    patientAppointments,
    portalSettings,
    showAptModal,
    setShowAptModal,
    newApt,
    setNewApt,
    availableTimes,
    nextAvailableDates,
    doctorWorkingDays,
    doctorSchedules,
    adminConfig,
    doctors,
    onCancelAppointment,
    onRequestAppointment
}) => {
    const [modalError, setModalError] = React.useState<string | null>(null);
    const [actionError, setActionError] = React.useState<string | null>(null);
    const [isSubmittingRequest, setIsSubmittingRequest] = React.useState(false);
    const [cancellingAppointmentId, setCancellingAppointmentId] = React.useState<string | null>(null);

    const normalizeTimeTo24h = (value: string): string | null => {
        const raw = (value || '').trim().toUpperCase();
        if (!raw) return null;
        const m24 = raw.match(/^([01]?\d|2[0-3]):([0-5]\d)$/);
        if (m24) return `${String(Number(m24[1])).padStart(2, '0')}:${m24[2]}`;
        const m12 = raw.match(/^(0?[1-9]|1[0-2]):([0-5]\d)\s*([AP]M)$/);
        if (!m12) return null;
        const hour = Number(m12[1]);
        const minute = m12[2];
        const ampm = m12[3];
        const converted = ampm === 'PM' ? (hour % 12) + 12 : hour % 12;
        return `${String(converted).padStart(2, '0')}:${minute}`;
    };

    const to12h = (hhmm24: string): string => {
        const [h, m] = hhmm24.split(':').map(Number);
        const date = new Date();
        date.setHours(h, m, 0, 0);
        return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
    };

    const getSlotsForDoctorOnDate = React.useCallback((doctorName: string, date: string) => {
        const [y, m, d] = date.split('-').map(Number);
        const targetDate = new Date(y, m - 1, d);
        if (Number.isNaN(targetDate.getTime())) return [] as string[];
        const dayOfWeek = targetDate.getDay();

        const schedule = (doctorSchedules || []).find(s => s.doctorName === doctorName);
        if (!schedule) return [] as string[];

        const workingDay = (schedule.workingDays || []).find(wd => wd.dayOfWeek === dayOfWeek);
        if (!workingDay) return [] as string[];

        const bookedSet = new Set(
            (appointments || [])
                .filter(a => a.doctorName === doctorName && a.date === date && a.status !== AppointmentStatus.CANCELLED)
                .map(a => normalizeTimeTo24h(a.time || ''))
                .filter(Boolean) as string[]
        );

        const [startH, startM] = workingDay.startTime.split(':').map(Number);
        const [endH, endM] = workingDay.endTime.split(':').map(Number);
        const slots: string[] = [];
        const current = new Date(2000, 0, 1, startH, startM);
        const end = new Date(2000, 0, 1, endH, endM);

        while (current < end) {
            const hhmm24 = `${String(current.getHours()).padStart(2, '0')}:${String(current.getMinutes()).padStart(2, '0')}`;
            if (!bookedSet.has(hhmm24)) {
                slots.push(to12h(hhmm24));
            }
            current.setMinutes(current.getMinutes() + workingDay.slotDuration);
        }

        return slots;
    }, [appointments, doctorSchedules]);

    const filteredSlots = React.useMemo(() => {
        const selectedDate = (newApt.date || '').trim();
        if (!selectedDate) return [] as { doctorName: string; time: string }[];

        const selectedDoctor = (newApt.doctorName || '').trim();
        if (selectedDoctor) {
            return getSlotsForDoctorOnDate(selectedDoctor, selectedDate).map(time => ({
                doctorName: selectedDoctor,
                time,
            }));
        }

        return (doctors || []).flatMap(doc =>
            getSlotsForDoctorOnDate(doc, selectedDate).map(time => ({
                doctorName: doc,
                time,
            }))
        );
    }, [newApt.date, newApt.doctorName, doctors, getSlotsForDoctorOnDate]);

    const validateAppointmentRequest = () => {
        const doctorName = (newApt.doctorName || '').trim();
        const reason = (newApt.reason || '').trim();
        const date = (newApt.date || '').trim();
        const time = (newApt.time || '').trim();

        if (!doctorName) return 'Please select a physician.';
        if (!date) return 'Please select a date.';
        if (!time) return 'Please select a time slot.';
        if (!reason) return 'Reason for visit is required.';
        if (reason.length < 5) return 'Reason for visit must be at least 5 characters.';
        if (reason.length > 300) return 'Reason for visit cannot exceed 300 characters.';

        const selectedDate = new Date(`${date}T00:00:00`);
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        if (Number.isNaN(selectedDate.getTime()) || selectedDate < today) {
            return 'Please select a valid upcoming date.';
        }

        return null;
    };

    const handleCancelAppointment = async (appointmentId: string) => {
        setActionError(null);
        try {
            setCancellingAppointmentId(appointmentId);
            await onCancelAppointment(appointmentId);
        } catch (error: any) {
            setActionError(error?.message || 'Could not cancel appointment. Please try again.');
        } finally {
            setCancellingAppointmentId(null);
        }
    };

    const handleConfirmRequest = async () => {
        const validationError = validateAppointmentRequest();
        if (validationError) {
            setModalError(validationError);
            return;
        }

        setModalError(null);
        setActionError(null);

        try {
            setIsSubmittingRequest(true);
            await onRequestAppointment({
                ...newApt,
                reason: newApt.reason.trim(),
                patientId: 'CURRENT_PATIENT',
                patientName: 'CURRENT_PATIENT',
            });
            setShowAptModal(false);
        } catch (error: any) {
            setModalError(error?.message || 'Could not submit appointment request. Please try again.');
        } finally {
            setIsSubmittingRequest(false);
        }
    };

    return (
            <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Appointments</h2>
                {(!doctors || doctors.length === 0) && (
                    <div className="text-red-600 font-semibold text-sm bg-red-50 border border-red-200 rounded-xl px-4 py-2 mr-4">
                        No doctors available for booking. Please contact the clinic.
                    </div>
                )}
                {!portalSettings.allowAppointmentRequests && (
                    <div className="text-amber-700 font-semibold text-sm bg-amber-50 border border-amber-200 rounded-xl px-4 py-2 mr-4">
                        Appointment requests are currently disabled.
                    </div>
                )}
                {portalSettings.allowAppointmentRequests && doctors && doctors.length > 0 && (
                    <button 
                        type="button"
                        onClick={() => {
                            setModalError(null);
                            setShowAptModal(true);
                        }}
                        className="btn-primary px-6"
                    >
                        <Plus size={18} />
                        Request Appointment
                    </button>
                )}
            </div>

            {actionError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700" role="alert">
                    {actionError}
                </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                    <h3 className="px-2 text-sm font-semibold text-slate-500">Upcoming</h3>
                    {upcomingAppointments.length > 0 ? (
                        upcomingAppointments.map(apt => (
                            <div key={apt.id} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-6 group">
                                <div className="w-16 h-16 bg-teal-50 rounded-2xl flex flex-col items-center justify-center text-[#0f766e] shrink-0">
                                    <div className="text-xs font-semibold">{new Date(apt.date).toLocaleDateString('en-US', { month: 'short' })}</div>
                                    <div className="text-2xl font-bold">{new Date(apt.date).getDate()}</div>
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className={apt.status === AppointmentStatus.CONFIRMED ? 'badge-success' : 'badge-warning'}>
                                            {apt.status}
                                        </span>
                                        <span className="text-slate-500 text-xs font-medium">{apt.time}</span>
                                        {apt.queueNumber && (
                                            <span className="inline-flex items-center rounded-md border border-[#102a3a] bg-[#102a3a] px-2.5 py-1 text-xs font-semibold text-white">
                                                Queue: #{apt.queueNumber}
                                            </span>
                                        )}
                                    </div>
                                    <div className="text-lg font-bold text-slate-900">{apt.doctorName}</div>
                                    <div className="text-slate-500 text-sm font-medium">{apt.reason}</div>
                                    {typeof apt.queueNumber === 'number' && (
                                        <div className="mt-2 text-[11px] font-semibold text-slate-500">
                                            Queue #{apt.queueNumber}
                                            {typeof apt.nowServingNumber === 'number' ? ` • Now serving #${apt.nowServingNumber}` : ''}
                                            {typeof apt.peopleAhead === 'number' ? ` • ${apt.peopleAhead} ahead` : ''}
                                            {typeof apt.estimatedWaitMinutes === 'number' ? ` • ~${apt.estimatedWaitMinutes} min` : ''}
                                        </div>
                                    )}
                                    {apt.queueLifecycleStatus && apt.queueLifecycleStatus !== 'WAITING' && (
                                        <div className="mt-2">
                                            <span className="badge-warning">{apt.queueLifecycleStatus.replace(/_/g, ' ')}</span>
                                        </div>
                                    )}
                                </div>
                                {apt.status !== AppointmentStatus.CANCELLED && (
                                    <button 
                                        type="button"
                                        onClick={() => void handleCancelAppointment(apt.id)}
                                        disabled={cancellingAppointmentId === apt.id}
                                        className="btn-icon hover:bg-rose-50 hover:text-rose-600"
                                        aria-label={`Cancel appointment with ${apt.doctorName} on ${apt.date}`}
                                    >
                                        {cancellingAppointmentId === apt.id ? '...' : <X size={20} />}
                                    </button>
                                )}
                            </div>
                        ))
                    ) : (
                        <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-12 text-center">
                            <Calendar className="mx-auto text-slate-400 mb-4" size={48} />
                            <p className="text-slate-500 font-medium">No upcoming appointments.</p>
                        </div>
                    )}
                </div>

                <div className="space-y-4">
                    <h3 className="px-2 text-sm font-semibold text-slate-500">Past & Cancelled</h3>
                    <div className="space-y-3">
                        {patientAppointments.filter(a => a.status === AppointmentStatus.CANCELLED || a.status === AppointmentStatus.COMPLETED).map(apt => (
                            <div key={apt.id} className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-4 opacity-75 hover:opacity-100 transition-opacity">
                                <div className="w-10 h-10 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400">
                                    <Calendar size={20} />
                                </div>
                                <div className="flex-1">
                                    <div className="text-sm font-semibold text-slate-900">{apt.doctorName}</div>
                                    <div className="text-xs text-slate-500 font-medium">{new Date(apt.date).toLocaleDateString('en-GB')} • {apt.status}</div>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Request Modal */}
            {showAptModal && (
                <AppDialog
                    title="Request Appointment"
                    description="Select your preferred slot"
                    onClose={() => setShowAptModal(false)}
                    maxWidthClassName="max-w-lg"
                    footer={
                        <div className="flex gap-4">
                            <button 
                                type="button"
                                onClick={() => {
                                    setModalError(null);
                                    setShowAptModal(false);
                                }}
                                className="btn-secondary flex-1"
                                disabled={isSubmittingRequest}
                            >
                                Cancel
                            </button>
                            <button 
                                type="button"
                                disabled={!newApt.date || !newApt.time || !newApt.doctorName || !newApt.reason}
                                onClick={() => void handleConfirmRequest()}
                                className="btn-primary flex-1 disabled:opacity-50"
                            >
                                {isSubmittingRequest ? 'Submitting...' : 'Confirm Request'}
                            </button>
                        </div>
                    }
                >
                        <div className="space-y-6">
                            {modalError && (
                                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                                    {modalError}
                                </div>
                            )}

                            <div className="space-y-2">
                                <label className="px-2 text-sm font-semibold text-slate-500">Filters</label>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-2">
                                    <label className="px-2 text-sm font-semibold text-slate-500">Filter by Doctor</label>
                                    <select
                                        value={newApt.doctorName || ''}
                                        onChange={(e) => setNewApt({ ...newApt, doctorName: e.target.value, time: '' })}
                                        className="field-input bg-slate-50 px-3 py-3 font-medium text-slate-700"
                                    >
                                        <option value="">All Doctors</option>
                                        {(doctors || []).map(doc => (
                                            <option key={doc} value={doc}>{doc}</option>
                                        ))}
                                    </select>
                                    {newApt.doctorName && doctorWorkingDays.length > 0 && (
                                        <div className="px-2 text-xs font-medium text-slate-400">
                                            Working days: {doctorWorkingDays.join(', ')}
                                        </div>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <label className="px-2 text-sm font-semibold text-slate-500">Filter by Date</label>
                                    <div className="flex flex-wrap gap-2">
                                        {nextAvailableDates.map(d => (
                                            <button
                                                type="button"
                                                key={d.date}
                                                onClick={() => setNewApt({ ...newApt, date: d.date, time: '' })}
                                                className={`rounded-xl border-2 px-3 py-2 text-sm font-semibold transition-all ${
                                                    newApt.date === d.date
                                                    ? 'border-[#0f766e] bg-teal-50 text-[#0f766e]'
                                                    : 'border-slate-100 hover:border-slate-200 text-slate-500'
                                                }`}
                                            >
                                                {d.label}
                                            </button>
                                        ))}
                                    </div>
                                </div>
                            </div>

                            <div className="space-y-3">
                                <div className="flex items-center justify-between px-2">
                                    <label className="text-sm font-semibold text-slate-500">Available Time Slots</label>
                                    {newApt.date && (
                                        <span className="text-xs font-semibold text-slate-400">
                                            {filteredSlots.length} slot{filteredSlots.length === 1 ? '' : 's'}
                                        </span>
                                    )}
                                </div>
                                {!newApt.date ? (
                                    <div className="p-4 bg-slate-50 text-slate-500 rounded-2xl text-sm font-medium">
                                        Select a date to see all available timeslots.
                                    </div>
                                ) : filteredSlots.length > 0 ? (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                        {filteredSlots.map(({ doctorName, time }) => {
                                            const isSelected = newApt.doctorName === doctorName && newApt.time === time;
                                            return (
                                                <button
                                                    type="button"
                                                    key={`${doctorName}-${time}`}
                                                    onClick={() => setNewApt({ ...newApt, doctorName, time })}
                                                    className={`p-3 rounded-xl text-left border-2 transition-all ${
                                                        isSelected
                                                        ? 'border-[#0f766e] bg-teal-50 text-[#0f766e]'
                                                        : 'border-slate-100 hover:border-slate-200 text-slate-700'
                                                    }`}
                                                >
                                                    <div className="text-sm font-bold">{time}</div>
                                                    <div className="text-xs font-semibold text-slate-500">{doctorName}</div>
                                                </button>
                                            );
                                        })}
                                    </div>
                                ) : (
                                    <div className="p-4 bg-amber-50 text-amber-700 rounded-2xl flex items-center gap-2 text-sm font-medium">
                                        <AlertCircle size={18} />
                                        No slots available for the selected filters.
                                    </div>
                                )}
                            </div>

                            <div className="space-y-2">
                                <label className="px-2 text-sm font-semibold text-slate-500">Reason for Visit</label>
                                <textarea 
                                    value={newApt.reason}
                                    onChange={(e) => setNewApt({ ...newApt, reason: e.target.value })}
                                    className="field-input rounded-2xl bg-slate-50 p-4 text-sm font-medium text-slate-900 placeholder:text-slate-400"
                                    placeholder="Briefly describe your concern..."
                                    rows={3}
                                />
                            </div>
                        </div>
                </AppDialog>
            )}
        </div>
    );
};
