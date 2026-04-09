
import React from 'react';
import { Patient, Visit, MedicalCertificate, MedicalReferral } from '../types';
import { Stethoscope, Clock, HeartPulse, FileText, ShieldAlert, Save, ChevronLeft } from 'lucide-react';
import { calculateAge } from '../constants';

interface ConsultationHeaderProps {
    patient: Patient;
    showPastRecords: boolean;
    setShowPastRecords: (show: boolean) => void;
    vitalsCollapsed: boolean;
    setVitalsCollapsed: (collapsed: boolean) => void;
    onBack: () => void;
    medicalCertificate?: MedicalCertificate;
    medicalReferral?: MedicalReferral;
    onPreview: (type: 'encounter' | 'certificate' | 'referral') => void;
    onOpenInvestigations?: () => void;
    onFinalize: () => void;
    saveState?: 'idle' | 'saving' | 'saved' | 'error';
    lastSavedAt?: string | null;
    readOnly?: boolean;
}

export const ConsultationHeader: React.FC<ConsultationHeaderProps> = ({
    patient,
    showPastRecords,
    setShowPastRecords,
    vitalsCollapsed,
    setVitalsCollapsed,
    onBack,
    medicalCertificate,
    medicalReferral,
    onPreview,
    onOpenInvestigations,
    onFinalize,
    saveState = 'idle',
    lastSavedAt = null,
    readOnly = false
}) => {
    const saveLabel = saveState === 'saving'
        ? 'Saving...'
        : saveState === 'saved'
        ? 'Saved'
        : saveState === 'error'
        ? 'Save Failed'
        : 'Not Saved';

    return (
        <div className="mb-6 no-print rounded-3xl border border-slate-200 bg-slate-100 p-4 shadow-sm">
            <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
                    <div className="flex items-center gap-4">
                        <div className="w-14 h-14 overflow-hidden rounded-full border-2 border-white bg-slate-300 text-slate-500 shadow-sm flex items-center justify-center">
                            {patient.photoUrl ? (
                                <img src={patient.photoUrl} alt={patient.fullName} className="w-full h-full object-cover" />
                            ) : (
                                <Stethoscope size={28} />
                            )}
                        </div>
                        <div>
                            <h1 className="text-xl font-bold leading-none tracking-tight text-slate-900">{patient.title} {patient.fullName}</h1>
                            <div className="mt-1.5 flex flex-wrap gap-2 text-sm font-medium text-slate-600">
                                <span>{patient.sex}</span>
                                <span className="text-slate-400">|</span>
                                <span>{calculateAge(patient.dob)} Yrs</span>
                                <span className="text-slate-400">|</span>
                                <span>Ref: {patient.patientNumber} {patient.existingRegNo && `(${patient.existingRegNo})`}</span>
                            </div>
                        </div>
                    </div>
                    {!readOnly && (
                        <div className="min-w-[180px] rounded-2xl border border-slate-300 bg-white px-4 py-3">
                            <div className="flex items-center gap-1 text-xs font-semibold text-slate-600">
                                <Save size={12} /> {saveLabel}
                            </div>
                            <div className="mt-1 flex items-center gap-1 text-xs text-slate-500">
                                <Clock size={11} />
                                {lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString() : 'Awaiting changes'}
                            </div>
                        </div>
                    )}
                </div>
                <div className="flex flex-wrap gap-3">
                <button type="button" onClick={() => setVitalsCollapsed(!vitalsCollapsed)} className={`${vitalsCollapsed ? 'btn-secondary' : 'btn-secondary border-teal-200 bg-teal-50 text-teal-700 hover:bg-teal-100'} min-h-[44px]`}>
                    <HeartPulse size={16} /> {vitalsCollapsed ? 'Show Vitals' : 'Hide Vitals'}
                </button>
                <button type="button" onClick={onBack} className="btn-secondary min-h-[44px]">
                    <ChevronLeft size={16} /> Back
                </button>
                <button type="button" onClick={() => onPreview('encounter')} className="btn-secondary min-h-[44px]">
                    Preview Encounter
                </button>
                {onOpenInvestigations ? (
                    <button type="button" onClick={onOpenInvestigations} className="btn-secondary min-h-[44px]">
                        <FileText size={16} /> Investigation Center
                    </button>
                ) : null}
                {!readOnly && (
                    <button type="button" onClick={onFinalize} className="btn-primary min-h-[44px] px-6">Finalize</button>
                )}
                </div>
            </div>
        </div>
    );
};
