
import React, { useEffect, useMemo, useState } from 'react';
import { Appointment, AppointmentStatus, Patient, Visit } from '../types';
import { Calendar, Check, X, Clock, User, MessageSquare, AlertCircle, Plus, Search } from 'lucide-react';

interface AppointmentManagerProps {
    appointments: Appointment[];
    visits: Visit[];
    patients: Patient[];
    doctors: string[];
    onUpdateStatus: (id: string, status: AppointmentStatus) => Promise<void> | void;
    onQueueEvent?: (id: string, event: string, details?: Record<string, unknown>) => Promise<void> | void;
    onAddWalkIn: (apt: Omit<Appointment, 'id' | 'status' | 'createdAt' | 'queueNumber' | 'isWalkIn'>) => Promise<void> | void;
    onCreateNewPatient: () => void;
}

export const AppointmentManager: React.FC<AppointmentManagerProps> = ({ appointments, visits, patients, doctors, onUpdateStatus, onQueueEvent, onAddWalkIn, onCreateNewPatient }) => {
    const availableDoctors = (doctors || []).filter(Boolean);
    const [showWalkInModal, setShowWalkInModal] = useState(false);
    const [searchQuery, setSearchQuery] = useState('');
    const [isSearching, setIsSearching] = useState(false);
    const [isAddingWalkIn, setIsAddingWalkIn] = useState(false);
    const [searchResults, setSearchResults] = useState<Patient[]>([]);
    const [walkInApt, setWalkInApt] = useState({
        patientId: '',
        patientName: '',
        doctorName: availableDoctors[0] || '',
        date: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`,
        time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
        reason: 'Walk-in Consultation'
    });

    const activePatientIds = React.useMemo(
        () => new Set((patients || []).filter((patient) => patient.active !== false).map((patient) => patient.id)),
        [patients]
    );

    const pendingRequests = appointments
        .filter(a => activePatientIds.has(a.patientId))
        .filter(a => a.status === AppointmentStatus.PENDING)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const confirmedAppointments = appointments
        .filter(a => activePatientIds.has(a.patientId))
        .filter(a => a.status === AppointmentStatus.CONFIRMED)
        .sort((a, b) => {
        if (a.date !== b.date) return new Date(a.date).getTime() - new Date(b.date).getTime();
        return (a.queueNumber || 0) - (b.queueNumber || 0);
    });

    const getPatientName = (patientId: string) => {
        const p = (patients || []).find(px => px.id === patientId);
        return p?.fullName || patientId;
    };

    const normalizeVisitStatus = (status?: string) => (status || '').trim().toLowerCase();
    const isPendingVisitStatus = (status?: string) => normalizeVisitStatus(status) === 'pending';

    const isTriageStartedFor = (patientId: string, date: string) => {
        return (visits || []).some(v => {
            const visitDate = (v.date || '').split('T')[0];
            if (v.patientId !== patientId || visitDate !== date) return false;
            return !isPendingVisitStatus(v.status);
        });
    };

    const waitingFromAppointments = appointments
        .filter(a => activePatientIds.has(a.patientId))
        .filter(a => a.status === AppointmentStatus.CONFIRMED || a.status === AppointmentStatus.ARRIVED)
        .filter(a => !isTriageStartedFor(a.patientId, a.date))
        .map(a => ({
            id: a.id,
            patientId: a.patientId,
            patientName: a.patientName,
            doctorName: a.doctorName,
            date: a.date,
            time: a.time,
            queueNumber: a.queueNumber,
            queueCategory: a.queueCategory,
            isUrgent: a.isUrgent,
            queuePosition: a.queuePosition,
            peopleAhead: a.peopleAhead,
            estimatedWaitMinutes: a.estimatedWaitMinutes,
            arrived: a.status === AppointmentStatus.ARRIVED,
        }));

    const waitingAppointmentKeys = new Set(waitingFromAppointments.map(a => `${a.patientId}|${a.date}`));

    const waitingFromPendingVisits = (visits || [])
        .filter(v => activePatientIds.has(v.patientId))
        .filter(v => isPendingVisitStatus(v.status))
        .map(v => {
            const visitDate = (v.date || '').split('T')[0];
            return {
                id: `visit-${v.id}`,
                patientId: v.patientId,
                patientName: getPatientName(v.patientId),
                doctorName: v.assignedDoctorName || 'Unassigned',
                date: visitDate,
                time: new Date(v.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
                queueNumber: v.queueNumber,
                queueCategory: undefined,
                isUrgent: false,
                queuePosition: undefined,
                peopleAhead: undefined,
                estimatedWaitMinutes: undefined,
                arrived: true,
            };
        })
        .filter(v => !waitingAppointmentKeys.has(`${v.patientId}|${v.date}`));

    const waitingRoom = [...waitingFromAppointments, ...waitingFromPendingVisits].sort((a, b) => {
        if (a.date !== b.date) return new Date(a.date).getTime() - new Date(b.date).getTime();
        const positionA = typeof a.queuePosition === 'number' ? a.queuePosition : Number.MAX_SAFE_INTEGER;
        const positionB = typeof b.queuePosition === 'number' ? b.queuePosition : Number.MAX_SAFE_INTEGER;
        if (positionA !== positionB) return positionA - positionB;
        const queueA = a.queueNumber ?? Number.MAX_SAFE_INTEGER;
        const queueB = b.queueNumber ?? Number.MAX_SAFE_INTEGER;
        if (queueA !== queueB) return queueA - queueB;
        return new Date(`2000-01-01 ${a.time}`).getTime() - new Date(`2000-01-01 ${b.time}`).getTime();
    });

    const filteredPatients = useMemo(() => {
        const query = searchQuery.toLowerCase();
        return patients.filter(p => {
            const fullName = (p.fullName || '').toLowerCase();
            const id = (p.id || '').toLowerCase();
            const nic = (p.nic || '').toLowerCase();
            return fullName.includes(query) || id.includes(query) || nic.includes(query);
        });
    }, [patients, searchQuery]);

    const isUuidLike = React.useCallback((value?: string | null) => {
        if (!value) return false;
        return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value.trim());
    }, []);

    const normalizeDoctorLabel = React.useCallback((value?: string | null) => {
        const normalized = (value || '').trim();
        if (!normalized || isUuidLike(normalized)) {
            return '';
        }
        return normalized;
    }, [isUuidLike]);

    const patientDoctorMap = useMemo(() => {
        const map = new Map<string, string>();
        const sortedVisits = [...(visits || [])].sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        for (const visit of sortedVisits) {
            const doctorName = normalizeDoctorLabel(visit.assignedDoctorName);
            if (!doctorName || map.has(visit.patientId)) {
                continue;
            }
            map.set(visit.patientId, doctorName);
        }
        const sortedAppointments = [...(appointments || [])].sort((a, b) => {
            const aTs = new Date(a.createdAt || `${a.date}T${a.time || '00:00'}`).getTime();
            const bTs = new Date(b.createdAt || `${b.date}T${b.time || '00:00'}`).getTime();
            return bTs - aTs;
        });
        for (const appointment of sortedAppointments) {
            const doctorName = normalizeDoctorLabel(appointment.doctorName);
            if (!doctorName || map.has(appointment.patientId)) {
                continue;
            }
            map.set(appointment.patientId, doctorName);
        }
        return map;
    }, [appointments, normalizeDoctorLabel, visits]);

    useEffect(() => {
        if (!showWalkInModal) {
            setSearchResults([]);
            setIsSearching(false);
            return;
        }

        if (!searchQuery.trim()) {
            setSearchResults([]);
            setIsSearching(false);
            return;
        }

        setIsSearching(true);
        const timer = window.setTimeout(() => {
            setSearchResults(filteredPatients.slice(0, 20));
            setIsSearching(false);
        }, 250);

        return () => window.clearTimeout(timer);
    }, [showWalkInModal, searchQuery, filteredPatients]);

    const [error, setError] = useState<string | null>(null);
    const [processingQueueEventId, setProcessingQueueEventId] = useState<string | null>(null);

    const runStatusUpdate = async (id: string, status: AppointmentStatus) => {
        setError(null);
        try {
            await onUpdateStatus(id, status);
        } catch (err: any) {
            setError(err?.message || 'Could not update appointment status.');
        }
    };

    const runQueueEvent = async (id: string, event: string, details?: Record<string, unknown>) => {
        if (!onQueueEvent) {
            return;
        }
        setError(null);
        setProcessingQueueEventId(id);
        try {
            await onQueueEvent(id, event, details);
        } catch (err: any) {
            setError(err?.message || 'Could not update queue event.');
        } finally {
            setProcessingQueueEventId(null);
        }
    };

    const handleSelectPatient = (p: Patient) => {
        setError(null);
        setWalkInApt({
            ...walkInApt,
            patientId: p.id,
            patientName: p.fullName
        });
        setSearchQuery('');
    };

    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                    <h2 className="flex items-center gap-3 text-3xl font-black tracking-tight text-slate-800">
                        <Calendar className="text-rose-600" /> Appointment Manager
                    </h2>
                    <p className="text-slate-500 font-medium text-sm">Review online requests and manage walk-in patient queue.</p>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                    <button 
                        type="button"
                        onClick={() => setShowWalkInModal(true)}
                        disabled={availableDoctors.length === 0}
                        className="btn-primary px-6"
                    >
                        <Plus size={16} /> Add to Queue
                    </button>
                    <div className="flex items-center gap-3 rounded-2xl border border-amber-100 bg-amber-50 px-4 py-3" role="status" aria-live="polite">
                        <div className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
                        <span className="text-sm font-semibold text-amber-700">{pendingRequests.length} Pending Requests</span>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Pending Requests Column */}
                <div className="space-y-6 lg:col-span-2">
                    <h3 className="px-2 text-sm font-semibold text-slate-500">New Online Requests</h3>
                    <div className="space-y-4">
                        {pendingRequests.map(apt => (
                            <div key={apt.id} className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl hover:shadow-slate-200/50 transition-all group">
                                <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                    <div className="flex items-start gap-5">
                                        <div className="w-16 h-16 bg-slate-100 rounded-2xl flex items-center justify-center text-slate-400 shrink-0 group-hover:bg-rose-50 group-hover:text-rose-600 transition-colors">
                                            <User size={32} />
                                        </div>
                                        <div>
                                            <div className="flex items-center gap-2 mb-1">
                                                <h4 className="text-lg font-black text-slate-800">{apt.patientName}</h4>
                                                <span className="rounded-md bg-slate-50 px-2 py-0.5 text-xs font-semibold text-slate-500">ID: {apt.patientId}</span>
                                            </div>
                                            <div className="flex flex-wrap gap-4 text-xs font-bold text-slate-500">
                                                <div className="flex items-center gap-1.5">
                                                    <Calendar size={14} className="text-rose-500" />
                                                    Requested: {new Date(apt.date).toLocaleDateString('en-GB')} at {apt.time}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <User size={14} className="text-teal-500" />
                                                    Doctor: {apt.doctorName || 'Unassigned'}
                                                </div>
                                                <div className="flex items-center gap-1.5">
                                                    <Clock size={14} className="text-slate-400" />
                                                    Submitted: {new Date(apt.createdAt).toLocaleDateString('en-GB')}
                                                </div>
                                            </div>
                                            <div className="mt-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 text-sm text-slate-600 italic flex items-start gap-3">
                                                <MessageSquare size={16} className="text-slate-300 mt-0.5 shrink-0" />
                                                "{apt.reason}"
                                            </div>
                                        </div>
                                    </div>
                                    <div className="flex shrink-0 flex-col gap-2 md:flex-col">
                                        <button 
                                            type="button"
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CONFIRMED)}
                                            className="btn-primary flex-1 md:w-32 justify-center bg-emerald-600 hover:bg-emerald-700"
                                        >
                                            <Check size={14} /> Confirm
                                        </button>
                                        <button 
                                            type="button"
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CANCELLED)}
                                            className="btn-secondary flex-1 md:w-32 justify-center text-slate-500 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-600"
                                        >
                                            <X size={14} /> Decline
                                        </button>
                                    </div>
                                </div>
                            </div>
                        ))}
                        {pendingRequests.length === 0 && (
                            <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-[40px] p-20 text-center">
                                <Check size={64} className="mx-auto text-emerald-300 mb-4" />
                                <h3 className="text-xl font-black tracking-tight text-slate-400">All Caught Up!</h3>
                                <p className="text-slate-400 mt-2">No pending appointment requests to review.</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Confirmed List Column */}
                <div className="space-y-6">
                    <h3 className="px-2 text-sm font-semibold text-slate-500">Waiting for Triage</h3>
                    <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
                        <div className="p-6 space-y-4">
                            {waitingRoom.map(apt => (
                                <div key={apt.id} className="flex items-center gap-4 p-4 bg-emerald-50 rounded-2xl border border-emerald-100 group transition-all">
                                    <div className="w-12 h-12 bg-emerald-600 rounded-xl flex flex-col items-center justify-center text-white shadow-sm shrink-0 relative">
                                        <div className="text-xs font-black leading-none">#{apt.queueNumber ?? '--'}</div>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-black text-slate-800 truncate">{apt.patientName}</div>
                                            <span className={apt.arrived ? 'badge-success' : 'badge-warning'}>
                                                {apt.arrived ? 'Arrived' : 'Waiting'}
                                            </span>
                                            {apt.queueCategory && (
                                                <span className={`rounded-full px-2 py-1 text-xs font-semibold ${
                                                    apt.queueCategory === 'URGENT'
                                                        ? 'bg-rose-200 text-rose-700'
                                                        : apt.queueCategory === 'BOOKED'
                                                        ? 'bg-blue-200 text-blue-700'
                                                        : 'bg-slate-200 text-slate-700'
                                                }`}>
                                                    {apt.queueCategory.replace('_', ' ')}
                                                </span>
                                            )}
                                        </div>
                                        <div className="text-xs font-medium text-slate-400">{apt.time} • {apt.doctorName}</div>
                                        <div className="mt-1 text-xs font-medium text-slate-500">
                                            {typeof apt.peopleAhead === 'number' ? `${apt.peopleAhead} ahead` : 'Queue updating'}
                                            {typeof apt.estimatedWaitMinutes === 'number' ? ` • ~${apt.estimatedWaitMinutes} min` : ''}
                                        </div>
                                    </div>
                                    <div className="text-xs font-medium text-slate-400">Waiting</div>
                                </div>
                            ))}
                            {waitingRoom.length === 0 && (
                                <div className="py-12 text-center">
                                    <User className="mx-auto text-slate-200 mb-2" size={32} />
                                    <p className="text-sm font-medium text-slate-400">Waiting room is empty</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <h3 className="px-2 mt-8 text-sm font-semibold text-slate-500">Expected Today</h3>
                    <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
                        <div className="p-6 space-y-4">
                            {confirmedAppointments.map(apt => (
                                <div key={apt.id} className="flex items-center gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 group hover:border-rose-200 transition-all">
                                    <div className="w-12 h-12 bg-white rounded-xl flex flex-col items-center justify-center text-rose-600 shadow-sm shrink-0 relative">
                                        <div className="text-xs font-bold">{new Date(apt.date).toLocaleDateString('en-US', { month: 'short' })}</div>
                                        <div className="text-lg font-black leading-none">{new Date(apt.date).getDate()}</div>
                                        {apt.queueNumber && (
                                            <div className="absolute -top-2 -right-2 flex h-6 min-w-6 items-center justify-center rounded-full border-2 border-white bg-slate-900 px-1 text-[11px] font-bold text-white">
                                                {apt.queueNumber}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-black text-slate-800 truncate">{apt.patientName}</div>
                                            {apt.isWalkIn && (
                                                <span className="badge-muted">Walk-in</span>
                                            )}
                                        </div>
                                        <div className="text-xs font-medium text-slate-400">{apt.time} • {apt.doctorName}</div>
                                    </div>
                                    <div className="flex flex-wrap items-center justify-end gap-2">
                                        <button 
                                            type="button"
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.ARRIVED)}
                                            className="btn-primary justify-center bg-rose-600 px-3 py-2 hover:bg-rose-700"
                                            title="Check-in Patient"
                                        >
                                            <Check size={12} /> Check-in
                                        </button>
                                        {onQueueEvent && (
                                            <button 
                                                type="button"
                                                onClick={() => void runQueueEvent(apt.id, 'NO_SHOW')}
                                                disabled={processingQueueEventId === apt.id}
                                                className="btn-secondary justify-center bg-amber-100 px-3 py-2 text-amber-700 hover:bg-amber-200"
                                                title="Mark as no-show"
                                            >
                                                <Clock size={12} /> {processingQueueEventId === apt.id ? 'Saving...' : 'No-show'}
                                            </button>
                                        )}
                                        <button 
                                            type="button"
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CANCELLED)}
                                            className="btn-ghost h-9 w-9 px-0 py-0 text-slate-300 opacity-100 md:opacity-0 group-hover:opacity-100 hover:bg-rose-50 hover:text-rose-600"
                                            title="Mark as No-show / Cancel"
                                        >
                                            <X size={16} />
                                        </button>
                                    </div>
                                </div>
                            ))}
                            {confirmedAppointments.length === 0 && (
                                <div className="py-12 text-center">
                                    <Calendar className="mx-auto text-slate-200 mb-2" size={32} />
                                    <p className="text-sm font-medium text-slate-400">No confirmed bookings</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="relative overflow-hidden rounded-[40px] bg-slate-900 p-8 text-white shadow-xl">
                        <div className="relative z-10">
                            <h4 className="text-sm font-semibold opacity-70 mb-4">Queue Management</h4>
                            <div className="space-y-4">
                                <div className="flex items-start gap-3">
                                    <AlertCircle size={16} className="text-rose-400 mt-0.5 shrink-0" />
                                    <p className="text-sm font-medium text-slate-300 leading-relaxed">Queue numbers are assigned automatically upon confirmation.</p>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Clock size={16} className="text-teal-400 mt-0.5 shrink-0" />
                                    <p className="text-sm font-medium text-slate-300 leading-relaxed">Walk-in patients are added directly to the daily queue.</p>
                                </div>
                            </div>
                        </div>
                        <div className="absolute top-0 right-0 w-32 h-32 bg-white/5 rounded-full -mr-16 -mt-16" />
                    </div>
                </div>
            </div>

            {/* Walk-in Modal */}
            {showWalkInModal && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="w-full max-w-lg overflow-hidden rounded-[40px] bg-white shadow-2xl animate-in zoom-in-95 duration-200">
                        <div className="p-8 border-b border-slate-50 flex items-center justify-between bg-slate-900 text-white">
                            <div>
                                <h3 className="text-2xl font-black">Add to Queue</h3>
                                <p className="text-slate-400 text-sm font-medium">Search and select an existing patient, or create a new one.</p>
                            </div>
                            <button type="button" onClick={() => setShowWalkInModal(false)} className="btn-ghost px-2 py-2 text-white hover:bg-white/10" aria-label="Close add to queue dialog">
                                <X size={24} />
                            </button>
                        </div>
                        <div className="p-8 space-y-6">
                            {error && <div className="p-3 bg-red-50 text-red-600 rounded-xl text-sm font-bold border border-red-100">{error}</div>}
                            <div className="space-y-2">
                                <label className="field-label ml-1">Search Patient</label>
                                <div className="relative">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                    <input 
                                        type="text" 
                                        className="field-input w-full bg-slate-50 p-4 pl-12 font-semibold text-slate-800"
                                        placeholder="Name, ID or NIC..."
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                    />
                                    {searchQuery && (
                                        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 rounded-2xl shadow-xl z-10 max-h-48 overflow-y-auto">
                                            {isSearching && (
                                                <div className="p-4 text-center text-sm font-medium text-slate-400">Searching...</div>
                                            )}
                                            {!isSearching && searchResults.map(p => (
                                                <button 
                                                    type="button"
                                                    key={p.id}
                                                    onClick={() => handleSelectPatient(p)}
                                                    className="w-full p-4 text-left hover:bg-slate-50 flex items-center justify-between border-b border-slate-50 last:border-0"
                                                >
                                                    <div>
                                                        <div className="text-sm font-black text-slate-800">{p.fullName}</div>
                                                        <div className="text-xs text-slate-400 font-medium">{p.id} • {p.nic}</div>
                                                        <div className="text-xs text-slate-500 font-medium">
                                                            Belongs to: {patientDoctorMap.get(p.id) || 'Unassigned'}
                                                        </div>
                                                    </div>
                                                    <Plus size={16} className="text-slate-300" />
                                                </button>
                                            ))}
                                            {!isSearching && searchResults.length === 0 && (
                                                <div className="p-4 text-center text-sm font-medium text-slate-400">No patients found</div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <button
                                type="button"
                                onClick={() => {
                                    setShowWalkInModal(false);
                                    onCreateNewPatient();
                                }}
                                className="btn-ghost w-full justify-center border-2 border-dashed border-teal-300 bg-teal-50 p-4 text-teal-700 hover:bg-teal-100"
                            >
                                + Create New Patient
                            </button>

                            {walkInApt.patientId && (
                                <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-between">
                                    <div>
                                        <div className="text-sm font-semibold text-emerald-600">Selected patient</div>
                                        <div className="text-sm font-black text-emerald-900">{walkInApt.patientName}</div>
                                        <div className="text-xs font-medium text-emerald-700">
                                            Belongs to: {patientDoctorMap.get(walkInApt.patientId) || 'Unassigned'}
                                        </div>
                                    </div>
                                    <button type="button" onClick={() => setWalkInApt({...walkInApt, patientId: '', patientName: ''})} className="btn-ghost px-2 py-2 text-emerald-600 hover:bg-emerald-100 hover:text-emerald-800">
                                        <X size={16} />
                                    </button>
                                </div>
                            )}

                            <div className="space-y-2">
                                <label className="field-label ml-1">Assign to Doctor</label>
                                <select 
                                    className="field-input w-full bg-slate-50 p-4 font-semibold text-slate-800"
                                    value={walkInApt.doctorName}
                                    onChange={e => setWalkInApt({...walkInApt, doctorName: e.target.value})}
                                >
                                    {availableDoctors.map(doc => (
                                        <option key={doc} value={doc}>{doc}</option>
                                    ))}
                                </select>
                                {availableDoctors.length === 0 && (
                                    <div className="text-[11px] font-semibold text-amber-700">No doctor is currently available in roster.</div>
                                )}
                            </div>

                            <button 
                                type="button"
                                onClick={async () => {
                                    if (!walkInApt.patientId) {
                                        setError('Please select a patient');
                                        return;
                                    }
                                    if (!walkInApt.doctorName) {
                                        setError('Please select an available doctor');
                                        return;
                                    }
                                    try {
                                        setIsAddingWalkIn(true);
                                        await onAddWalkIn(walkInApt);
                                        setShowWalkInModal(false);
                                        setWalkInApt({
                                            patientId: '',
                                            patientName: '',
                                            doctorName: availableDoctors[0] || '',
                                            date: `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`,
                                            time: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true }),
                                            reason: 'Walk-in Consultation'
                                        });
                                    } catch (err: any) {
                                        setError(err?.message || 'Could not add patient to queue.');
                                    } finally {
                                        setIsAddingWalkIn(false);
                                    }
                                }}
                                className="btn-primary w-full justify-center bg-slate-900 p-5 hover:bg-slate-800 disabled:opacity-50"
                                disabled={!walkInApt.patientId || !walkInApt.doctorName || isAddingWalkIn}
                            >
                                {isAddingWalkIn ? 'Adding to Queue...' : 'Add to Queue'}
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
