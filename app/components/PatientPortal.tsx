
import React, { useState, useMemo } from 'react';
import { Patient, Visit, Prescription, Appointment, AppointmentStatus, AdminConfig, DoctorSchedule, Role } from '../types';
import { PortalSidebar, PortalView } from './portal/PortalSidebar';
import { PortalDashboard } from './portal/PortalDashboard';
import { PortalAppointments } from './portal/PortalAppointments';
import { PortalRecords } from './portal/PortalRecords';
import { PortalPrescriptions } from './portal/PortalPrescriptions';
import { PortalDocuments } from './portal/PortalDocuments';
import { PortalProfile } from './portal/PortalProfile';
import { InvestigationModule } from './InvestigationModule';
import { Menu } from 'lucide-react';

interface PatientPortalProps {
    patient: Patient;
    visits: Visit[];
    appointments: Appointment[];
    adminConfig: AdminConfig;
    doctorSchedules: DoctorSchedule[];
    doctors: string[];
    onLogout: () => void;
    onRequestAppointment: (apt: Omit<Appointment, 'id' | 'status' | 'createdAt'>) => Promise<void> | void;
    onCancelAppointment: (aptId: string) => Promise<void> | void;
    onUpdateProfile: (patient: Patient) => Promise<void> | void;
    onResetPassword: (payload: { currentPassword: string; newPassword: string; confirmPassword: string }) => Promise<void> | void;
}

