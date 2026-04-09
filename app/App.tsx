import React from 'react';
import { Layout } from './components/Layout';
import { PatientList } from './components/PatientList';
import { NurseScreening } from './components/NurseScreening';
import { DoctorConsultation } from './components/DoctorConsultation';
import { PatientRegistration } from './components/PatientRegistration';
import { PatientAccountRegistration } from './components/PatientAccountRegistration';
import { Dashboard } from './components/Dashboard';
import { Dispensing } from './components/Dispensing';
import { Role, VisitStatus, AppointmentStatus } from './types';
import { Login } from './components/Login';
import { PatientPortal } from './components/PatientPortal';
import { useEMRState } from './hooks/useEMRState';
import { ErrorBoundary } from './components/ErrorBoundary';
import { APP_TOAST_EVENT, AppToastPayload } from './utils/appToast';
import { APP_SESSION_EXPIRED_EVENT } from './utils/authEvents';

type RootToast = {
    id: string;
    message: string;
    type: 'info' | 'success' | 'error' | 'warning';
};

const AdminDashboard = React.lazy(() => import('./components/AdminDashboard').then((module) => ({ default: module.AdminDashboard })));
const StockManagement = React.lazy(() => import('./components/StockManagement').then((module) => ({ default: module.StockManagement })));
const AdminConfig = React.lazy(() => import('./components/AdminConfig').then((module) => ({ default: module.AdminConfig })));
const CertificatesReferrals = React.lazy(() => import('./components/CertificatesReferrals').then((module) => ({ default: module.CertificatesReferrals })));
const AppointmentManager = React.lazy(() => import('./components/AppointmentManager').then((module) => ({ default: module.AppointmentManager })));
const ScheduleManager = React.lazy(() => import('./components/ScheduleManager').then((module) => ({ default: module.ScheduleManager })));
const InvestigationModule = React.lazy(() => import('./components/InvestigationModule').then((module) => ({ default: module.InvestigationModule })));

