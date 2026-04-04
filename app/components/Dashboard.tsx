
import React from 'react';
import { Role, Visit, VisitStatus, Patient, Medication, Appointment, AppointmentStatus } from '../types';
import { ErrorBoundary } from './ErrorBoundary';
import {
    Users,
    ClipboardList,
    Stethoscope,
    Pill,
    TrendingUp,
    AlertCircle,
    CheckCircle,
    Calendar,
    UserPlus,
    Activity,
    Clock,
    Zap,
} from 'lucide-react';

interface DashboardProps {
    role: Role;
    visits: Visit[];
    appointments: Appointment[];
    patients: Patient[];
    drugStocks: Medication[];
    loggedInDoctorName?: string | null;
    onAction: (view: any, data?: any) => void;
}

export const Dashboard: React.FC<DashboardProps> = ({ role, visits, appointments, patients, drugStocks, loggedInDoctorName, onAction }) => {
    const today = new Date().toISOString().split('T')[0];
    const isTodayVisit = (visit: Visit) => (visit.date || '').split('T')[0] === today;  // Safe: handle undefined date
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
    const isActiveVisit = (visit: Visit) => {
        const status = toCanonicalVisitStatus(visit.status);
        return status === VisitStatus.PENDING || status === VisitStatus.NURSE_COMPLETED;
    };
    const isClosedVisit = (visit: Visit) => {
        const status = toCanonicalVisitStatus(visit.status);
        return status === VisitStatus.DOCTOR_COMPLETED || status === VisitStatus.DISPENSED || status === VisitStatus.LOCKED;
    };
    const completionDateOf = (visit: Visit) => {
        const closed = isClosedVisit(visit);
        const completionIso = closed ? String((visit as Visit & { updatedAt?: string }).updatedAt || visit.date || '') : String(visit.date || '');
        return completionIso.split('T')[0];
    };
    const todaysVisits = (visits || []).filter(isTodayVisit);
    const waitingAppointments = (appointments || []).filter(a => a.status === AppointmentStatus.CONFIRMED || a.status === AppointmentStatus.ARRIVED);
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
    const activePatientIds = new Set((patients || []).filter((patient) => patient.active !== false).map((patient) => patient.id));
    const isVisibleVisit = (visit: Visit) => activePatientIds.has(visit.patientId);

    const triageQueuePatientIds = Array.from(new Set(
        (visits || [])
            .filter(isVisibleVisit)
            .filter(v => toCanonicalVisitStatus(v.status) === VisitStatus.PENDING)
            .map(v => v.patientId)
    ));
    const readyForDoctorPatientIds = Array.from(new Set(
        (visits || [])
            .filter(isVisibleVisit)
            .filter(v => toCanonicalVisitStatus(v.status) === VisitStatus.NURSE_COMPLETED)
            .map(v => v.patientId)
    ));
    const readyForLoggedInDoctorPatientIds = Array.from(new Set(
        (visits || [])
            .filter(isVisibleVisit)
            .filter(v => toCanonicalVisitStatus(v.status) === VisitStatus.NURSE_COMPLETED && belongsToCurrentDoctor(v))
            .map(v => v.patientId)
    ));
    const unassignedReadyForDoctorPatientIds = Array.from(new Set(
        (visits || [])
            .filter(isVisibleVisit)
            .filter(v => toCanonicalVisitStatus(v.status) === VisitStatus.NURSE_COMPLETED)
            .filter(v => normalizeDoctor(v.assignedDoctorName).length === 0)
            .map(v => v.patientId)
    ));
    const doctorClinicalQueuePatientIds = Array.from(new Set([
        ...readyForLoggedInDoctorPatientIds,
        ...unassignedReadyForDoctorPatientIds,
    ]));
    const assignedToMeActivePatientIds = readyForLoggedInDoctorPatientIds;
    const pendingPharmacyPatientIds = Array.from(new Set(
        (visits || [])
            .filter(isVisibleVisit)
            .filter(v => toCanonicalVisitStatus(v.status) === VisitStatus.DOCTOR_COMPLETED)
            .map(v => v.patientId)
    ));

    const pendingNurse = triageQueuePatientIds.length;
    const pendingDoctor = role === Role.DOCTOR ? doctorClinicalQueuePatientIds.length : readyForDoctorPatientIds.length;
    const pendingPharmacy = pendingPharmacyPatientIds.length;

    const groupedStocks: Record<string, number> = {};
    (drugStocks || []).forEach(d => {
        const key = `${d.name} ${d.strength}`;
        groupedStocks[key] = (groupedStocks[key] || 0) + d.stockQuantity;
    });
    const lowStock = Object.values(groupedStocks).filter(qty => qty < 50).length;
    const totalPatients = (patients || []).filter((patient) => patient.active !== false).length;
    // Active encounters are global (not day-limited).
    const activeEncounterVisits = (visits || []).filter((visit) => isVisibleVisit(visit) && isActiveVisit(visit));
    const waitingAppointmentPseudoVisits: Visit[] = waitingAppointments
        .filter((apt) => {
            if (!activePatientIds.has(apt.patientId)) {
                return false;
            }
            const hasActiveEncounter = activeEncounterVisits.some((v) => {
                const visitDate = (v.date || '').split('T')[0];
                return v.patientId === apt.patientId && visitDate === apt.date;
            });
            return !hasActiveEncounter;
        })
        .map((apt) => ({
            id: `apt-${apt.id}`,
            patientId: apt.patientId,
            date: `${apt.date}T${apt.time || '00:00'}`,
            visitType: apt.isWalkIn ? 'Walk-in' : 'Appointment',
            status: VisitStatus.PENDING,
            assignedDoctorName: apt.doctorName || '',
            queueNumber: apt.queueNumber,
        }));
    const combinedActiveVisits = [...activeEncounterVisits, ...waitingAppointmentPseudoVisits];
    const fulfilledTodayVisits = (visits || []).filter((visit) => isVisibleVisit(visit) && isClosedVisit(visit) && completionDateOf(visit) === today);

    // Live feed includes all active encounters plus today's completed visits.
    const statusOrder = [
        VisitStatus.PENDING,
        VisitStatus.NURSE_COMPLETED,
        VisitStatus.DOCTOR_COMPLETED,
        VisitStatus.DISPENSED,
        VisitStatus.LOCKED
    ];
    const liveFeedVisits = [
        ...combinedActiveVisits,
        ...todaysVisits.filter((visit) => isVisibleVisit(visit) && isClosedVisit(visit))
    ]
        .sort((a, b) => {
            const aStatus = toCanonicalVisitStatus(a.status);
            const bStatus = toCanonicalVisitStatus(b.status);
            const aIdx = aStatus ? statusOrder.indexOf(aStatus) : -1;
            const bIdx = bStatus ? statusOrder.indexOf(bStatus) : -1;
            if (aIdx !== bIdx) {
                return (aIdx === -1 ? 99 : aIdx) - (bIdx === -1 ? 99 : bIdx);
            }
            return new Date(b.date).getTime() - new Date(a.date).getTime();
        })
        .slice(0, 20);

    const allActivePatientIds = Array.from(new Set(combinedActiveVisits.map(v => v.patientId)));
    const activeEncounters = allActivePatientIds.length;
    const fulfilledPatientIdsToday = Array.from(new Set(fulfilledTodayVisits.map(v => v.patientId)));
    const fulfilledToday = fulfilledPatientIdsToday.length;

    const StatCard = ({ title, value, icon: Icon, color, subtext, trend, onClick }: any) => {
        const isClickable = typeof onClick === 'function';
        const shared = 'bg-white p-6 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between group relative overflow-hidden';
        const clickable = isClickable ? 'cursor-pointer hover:shadow-md hover:-translate-y-1 transition-all duration-300' : 'transition-all duration-300';

        const body = (
            <>
                <div className="flex items-start justify-between mb-4 relative z-10">
                    <div className={`w-12 h-12 rounded-xl ${color} text-white shadow-sm flex items-center justify-center group-hover:scale-105 transition-transform duration-300`}>
                        <Icon size={24} />
                    </div>
                    {trend && (
                        <div className="flex items-center gap-1 text-xs font-semibold text-emerald-600 bg-emerald-50 px-2.5 py-1 rounded-md border border-emerald-100">
                            <TrendingUp size={14} />
                            {trend}
                        </div>
                    )}
                </div>
                <div className="relative z-10 text-left">
                    <p className="text-xs font-semibold text-slate-500 mb-1">{title}</p>
                    <h3 className="text-3xl font-bold text-slate-900 tracking-tight mb-2">{value}</h3>
                    {subtext && (
                        <div className="text-xs text-slate-500 font-medium flex items-center gap-2">
                            <div className="w-1.5 h-1.5 rounded-full bg-slate-300" />
                            {subtext}
                        </div>
                    )}
                </div>
            </>
        );

        if (isClickable) {
            return (
                <button type="button" onClick={onClick} className={`${shared} ${clickable}`}>
                    {body}
                </button>
            );
        }

        return <div className={`${shared} ${clickable}`}>{body}</div>;
    };

    const feedMetaByStatus: Record<string, { label: string; detail: string; icon: any; tone: string }> = {
        [VisitStatus.PENDING]: {
            label: 'New Queue Entry',
            detail: 'Patient is waiting for triage',
            icon: Calendar,
            tone: 'text-amber-600',
        },
        [VisitStatus.NURSE_COMPLETED]: {
            label: 'Triage Finished',
            detail: 'Ready for doctor consultation',
            icon: Stethoscope,
            tone: 'text-blue-600',
        },
        [VisitStatus.DOCTOR_COMPLETED]: {
            label: 'Consultation Completed',
            detail: 'Awaiting pharmacy dispensing',
            icon: Pill,
            tone: 'text-purple-600',
        },
        [VisitStatus.DISPENSED]: {
            label: 'Visit Closed',
            detail: 'Medication dispensed and completed',
            icon: CheckCircle,
            tone: 'text-emerald-600',
        },
        [VisitStatus.LOCKED]: {
            label: 'Record Locked',
            detail: 'Encounter archived and read-only',
            icon: AlertCircle,
            tone: 'text-slate-600',
        },
    };

    const routeFromVisit = (visit: Visit) => {
        onAction('OPEN_CONSULTATION', {
            patientId: visit.patientId,
            visitId: visit.id,
        });
    };

    const getElapsedLabel = (isoDate: string) => {
        const started = new Date(isoDate).getTime();
        if (!Number.isFinite(started)) return 'Elapsed --';
        const diffMinutes = Math.max(0, Math.floor((Date.now() - started) / 60000));
        const days = Math.floor(diffMinutes / (60 * 24));
        const hours = Math.floor((diffMinutes % (60 * 24)) / 60);
        const mins = diffMinutes % 60;
        if (days > 0) return `Elapsed ${days}d ${hours}h`;
        if (hours > 0) return `Elapsed ${hours}h ${mins}m`;
        return `Elapsed ${mins}m`;
    };

    const widgetFallback = (title: string) => (error: Error, retry: () => void) => (
        <div className="bg-white border border-rose-200 rounded-2xl p-4 text-left">
            <p className="text-xs font-bold text-rose-700 uppercase tracking-wider mb-1">{title} failed to render</p>
            <p className="text-xs text-rose-600 mb-3">{error.message}</p>
            <button type="button" onClick={retry} className="px-3 py-1.5 rounded-lg text-xs font-bold bg-rose-600 text-white hover:bg-rose-700 transition-colors">
                Retry widget
            </button>
        </div>
    );

    return (
        <div className="space-y-10 animate-in fade-in slide-in-from-bottom-4 duration-700">
            <div className="flex flex-col lg:flex-row justify-between items-start lg:items-center gap-6">
                <div className="flex items-center gap-6">
                    <div className="w-16 h-16 rounded-2xl bg-[#102a3a] flex items-center justify-center text-teal-400 shadow-sm">
                        <Activity size={32} />
                    </div>
                    <div>
                        <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                            Practice <span className="text-[#3b8b88]">Overview</span>
                        </h2>
                        <p className="text-slate-500 font-medium text-sm flex items-center gap-2 mt-1">
                            <Clock size={16} className="text-slate-400" />
                            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}
                        </p>
                    </div>
                </div>
                <div className="flex gap-3">
                    {role !== Role.ADMIN && (
                        <button
                            type="button"
                            onClick={() => onAction('REGISTER_PATIENT')}
                            className="bg-[#0f766e] text-white px-6 py-3 rounded-xl font-semibold flex items-center gap-3 shadow-sm hover:bg-teal-800 transition-all active:scale-95 text-sm"
                        >
                            <UserPlus size={20} />
                            <span>Register Patient</span>
                        </button>
                    )}
                </div>
            </div>

            <ErrorBoundary fallback={widgetFallback('Summary cards')}>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
                    {role === Role.ADMIN ? (
                        <>
                            <StatCard
                                title="Active Encounters"
                                value={activeEncounters}
                                icon={TrendingUp}
                                color="bg-[#3b8b88]"
                                subtext="Live sessions in feed"
                                onClick={() => onAction('PATIENT_LIST', { patientIds: allActivePatientIds, queueMode: 'active', filterLabel: 'Active Encounters' })}
                            />
                            <StatCard
                                title="Fulfilled Today"
                                value={fulfilledToday}
                                icon={CheckCircle}
                                color="bg-emerald-600"
                                subtext="Finished patients today"
                                onClick={() => onAction('PATIENT_LIST', { patientIds: fulfilledPatientIdsToday, queueMode: 'fulfilled', filterLabel: 'Fulfilled Today' })}
                            />
                            <StatCard title="Total Registry" value={totalPatients} icon={Users} color="bg-[#2563eb]" subtext="Verified patient records" trend="+12%" onClick={() => onAction('PATIENT_LIST', { patientIds: patients.filter((p) => p.active !== false).map(p => p.id), queueMode: 'total', filterLabel: 'Total Registry' })} />
                            <StatCard
                                title="Critical Inventory"
                                value={lowStock}
                                icon={AlertCircle}
                                color="bg-rose-600"
                                subtext="Items requiring restock"
                                onClick={() => onAction('STOCK_MANAGEMENT')}
                            />
                        </>
                    ) : role === Role.DOCTOR ? (
                        <>
                            <StatCard
                                title="Nurse Triage"
                                value={pendingNurse}
                                icon={ClipboardList}
                                color="bg-amber-500"
                                subtext="Waiting to be triaged"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: triageQueuePatientIds,
                                    filterLabel: 'Nurse Triage',
                                    queueStatus: VisitStatus.PENDING,
                                    queueMode: 'active',
                                })}
                            />
                            <StatCard
                                title="Clinical Queue"
                                value={pendingDoctor}
                                icon={Stethoscope}
                                color="bg-[#3b8b88]"
                                subtext="Triage completed for me"
                                trend="High"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: doctorClinicalQueuePatientIds,
                                    filterLabel: 'Clinical Queue',
                                    queueStatus: VisitStatus.NURSE_COMPLETED,
                                    queueMode: 'active',
                                })}
                            />
                            <StatCard
                                title="Assigned to Me"
                                value={assignedToMeActivePatientIds.length}
                                icon={Users}
                                color="bg-[#2563eb]"
                                subtext="Direct patient care"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: assignedToMeActivePatientIds,
                                    filterLabel: 'Assigned to Me',
                                    queueStatus: VisitStatus.NURSE_COMPLETED,
                                    queueMode: 'active',
                                })}
                            />
                            <StatCard
                                title="Completed"
                                value={(visits || []).filter(v => {
                                    if (!isVisibleVisit(v)) {
                                        return false;
                                    }
                                    const status = toCanonicalVisitStatus(v.status);
                                    return status === VisitStatus.DOCTOR_COMPLETED || status === VisitStatus.DISPENSED;
                                }).length}
                                icon={CheckCircle}
                                color="bg-emerald-600"
                                subtext="My finished consults"
                                onClick={() => onAction('DISPENSING')}
                            />
                        </>
                    ) : (
                        <>
                            <StatCard
                                title="Triage Queue"
                                value={pendingNurse}
                                icon={ClipboardList}
                                color="bg-amber-500"
                                subtext="New arrivals for screening"
                                trend="Active"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: triageQueuePatientIds,
                                    filterLabel: 'Triage Queue',
                                    queueStatus: VisitStatus.PENDING,
                                })}
                            />
                            <StatCard
                                title="Ready for Doctor"
                                value={pendingDoctor}
                                icon={Stethoscope}
                                color="bg-[#3b8b88]"
                                subtext="Triage phase completed"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: readyForDoctorPatientIds,
                                    filterLabel: 'Ready for Doctor',
                                    queueStatus: VisitStatus.NURSE_COMPLETED,
                                })}
                            />
                            <StatCard
                                title="Pharmacy Unit"
                                value={pendingPharmacy}
                                icon={Pill}
                                color="bg-[#2563eb]"
                                subtext="Prescriptions for dispensing"
                                onClick={() => onAction('DISPENSING')}
                            />
                            <StatCard
                                title="Total Throughput"
                                value={todaysVisits.length}
                                icon={TrendingUp}
                                color="bg-emerald-600"
                                subtext="Total encounters today"
                                onClick={() => onAction('PATIENT_LIST', {
                                    patientIds: Array.from(new Set(todaysVisits.map(v => v.patientId))),
                                    filterLabel: 'Today Throughput',
                                })}
                            />
                        </>
                    )}
                </div>
            </ErrorBoundary>

            <div className="grid grid-cols-1 gap-8">
                <ErrorBoundary fallback={widgetFallback('Live feed')}>
                <div className="space-y-6">
                    <div className="flex items-center justify-between">
                        <h3 className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Live Feed</h3>
                        <div className="h-px flex-1 bg-slate-200 ml-4" />
                    </div>
                    <div className="bg-white border border-slate-200 rounded-2xl p-6 shadow-sm space-y-6">
                        {liveFeedVisits.map((v, i) => {
                            const p = (patients || []).find(pat => pat.id === v.patientId);
                            const canonicalStatus = toCanonicalVisitStatus(v.status);
                            const meta = (canonicalStatus ? feedMetaByStatus[canonicalStatus] : undefined) || {
                                label: 'Clinical Update',
                                detail: 'Encounter state updated',
                                icon: Activity,
                                tone: 'text-slate-600',
                            };
                            const FeedIcon = meta.icon;

                            const isAppointmentOnly = v.id.startsWith('apt-');
                            const doctorCannotOpenClosed = role === Role.DOCTOR && (canonicalStatus === VisitStatus.DISPENSED || canonicalStatus === VisitStatus.LOCKED);
                            const cannotOpen = isAppointmentOnly || doctorCannotOpenClosed;

                            return (
                                <button
                                    type="button"
                                    key={v.id}
                                    disabled={cannotOpen}
                                    onClick={() => {
                                        if (isAppointmentOnly) {
                                            onAction('PATIENT_LIST', {
                                                patientIds: [v.patientId],
                                                queueMode: 'active',
                                                filterLabel: 'Awaiting Triage',
                                            });
                                            return;
                                        }
                                        if (!doctorCannotOpenClosed) {
                                            routeFromVisit(v);
                                        }
                                    }}
                                    className={`w-full text-left flex items-start gap-4 group ${cannotOpen ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'}`}
                                >
                                    <div className="flex flex-col items-center gap-1.5 mt-1">
                                        <div className={`w-2.5 h-2.5 rounded-full border-2 border-white shadow-sm ${canonicalStatus === VisitStatus.DISPENSED || canonicalStatus === VisitStatus.LOCKED ? 'bg-emerald-500' : 'bg-amber-500'}`} />
                                        {i !== liveFeedVisits.length - 1 && <div className="w-px h-10 bg-slate-100" />}
                                    </div>
                                    <div className="flex-1">
                                        <p className="text-xs font-semibold text-slate-900 group-hover:text-[#3b8b88] transition-colors">{p?.fullName}</p>
                                        <div className={`mt-1 flex items-center gap-1 text-[11px] font-bold ${meta.tone}`}>
                                            <FeedIcon size={12} />
                                            {meta.label}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-medium">{meta.detail}</div>
                                        <div className="text-[10px] text-slate-500 font-semibold mt-0.5">{getElapsedLabel(v.date)}</div>
                                        <div className="flex items-center gap-2 mt-1">
                                            <span className="text-[10px] font-bold text-teal-700 bg-teal-50 px-1.5 py-0.5 rounded-md">Q#{typeof v.queueNumber === 'number' ? v.queueNumber : '--'}</span>
                                            <span className="text-[10px] font-medium text-slate-500 uppercase tracking-wider">{v.status}</span>
                                            <div className="w-1 h-1 rounded-full bg-slate-200" />
                                            <span className="text-[10px] font-medium text-slate-400 flex items-center gap-1">
                                                <Clock size={10} /> {new Date(v.date).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            );
                        })}
                        {liveFeedVisits.length === 0 && (
                            <div className="py-16 text-center">
                                <div className="w-12 h-12 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                                    <Zap size={24} />
                                </div>
                                <p className="text-slate-400 font-medium text-xs uppercase tracking-wider">No Activity</p>
                            </div>
                        )}
                    </div>
                </div>
                </ErrorBoundary>
            </div>
        </div>
    );
};
