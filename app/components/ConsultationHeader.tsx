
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
        <div className="flex justify-between items-center mb-6 no-print bg-[#e2e8f0] rounded-2xl p-4 shadow-sm border border-slate-200">
            <div className="flex items-center gap-6">
                <div className="flex items-center gap-4">
                    <div className="w-14 h-14 bg-slate-300 rounded-full flex items-center justify-center text-slate-500 overflow-hidden border-2 border-white shadow-sm">
                        {patient.photoUrl ? (
                            <img src={patient.photoUrl} alt={patient.fullName} className="w-full h-full object-cover" />
                        ) : (
                            <Stethoscope size={28} />
                        )}
                    </div>
                    <div>
                        <h1 className="text-xl font-bold text-slate-900 tracking-tight leading-none">{patient.title} {patient.fullName}</h1>
                        <div className="text-xs text-slate-600 font-medium flex gap-2 mt-1.5">
                            <span>{patient.sex}</span>
                            <span className="text-slate-400">|</span>
                            <span>{calculateAge(patient.dob)} Yrs</span>
                            <span className="text-slate-400">|</span>
                            <span>Ref: {patient.patientNumber} {patient.existingRegNo && `(${patient.existingRegNo})`}</span>
                        </div>
                    </div>
                </div>
                {!readOnly && (
                    <div className="px-3 py-2 rounded-xl bg-white border border-slate-300 min-w-[140px]">
                        <div className="text-[10px] font-black uppercase tracking-widest text-slate-500 flex items-center gap-1">
                            <Save size={12} /> {saveLabel}
                        </div>
                        <div className="text-[10px] text-slate-500 mt-1 flex items-center gap-1">
                            <Clock size={11} />
                            {lastSavedAt ? new Date(lastSavedAt).toLocaleTimeString() : 'Awaiting changes'}
                        </div>
                    </div>
                )}
            </div>
            <div className="flex gap-3">
                <button type="button" onClick={() => setVitalsCollapsed(!vitalsCollapsed)} className={`px-4 py-2 rounded-xl text-sm font-semibold transition-all shadow-sm flex items-center gap-2 ${vitalsCollapsed ? 'bg-white border border-slate-300 text-slate-700 hover:bg-slate-50' : 'bg-teal-50 border border-teal-200 text-teal-700 hover:bg-teal-100'}`}>
                    <HeartPulse size={16} /> {vitalsCollapsed ? 'Show Vitals' : 'Hide Vitals'}
                </button>
                <button type="button" onClick={onBack} className="px-5 py-2 bg-white border border-slate-300 rounded-xl text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-all shadow-sm flex items-center gap-2">
                    <ChevronLeft size={16} /> Back
                </button>
                <button type="button" onClick={() => onPreview('encounter')} className="px-5 py-2 bg-white border border-slate-300 rounded-xl text-slate-700 text-sm font-semibold hover:bg-slate-50 transition-all shadow-sm">
                    EMC
                </button>
                {!readOnly && (
                    <button type="button" onClick={onFinalize} className="px-6 py-2 bg-[#0f766e] text-white rounded-xl hover:bg-teal-800 shadow-sm flex items-center gap-2 text-sm font-semibold transition-all active:scale-95">Finalize</button>
                )}
            </div>
        </div>
    );
};