const App = () => {
    const [rootToasts, setRootToasts] = React.useState<RootToast[]>([]);
    const toastTimersRef = React.useRef<number[]>([]);
    const hasHandledSessionExpiryRef = React.useRef(false);

    React.useEffect(() => {
        const handler = (event: Event) => {
            const customEvent = event as CustomEvent<AppToastPayload>;
            const detail = customEvent.detail;
            const message = (detail?.message || '').trim();
            if (!message) {
                return;
            }

            const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            const type = detail?.type || 'info';
            setRootToasts((prev) => [...prev, { id, message, type }]);

            const timer = window.setTimeout(() => {
                setRootToasts((prev) => prev.filter((toast) => toast.id !== id));
            }, 3000);
            toastTimersRef.current.push(timer);
        };

        window.addEventListener(APP_TOAST_EVENT, handler as EventListener);

        return () => {
            window.removeEventListener(APP_TOAST_EVENT, handler as EventListener);
            for (const timer of toastTimersRef.current) {
                window.clearTimeout(timer);
            }
            toastTimersRef.current = [];
        };
    }, []);

    const [patientListFilter, setPatientListFilter] = React.useState<{
        patientIds: string[];
        filterLabel?: string;
        queueStatus?: VisitStatus | null;
        queueMode?: 'active' | 'fulfilled' | 'total' | null;
    } | null>(null);

    const {
        currentUser,
        userRole, isAdmin, canReadConfig, currentView, setCurrentView,
        patients, setPatients, doctorSchedules, visits, appointments, doctors,
        isLoadingPatients, hasMorePatients, loadMorePatients,
        selectedPatient, setSelectedPatient, activeVisit, drugStocks, setDrugStocks,
        adminConfig, setAdminConfig, loggedInPatientId,
        handleLogin, handleLogout, handleRequestAppointment,
        handleAddWalkIn, handleUpdateAppointmentStatus, handleAppointmentQueueEvent,
        handleRegisterPatient, handleUpdatePatient, handleResetPassword, handleEditPatient,
        handleDeletePatient,
        handleNurseSave,
        handleDoctorComplete, handleDoctorAutosave, handleDispense,
        handlePatientSelect, handleIssueQuickDoc,
        handleSaveSchedules, handleSaveStandaloneInvestigations,
        isAuthReady
    } = useEMRState();

    React.useEffect(() => {
        hasHandledSessionExpiryRef.current = false;
    }, [currentView, currentUser?.uid]);

    React.useEffect(() => {
        const onSessionExpired = (event: Event) => {
            if (hasHandledSessionExpiryRef.current) {
                return;
            }

            hasHandledSessionExpiryRef.current = true;
            const detail = (event as CustomEvent<{ message?: string }>).detail;
            const message = (detail?.message || 'Your session expired. Please sign in again.').trim();
            const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
            setRootToasts((prev) => [...prev, { id, message, type: 'warning' }]);

            const timer = window.setTimeout(() => {
                setRootToasts((prev) => prev.filter((toast) => toast.id !== id));
            }, 3500);
            toastTimersRef.current.push(timer);

            void handleLogout();
        };

        window.addEventListener(APP_SESSION_EXPIRED_EVENT, onSessionExpired as EventListener);
        return () => {
            window.removeEventListener(APP_SESSION_EXPIRED_EVENT, onSessionExpired as EventListener);
        };
    }, [handleLogout]);

    const withBoundary = (node: React.ReactNode) => (
        <ErrorBoundary>
            {node}
        </ErrorBoundary>
    );

    const withDeferredBoundary = (label: string, node: React.ReactNode) => withBoundary(
        <React.Suspense
            fallback={
                <div className="rounded-3xl border border-slate-200 bg-white p-8 text-center shadow-sm">
                    <div className="mx-auto mb-4 h-10 w-10 animate-spin rounded-full border-4 border-teal-600 border-t-transparent" />
                    <p className="text-sm font-semibold text-slate-600">Loading {label}...</p>
                </div>
            }
        >
            {node}
        </React.Suspense>
    );

    const loggedInDoctorName = currentUser?.name || null;
    const resolvedUserName = React.useMemo(() => {
        const directName = (currentUser?.name || currentUser?.displayName || '').trim();
        if (directName) {
            return directName;
        }

        const emailLocal = (currentUser?.email || '').split('@')[0].trim();
        if (!emailLocal) {
            return 'User';
        }

        return emailLocal
            .replace(/[._-]+/g, ' ')
            .split(/\s+/)
            .filter(Boolean)
            .map((part: string) => part.charAt(0).toUpperCase() + part.slice(1))
            .join(' ');
    }, [currentUser]);
    const normalizeDoctorKey = React.useCallback((name?: string | null) => {
        return (name || '')
            .trim()
            .toLowerCase()
            .replace(/\b(dr|doctor|prof|mr|mrs|ms|miss)\.?\s+/g, '')
            .replace(/[^a-z0-9\s]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
    }, []);

    const availableDoctorsForNurseTriage = React.useMemo(() => {
        const today = new Date().getDay();

        const scheduledToday = new Set(
            doctorSchedules
                .filter(schedule => Array.isArray(schedule.workingDays) && schedule.workingDays.some(day => {
                    return day.dayOfWeek === today;
                }))
                .map(schedule => normalizeDoctorKey(schedule.doctorName))
        );

        const activeDoctors = doctors
            .filter(doctor => doctor.active !== false)
            .map(doctor => ({ name: doctor.name, practitionerId: doctor.practitionerId }));

        const rosteredDoctors = doctors
            .filter(doctor => doctor.active !== false)
            .filter(doctor => scheduledToday.has(normalizeDoctorKey(doctor.name)))
            .map(doctor => ({ name: doctor.name, practitionerId: doctor.practitionerId }));

        return rosteredDoctors.length > 0 ? rosteredDoctors : activeDoctors;
    }, [doctors, doctorSchedules, normalizeDoctorKey]);

    const canonicalVisitStatus = React.useCallback((status?: string | null) => {
        const normalized = (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
        if (normalized === 'pending') return VisitStatus.PENDING;
        if (normalized === 'nurse completed') return VisitStatus.NURSE_COMPLETED;
        if (normalized === 'doctor completed') return VisitStatus.DOCTOR_COMPLETED;
        if (normalized === 'dispensed') return VisitStatus.DISPENSED;
        if (normalized === 'locked') return VisitStatus.LOCKED;
        return undefined;
    }, []);

    if (!isAuthReady) {
        return (
            <div className="min-h-screen flex items-center justify-center bg-slate-50">
                <div className="flex flex-col items-center gap-4">
                    <div className="w-12 h-12 border-4 border-blue-600 border-t-transparent rounded-full animate-spin"></div>
                    <p className="text-slate-600 font-medium">Loading EMRFlex...</p>
                </div>
            </div>
        );
    }

    if (currentView === 'LOGIN') {
        return <Login onLogin={handleLogin} />;
    }

    const renderContent = () => {
        switch (currentView) {
            case 'DASHBOARD':
                return (
                    <Dashboard 
                        role={userRole!} 
                        visits={visits} 
                        appointments={appointments}
                        patients={patients} 
                        drugStocks={drugStocks} 
                        loggedInDoctorName={loggedInDoctorName}
                        onAction={(view, data) => {
                            if (view === 'OPEN_CONSULTATION') {
                                void (async () => {
                                    let patient = patients.find(p => p.id === data?.patientId);
                                    const visitById = data?.visitId ? visits.find(v => v.id === data.visitId) : undefined;
                                    const visitCandidates = visits
                                        .filter(v => v.patientId === data?.patientId)
                                        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
                                    const preferredVisit = visitCandidates.find(v => {
                                        const status = canonicalVisitStatus(v.status);
                                        return status === VisitStatus.PENDING || status === VisitStatus.NURSE_COMPLETED || status === VisitStatus.DOCTOR_COMPLETED;
                                    });
                                    const visit = visitById || preferredVisit || visitCandidates[0];

                                    if (!patient && data?.patientId) {
                                        try {
                                            const response = await fetch(`/api/fhir/Patient/${encodeURIComponent(data.patientId)}`, {
                                                credentials: 'include',
                                            });

                                            if (response.ok) {
                                                const payload = await response.json();
                                                if (payload?.id) {
                                                    patient = payload;
                                                    setPatients((prev) => {
                                                        const exists = prev.some((entry) => entry.id === payload.id);
                                                        if (exists) {
                                                            return prev.map((entry) => (entry.id === payload.id ? payload : entry));
                                                        }
                                                        return [payload, ...prev];
                                                    });
                                                }
                                            }
                                        } catch {
                                            // Ignore lookup failures and keep existing behavior.
                                        }
                                    }

                                    if (patient) {
                                        await handlePatientSelect(patient, visit);
                                    }
                                })();
                                return;
                            }

                            if (view === 'NURSE_ENTRY' || view === 'DOCTOR_CONSULT') {
                                setPatientListFilter(null);
                                setCurrentView('PATIENT_LIST');
                            } else {
                                if (view === 'PATIENT_LIST' && Array.isArray(data?.patientIds)) {
                                    setPatientListFilter({
                                        patientIds: data.patientIds,
                                        filterLabel: typeof data?.filterLabel === 'string' ? data.filterLabel : undefined,
                                        queueStatus: data?.queueStatus ?? null,
                                        queueMode: data?.queueMode ?? null,
                                    });
                                } else {
                                    setPatientListFilter(null);
                                }
                                setCurrentView(view);
                            }
                        }} 
                    />
                );
            case 'PATIENT_LIST':
                return withBoundary(
                    <PatientList 
                        role={userRole!} 
                        employees={patients} 
                        visits={visits} 
                        appointments={appointments}
                        doctors={doctors.map(d => d.name)}
                        defaultDoctorFilter={userRole === Role.DOCTOR ? (currentUser?.name || 'All Doctors') : 'All Doctors'}
                        presetPatientIds={patientListFilter?.patientIds || null}
                        presetFilterLabel={patientListFilter?.filterLabel}
                        presetQueueStatus={patientListFilter?.queueStatus ?? null}
                        presetQueueMode={patientListFilter?.queueMode ?? null}
                        loggedInDoctorName={loggedInDoctorName}
                        isLoadingMorePatients={isLoadingPatients}
                        hasMorePatients={hasMorePatients}
                        onLoadMorePatients={loadMorePatients}
                        onSelect={handlePatientSelect} 
                        onEdit={handleEditPatient}
                        onDelete={handleDeletePatient}
                        onViewInvestigations={(pat) => {
                            setSelectedPatient(pat);
                            setCurrentView('INVESTIGATION_MODULE');
                        }}
                        onNewPatient={() => setCurrentView('REGISTER_PATIENT')} 
                    />
                );
            case 'REGISTER_PATIENT':
                return (
                    <PatientRegistration 
                        onSave={handleRegisterPatient} 
                        onCancel={() => setCurrentView('DASHBOARD')} 
                        config={adminConfig} 
                        role={userRole!} 
                    />
                );
            case 'EDIT_PATIENT':
                return selectedPatient ? (
                    <PatientRegistration 
                        initialData={selectedPatient}
                        onSave={(payload) => handleUpdatePatient(payload as any)} 
                        onCancel={() => setCurrentView('PATIENT_LIST')} 
                        config={adminConfig} 
                        role={userRole!} 
                    />
                ) : null;
            case 'NURSE_ENTRY':
                return selectedPatient ? withBoundary(
                    <NurseScreening 
                        patient={selectedPatient} 
                        initialData={activeVisit || undefined} 
                        onSave={handleNurseSave} 
                        onCancel={() => setCurrentView('PATIENT_LIST')} 
                        config={adminConfig}
                        doctors={availableDoctorsForNurseTriage}
                        readOnly={userRole === Role.NURSE && canonicalVisitStatus(activeVisit?.status) !== VisitStatus.PENDING && canonicalVisitStatus(activeVisit?.status) !== VisitStatus.NURSE_COMPLETED}
                    />
                ) : null;
            case 'DOCTOR_CONSULT':
                return selectedPatient && activeVisit ? withBoundary(
                    <DoctorConsultation 
                        patient={selectedPatient} 
                        visit={activeVisit} 
                        history={visits.filter(v => v.patientId === selectedPatient.id && v.id !== activeVisit.id)} 
                        onComplete={handleDoctorComplete} 
                        onAutosave={handleDoctorAutosave}
                        onBack={() => setCurrentView('PATIENT_LIST')} 
                        onViewInvestigations={() => setCurrentView('INVESTIGATION_MODULE')}
                        config={adminConfig}
                        readOnly={userRole === Role.ADMIN || ((userRole === Role.NURSE || userRole === Role.DOCTOR) && (canonicalVisitStatus(activeVisit?.status) === VisitStatus.DOCTOR_COMPLETED || canonicalVisitStatus(activeVisit?.status) === VisitStatus.DISPENSED || canonicalVisitStatus(activeVisit?.status) === VisitStatus.LOCKED))}
                        drugStocks={drugStocks}
                    />
                ) : null;
            case 'ADMIN_REPORTS':
                return withDeferredBoundary('analytics', <AdminDashboard visits={visits} drugStocks={drugStocks} adminConfig={adminConfig} />);
            case 'DISPENSING':
                return withBoundary(
                    <Dispensing
                        visits={visits}
                        patients={patients}
                        onDispense={handleDispense}
                        drugStocks={drugStocks}
                        selectedPatientId={selectedPatient?.id || null}
                        selectedVisitId={activeVisit?.id || null}
                        onBackToPatients={() => setCurrentView('PATIENT_LIST')}
                    />
                );
            case 'STOCK_MANAGEMENT':
                return withDeferredBoundary('inventory', <StockManagement drugStocks={drugStocks} setDrugStocks={setDrugStocks} />);
            case 'ADMIN_CONFIG':
                return withDeferredBoundary('system settings', (
                    <AdminConfig
                        config={adminConfig}
                        onSave={setAdminConfig}
                        drugStocks={drugStocks}
                        doctors={doctors.map(d => d.name)}
                        isAdmin={isAdmin}
                        canReadConfig={canReadConfig}
                    />
                ));
            case 'CERTIFICATES_REFERRALS':
                return withDeferredBoundary('documents', (
                    <CertificatesReferrals 
                        patients={patients} 
                        visits={visits}
                        config={adminConfig}
                        currentDoctorName={resolvedUserName}
                        onIssueQuickDoc={handleIssueQuickDoc}
                    />
                ));
            case 'APPOINTMENT_MANAGER':
                return withDeferredBoundary('appointments',
                    <AppointmentManager 
                        appointments={appointments}
                        visits={visits}
                        patients={patients}
                        doctors={availableDoctorsForNurseTriage.length > 0 ? availableDoctorsForNurseTriage.map(d => d.name) : doctors.filter(d => d.active !== false).map(d => d.name)}
                        onUpdateStatus={handleUpdateAppointmentStatus}
                        onQueueEvent={handleAppointmentQueueEvent}
                        onAddWalkIn={handleAddWalkIn}
                        onCreateNewPatient={() => setCurrentView('REGISTER_PATIENT')}
                    />
                );
            case 'SCHEDULE_MANAGER':
                return withDeferredBoundary('doctor rosters', (
                    <ScheduleManager 
                        schedules={doctorSchedules}
                        onSave={handleSaveSchedules}
                        doctors={doctors.filter(d => d.active !== false).map(d => ({ uid: d.uid, name: d.name, active: d.active }))}
                    />
                ));
            case 'INVESTIGATION_MODULE':
                return selectedPatient ? withDeferredBoundary('investigations',
                    <InvestigationModule 
                        patient={selectedPatient}
                        visits={visits}
                        config={adminConfig}
                        role={userRole!}
                        onBack={() => setCurrentView('PATIENT_LIST')}
                        onSaveNewResults={(results) => handleSaveStandaloneInvestigations(selectedPatient.id, results)}
                    />
                ) : null;
            case 'PATIENT_PORTAL': {
                const patient = patients.find(p => p.id === loggedInPatientId);
                const portalDoctors = doctors.length > 0
                    ? doctors.map(d => d.name)
                    : Array.from(new Set((doctorSchedules || []).map(s => s.doctorName))).filter(Boolean);
                return patient ? (
                    <PatientPortal 
                        patient={patient} 
                        visits={visits} 
                        appointments={appointments}
                        adminConfig={adminConfig}
                        doctorSchedules={doctorSchedules}
                        doctors={portalDoctors}
                        onLogout={handleLogout} 
                        onRequestAppointment={handleRequestAppointment}
                        onCancelAppointment={(id) => handleUpdateAppointmentStatus(id, AppointmentStatus.CANCELLED)}
                        onUpdateProfile={handleUpdatePatient}
                        onResetPassword={handleResetPassword}
                    />
                ) : (
                    loggedInPatientId ? (
                        <div className="min-h-screen bg-slate-50 p-8 flex items-center justify-center">
                            <div className="max-w-lg w-full bg-white border border-slate-200 rounded-3xl p-8 shadow-sm text-center">
                                <h2 className="text-xl font-black text-slate-800">Syncing patient profile</h2>
                                <p className="mt-3 text-sm font-semibold text-slate-500">
                                    Your account is linked. Please wait while your clinic record is loaded.
                                </p>
                                <button
                                    type="button"
                                    onClick={handleLogout}
                                    className="mt-6 px-4 py-2 rounded-xl border border-slate-300 text-xs font-black uppercase tracking-wider text-slate-600 hover:bg-slate-100"
                                >
                                    Sign Out
                                </button>
                            </div>
                        </div>
                    ) : (
                        <div className="min-h-screen bg-slate-50 p-8">
                            <PatientAccountRegistration
                                initialPatientType="EXISTING"
                                onBack={handleLogout}
                                onRegisterSuccess={() => {
                                    void (async () => {
                                        try {
                                            const response = await fetch('/api/auth/me', { credentials: 'include' });
                                            if (!response.ok) {
                                                throw new Error('Unable to refresh patient session.');
                                            }
                                            const payload = await response.json();
                                            const refreshedUser = payload?.user;
                                            if (refreshedUser?.role) {
                                                handleLogin(refreshedUser.role as Role, refreshedUser.patientId as string | undefined, refreshedUser);
                                                return;
                                            }
                                        } catch {
                                            // Ignore refresh errors and keep the user in portal context.
                                        }
                                        setCurrentView('PATIENT_PORTAL');
                                    })();
                                }}
                            />
                        </div>
                    )
                );
            }
            default:
                return null;
        }
    };

    const content = userRole === Role.PATIENT ? (
        renderContent()
    ) : (
        <Layout 
            role={userRole!} 
            onLogout={handleLogout} 
            currentView={currentView} 
            onChangeView={(view) => {
                if (view === 'PATIENT_LIST') {
                    setPatientListFilter(null);
                }
                setCurrentView(view);
            }} 
            userName={resolvedUserName}
        >
            {renderContent()}
        </Layout>
    );

    return (
        <ErrorBoundary>
            {content}
            <div className="fixed top-5 right-5 z-[99999] space-y-2 w-[min(92vw,380px)] pointer-events-none">
                {rootToasts.map((toast) => (
                    <div
                        key={toast.id}
                        className={`rounded-2xl border px-4 py-3 text-sm font-semibold shadow-xl pointer-events-auto animate-in fade-in slide-in-from-top-2 ${
                            toast.type === 'success'
                                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                                : toast.type === 'error'
                                    ? 'bg-rose-50 text-rose-800 border-rose-200'
                                    : toast.type === 'warning'
                                        ? 'bg-amber-50 text-amber-800 border-amber-200'
                                        : 'bg-sky-50 text-sky-800 border-sky-200'
                        }`}
                    >
                        {toast.message}
                    </div>
                ))}
            </div>
        </ErrorBoundary>
    );
};

export default App;
