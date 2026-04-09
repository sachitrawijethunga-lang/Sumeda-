
import React, { useState } from 'react';
import { Patient, Visit, VisitStatus, Role, Appointment, AppointmentStatus } from '../types';
import { Search, UserPlus, UserCheck, Filter, FlaskConical, ChevronRight, Pill, Users, ListFilter, Edit, CheckCircle, Download, Trash2 } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';
import { AppDialog } from './AppDialog';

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
    const [patientPendingDeletion, setPatientPendingDeletion] = useState<Patient | null>(null);
    const [voidReason, setVoidReason] = useState('');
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
        setActionError(null);
        setVoidReason('');
        setPatientPendingDeletion(pat);
    };

    const confirmDeletePatient = async () => {
        if (!onDelete) return;
        if (!patientPendingDeletion) return;
        const reason = voidReason.trim();
        if (!reason) {
            setActionError('A reason is required to void a patient record.');
            return;
        }

        try {
            setDeletingPatientId(patientPendingDeletion.id);
            await onDelete(patientPendingDeletion.id, reason);
            setPatientPendingDeletion(null);
            setVoidReason('');
        } catch (error) {
            setActionError(error instanceof Error ? error.message : 'Failed to void patient record.');
        } finally {
            setDeletingPatientId(null);
        }
    };

    return (
        <>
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
            <div className="border-b border-slate-100 bg-white p-6">
                <div className="mb-4 flex flex-col gap-2 md:mb-0 md:flex-row md:items-center md:justify-between">
                    <div>
                        <div className="text-lg font-bold text-slate-900">Patient Registry</div>
                        <div className="text-sm text-slate-500">Search, filter, and continue each patient workflow from a single queue.</div>
                    </div>
                </div>
                <div className="flex flex-col items-center justify-between gap-4 md:flex-row">
                <div className="flex w-full flex-1 gap-3">
                    <div className="relative flex-1 group">
                        <Search className="absolute left-4 top-1/2 transform -translate-y-1/2 text-slate-400 group-focus-within:text-[#3b8b88] transition-colors" size={18} />
                        <input 
                            type="text" 
                            placeholder="Search by Name, ID, NIC..." 
                            className="field-input pl-11 pr-4 py-3 font-medium text-slate-700 placeholder:text-slate-400" 
                            value={search} 
                            onChange={(e) => setSearch(e.target.value)} 
                        />
                    </div>
                    {role === Role.NURSE && viewMode !== 'total' && (
                        <div className="relative group">
                            <select 
                                className="field-input cursor-pointer appearance-none py-3 pl-10 pr-8 text-sm font-semibold text-slate-600"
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
                <div className="flex w-full items-center justify-end gap-2 md:w-auto">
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
                        className="btn-secondary whitespace-nowrap bg-slate-900 text-white hover:bg-slate-700 hover:text-white"
                    >
                        <Download size={16} /> Export CSV
                    </button>
                    {role !== Role.PATIENT && (
                        <button 
                            type="button"
                            onClick={onNewPatient} 
                            className="btn-primary whitespace-nowrap px-6"
                        >
                            <UserPlus size={18} /> Register Patient
                        </button>
                    )}
                </div>
                </div>
            </div>

            {actionError ? (
                <div className="border-b border-rose-100 bg-rose-50 px-6 py-3 text-sm font-semibold text-rose-700">
                    {actionError}
                </div>
            ) : null}

            {allowedPatientIds && viewMode !== 'total' && (
                <div className="border-b border-teal-100 bg-teal-50 px-6 py-3 text-sm font-semibold text-teal-800">
                    Filtered View: {presetFilterLabel || 'Dashboard Selection'} ({filteredPatients.length} patient{filteredPatients.length === 1 ? '' : 's'})
                </div>
            )}

            {/* Table */}
            <div className="overflow-x-auto">
                <table className="w-full text-left">
                    <thead className="bg-slate-50">
                        <tr>
                            <th className="border-b border-slate-100 px-6 py-4 text-xs font-semibold text-slate-500">Patient profile</th>
                            <th className="border-b border-slate-100 px-6 py-4 text-xs font-semibold text-slate-500">Identification</th>
                            <th className="border-b border-slate-100 px-6 py-4 text-xs font-semibold text-slate-500">Assigned care</th>
                            <th className="border-b border-slate-100 px-6 py-4 text-center text-xs font-semibold text-slate-500">Status</th>
                            <th className="border-b border-slate-100 px-6 py-4 text-right text-xs font-semibold text-slate-500">Actions</th>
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
                                                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-teal-50 text-xs font-semibold text-[#0f766e]">
                                                    #{queueNumber ?? '--'}
                                                </div>
                                            )}
                                            <div>
                                                <div className="font-semibold text-slate-900 text-sm">{pat.title} {pat.fullName}</div>
                                        <div className="mt-0.5 text-xs font-medium text-slate-500">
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
                                            <span className="text-xs italic text-slate-400">Awaiting triage</span>
                                        )}
                                    </td>
                                    <td className="px-6 py-4 text-center">
                                            <span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${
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
                                                    className="btn-icon"
                                                    title="Investigation History"
                                                >
                                                    <FlaskConical size={16} />
                                                </button>
                                            )}
                                            {onEdit && (
                                                <button 
                                                    onClick={() => onEdit(pat)} 
                                                    className="btn-icon hover:text-teal-600 hover:border-teal-200"
                                                    title="Edit Patient Details"
                                                >
                                                    <Edit size={16} />
                                                </button>
                                            )}
                                            {(role !== Role.ADMIN || !!currentVisit) && (
                                                <button 
                                                    onClick={() => onSelect(pat, currentVisit)} 
                                                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-[#0f766e] text-white shadow-sm transition-all hover:bg-teal-800"
                                                    title={role === Role.ADMIN ? 'Open Prescription' : 'Open Consultation'}
                                                >
                                                    {role === Role.ADMIN ? <Pill size={16} /> : <ChevronRight size={18} />}
                                                </button>
                                            )}
                                            {role === Role.ADMIN && onDelete && (
                                                <button
                                                    onClick={() => void handleDeletePatient(pat)}
                                                    disabled={deletingPatientId === pat.id}
                                                    className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-rose-100 bg-rose-50 text-rose-500 transition-all hover:bg-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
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
                    <div ref={loadMoreRef} className="py-4 text-center text-xs font-semibold text-slate-500">
                        {isLoadingMorePatients ? 'Loading more patients...' : 'Scroll to load more'}
                    </div>
                )}
            </div>
        </div>
        {patientPendingDeletion ? (
            <AppDialog
                title="Void patient record"
                description={`This will deactivate ${patientPendingDeletion.fullName} in OpenMRS. A reason is required for audit history.`}
                onClose={() => {
                    setPatientPendingDeletion(null);
                    setVoidReason('');
                }}
                maxWidthClassName="max-w-lg"
                footer={
                    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                        <button
                            type="button"
                            onClick={() => {
                                setPatientPendingDeletion(null);
                                setVoidReason('');
                            }}
                            className="btn-secondary"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => void confirmDeletePatient()}
                            disabled={deletingPatientId === patientPendingDeletion.id}
                            className="btn-danger"
                        >
                            {deletingPatientId === patientPendingDeletion.id ? 'Voiding...' : 'Confirm void'}
                        </button>
                    </div>
                }
            >
                    <label htmlFor="void-reason" className="field-label">Reason for voiding</label>
                    <textarea
                        id="void-reason"
                        value={voidReason}
                        onChange={(e) => setVoidReason(e.target.value)}
                        className="field-input min-h-[120px] resize-y"
                        placeholder="Explain why this patient record is being voided."
                    />
            </AppDialog>
        ) : null}
        </>
    );
};