export const PatientPortal: React.FC<PatientPortalProps> = ({ 
    patient, 
    visits, 
    appointments,
    adminConfig,
    doctorSchedules,
    doctors,
    onLogout,
    onRequestAppointment,
    onCancelAppointment,
    onUpdateProfile,
    onResetPassword
}) => {
    const portalViewStorageKey = `emrflex.portalView.${patient.id}`;
    const [activeView, setActiveView] = useState<PortalView>(() => {
        if (typeof window === 'undefined') return 'DASHBOARD';
        const saved = window.localStorage.getItem(portalViewStorageKey) as PortalView | null;
        const allowed: PortalView[] = ['DASHBOARD', 'APPOINTMENTS', 'RECORDS', 'PRESCRIPTIONS', 'DOCUMENTS', 'PROFILE', 'INVESTIGATIONS'];
        return saved && allowed.includes(saved) ? saved : 'DASHBOARD';
    });
    const [showAptModal, setShowAptModal] = useState(false);
    const [showMobileNav, setShowMobileNav] = useState(false);
    const [newApt, setNewApt] = useState({
        date: '',
        time: '',
        doctorName: doctors?.[0] || '',
        reason: ''
    });

    const portalSettings = adminConfig.portalSettings;

    React.useEffect(() => {
        if (typeof window !== 'undefined') {
            window.localStorage.setItem(portalViewStorageKey, activeView);
        }
    }, [portalViewStorageKey, activeView]);

    // --- Data Processing Hooks ---

    const availableTimes = useMemo(() => {
        if (!newApt.doctorName || !newApt.date) return [];
        const [y, m, d] = newApt.date.split('-').map(Number);
        const date = new Date(y, m - 1, d);
        const dayOfWeek = date.getDay();
        
        const doctorSched = (doctorSchedules || []).find(s => s.doctorName === newApt.doctorName);
        if (!doctorSched) return [];
        
        const workingDay = (doctorSched.workingDays || []).find(wd => wd.dayOfWeek === dayOfWeek);
        if (!workingDay) return [];
        
        const times: string[] = [];
        const [startH, startM] = workingDay.startTime.split(':').map(Number);
        const [endH, endM] = workingDay.endTime.split(':').map(Number);
        
        let current = new Date(2000, 0, 1, startH, startM);
        const end = new Date(2000, 0, 1, endH, endM);
        
        const bookedTimes = (appointments || [])
            .filter(a => a.doctorName === newApt.doctorName && a.date === newApt.date && a.status !== AppointmentStatus.CANCELLED)
            .map(a => a.time);

        while (current < end) {
            const timeStr = current.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
            if (!bookedTimes.includes(timeStr)) {
                times.push(timeStr);
            }
            current.setMinutes(current.getMinutes() + workingDay.slotDuration);
        }
        return times;
    }, [newApt.doctorName, newApt.date, doctorSchedules, appointments]);

    const nextAvailableDates = useMemo(() => {
        if (!newApt.doctorName) return [];
        const doctorSched = (doctorSchedules || []).find(s => s.doctorName === newApt.doctorName);
        if (!doctorSched || !doctorSched.workingDays) return [];

        const availableDates: { date: string, label: string }[] = [];
        let checkDate = new Date();
        
        for (let i = 0; i < 30; i++) {
            const dateStr = `${checkDate.getFullYear()}-${String(checkDate.getMonth() + 1).padStart(2, '0')}-${String(checkDate.getDate()).padStart(2, '0')}`;
            const dayOfWeek = checkDate.getDay();
            const workingDay = doctorSched.workingDays.find(wd => wd.dayOfWeek === dayOfWeek);
            
            if (workingDay) {
                const bookedTimes = (appointments || [])
                    .filter(a => a.doctorName === newApt.doctorName && a.date === dateStr && a.status !== AppointmentStatus.CANCELLED)
                    .map(a => a.time);
                
                const [startH, startM] = workingDay.startTime.split(':').map(Number);
                const [endH, endM] = workingDay.endTime.split(':').map(Number);
                let current = new Date(2000, 0, 1, startH, startM);
                const end = new Date(2000, 0, 1, endH, endM);
                
                let hasFreeSlot = false;
                while (current < end) {
                    const timeStr = current.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', hour12: true });
                    if (!bookedTimes.includes(timeStr)) {
                        hasFreeSlot = true;
                        break;
                    }
                    current.setMinutes(current.getMinutes() + workingDay.slotDuration);
                }

                if (hasFreeSlot) {
                    availableDates.push({
                        date: dateStr,
                        label: checkDate.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
                    });
                }
            }
            if (availableDates.length >= 5) break;
            checkDate.setDate(checkDate.getDate() + 1);
        }
        return availableDates;
    }, [newApt.doctorName, doctorSchedules, appointments]);

    const doctorWorkingDays = useMemo(() => {
        if (!newApt.doctorName) return [];
        const doctorSched = (doctorSchedules || []).find(s => s.doctorName === newApt.doctorName);
        if (!doctorSched || !doctorSched.workingDays) return [];
        const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
        return doctorSched.workingDays.map(wd => days[wd.dayOfWeek]);
    }, [newApt.doctorName, doctorSchedules]);

    const patientVisits = useMemo(() => 
        (visits || []).filter(v => v.patientId === patient.id).sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()),
    [visits, patient.id]);

    const patientAppointments = useMemo(() => 
        (appointments || []).filter(a => a.patientId === patient.id).sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()),
    [appointments, patient.id]);

    const associatedDoctorName = useMemo(() => {
        const fromVisit = patientVisits.find(v => (v.assignedDoctorName || '').trim())?.assignedDoctorName;
        if (fromVisit && fromVisit.trim()) {
            return fromVisit.trim();
        }
        const fromAppointment = patientAppointments.find(a => (a.doctorName || '').trim())?.doctorName;
        return fromAppointment?.trim() || 'Unassigned';
    }, [patientAppointments, patientVisits]);

    const upcomingAppointments = useMemo(() => 
        patientAppointments.filter(a =>
            a.status === AppointmentStatus.CONFIRMED ||
            a.status === AppointmentStatus.PENDING ||
            a.status === AppointmentStatus.ARRIVED
        ),
    [patientAppointments]);

    const vitalsData = useMemo(() => {
        return [...patientVisits]
            .reverse()
            .filter(v => v.vitals)
            .map(v => ({
                date: new Date(v.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
                weight: v.vitals?.weight,
                systolic: v.vitals?.systolicBP,
                diastolic: v.vitals?.diastolicBP,
            }));
    }, [patientVisits]);

    const nextReview = useMemo(() => {
        const latestWithReview = patientVisits.find(v => v.nextReviewDate);
        return latestWithReview?.nextReviewDate;
    }, [patientVisits]);

    const activePrescriptions = useMemo(() => {
        const allRx: Prescription[] = [];
        patientVisits.forEach(v => {
            if (v.prescriptions) {
                allRx.push(...v.prescriptions);
            }
        });
        const uniqueRx = new Map<string, Prescription>();
        allRx.forEach(rx => {
            if (!uniqueRx.has(rx.medicationName)) {
                uniqueRx.set(rx.medicationName, rx);
            }
        });
        return Array.from(uniqueRx.values());
    }, [patientVisits]);

    const documents = useMemo(() => {
        const docs: { type: 'MC' | 'Referral', date: string, data: any }[] = [];
        patientVisits.forEach(v => {
            if (v.medicalCertificate) docs.push({ type: 'MC', date: v.date, data: v.medicalCertificate });
            if (v.medicalReferral) docs.push({ type: 'Referral', date: v.date, data: v.medicalReferral });
        });
        return docs;
    }, [patientVisits]);

    const handleRequestApt = async (aptData: any) => {
        await onRequestAppointment({
            ...aptData,
            patientId: patient.id,
            patientName: patient.fullName
        });
    };

    const renderContent = () => {
        switch (activeView) {
            case 'DASHBOARD':
                return (
                    <PortalDashboard 
                        patient={patient}
                        visits={patientVisits}
                        appointments={patientAppointments}
                        vitalsData={vitalsData}
                        nextReview={nextReview}
                        primaryDoctorName={associatedDoctorName}
                        setActiveView={setActiveView}
                        setShowAptModal={setShowAptModal}
                    />
                );
            case 'APPOINTMENTS':
                return (
                    <PortalAppointments 
                        appointments={appointments}
                        upcomingAppointments={upcomingAppointments}
                        patientAppointments={patientAppointments}
                        portalSettings={portalSettings}
                        showAptModal={showAptModal}
                        setShowAptModal={setShowAptModal}
                        newApt={newApt}
                        setNewApt={setNewApt}
                        availableTimes={availableTimes}
                        nextAvailableDates={nextAvailableDates}
                        doctorWorkingDays={doctorWorkingDays}
                        doctorSchedules={doctorSchedules}
                        adminConfig={adminConfig}
                        doctors={doctors}
                        onCancelAppointment={onCancelAppointment}
                        onRequestAppointment={handleRequestApt}
                    />
                );
            case 'RECORDS':
                return <PortalRecords patientVisits={patientVisits} />;
            case 'PRESCRIPTIONS':
                return <PortalPrescriptions activePrescriptions={activePrescriptions} />;
            case 'DOCUMENTS':
                return <PortalDocuments documents={documents} />;
            case 'PROFILE':
                return <PortalProfile patient={patient} onSave={onUpdateProfile} onResetPassword={onResetPassword} />;
            case 'INVESTIGATIONS':
                return (
                    <div className="animate-in fade-in slide-in-from-right-4 duration-500">
                        <InvestigationModule 
                            patient={patient}
                            visits={visits}
                            config={adminConfig}
                            role={Role.PATIENT}
                            onBack={() => setActiveView('DASHBOARD')}
                        />
                    </div>
                );
            default:
                return null;
        }
    };

    return (
        <div className="flex min-h-screen bg-slate-50 font-sans selection:bg-teal-100 selection:text-teal-900">
            <PortalSidebar 
                patient={patient}
                activeView={activeView}
                setActiveView={setActiveView}
                onLogout={onLogout}
                mobileOpen={showMobileNav}
                onCloseMobile={() => setShowMobileNav(false)}
            />
            
            <main className="w-full min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
                <div className="mx-auto mb-4 flex max-w-7xl items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm md:hidden">
                    <div>
                        <div className="text-sm font-semibold text-slate-900">Patient Portal</div>
                        <div className="text-xs text-slate-500">{patient.fullName}</div>
                    </div>
                    <button type="button" onClick={() => setShowMobileNav(true)} className="btn-secondary px-3 py-2">
                        <Menu size={18} />
                        Menu
                    </button>
                </div>
                <div className="mx-auto max-w-7xl">
                {renderContent()}
                </div>
            </main>
        </div>
    );
};
