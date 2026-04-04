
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
    onCancelAppointment: (id: string) => void;
    onRequestAppointment: (apt: any) => void;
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

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
            <div className="flex items-center justify-between">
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
                        className="bg-[#0f766e] text-white px-6 py-3 rounded-xl font-semibold text-sm flex items-center gap-2 shadow-sm hover:bg-teal-800 transition-all"
                    >
                        <Plus size={18} />
                        Request Appointment
                    </button>
                )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="space-y-4">
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Upcoming</h3>
                    {upcomingAppointments.length > 0 ? (
                        upcomingAppointments.map(apt => (
                            <div key={apt.id} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex items-center gap-6 group">
                                <div className="w-16 h-16 bg-teal-50 rounded-2xl flex flex-col items-center justify-center text-[#0f766e] shrink-0">
                                    <div className="text-[10px] font-bold uppercase">{new Date(apt.date).toLocaleDateString('en-US', { month: 'short' })}</div>
                                    <div className="text-2xl font-bold">{new Date(apt.date).getDate()}</div>
                                </div>
                                <div className="flex-1">
                                    <div className="flex items-center gap-2 mb-1">
                                        <span className={`text-[10px] font-semibold uppercase tracking-wider px-2.5 py-1 rounded-md ${
                                            apt.status === AppointmentStatus.CONFIRMED ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                                        }`}>
                                            {apt.status}
                                        </span>
                                        <span className="text-slate-500 text-xs font-medium">{apt.time}</span>
                                        {apt.queueNumber && (
                                            <span className="bg-[#102a3a] text-white text-[10px] font-semibold px-2.5 py-1 rounded-md uppercase tracking-wider">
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
                                        <div className="mt-2 text-[10px] font-bold uppercase tracking-wider text-amber-700 bg-amber-50 border border-amber-200 rounded-lg px-2 py-1 inline-block">
                                            {apt.queueLifecycleStatus.replace(/_/g, ' ')}
                                        </div>
                                    )}
                                </div>
                                {apt.status !== AppointmentStatus.CANCELLED && (
                                    <button 
                                        type="button"
                                        onClick={() => onCancelAppointment(apt.id)}
                                        className="p-3 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-xl transition-all"
                                    >
                                        <X size={20} />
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
                    <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Past & Cancelled</h3>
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
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden flex flex-col max-h-[90vh]">
                        <div className="p-8 border-b border-slate-100 flex items-center justify-between bg-[#102a3a] text-white shrink-0">
                            <div>
                                <h3 className="text-xl font-bold tracking-tight">Request Appointment</h3>
                                <p className="text-slate-400 text-sm font-medium">Select your preferred slot</p>
                            </div>
                            <button type="button" onClick={() => setShowAptModal(false)} className="p-2 text-slate-400 hover:text-white hover:bg-white/10 rounded-xl transition-all">
                                <X size={24} />
                            </button>
                        </div>
                        
                        <div className="p-8 space-y-6 overflow-y-auto flex-1">
                            {modalError && (
                                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                                    {modalError}
                                </div>
                            )}

                            <div className="space-y-2">
                                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Filters</label>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                <div className="space-y-2">
                                    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Filter by Doctor</label>
                                    <select
                                        value={newApt.doctorName || ''}
                                        onChange={(e) => setNewApt({ ...newApt, doctorName: e.target.value, time: '' })}
                                        className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 text-sm font-medium text-slate-700 outline-none focus:bg-white focus:border-[#0f766e]"
                                    >
                                        <option value="">All Doctors</option>
                                        {(doctors || []).map(doc => (
                                            <option key={doc} value={doc}>{doc}</option>
                                        ))}
                                    </select>
                                    {newApt.doctorName && doctorWorkingDays.length > 0 && (
                                        <div className="text-[10px] font-medium text-slate-400 px-2">
                                            Working days: {doctorWorkingDays.join(', ')}
                                        </div>
                                    )}
                                </div>
                                <div className="space-y-2">
                                    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Filter by Date</label>
                                    <div className="flex flex-wrap gap-2">
                                        {nextAvailableDates.map(d => (
                                            <button
                                                type="button"
                                                key={d.date}
                                                onClick={() => setNewApt({ ...newApt, date: d.date, time: '' })}
                                                className={`px-3 py-2 rounded-xl text-[11px] font-semibold uppercase tracking-wider border-2 transition-all ${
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
                                    <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Available Time Slots</label>
                                    {newApt.date && (
                                        <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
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
                                                    <div className="text-xs font-bold">{time}</div>
                                                    <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">{doctorName}</div>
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
                                <label className="text-xs font-semibold text-slate-500 uppercase tracking-wider px-2">Reason for Visit</label>
                                <textarea 
                                    value={newApt.reason}
                                    onChange={(e) => setNewApt({ ...newApt, reason: e.target.value })}
                                    className="w-full bg-slate-50 border border-slate-200 rounded-2xl p-4 text-sm font-medium text-slate-900 focus:border-[#3b8b88] focus:ring-4 focus:ring-teal-50 outline-none transition-all placeholder:text-slate-400"
                                    placeholder="Briefly describe your concern..."
                                    rows={3}
                                />
                            </div>
                        </div>

                        <div className="p-6 bg-slate-50 border-t border-slate-100 flex gap-4 shrink-0">
                            <button 
                                type="button"
                                onClick={() => setShowAptModal(false)}
                                className="flex-1 px-6 py-3 rounded-xl font-semibold text-sm text-slate-600 hover:bg-slate-200 transition-all"
                            >
                                Cancel
                            </button>
                            <button 
                                type="button"
                                disabled={!newApt.date || !newApt.time || !newApt.doctorName || !newApt.reason}
                                onClick={() => {
                                    const validationError = validateAppointmentRequest();
                                    if (validationError) {
                                        setModalError(validationError);
                                        return;
                                    }

                                    onRequestAppointment({
                                        ...newApt,
                                        reason: newApt.reason.trim(),
                                        patientId: 'CURRENT_PATIENT', // Will be handled by parent
                                        patientName: 'CURRENT_PATIENT', // Will be handled by parent
                                    });
                                    setModalError(null);
                                    setShowAptModal(false);
                                }}
                                className="flex-2 bg-[#0f766e] text-white px-8 py-3 rounded-xl font-semibold text-sm shadow-sm hover:bg-teal-800 disabled:opacity-50 transition-all"
                            >
                                Confirm Request
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
