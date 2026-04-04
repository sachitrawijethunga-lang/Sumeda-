
import React, { useState } from 'react';
import { Patient, Visit, VisitStatus, Role, Appointment, AppointmentStatus } from '../types';
import { Search, UserPlus, UserCheck, Filter, FlaskConical, ChevronRight, Users, ListFilter, Edit, CheckCircle, Download, Trash2 } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';

interface PatientListProps {
    employees: Patient[];
    visits: Visit[];
    appointments: Appointment[];
    role: Role;
    doctors: string[];
    onSelect: (employee: Patient, visit?: Visit) => void;
    onEdit?: (patient: Patient) => void;
    onDelete?: (patientId: string, reason: string) => Promise<void> | void;
    onViewInvestigations?: (patient: Patient) => void;
    onNewPatient?: () => void;
    defaultDoctorFilter?: string;
    presetPatientIds?: string[] | null;
    presetFilterLabel?: string;
    presetQueueStatus?: VisitStatus | null;
    presetQueueMode?: 'active' | 'fulfilled' | 'total' | null;
    loggedInDoctorName?: string | null;
    isLoadingMorePatients?: boolean;
    hasMorePatients?: boolean;
    onLoadMorePatients?: () => Promise<void> | void;
}

export const PatientList: React.FC<PatientListProps> = ({ employees, visits, appointments, role, doctors, onSelect, onEdit, onDelete, onViewInvestigations, onNewPatient, defaultDoctorFilter = 'All Doctors', presetPatientIds = null, presetFilterLabel, presetQueueStatus = null, presetQueueMode = null, loggedInDoctorName = null, isLoadingMorePatients = false, hasMorePatients = false, onLoadMorePatients }) => {
    const [search, setSearch] = useState('');
    const [doctorFilter, setDoctorFilter] = useState<string>(defaultDoctorFilter);
    const [viewMode, setViewMode] = useState<'active' | 'fulfilled' | 'total'>('active');
    const [deletingPatientId, setDeletingPatientId] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const loadMoreRef = React.useRef<HTMLDivElement | null>(null);

    React.useEffect(() => {
        if (!hasMorePatients || !onLoadMorePatients) {
            return;
        }

        const node = loadMoreRef.current;
        if (!node) {
            return;
        }

        const observer = new IntersectionObserver(
            (entries) => {
                const first = entries[0];
                if (first?.isIntersecting && !isLoadingMorePatients) {
                    void onLoadMorePatients();
                }
            },
            {
                root: null,
                rootMargin: '160px',
                threshold: 0.1,
            }
        );

        observer.observe(node);
        return () => {
            observer.disconnect();
        };
    }, [hasMorePatients, isLoadingMorePatients, onLoadMorePatients, employees.length, search, doctorFilter, viewMode]);

    React.useEffect(() => {
        if (!presetQueueMode) return;
        setViewMode(presetQueueMode);
    }, [presetQueueMode]);

    const normalizeDoctor = (name?: string | null) => (name || '')
        .trim()
        .toLowerCase()
        .replace(/\b(dr|doctor|prof|mr|mrs|ms|miss)\.?\s+/g, '')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const currentDoctor = normalizeDoctor(loggedInDoctorName);
    const belongsToCurrentDoctor = (visit: Visit) => {
        if (!currentDoctor) return false;
        return normalizeDoctor(visit.assignedDoctorName) === currentDoctor;
    };
    const isUnassignedDoctor = (visit: Visit) => normalizeDoctor(visit.assignedDoctorName).length === 0;
    const normalizeVisitStatus = (status?: string) => (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
    const toCanonicalVisitStatus = (status?: string): VisitStatus | undefined => {
        const normalized = normalizeVisitStatus(status);
        if (normalized === 'pending') return VisitStatus.PENDING;
        if (normalized === 'nurse completed') return VisitStatus.NURSE_COMPLETED;
        if (normalized === 'doctor completed') return VisitStatus.DOCTOR_COMPLETED;
        if (normalized === 'dispensed') return VisitStatus.DISPENSED;
        if (normalized === 'locked') return VisitStatus.LOCKED;
        return undefined;
    };

    const getLatestRelevantVisit = (patId: string) => {
        const today = new Date().toISOString().split('T')[0];
        const sortedVisits = [...(visits || [])]
            .filter(v => v.patientId === patId)
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
        const latestVisit = sortedVisits[0];
        const activeStatuses = new Set<VisitStatus>([VisitStatus.PENDING, VisitStatus.NURSE_COMPLETED]);
        const fulfilledStatuses = new Set<VisitStatus>([VisitStatus.DOCTOR_COMPLETED, VisitStatus.DISPENSED, VisitStatus.LOCKED]);

        if (!latestVisit) {
            return undefined;
        }

        if (viewMode !== 'total') {
            if (presetQueueStatus) {
                const status = toCanonicalVisitStatus(latestVisit.status);
                if (status !== presetQueueStatus) {
                    return undefined;
                }
                if (viewMode === 'fulfilled' && (latestVisit.date || '').split('T')[0] !== today) {
                    return undefined;
                }
                if (role === Role.DOCTOR && viewMode === 'active') {
                    const isAllowed = belongsToCurrentDoctor(latestVisit) || isUnassignedDoctor(latestVisit);
                    return isAllowed ? latestVisit : undefined;
                }
                return latestVisit;
            }

            const status = toCanonicalVisitStatus(latestVisit.status);
            const visitDate = (latestVisit.date || '').split('T')[0];

            if (viewMode === 'fulfilled') {
                if (visitDate !== today) return undefined;
                return !!status && fulfilledStatuses.has(status) ? latestVisit : undefined;
            }

            if (role === Role.DOCTOR) {
                if (!status || !activeStatuses.has(status)) return undefined;
                if (status === VisitStatus.PENDING || status === VisitStatus.NURSE_COMPLETED) {
                    return belongsToCurrentDoctor(latestVisit) || isUnassignedDoctor(latestVisit)
                        ? latestVisit
                        : undefined;
                }
                return undefined;
            }

            return !!status && activeStatuses.has(status) ? latestVisit : undefined;
        }

        // For Total Registry, return the most recent visit regardless of date.
        return latestVisit;
    };

    const allowedPatientIds = presetPatientIds ? new Set(presetPatientIds) : null;
    const oneWeekAgo = React.useMemo(() => {
        const d = new Date();
        d.setDate(d.getDate() - 7);
        d.setHours(0, 0, 0, 0);
        return d;
    }, []);

    const filteredPatients = (employees || []).filter(e => {
        if (viewMode !== 'total' && allowedPatientIds && !allowedPatientIds.has(e.id)) {
            return false;
        }

        const visit = getLatestRelevantVisit(e.id);
        const today = new Date().toISOString().split('T')[0];
        const waitingAppointment = (appointments || []).find(a =>
            a.patientId === e.id &&
            (a.status === AppointmentStatus.CONFIRMED || a.status === AppointmentStatus.ARRIVED)
        );
        // For Total Registry: Skip visit validation, show all patients
        // For other modes: Apply visit filtering logic
        if (viewMode !== 'total') {
            if (presetQueueStatus) {
                if (!visit) return false;
            } else {
                if (viewMode === 'active') {
                    if (!visit && !waitingAppointment) return false;
                }

                if (viewMode === 'fulfilled' && !visit) return false;
            }
        }
        
        // Apply search and doctor filters for ALL modes
        const matchesSearch = e.fullName.toLowerCase().includes(search.toLowerCase()) || 
                             e.patientNumber.toLowerCase().includes(search.toLowerCase()) ||
                             e.nic.toLowerCase().includes(search.toLowerCase()) ||
                             (e.existingRegNo?.toLowerCase().includes(search.toLowerCase()) || false);
        
        const shouldApplyDoctorFilter = viewMode !== 'total' && role !== Role.DOCTOR;
        const matchesDoctor = !shouldApplyDoctorFilter || doctorFilter === 'All Doctors' || 
                     (visit?.assignedDoctorName === doctorFilter);

        if (viewMode === 'total' && role !== Role.ADMIN) {
            const latestVisitDate = visit?.date ? new Date(visit.date) : null;
            const latestAppointmentDate = waitingAppointment?.date ? new Date(waitingAppointment.date) : null;
            const recentByVisit = !!latestVisitDate && latestVisitDate >= oneWeekAgo;
            const recentByAppointment = !!latestAppointmentDate && latestAppointmentDate >= oneWeekAgo;
            if (!recentByVisit && !recentByAppointment) {
                return false;
            }
        }
        
        return matchesSearch && matchesDoctor;
    }).sort((a, b) => {
        const visitA = getLatestRelevantVisit(a.id);
        const visitB = getLatestRelevantVisit(b.id);
        
        if (visitA && visitB) {
            return new Date(visitB.date).getTime() - new Date(visitA.date).getTime();
        }
        if (visitA) return -1;
        if (visitB) return 1;
        
        return a.fullName.localeCompare(b.fullName);
    });

    const handleDeletePatient = async (pat: Patient) => {
        if (!onDelete) return;

        setActionError(null);
        const reasonInput = window.prompt('Enter a mandatory reason to void this patient record:');
        const reason = (reasonInput || '').trim();
        if (!reason) {
            setActionError('A reason is required to void a patient record.');
            return;
        }

        const confirmed = window.confirm(`Void patient ${pat.fullName}? This action will deactivate the OpenMRS patient record.`);
        if (!confirmed) {
            return;
        }

        try {
            setDeletingPatientId(pat.id);
            await onDelete(pat.id, reason);
        } catch (error) {
            setActionError(error instanceof Error ? error.message : 'Failed to void patient record.');
        } finally {
            setDeletingPatientId(null);
        }
    };

    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden animate-in fade-in slide-in-from-bottom-2 duration-500">
            {/* Tabs */}
            <div className="flex border-b border-slate-100 bg-slate-50/50">
                <button
                    type="button"
                    onClick={() => setViewMode('active')}
                    className={`flex-1 flex items-center justify-center gap-2 py-4 text-sm font-bold transition-all ${
                        viewMode === 'active'
                        ? 'bg-white text-[#0f766e] border-b-2 border-[#0f766e]'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                >
                    <ListFilter size={18} />
                    Active Encounters
                </button>
                <button
                    type="button"
                    onClick={() => setViewMode('fulfilled')}
                    className={`flex-1 flex items-center justify-center gap-2 py-4 text-sm font-bold transition-all ${
                        viewMode === 'fulfilled'
                        ? 'bg-white text-[#0f766e] border-b-2 border-[#0f766e]'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                >
                    <CheckCircle size={18} />
                    Fulfilled Today
                </button>
                <button
                    type="button"
                    onClick={() => setViewMode('total')}
                    className={`flex-1 flex items-center justify-center gap-2 py-4 text-sm font-bold transition-all ${
                        viewMode === 'total'
                        ? 'bg-white text-[#0f766e] border-b-2 border-[#0f766e]'
                        : 'text-slate-500 hover:text-slate-700 hover:bg-slate-100'
                    }`}
                >
                    <Users size={18} />
                    Total Registry
                </button>
            </div>

            {/* Toolbar */}
            <div className="p-6 border-b border-slate-100 flex flex-col md:flex-row gap-4 justify-between items-center bg-white">
                <div className="flex flex-1 gap-3 w-full">
                    <div className="relative flex-1 group">
                        <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-slate-400 group-focus-within:text-[#3b8b88] transition-colors" size={18} />
                        <input 
                            type="text" 
                            placeholder="Search by Name, ID, NIC..." 
                            className="pl-11 pr-4 py-3 w-full bg-slate-50 border border-slate-200 rounded-xl focus:bg-white focus:border-[#3b8b88] focus:ring-4 focus:ring-teal-50 outline-none transition-all text-sm font-medium text-slate-700 placeholder:text-slate-400" 
                            value={search} 
                            onChange={(e) => setSearch(e.target.value)} 
                        />
                    </div>
                    {role === Role.NURSE && viewMode !== 'total' && (
                        <div className="relative group">
                            <select 
                                className="pl-10 pr-8 py-3 bg-slate-50 border border-slate-200 rounded-xl appearance-none focus:bg-white focus:border-[#3b8b88] outline-none transition-all text-xs font-semibold text-slate-600 cursor-pointer"
                                value={doctorFilter}
                                onChange={(e) => setDoctorFilter(e.target.value)}
                            >
                                <option>All Doctors</option>
                                {doctors.map(d => <option key={d} value={d}>{d}</option>)}
                            </select>
                            <Filter className="absolute left-4 top-1/2 transform -translate-y-1/2 text-slate-400 group-focus-within:text-[#3b8b88] transition-colors" size={16} />
                        </div>
                    )}
                </div>
                <div className="flex items-center gap-2 w-full md:w-auto justify-end">
                    <button
                        type="button"
                        onClick={() => {
                            if (filteredPatients.length === 0) {
                                showAppToast({ message: 'No data available to export', type: 'warning' });
                                return;
                            }

                            const exported = exportToCSV(
                                filteredPatients.map(pat => {
                                    const currentVisit = getLatestRelevantVisit(pat.id);
                                    return {
                                        patientNumber: pat.patientNumber,
                                        existingRegNo: pat.existingRegNo || '',
                                        fullName: `${pat.title} ${pat.fullName}`.trim(),
                                        nic: pat.nic,
                                        assignedDoctor: currentVisit?.assignedDoctorName || '',
                                        status: currentVisit?.status || 'New Case',
                                        lastVisitDate: currentVisit?.date || '',
                                    };
                                }),
                                `patient_registry_${new Date().toISOString().slice(0, 10)}.csv`
                            );
                            if (!exported) {
                                showAppToast({ message: 'Export failed. Please retry.', type: 'error' });
                            }
                        }}
                        className="flex items-center gap-2 px-4 py-3 bg-slate-900 text-white rounded-xl hover:bg-slate-700 transition-all font-semibold text-sm shadow-sm active:scale-95 whitespace-nowrap"
                    >
                        <Download size={16} /> Export CSV
                    </button>
                    {role !== Role.PATIENT && (
                        <button 
                            type="button"
                            onClick={onNewPatient} 
                            className="flex items-center gap-2 px-6 py-3 bg-[#0f766e] text-white rounded-xl hover:bg-teal-800 transition-all font-semibold text-sm shadow-sm active:scale-95 whitespace-nowrap"
                        >
                            <UserPlus size={18} /> Register Patient
                        </button>
                    )}
                </div>
            </div>

            {actionError ? (
                <div className="px-6 py-3 bg-rose-50 border-b border-rose-100 text-[11px] font-bold text-rose-700 uppercase tracking-wider">
                    {actionError}
                </div>
            ) : null}

            {allowedPatientIds && viewMode !== 'total' && (
                <div className="px-6 py-3 bg-teal-50 border-b border-teal-100 text-[11px] font-bold text-teal-800 uppercase tracking-wider">
                    Filtered View: {presetFilterLabel || 'Dashboard Selection'} ({filteredPatients.length} patient{filteredPatients.length === 1 ? '' : 's'})
                </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto">
                <table className="w-full text-left">
                    <thead className="bg-slate-50">
                        <tr>
                            <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100">Patient Profile</th>
                            <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100">Identification</th>
                            <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100">Assigned Care</th>
                            <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100 text-center">Status</th>
                            <th className="px-6 py-4 text-xs font-semibold text-slate-500 uppercase tracking-wider border-b border-slate-100 text-right">Actions</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {filteredPatients.map(pat => {
                            const currentVisit = getLatestRelevantVisit(pat.id);
                            const status = currentVisit ? currentVisit.status : 'New Case';
                            const appointment = [...(appointments || [])]
                                .filter(a =>
                                    a.patientId === pat.id &&
                                    (a.status === AppointmentStatus.CONFIRMED || a.status === AppointmentStatus.ARRIVED)
                                )
                                .sort((a, b) => {
                                    const aTs = new Date(a.createdAt || `${a.date}T${a.time || '00:00'}`).getTime();
                                    const bTs = new Date(b.createdAt || `${b.date}T${b.time || '00:00'}`).getTime();
                                    return bTs - aTs;
                                })[0];
                            const queueNumber = currentVisit?.queueNumber ?? appointment?.queueNumber;
                            
                            return (
                                <tr key={pat.id} className="group hover:bg-slate-50 transition-all duration-200">
                                    <td className="px-6 py-4">
                                        <div className="flex items-center gap-3">
                                            {(viewMode === 'active' || queueNumber) && (
                                                <div className="w-8 h-8 bg-teal-50 text-[#0f766e] rounded-lg flex items-center justify-center text-[10px] font-bold shrink-0">
                                                    #{queueNumber ?? '--'}
                                                </div>
                                            )}
                                            <div>
                                                <div className="font-semibold text-slate-900 text-sm">{pat.title} {pat.fullName}</div>
                                                <div className="text-[10px] font-medium text-slate-500 mt-0.5">
                                                    REF: {pat.patientNumber}
                                                    {pat.existingRegNo && <span className="ml-2 text-[#3b8b88] font-semibold">[{pat.existingRegNo}]</span>}
                                                </div>
                                            </div>
                                        </div>
                                    </td>
                                    <td className="px-6 py-4">
                                        <div className="text-xs font-medium text-slate-600">{pat.nic}</div>
                                    </td>
                                    <td className="px-6 py-4">
                                        {currentVisit?.assignedDoctorName ? (
                                            <div className="flex items-center gap-2 text-xs font-semibold text-[#3b8b88]">
                                                <UserCheck size={14} />
                                                {currentVisit.assignedDoctorName}
                                            </div>
                                        ) : (
                                            <span className="text-slate-400 italic text-[10px] font-medium">Awaiting Triage</span>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                        <span className={`px-2.5 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider ${
                                            status === 'New Case' ? 'bg-slate-100 text-slate-600' : 
                                            status === VisitStatus.NURSE_COMPLETED ? 'bg-blue-50 text-blue-700' : 
                                            status === VisitStatus.DOCTOR_COMPLETED ? 'bg-emerald-50 text-emerald-700' : 
                                            status === VisitStatus.DISPENSED ? 'bg-teal-50 text-teal-700' :
                                            status === VisitStatus.LOCKED ? 'bg-slate-100 text-slate-700' :
                                            'bg-amber-50 text-amber-700'
                                        }`}>
                                            {status}
                                        </span>
                                    </td>
                                    <td className="px-6 py-4 text-right">
                                        <div className="flex justify-end gap-2">
                                            {onViewInvestigations && (
                                                <button 
                                                    onClick={() => onViewInvestigations(pat)} 
                                                    className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-[#3b8b88] hover:border-teal-200 transition-all flex items-center justify-center"
                                                    title="Investigation History"
                                                >
                                                    <FlaskConical size={16} />
                                                </button>
                                            )}
                                            {onEdit && (
                                                <button 
                                                    onClick={() => onEdit(pat)} 
                                                    className="w-8 h-8 rounded-lg bg-white border border-slate-200 text-slate-400 hover:text-teal-600 hover:border-teal-200 transition-all flex items-center justify-center"
                                                    title="Edit Patient Details"
                                                >
                                                    <Edit size={16} />
                                                </button>
                                            )}
                                            {role !== Role.ADMIN && (
                                                <button 
                                                    onClick={() => onSelect(pat, currentVisit)} 
                                                    className="w-8 h-8 rounded-lg bg-[#0f766e] text-white hover:bg-teal-800 transition-all flex items-center justify-center shadow-sm"
                                                    title="Open Consultation"
                                                >
                                                    <ChevronRight size={18} />
                                                </button>
                                            )}
                                            {role === Role.ADMIN && onDelete && (
                                                <button
                                                    onClick={() => void handleDeletePatient(pat)}
                                                    disabled={deletingPatientId === pat.id}
                                                    className="w-8 h-8 rounded-lg bg-rose-50 border border-rose-100 text-rose-500 hover:bg-rose-100 transition-all flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed"
                                                    title="Void Patient"
                                                >
                                                    <Trash2 size={16} />
                                                </button>
                                            )}
                                        </div>
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {filteredPatients.length === 0 && (
                    <div className="py-20 text-center">
                        <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                            <Search size={32} />
                        </div>
                        <p className="text-slate-500 font-medium text-xs">
                            {viewMode !== 'total' 
                                ? (viewMode === 'fulfilled' ? 'No completed patients found for today' : (role === Role.DOCTOR ? 'No active encounters currently assigned' : 'No active encounters found')) 
                                : "No Records Found"}
                        </p>
                    </div>
                )}

                {(hasMorePatients || isLoadingMorePatients) && (
                    <div ref={loadMoreRef} className="py-4 text-center text-xs font-semibold text-slate-500 uppercase tracking-wider">
                        {isLoadingMorePatients ? 'Loading more patients...' : 'Scroll to load more'}
                    </div>
                )}
            </div>
        </div>
    );
};
