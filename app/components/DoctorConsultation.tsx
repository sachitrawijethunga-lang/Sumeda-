
import React, { useState, useMemo, useEffect, useRef } from 'react';
import { Patient, Visit, VisitStatus, PhysicalExam, InvestigationOrder, Problem, Prescription, MedicalCertificate, MedicalReferral, Medication, Vitals } from '../types';
import { TrendAnalysis } from './TrendAnalysis';
import { PrintableReport } from './PrintableReport';
import { calculateAge } from '../constants';
import { Printer, FileText, HeartPulse, Stethoscope, Save, Clock, Eye, ShieldAlert, FlaskConical, X } from 'lucide-react';
import { ClinicalAlerts } from './ClinicalAlerts';
import { VitalsGrid } from './VitalsGrid';
import { VitalsInput } from './VitalsInput';
import { MedicalHistoryReflection } from './MedicalHistoryReflection';
import { LabResultsReview } from './LabResultsReview';
import { DiagnosisSection } from './DiagnosisSection';
import { PrescriptionSection } from './PrescriptionSection';
import { AdviceSection } from './AdviceSection';
import { FinancialNotes } from './FinancialNotes';
import { PracticeManagementSection } from './PracticeManagementSection';
import { DiagnosticsSection } from './DiagnosticsSection';
import { ClerkingSection } from './ClerkingSection';
import { SystemicExaminationSection } from './SystemicExaminationSection';
import { ConsultationHeader } from './ConsultationHeader';
import { PastRecordsView } from './PastRecordsView';
import { Portal } from './Portal';
import { usePrescription } from '../hooks/usePrescription';
import { useMentalHealth } from '../hooks/useMentalHealth';

interface DoctorConsultationProps {
    visit: Visit;
    patient: Patient;
    history: Visit[];
    onComplete: (visitUpdate: Partial<Visit>) => Promise<void> | void;
    onAutosave?: (visitUpdate: Partial<Visit>) => Promise<Visit | void> | Visit | void;
    onBack: () => void;
    onViewInvestigations?: () => void;
    config: any;
    readOnly?: boolean;
    drugStocks: Medication[];
}

