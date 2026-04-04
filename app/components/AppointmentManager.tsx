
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

    const runStatusUpdate = async (id: string, status: AppointmentStatus) => {
        setError(null);
        try {
            await onUpdateStatus(id, status);
        } catch (err: any) {
            setError(err?.message || 'Could not update appointment status.');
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
            <div className="flex items-center justify-between">
                <div>
                    <h2 className="text-3xl font-black text-slate-800 tracking-tight uppercase tracking-widest flex items-center gap-3">
                        <Calendar className="text-rose-600" /> Appointment Manager
                    </h2>
                    <p className="text-slate-500 font-medium text-sm">Review online requests and manage walk-in patient queue.</p>
                </div>
                <div className="flex gap-4">
                    <button 
                        onClick={() => setShowWalkInModal(true)}
                        disabled={availableDoctors.length === 0}
                        className="bg-slate-900 text-white px-6 py-3 rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center gap-2 hover:bg-slate-800 transition-all shadow-xl shadow-slate-200"
                    >
                        <Plus size={16} /> Add to Queue
                    </button>
                    <div className="bg-amber-50 border border-amber-100 px-4 py-2 rounded-2xl flex items-center gap-3">
                        <div className="w-2 h-2 bg-amber-500 rounded-full animate-pulse" />
                        <span className="text-[10px] font-black text-amber-700 uppercase tracking-widest">{pendingRequests.length} Pending Requests</span>
                    </div>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Pending Requests Column */}
                <div className="lg:col-span-2 space-y-6">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] px-2">New Online Requests</h3>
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
                                                <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-2 py-0.5 bg-slate-50 rounded-md">ID: {apt.patientId}</span>
                                            </div>
                                            <div className="flex flex-wrap gap-4 text-xs font-bold text-slate-500">
                                                <div className="flex items-center gap-1.5">
                                                    <Calendar size={14} className="text-rose-500" />
                                                    Requested: {new Date(apt.date).toLocaleDateString('en-GB')} at {apt.time}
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
                                    <div className="flex md:flex-col gap-2 shrink-0">
                                        <button 
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CONFIRMED)}
                                            className="flex-1 md:w-32 bg-emerald-500 text-white p-3 rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 hover:bg-emerald-600 transition-all shadow-lg shadow-emerald-100"
                                        >
                                            <Check size={14} /> Confirm
                                        </button>
                                        <button 
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CANCELLED)}
                                            className="flex-1 md:w-32 bg-white border border-slate-200 text-slate-400 p-3 rounded-2xl font-black uppercase text-[10px] tracking-widest flex items-center justify-center gap-2 hover:bg-rose-50 hover:text-rose-600 hover:border-rose-200 transition-all"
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
                                <h3 className="text-xl font-black text-slate-400 uppercase tracking-tight">All Caught Up!</h3>
                                <p className="text-slate-400 mt-2">No pending appointment requests to review.</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* Confirmed List Column */}
                <div className="space-y-6">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] px-2">Waiting for Triage</h3>
                    <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
                        <div className="p-6 space-y-4">
                            {waitingRoom.map(apt => (
                                <div key={apt.id} className="flex items-center gap-4 p-4 bg-emerald-50 rounded-2xl border border-emerald-100 group transition-all">
                                    <div className="w-12 h-12 bg-emerald-600 rounded-xl flex flex-col items-center justify-center text-white shadow-sm shrink-0 relative">
                                        <div className="text-[10px] font-black leading-none">#{apt.queueNumber ?? '--'}</div>
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-black text-slate-800 truncate">{apt.patientName}</div>
                                            <span className={`text-[7px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter ${apt.arrived ? 'bg-emerald-200 text-emerald-700' : 'bg-amber-200 text-amber-700'}`}>
                                                {apt.arrived ? 'Arrived' : 'Waiting'}
                                            </span>
                                            {apt.queueCategory && (
                                                <span className={`text-[7px] font-black px-1.5 py-0.5 rounded-full uppercase tracking-tighter ${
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
                                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">{apt.time} • {apt.doctorName}</div>
                                        <div className="text-[10px] text-slate-500 font-semibold mt-1">
                                            {typeof apt.peopleAhead === 'number' ? `${apt.peopleAhead} ahead` : 'Queue updating'}
                                            {typeof apt.estimatedWaitMinutes === 'number' ? ` • ~${apt.estimatedWaitMinutes} min` : ''}
                                        </div>
                                    </div>
                                    <div className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">Waiting</div>
                                </div>
                            ))}
                            {waitingRoom.length === 0 && (
                                <div className="py-12 text-center">
                                    <User className="mx-auto text-slate-200 mb-2" size={32} />
                                    <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">Waiting room is empty</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-[0.2em] px-2 mt-8">Expected Today</h3>
                    <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
                        <div className="p-6 space-y-4">
                            {confirmedAppointments.map(apt => (
                                <div key={apt.id} className="flex items-center gap-4 p-4 bg-slate-50 rounded-2xl border border-slate-100 group hover:border-rose-200 transition-all">
                                    <div className="w-12 h-12 bg-white rounded-xl flex flex-col items-center justify-center text-rose-600 shadow-sm shrink-0 relative">
                                        <div className="text-[8px] font-black uppercase">{new Date(apt.date).toLocaleDateString('en-US', { month: 'short' })}</div>
                                        <div className="text-lg font-black leading-none">{new Date(apt.date).getDate()}</div>
                                        {apt.queueNumber && (
                                            <div className="absolute -top-2 -right-2 bg-slate-900 text-white text-[8px] font-black w-5 h-5 rounded-full flex items-center justify-center border-2 border-white">
                                                {apt.queueNumber}
                                            </div>
                                        )}
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <div className="text-sm font-black text-slate-800 truncate">{apt.patientName}</div>
                                            {apt.isWalkIn && (
                                                <span className="text-[7px] font-black bg-slate-200 text-slate-600 px-1.5 py-0.5 rounded-full uppercase tracking-tighter">Walk-in</span>
                                            )}
                                        </div>
                                        <div className="text-[10px] text-slate-400 font-bold uppercase tracking-widest">{apt.time} • {apt.doctorName}</div>
                                    </div>
                                    <div className="flex items-center gap-2">
                                        <button 
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.ARRIVED)}
                                            className="bg-rose-600 text-white px-3 py-1.5 rounded-xl font-black uppercase text-[9px] tracking-widest flex items-center gap-1.5 hover:bg-rose-700 transition-all shadow-sm"
                                            title="Check-in Patient"
                                        >
                                            <Check size={12} /> Check-in
                                        </button>
                                        {onQueueEvent && (
                                            <button 
                                                onClick={() => onQueueEvent(apt.id, 'NO_SHOW')}
                                                className="bg-amber-100 text-amber-700 px-3 py-1.5 rounded-xl font-black uppercase text-[9px] tracking-widest flex items-center gap-1.5 hover:bg-amber-200 transition-all"
                                                title="Mark as no-show"
                                            >
                                                <Clock size={12} /> No-show
                                            </button>
                                        )}
                                        <button 
                                            onClick={() => void runStatusUpdate(apt.id, AppointmentStatus.CANCELLED)}
                                            className="w-8 h-8 bg-white text-slate-300 rounded-lg flex items-center justify-center hover:text-rose-600 hover:bg-rose-50 transition-all opacity-0 group-hover:opacity-100"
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
                                    <p className="text-slate-400 text-[10px] font-black uppercase tracking-widest">No confirmed bookings</p>
                                </div>
                            )}
                        </div>
                    </div>

                    <div className="bg-slate-900 p-8 rounded-[40px] text-white shadow-xl relative overflow-hidden">
                        <div className="relative z-10">
                            <h4 className="text-xs font-black uppercase tracking-widest opacity-60 mb-4">Queue Management</h4>
                            <div className="space-y-4">
                                <div className="flex items-start gap-3">
                                    <AlertCircle size={16} className="text-rose-400 mt-0.5 shrink-0" />
                                    <p className="text-[11px] font-medium text-slate-300 leading-relaxed">Queue numbers are assigned automatically upon confirmation.</p>
                                </div>
                                <div className="flex items-start gap-3">
                                    <Clock size={16} className="text-teal-400 mt-0.5 shrink-0" />
                                    <p className="text-[11px] font-medium text-slate-300 leading-relaxed">Walk-in patients are added directly to the daily queue.</p>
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
                    <div className="bg-white rounded-[40px] w-full max-w-lg shadow-2xl animate-in zoom-in-95 duration-200 overflow-hidden">
                        <div className="p-8 border-b border-slate-50 flex items-center justify-between bg-slate-900 text-white">
                            <div>
                                <h3 className="text-2xl font-black">Add to Queue</h3>
                                <p className="text-slate-400 text-sm font-medium">Search and select an existing patient, or create a new one.</p>
                            </div>
                            <button onClick={() => setShowWalkInModal(false)} className="p-2 hover:bg-white/10 rounded-xl transition-all">
                                <X size={24} />
                            </button>
                        </div>
                        <div className="p-8 space-y-6">
                            {error && <div className="p-3 bg-red-50 text-red-600 rounded-xl text-sm font-bold border border-red-100">{error}</div>}
                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Search Patient</label>
                                <div className="relative">
                                    <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                    <input 
                                        type="text" 
                                        className="w-full p-4 pl-12 bg-slate-50 border border-slate-100 rounded-2xl font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
                                        placeholder="Name, ID or NIC..."
                                        value={searchQuery}
                                        onChange={e => setSearchQuery(e.target.value)}
                                    />
                                    {searchQuery && (
                                        <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 rounded-2xl shadow-xl z-10 max-h-48 overflow-y-auto">
                                            {isSearching && (
                                                <div className="p-4 text-center text-slate-400 text-xs font-bold">Searching...</div>
                                            )}
                                            {!isSearching && searchResults.map(p => (
                                                <button 
                                                    key={p.id}
                                                    onClick={() => handleSelectPatient(p)}
                                                    className="w-full p-4 text-left hover:bg-slate-50 flex items-center justify-between border-b border-slate-50 last:border-0"
                                                >
                                                    <div>
                                                        <div className="text-sm font-black text-slate-800">{p.fullName}</div>
                                                        <div className="text-[10px] text-slate-400 font-bold">{p.id} • {p.nic}</div>
                                                    </div>
                                                    <Plus size={16} className="text-slate-300" />
                                                </button>
                                            ))}
                                            {!isSearching && searchResults.length === 0 && (
                                                <div className="p-4 text-center text-slate-400 text-xs font-bold">No patients found</div>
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
                                className="w-full border-2 border-dashed border-teal-300 text-teal-700 bg-teal-50 p-4 rounded-2xl font-black uppercase tracking-widest hover:bg-teal-100 transition-all"
                            >
                                + Create New Patient
                            </button>

                            {walkInApt.patientId && (
                                <div className="p-4 bg-emerald-50 border border-emerald-100 rounded-2xl flex items-center justify-between">
                                    <div>
                                        <div className="text-[9px] font-black text-emerald-600 uppercase tracking-widest">Selected Patient</div>
                                        <div className="text-sm font-black text-emerald-900">{walkInApt.patientName}</div>
                                    </div>
                                    <button onClick={() => setWalkInApt({...walkInApt, patientId: '', patientName: ''})} className="text-emerald-600 hover:text-emerald-800">
                                        <X size={16} />
                                    </button>
                                </div>
                            )}

                            <div className="space-y-2">
                                <label className="text-[10px] font-black text-slate-400 uppercase tracking-widest ml-1">Assign to Doctor</label>
                                <select 
                                    className="w-full p-4 bg-slate-50 border border-slate-100 rounded-2xl font-bold text-slate-800 focus:ring-2 focus:ring-slate-900 outline-none"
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
                                className="w-full bg-slate-900 text-white p-5 rounded-2xl font-black uppercase tracking-widest shadow-xl shadow-slate-200 hover:bg-slate-800 transition-all disabled:opacity-50"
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