export const DoctorConsultation: React.FC<DoctorConsultationProps> = ({ visit, patient, history, onComplete, onAutosave, onBack, onViewInvestigations, config, readOnly = false, drugStocks }) => {
    const [activeTab, setActiveTab] = useState(readOnly ? 'clerking' : 'overview');
    const [showPreview, setShowPreview] = useState(false);
    const [previewType, setPreviewType] = useState<'encounter' | 'certificate' | 'referral'>('encounter');
    const [viewHistoryVisit, setViewHistoryVisit] = useState<Visit | null>(null);
    const [showPastRecords, setShowPastRecords] = useState(false);
    const [vitalsCollapsed, setVitalsCollapsed] = useState(false);
    const [isEditingVitals, setIsEditingVitals] = useState(false);
    const [saveError, setSaveError] = useState<string | null>(null);
    const [saveState, setSaveState] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
    const [lastSavedAt, setLastSavedAt] = useState<string | null>(null);
    const [availableDraft, setAvailableDraft] = useState<{ savedAt: string; data: Record<string, any> } | null>(null);
    const [vitalErrors, setVitalErrors] = useState<Record<string, string>>({});
    const autosaveSignatureRef = useRef<string>('');
    const autosaveInFlightRef = useRef(false);

    const VITAL_LIMITS: Record<string, { min: number; max: number; label: string }> = {
        height: { min: 50, max: 250, label: 'Height' },
        weight: { min: 1, max: 500, label: 'Weight' },
        temp: { min: 35, max: 42, label: 'Temperature' },
        systolicBP: { min: 50, max: 250, label: 'Systolic BP' },
        diastolicBP: { min: 30, max: 150, label: 'Diastolic BP' },
        heartRate: { min: 30, max: 200, label: 'Pulse' },
        spo2: { min: 0, max: 100, label: 'SpO2' },
        respiratoryRate: { min: 5, max: 60, label: 'Respiratory Rate' },
    };

    const validateVitalField = (field: keyof Vitals, value: any): string | null => {
        if (!(field in VITAL_LIMITS)) {
            return null;
        }

        if (value === undefined || value === null || value === '') {
            return null;
        }

        const parsed = Number(value);
        if (!Number.isFinite(parsed)) {
            return `${VITAL_LIMITS[field as string].label} must be a valid number`;
        }

        const { min, max, label } = VITAL_LIMITS[field as string];
        if (parsed < min || parsed > max) {
            return `${label} must be between ${min} and ${max}`;
        }

        return null;
    };

    // --- Persistent Longitudinal States ---
    const [allergies, setAllergies] = useState<string[]>(visit.medicalHistory?.allergies || patient.allergies || []);
    const [familyHistory, setFamilyHistory] = useState<string[]>(visit.medicalHistory?.familyHistory || patient.familyHistory || []);
    const [chronicConditions, setChronicConditions] = useState<string[]>(visit.medicalHistory?.chronicConditions || patient.chronicConditions || []);
    const [regularMeds] = useState<Prescription[]>(patient.regularMeds || []);

    // --- Session-Specific States ---
    const [vitals, setVitals] = useState<Vitals>(visit.vitals || { 
        height: 0, weight: 0, bmi: 0, systolicBP: 0, diastolicBP: 0, heartRate: 0, pulseVolume: 'Normal', pulseRhythm: 'Regular', spo2: 98, visionLeft: '6/6', visionRight: '6/6' 
    });
    const [presentingComplaints, setPresentingComplaints] = useState(visit.presentingComplaints || '');
    const [socialLifestyleHistory, setSocialLifestyleHistory] = useState(visit.socialLifestyleHistory || ''); 
    const [physicalExam, setPhysicalExam] = useState<PhysicalExam>(visit.physicalExam || { generalAppearance: 'Satisfactory', cvs: 'Normal', respiratory: 'Normal', abdomen: 'Normal', cns: 'Normal', musculoskeletal: 'Normal', focusedExam: '' });
    const initialPrescriptions = useMemo(() => visit.prescriptions ?? [], [visit.id, visit.prescriptions]);
    const initialMentalHealthAssessments = useMemo(() => visit.mentalHealth?.assessments ?? [], [visit.id, visit.mentalHealth?.assessments]);
    const initialMentalHealthNotes = useMemo(() => visit.mentalHealth?.notes ?? '', [visit.id, visit.mentalHealth?.notes]);
    
    // --- Custom Hooks for Complex Logic ---
    const {
        prescriptions,
        setPrescriptions,
        selectedDrugName,
        setSelectedDrugName,
        rxConfig,
        setRxConfig,
        localFormulary,
        setLocalFormulary,
        addPrescription,
        addDrugGroup,
        handleRepeatLastRx
    } = usePrescription(initialPrescriptions, drugStocks);

    const {
        mhAssessments,
        setMhAssessments,
        mhNotes,
        setMhNotes,
        handleScoreMH
    } = useMentalHealth(initialMentalHealthAssessments, initialMentalHealthNotes);
    
    // --- Plan & Treatment ---
    const [orders, setOrders] = useState<InvestigationOrder[]>(visit.investigationOrders || []);
    const [problems, setProblems] = useState<Problem[]>(visit.problems || []);
    const [advice, setAdvice] = useState<string[]>(visit.advice || []);
    const [doctorSummary, setDoctorSummary] = useState(visit.doctorSummary || '');
    const [nextReviewDate, setNextReviewDate] = useState(visit.nextReviewDate || '');
    const [doctorCharge, setDoctorCharge] = useState<number>(visit.doctorCharge || (visit.assignedDoctorName ? config.doctorCharges[visit.assignedDoctorName] || 1500 : 1500));
    const [noteForNurse, setNoteForNurse] = useState(visit.noteForNurse || '');

    // --- Certificates & Referrals ---
    const [medicalCertificate] = useState<MedicalCertificate | undefined>(visit.medicalCertificate);
    const [medicalReferral] = useState<MedicalReferral | undefined>(visit.medicalReferral);

    // --- Temporary UI Inputs ---
    const [newOrderName, setNewOrderName] = useState('');
    const [localAllergyList, setLocalAllergyList] = useState<string[]>(config.allergyCatalog);
    const [localFHList, setLocalFHList] = useState<string[]>(config.familyHistoryCatalog);
    const [localConditionsList, setLocalConditionsList] = useState<string[]>(config.chronicConditionsCatalog);
    const [localDiagnosisList, setLocalDiagnosisList] = useState<string[]>(config.diagnosisCatalog);

    const [tempAllergy, setTempAllergy] = useState('');
    const [tempFH, setTempFH] = useState('');
    const [tempCondition, setTempCondition] = useState('');
    const [tempDiagnosis, setTempDiagnosis] = useState('');
    const [newAdvice, setNewAdvice] = useState('');

    const draftStorageKey = useMemo(() => `doctor-consult-draft:${visit.id || patient.id}`, [visit.id, patient.id]);
    const areStringListsEqual = (left: string[] = [], right: string[] = []) =>
        left.length === right.length && left.every((value, index) => value === right[index]);

    useEffect(() => {
        const nextFamilyHistoryCatalog = config.familyHistoryCatalog || [];
        setLocalFHList((prev) => (areStringListsEqual(prev, nextFamilyHistoryCatalog) ? prev : nextFamilyHistoryCatalog));
    }, [config.familyHistoryCatalog]);

    useEffect(() => {
        const nextChronicConditionsCatalog = config.chronicConditionsCatalog || [];
        setLocalConditionsList((prev) => (areStringListsEqual(prev, nextChronicConditionsCatalog) ? prev : nextChronicConditionsCatalog));
    }, [config.chronicConditionsCatalog]);

    const handleVitalsChange = (field: keyof Vitals, value: any) => {
        const newVitals = { ...vitals, [field]: value };
        if ((field === 'height' || field === 'weight') && newVitals.height && newVitals.weight) {
            const hM = newVitals.height / 100;
            newVitals.bmi = parseFloat((newVitals.weight / (hM * hM)).toFixed(1));
        }
        setVitals(newVitals);

        if (vitalErrors[field]) {
            const message = validateVitalField(field, value);
            setVitalErrors(prev => {
                const updated = { ...prev };
                if (message) {
                    updated[field] = message;
                } else {
                    delete updated[field];
                }
                return updated;
            });
        }
    };

    const handleVitalBlur = (field: keyof Vitals) => {
        const message = validateVitalField(field, vitals[field]);
        setVitalErrors(prev => {
            const updated = { ...prev };
            if (message) {
                updated[field] = message;
            } else {
                delete updated[field];
            }
            return updated;
        });
    };

    const lastPrescriptionVisit = useMemo(() => {
        if (!history || history.length === 0) return null;
        return [...history]
            .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
            .find(h => h.prescriptions && h.prescriptions.length > 0);
    }, [history]);

    const clinicalAlerts = useMemo(() => {
        const alerts: string[] = [];
        const v = vitals;
        
        if (v?.systolicBP && v?.diastolicBP) {
            if (v.systolicBP >= config.vitalsThresholds.bpSystolicHigh || v.diastolicBP >= config.vitalsThresholds.bpDiastolicHigh) {
                alerts.push(`HYPERTENSION: ${v.systolicBP}/${v.diastolicBP} mmHg`);
            } else if (v.systolicBP <= config.vitalsThresholds.bpSystolicLow || v.diastolicBP <= config.vitalsThresholds.bpDiastolicLow) {
                alerts.push(`HYPOTENSION CRITICAL: ${v.systolicBP}/${v.diastolicBP} mmHg`);
            }
        }

        visit.investigationResults?.forEach(res => {
            const sugarVal = parseFloat(res.value || '0');
            const lowerTest = res.testName.toLowerCase();
            if (lowerTest.includes('sugar') || lowerTest.includes('fbs') || lowerTest.includes('glucose')) {
                if (sugarVal >= config.vitalsThresholds.fbsEmergency) {
                    alerts.push(`CRITICAL GLUCOSE: ${res.testName} is ${res.value}`);
                } else if (sugarVal >= config.vitalsThresholds.fbsHigh) {
                    alerts.push(`HYPERGLYCEMIA: ${res.testName} is ${res.value}`);
                }
            }
        });

        if (v?.spo2 && v.spo2 < config.vitalsThresholds.spo2Low) {
            alerts.push(`CRITICAL SpO2: ${v.spo2}% (Hypoxia)`);
        }
        if (allergies.length > 0) {
            alerts.push(`KNOWN ALLERGIES: ${allergies.join(', ').toUpperCase()}`);
        }

        return alerts;
    }, [vitals, visit.investigationResults, allergies, config]);

    const normalizeVitalsForPayload = (raw: Vitals): Partial<Vitals> => {
        const normalized: Partial<Vitals> = { ...raw };
        const optionalNumericFields: Array<keyof Vitals> = [
            'height', 'weight', 'bmi', 'temp', 'systolicBP', 'diastolicBP', 'heartRate', 'spo2', 'respiratoryRate'
        ];

        for (const field of optionalNumericFields) {
            const value = normalized[field] as unknown;
            if (typeof value === 'number' && (!Number.isFinite(value) || value <= 0)) {
                delete (normalized as any)[field];
            }
        }

        return normalized;
    };

    const currentEncounterData = useMemo((): Visit => ({
        ...visit,
        vitals: normalizeVitalsForPayload(vitals) as Vitals,
        presentingComplaints,
        socialLifestyleHistory,
        physicalExam,
        investigationOrders: orders,
        prescriptions: [...prescriptions],
        problems,
        advice,
        doctorSummary,
        nextReviewDate,
        doctorCharge,
        noteForNurse,
        medicalCertificate,
        medicalReferral,
        mentalHealth: { 
            assessments: mhAssessments, 
            clinicalImpression: 'Assessed', 
            followUpRequired: false, 
            notes: mhNotes 
        },
        medicalHistory: { allergies, familyHistory, chronicConditions, regularMeds }
    }), [visit, vitals, presentingComplaints, socialLifestyleHistory, physicalExam, orders, prescriptions, problems, advice, doctorSummary, nextReviewDate, doctorCharge, noteForNurse, medicalCertificate, medicalReferral, mhAssessments, mhNotes, allergies, familyHistory, chronicConditions, regularMeds]);

    const currentEncounterSignature = useMemo(() => {
        try {
            return JSON.stringify(currentEncounterData);
        } catch {
            return `${Date.now()}`;
        }
    }, [currentEncounterData]);

    const localDraftData = useMemo(() => ({
        activeTab,
        presentingComplaints,
        socialLifestyleHistory,
        physicalExam,
        allergies,
        familyHistory,
        chronicConditions,
        problems,
        orders,
        advice,
        doctorSummary,
        nextReviewDate,
        noteForNurse,
    }), [
        activeTab,
        presentingComplaints,
        socialLifestyleHistory,
        physicalExam,
        allergies,
        familyHistory,
        chronicConditions,
        problems,
        orders,
        advice,
        doctorSummary,
        nextReviewDate,
        noteForNurse,
    ]);

    const localDraftSignature = useMemo(() => {
        try {
            return JSON.stringify(localDraftData);
        } catch {
            return `${Date.now()}`;
        }
    }, [localDraftData]);

    useEffect(() => {
        setVitals(visit.vitals || {
            height: 0, weight: 0, bmi: 0, systolicBP: 0, diastolicBP: 0, heartRate: 0, pulseVolume: 'Normal', pulseRhythm: 'Regular', spo2: 98, visionLeft: '6/6', visionRight: '6/6'
        });
        setPresentingComplaints(visit.presentingComplaints || '');
        setSocialLifestyleHistory(visit.socialLifestyleHistory || '');
        setPhysicalExam(visit.physicalExam || { generalAppearance: 'Satisfactory', cvs: 'Normal', respiratory: 'Normal', abdomen: 'Normal', cns: 'Normal', musculoskeletal: 'Normal', focusedExam: '' });
        setAllergies(visit.medicalHistory?.allergies || patient.allergies || []);
        setFamilyHistory(visit.medicalHistory?.familyHistory || patient.familyHistory || []);
        setChronicConditions(visit.medicalHistory?.chronicConditions || patient.chronicConditions || []);
        setPrescriptions(visit.prescriptions || []);
        setOrders(visit.investigationOrders || []);
        setProblems(visit.problems || []);
        setAdvice(visit.advice || []);
        setDoctorSummary(visit.doctorSummary || '');
        setNextReviewDate(visit.nextReviewDate || '');
        setDoctorCharge(visit.doctorCharge || (visit.assignedDoctorName ? config.doctorCharges[visit.assignedDoctorName] || 1500 : 1500));
        setNoteForNurse(visit.noteForNurse || '');
        setMhAssessments(visit.mentalHealth?.assessments || []);
        setMhNotes(visit.mentalHealth?.notes || '');
        setNewOrderName('');
        setTempAllergy('');
        setTempFH('');
        setTempCondition('');
        setTempDiagnosis('');
        setNewAdvice('');
        setActiveTab(readOnly ? 'clerking' : 'overview');
        setIsEditingVitals(false);
        setVitalErrors({});
    // This reset should only happen when we actually switch encounter/patient mode.
    // Depending on whole prop objects here can create render loops when parent objects
    // are recreated with the same values.
    }, [visit.id, patient.id, readOnly]);

    useEffect(() => {
        autosaveSignatureRef.current = currentEncounterSignature;
        setSaveState('idle');
        setLastSavedAt(null);
        setSaveError(null);
        setAvailableDraft(null);
    }, [visit.id]);

    useEffect(() => {
        if (typeof window === 'undefined') {
            return;
        }

        try {
            const raw = window.localStorage.getItem(draftStorageKey);
            if (!raw) {
                return;
            }

            const parsed = JSON.parse(raw) as {
                savedAt?: string;
                encounterId?: string;
                patientId?: string;
                data?: Record<string, any>;
            };

            if (!parsed || typeof parsed !== 'object' || !parsed.data) {
                return;
            }

            const savedForCurrentEncounter =
                (parsed.encounterId && parsed.encounterId === visit.id) ||
                (parsed.patientId && parsed.patientId === patient.id);

            if (!savedForCurrentEncounter) {
                return;
            }

            const draftSignature = JSON.stringify(parsed.data);
            if (draftSignature === localDraftSignature) {
                return;
            }

            setAvailableDraft({
                savedAt: parsed.savedAt || new Date().toISOString(),
                data: parsed.data,
            });
        } catch {
            // Ignore malformed local drafts.
        }
        // Intentionally only runs on encounter switch.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [draftStorageKey, visit.id, patient.id]);

    useEffect(() => {
        if (readOnly || typeof window === 'undefined') {
            return;
        }

        const timer = window.setTimeout(() => {
            const payload = {
                savedAt: new Date().toISOString(),
                encounterId: visit.id,
                patientId: patient.id,
                data: localDraftData,
            };
            window.localStorage.setItem(draftStorageKey, JSON.stringify(payload));
        }, 30000);

        return () => window.clearTimeout(timer);
    }, [draftStorageKey, localDraftData, localDraftSignature, patient.id, readOnly, visit.id]);

    const restoreDraft = () => {
        if (!availableDraft?.data) {
            return;
        }

        const draft = availableDraft.data;
        setActiveTab(typeof draft.activeTab === 'string' ? draft.activeTab : 'overview');
        setPresentingComplaints(typeof draft.presentingComplaints === 'string' ? draft.presentingComplaints : '');
        setSocialLifestyleHistory(typeof draft.socialLifestyleHistory === 'string' ? draft.socialLifestyleHistory : '');
        setPhysicalExam(draft.physicalExam && typeof draft.physicalExam === 'object' ? draft.physicalExam : physicalExam);
        setAllergies(Array.isArray(draft.allergies) ? draft.allergies : []);
        setFamilyHistory(Array.isArray(draft.familyHistory) ? draft.familyHistory : []);
        setChronicConditions(Array.isArray(draft.chronicConditions) ? draft.chronicConditions : []);
        setProblems(Array.isArray(draft.problems) ? draft.problems : []);
        setOrders(Array.isArray(draft.orders) ? draft.orders : []);
        setAdvice(Array.isArray(draft.advice) ? draft.advice : []);
        setDoctorSummary(typeof draft.doctorSummary === 'string' ? draft.doctorSummary : '');
        setNextReviewDate(typeof draft.nextReviewDate === 'string' ? draft.nextReviewDate : '');
        setNoteForNurse(typeof draft.noteForNurse === 'string' ? draft.noteForNurse : '');
        setAvailableDraft(null);
    };

    const discardDraft = () => {
        if (typeof window !== 'undefined') {
            window.localStorage.removeItem(draftStorageKey);
        }
        setAvailableDraft(null);
    };

    const runAutosave = async () => {
        if (readOnly || !onAutosave || autosaveInFlightRef.current) {
            return;
        }

        if (currentEncounterSignature === autosaveSignatureRef.current) {
            return;
        }

        autosaveInFlightRef.current = true;
        setSaveState('saving');
        setSaveError(null);

        try {
            const updated = await onAutosave(currentEncounterData);
            const updatedVersion = updated && typeof updated === 'object' && 'version' in updated
                ? (updated as Visit).version
                : currentEncounterData.version;

            autosaveSignatureRef.current = JSON.stringify({
                ...currentEncounterData,
                version: updatedVersion,
            });
            setSaveState('saved');
            setLastSavedAt(new Date().toISOString());
        } catch (error: any) {
            setSaveState('error');
            setSaveError(error?.message || 'Autosave failed.');
        } finally {
            autosaveInFlightRef.current = false;
        }
    };

    useEffect(() => {
        if (readOnly || !onAutosave) {
            return;
        }

        if (currentEncounterSignature === autosaveSignatureRef.current) {
            return;
        }

        const timer = window.setTimeout(() => {
            void runAutosave();
        }, 30000);

        return () => window.clearTimeout(timer);
    }, [currentEncounterSignature, onAutosave, readOnly]);

    const handleFormBlurCapture = (event: React.FocusEvent<HTMLDivElement>) => {
        const target = event.target as HTMLElement | null;
        if (!target) {
            return;
        }

        const tag = target.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') {
            void runAutosave();
        }
    };

    const validateConsultation = (): string | null => {
        // At least one of: presenting complaints, physical exam findings, problems, or prescriptions
        const hasClinicalContent = 
            (presentingComplaints && presentingComplaints.trim().length > 0) ||
            (physicalExam && (
                physicalExam.generalAppearance !== 'Satisfactory' || 
                physicalExam.cvs !== 'Normal' || 
                physicalExam.respiratory !== 'Normal' || 
                physicalExam.abdomen !== 'Normal' || 
                physicalExam.cns !== 'Normal' || 
                physicalExam.musculoskeletal !== 'Normal' ||
                (physicalExam.focusedExam && physicalExam.focusedExam.trim().length > 0)
            )) ||
            problems.length > 0 ||
            prescriptions.length > 0;

        if (!hasClinicalContent) {
            return "Please document at least one of: presenting complaints, examination findings, problems, or prescriptions.";
        }

        // If prescription entered, require at least valid medication
        if (prescriptions.length > 0) {
            for (const rx of prescriptions) {
                if (!rx.medicationName || !rx.strength || !rx.form || !rx.totalQty) {
                    return "All prescriptions must have complete medication details (name, strength, form, and quantity).";
                }
            }
        }

        const fieldsToCheck: Array<keyof Vitals> = [
            'height', 'weight', 'temp', 'systolicBP', 'diastolicBP', 'heartRate', 'spo2', 'respiratoryRate'
        ];
        const nextErrors: Record<string, string> = {};
        for (const field of fieldsToCheck) {
            const message = validateVitalField(field, vitals[field]);
            if (message) {
                nextErrors[field] = message;
            }
        }
        setVitalErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) {
            const details = Object.values(nextErrors).slice(0, 3).join(' | ');
            return `Please correct these vital values: ${details}`;
        }

        return null; // No errors
    };

    const handleSaveSession = async () => {
        if (readOnly) {
            return; // Don't allow saving in read-only mode
        }

        setSaveError(null);
        setSaveState('saving');

        const validationError = validateConsultation();
        if (validationError) {
            setSaveState('error');
            setSaveError(validationError);
            return;
        }

        try {
            await onComplete(currentEncounterData);
            autosaveSignatureRef.current = currentEncounterSignature;
            setSaveState('saved');
            setLastSavedAt(new Date().toISOString());
            if (typeof window !== 'undefined') {
                window.localStorage.removeItem(draftStorageKey);
            }
        } catch (error: any) {
            setSaveState('error');
            setSaveError(error?.message || 'Could not finalize consultation.');
        }
    };

    const handlePrint = () => {
        window.print();
    };

    const TabButton = ({ id, label, icon: Icon }: any) => (
        <button type="button" onClick={() => setActiveTab(id)} className={`flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-xl transition-all shrink-0 ${activeTab === id ? 'bg-[#102a3a] text-white shadow-sm' : 'bg-white text-slate-600 hover:bg-slate-50 border border-slate-200'}`}>
            <Icon size={16} /> {label}
        </button>
    );

    return (
        <>
            <div className="h-full flex flex-col bg-slate-50 -m-6 p-6 animate-in fade-in slide-in-from-bottom-2 duration-500 overflow-hidden">
                <ConsultationHeader 
                    patient={patient}
                    showPastRecords={showPastRecords}
                    setShowPastRecords={setShowPastRecords}
                    vitalsCollapsed={vitalsCollapsed}
                    setVitalsCollapsed={setVitalsCollapsed}
                    onBack={onBack}
                    medicalCertificate={medicalCertificate}
                    medicalReferral={medicalReferral}
                    onPreview={(type) => { setPreviewType(type); setShowPreview(true); }}
                    onOpenInvestigations={onViewInvestigations}
                    onFinalize={handleSaveSession}
                    saveState={saveState}
                    lastSavedAt={lastSavedAt}
                    readOnly={readOnly}
                />

                <div onBlurCapture={handleFormBlurCapture} className={`flex-1 overflow-auto pr-2 -mr-2 scroll-smooth ${readOnly ? 'opacity-95' : ''}`}>
                    {saveError && (
                        <div className="sticky top-0 z-40 rounded-t-xl border border-red-200 bg-red-50 p-2 text-center text-sm font-semibold text-red-700 no-print">
                            {saveError}
                        </div>
                    )}
                    {availableDraft && !readOnly && (
                        <div className="bg-amber-50 border border-amber-200 p-3 text-[11px] font-semibold text-amber-900 sticky top-0 z-40 no-print rounded-t-xl flex flex-wrap items-center justify-between gap-3">
                            <span>
                                Unsaved draft found for this encounter ({new Date(availableDraft.savedAt).toLocaleString()}).
                            </span>
                            <div className="flex items-center gap-2">
                                <button
                                    type="button"
                                    onClick={discardDraft}
                                    className="px-3 py-1 rounded-lg border border-amber-300 text-amber-800 bg-white hover:bg-amber-100 transition-all"
                                >
                                    Dismiss
                                </button>
                                <button
                                    type="button"
                                    onClick={restoreDraft}
                                    className="px-3 py-1 rounded-lg bg-amber-700 text-white hover:bg-amber-800 transition-all"
                                >
                                    Restore unsaved draft
                                </button>
                            </div>
                        </div>
                    )}
                    {readOnly && (
                        <div className="sticky top-0 z-40 rounded-t-xl border-b border-amber-200 bg-amber-50 p-2 text-center text-sm font-semibold text-amber-700 no-print">
                            Read Only Mode - Encounter Finalized
                        </div>
                    )}
                    {showPastRecords && (
                        <PastRecordsView 
                            history={history} 
                            onViewReport={(h) => setViewHistoryVisit(h)} 
                        />
                    )}

                    {!vitalsCollapsed && (
                        <div className="relative">
                            <VitalsGrid vitals={vitals} onEdit={readOnly ? undefined : () => setIsEditingVitals(!isEditingVitals)} />
                            
                            {isEditingVitals && !readOnly && (
                                <div className="mb-6 bg-white p-6 rounded-2xl shadow-xl border-2 border-teal-100 animate-in zoom-in-95 duration-200">
                                    <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
                                        <h3 className="flex items-center gap-2 text-sm font-semibold text-teal-700">
                                            <HeartPulse size={18} /> Update Vital Signs
                                        </h3>
                                        <button type="button" onClick={() => setIsEditingVitals(false)} className="text-slate-400 hover:text-red-500 transition-colors" aria-label="Close vital signs editor">
                                            <X size={20} />
                                        </button>
                                    </div>
                                    <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-6">
                                        {config.visibleVitals.height && <VitalsInput label="Height" unit="cm" type="number" min={0} max={300} value={vitals.height} onChange={v => handleVitalsChange('height', v)} onBlur={() => handleVitalBlur('height')} error={vitalErrors.height} />}
                                        {config.visibleVitals.weight && <VitalsInput label="Weight" unit="kg" type="number" min={0} max={500} value={vitals.weight} onChange={v => handleVitalsChange('weight', v)} onBlur={() => handleVitalBlur('weight')} error={vitalErrors.weight} />}
                                        {config.visibleVitals.bmi && <VitalsInput label="BMI" unit="kg/m²" type="number" value={vitals.bmi} disabled />}
                                        {config.visibleVitals.temp && <VitalsInput label="Temp" unit="°C" type="number" min={30} max={45} value={vitals.temp} onChange={v => handleVitalsChange('temp', v)} onBlur={() => handleVitalBlur('temp')} error={vitalErrors.temp} step="0.1" />}
                                        {config.visibleVitals.systolicBP && <VitalsInput label="Systolic" unit="mmHg" type="number" min={0} max={300} value={vitals.systolicBP} onChange={v => handleVitalsChange('systolicBP', v)} onBlur={() => handleVitalBlur('systolicBP')} error={vitalErrors.systolicBP} />}
                                        {config.visibleVitals.diastolicBP && <VitalsInput label="Diastolic" unit="mmHg" type="number" min={0} max={200} value={vitals.diastolicBP} onChange={v => handleVitalsChange('diastolicBP', v)} onBlur={() => handleVitalBlur('diastolicBP')} error={vitalErrors.diastolicBP} />}
                                        {config.visibleVitals.heartRate && <VitalsInput label="Pulse" unit="bpm" type="number" min={0} max={300} value={vitals.heartRate} onChange={v => handleVitalsChange('heartRate', v)} onBlur={() => handleVitalBlur('heartRate')} error={vitalErrors.heartRate} />}
                                        {config.visibleVitals.spo2 && <VitalsInput label="SpO2" unit="%" type="number" min={0} max={100} value={vitals.spo2} onChange={v => handleVitalsChange('spo2', v)} onBlur={() => handleVitalBlur('spo2')} error={vitalErrors.spo2} />}
                                        {config.visibleVitals.respiratoryRate && <VitalsInput label="Resp Rate" unit="bpm" type="number" min={0} max={100} value={vitals.respiratoryRate} onChange={v => handleVitalsChange('respiratoryRate', v)} onBlur={() => handleVitalBlur('respiratoryRate')} error={vitalErrors.respiratoryRate} />}
                                    </div>
                                    <div className="mt-6 flex justify-end">
                                        <button 
                                            type="button"
                                            onClick={() => setIsEditingVitals(false)}
                                            className="btn-primary px-6 py-2"
                                        >
                                            Done Updating
                                        </button>
                                    </div>
                                </div>
                            )}
                        </div>
                    )}

                    <div className="sticky top-0 z-20 bg-slate-50/95 backdrop-blur-sm py-3 mb-4 no-print">
                        <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide items-center">
                            <TabButton id="overview" label="Review" icon={FileText} />
                            <TabButton id="clerking" label="Encounter & Plan" icon={Stethoscope} />
                            <div className="h-4 w-[1px] bg-slate-200 mx-2"></div>
                            {onViewInvestigations && (
                                <button 
                                    type="button"
                                    onClick={onViewInvestigations}
                                    className="flex items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50 px-4 py-2 text-sm font-semibold text-indigo-700 transition-all shrink-0 hover:bg-indigo-100"
                                >
                                    <FlaskConical size={16} /> Investigation Center
                                </button>
                            )}
                        </div>
                    </div>

                    <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 no-print min-h-[600px]">
                        {activeTab === 'overview' && (
                        <div className="space-y-6 animate-in fade-in duration-300">
                            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                                <ClinicalAlerts alerts={clinicalAlerts} />
                                <MedicalHistoryReflection 
                                    allergies={allergies} 
                                    chronicConditions={chronicConditions} 
                                    familyHistory={familyHistory} 
                                    regularMedsCount={regularMeds.length} 
                                />
                            </div>

                            <LabResultsReview results={visit.investigationResults || []} />

                            {(prescriptions.length > 0 || orders.length > 0) && (
                                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                                    {prescriptions.length > 0 && (
                                        <div className="border border-slate-100 rounded-2xl p-6 bg-white shadow-sm">
                                            <h3 className="mb-4 text-sm font-semibold text-slate-600">Prescription summary</h3>
                                            <div className="space-y-3">
                                                {prescriptions.map((rx) => (
                                                    <div key={`review-rx-${rx.id}`} className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                                                        <div className="text-sm font-black text-slate-900">{rx.medicationName} {rx.strength}</div>
                                                        <div className="mt-1 text-xs font-medium text-slate-500">
                                                            {rx.dosage} • {rx.frequency} • {rx.duration}
                                                        </div>
                                                        {rx.instructions ? (
                                                            <div className="text-[11px] text-slate-500 mt-2">{rx.instructions}</div>
                                                        ) : null}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {orders.length > 0 && (
                                        <div className="border border-slate-100 rounded-2xl p-6 bg-white shadow-sm">
                                            <h3 className="mb-4 text-sm font-semibold text-slate-600">Investigation orders</h3>
                                            <div className="space-y-3">
                                                {orders.map((order) => (
                                                    <div key={`review-order-${order.id}`} className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3">
                                                        <div className="text-sm font-black text-slate-900">{order.testName}</div>
                                                        <div className="mt-1 text-xs font-medium text-slate-500">
                                                            {order.priority} • {order.status}
                                                        </div>
                                                        {order.reason ? (
                                                            <div className="text-[11px] text-slate-500 mt-2">{order.reason}</div>
                                                        ) : null}
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    )}
                                </div>
                            )}

                            <div className="border border-slate-100 rounded-2xl p-6 bg-white shadow-sm">
                                <TrendAnalysis visits={[...(history || []), visit]} />
                            </div>
                        </div>
                    )}

                    {activeTab === 'clerking' && (
                        <div className={`space-y-10 animate-in fade-in duration-300 ${readOnly ? 'select-text' : ''}`}>
                            <ClerkingSection 
                                presentingComplaints={presentingComplaints}
                                setPresentingComplaints={setPresentingComplaints}
                                socialLifestyleHistory={socialLifestyleHistory}
                                setSocialLifestyleHistory={setSocialLifestyleHistory}
                                allergies={allergies}
                                setAllergies={setAllergies}
                                chronicConditions={chronicConditions}
                                setChronicConditions={setChronicConditions}
                                familyHistory={familyHistory}
                                setFamilyHistory={setFamilyHistory}
                                config={config}
                                localAllergyList={localAllergyList}
                                setLocalAllergyList={setLocalAllergyList}
                                localFHList={localFHList}
                                setLocalFHList={setLocalFHList}
                                localConditionsList={localConditionsList}
                                setLocalConditionsList={setLocalConditionsList}
                                tempAllergy={tempAllergy}
                                setTempAllergy={setTempAllergy}
                                tempFH={tempFH}
                                setTempFH={setTempFH}
                                tempCondition={tempCondition}
                                setTempCondition={setTempCondition}
                            />

                            <SystemicExaminationSection 
                                physicalExam={physicalExam}
                                setPhysicalExam={setPhysicalExam}
                            />

                            {/* Management Section */}
                            <div className="pt-8 border-t border-slate-100 space-y-10">
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                                    <div className="space-y-8">
                                        <DiagnosisSection 
                                            problems={problems}
                                            setProblems={setProblems}
                                            tempDiagnosis={tempDiagnosis}
                                            setTempDiagnosis={setTempDiagnosis}
                                            localDiagnosisList={localDiagnosisList}
                                            setLocalDiagnosisList={setLocalDiagnosisList}
                                            lastPrescriptionVisit={lastPrescriptionVisit}
                                        />
                                        <PrescriptionSection 
                                            prescriptions={prescriptions}
                                            setPrescriptions={setPrescriptions}
                                            config={config}
                                            lastPrescriptionVisit={lastPrescriptionVisit}
                                            handleRepeatLastRx={() => handleRepeatLastRx(lastPrescriptionVisit)}
                                            addDrugGroup={addDrugGroup}
                                            localFormulary={localFormulary}
                                            setLocalFormulary={setLocalFormulary}
                                            selectedDrugName={selectedDrugName}
                                            setSelectedDrugName={setSelectedDrugName}
                                            rxConfig={rxConfig}
                                            setRxConfig={setRxConfig}
                                            addPrescription={addPrescription}
                                            allergies={allergies}
                                            chronicConditions={chronicConditions}
                                        />
                                    </div>
                                    <div className="space-y-8">
                                        <div className="space-y-8">
                                            <AdviceSection 
                                                advice={advice}
                                                setAdvice={setAdvice}
                                                newAdvice={newAdvice}
                                                setNewAdvice={setNewAdvice}
                                                lastPrescriptionVisit={lastPrescriptionVisit}
                                            />
                                            <FinancialNotes 
                                                doctorCharge={doctorCharge}
                                                setDoctorCharge={setDoctorCharge}
                                                noteForNurse={noteForNurse}
                                                setNoteForNurse={setNoteForNurse}
                                            />
                                            <PracticeManagementSection 
                                                doctorSummary={doctorSummary}
                                                setDoctorSummary={setDoctorSummary}
                                                nextReviewDate={nextReviewDate}
                                                setNextReviewDate={setNextReviewDate}
                                            />
                                            <DiagnosticsSection 
                                                orders={orders}
                                                setOrders={setOrders}
                                                newOrderName={newOrderName}
                                                setNewOrderName={setNewOrderName}
                                                config={config}
                                            />
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    )}
                </div>
            </div>
        </div>

        {/* Print & Preview Overlay */}
            {showPreview && (
                <div className="fixed inset-0 z-50 bg-slate-900/90 flex flex-col h-screen overflow-hidden backdrop-blur-sm animate-in fade-in duration-300 no-print">
                    <div className="bg-white p-4 shadow-xl flex justify-between items-center border-b border-slate-200">
                        <div className="flex items-center gap-3">
                            <div className="bg-indigo-600 p-2 rounded-xl text-white shadow-lg">
                                <Printer size={20} />
                            </div>
                            <h2 className="text-lg font-semibold tracking-tight text-slate-900">Report preview</h2>
                        </div>
                        <div className="flex gap-3">
                            <button type="button" onClick={() => setShowPreview(false)} className="px-6 py-2 border border-slate-200 rounded-xl font-bold text-slate-500 hover:bg-slate-50 transition-all text-sm">Dismiss</button>
                            <button type="button" onClick={handlePrint} className="px-8 py-2 bg-indigo-600 text-white rounded-xl flex items-center gap-2 font-bold shadow-lg hover:bg-indigo-700 transition-all active:scale-95 text-sm"><Printer size={18} /> Print to PDF</button>
                        </div>
                    </div>
                    <div className="flex-1 overflow-auto p-8 flex justify-center bg-slate-800/30">
                        <div className="bg-white shadow-2xl rounded-sm">
                            <PrintableReport visit={currentEncounterData} patient={patient} config={config} type={previewType} />
                        </div>
                    </div>
                </div>
            )}
            
            {viewHistoryVisit && (
                <div className="fixed inset-0 z-[60] bg-black/80 flex flex-col h-screen overflow-hidden backdrop-blur-sm animate-in fade-in duration-300 no-print">
                    <div className="bg-white p-4 shadow-xl flex justify-between items-center border-b border-slate-200">
                        <div className="flex items-center gap-3">
                            <div className="bg-slate-800 p-2 rounded-xl text-white shadow-lg">
                                <Eye size={20} />
                            </div>
                            <h2 className="text-lg font-semibold tracking-tight text-slate-900">Visit summary: {new Date(viewHistoryVisit.date).toLocaleDateString('en-GB')}</h2>
                        </div>
                        <button type="button" onClick={() => setViewHistoryVisit(null)} className="px-8 py-2 bg-slate-800 text-white rounded-xl font-bold shadow-lg hover:bg-black transition-all text-sm">Close</button>
                    </div>
                    <div className="flex-1 overflow-auto p-8 flex justify-center bg-slate-800/20">
                        <div className="bg-white shadow-2xl rounded-sm">
                            <PrintableReport visit={viewHistoryVisit} patient={patient} config={config} type="encounter" />
                        </div>
                    </div>
                </div>
            )}

            {showPreview && (
                <Portal id="print-portal">
                    <PrintableReport visit={currentEncounterData} patient={patient} config={config} type={previewType} />
                </Portal>
            )}
        </>
    );
};
