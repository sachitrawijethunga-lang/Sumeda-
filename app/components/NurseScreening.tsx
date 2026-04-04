import React, { useEffect, useState } from 'react';
import { Patient, Visit, VisitStatus, Vitals, InvestigationResult, AdminConfig } from '../types';
import { Activity, UserPlus, Save } from 'lucide-react';
import { SearchableSelect } from './SearchableSelect';
import { VitalsInput } from './VitalsInput';
import { PatientSummaryCard } from './PatientSummaryCard';
import { InvestigationEntry } from './InvestigationEntry';

interface NurseScreeningProps {
    patient: Patient;
    initialData?: Visit;
    onSave: (visitData: Partial<Visit>) => Promise<void> | void;
    onCancel: () => void;
    config: AdminConfig;
    doctors: Array<{ name: string; practitionerId?: string }>;
    readOnly?: boolean;
}

export const NurseScreening: React.FC<NurseScreeningProps> = ({ patient, initialData, onSave, onCancel, config, doctors, readOnly = false }) => {
    const [vitals, setVitals] = useState<Partial<Vitals>>(initialData?.vitals || {
        pulseVolume: 'Normal',
        pulseRhythm: 'Regular',
        visionLeft: '6/6',
        visionRight: '6/6'
    });
    
    const [investigationResults, setInvestigationResults] = useState<InvestigationResult[]>(initialData?.investigationResults || []);
    const [assignedDoctor, setAssignedDoctor] = useState(initialData?.assignedDoctorName || '');
    const [assignedDoctorId, setAssignedDoctorId] = useState(initialData?.assignedDoctorId || '');
    const [submitError, setSubmitError] = useState<string | null>(null);
    const [isSubmitting, setIsSubmitting] = useState(false);
    const [vitalErrors, setVitalErrors] = useState<Record<string, string>>({});

    useEffect(() => {
        if (assignedDoctorId || !assignedDoctor) {
            return;
        }

        const selected = (doctors || []).find((doctor) => doctor.name === assignedDoctor);
        if (selected?.practitionerId) {
            setAssignedDoctorId(selected.practitionerId);
        }
    }, [assignedDoctor, assignedDoctorId, doctors]);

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

    const validateTriage = (): string | null => {
        if ((doctors || []).length === 0) {
            return 'No doctors are currently available in the roster.';
        }

        // Check if doctor is assigned
        if (!assignedDoctor || assignedDoctor.trim().length === 0) {
            return "Please assign a physician before finalizing triage.";
        }

        const selectedDoctor = (doctors || []).find((doctor) => doctor.name === assignedDoctor);
        if (!selectedDoctor) {
            return 'Please select an available doctor from the roster list.';
        }

        // Vitals are optional, but if entered they must be valid.
        const vitalFieldsToCheck: Array<keyof Vitals> = [
            'height', 'weight', 'temp', 'systolicBP', 'diastolicBP', 'heartRate', 'spo2', 'respiratoryRate'
        ];

        const nextErrors: Record<string, string> = {};
        for (const field of vitalFieldsToCheck) {
            const message = validateVitalField(field, vitals[field]);
            if (message) {
                nextErrors[field] = message;
            }
        }

        setVitalErrors(nextErrors);
        if (Object.keys(nextErrors).length > 0) {
            return 'Please correct the highlighted vital values.';
        }

        return null; // No errors
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setSubmitError(null);
        
        const validationError = validateTriage();
        if (validationError) {
            alert(validationError);
            return;
        }

        try {
            setIsSubmitting(true);
            await onSave({
                vitals: vitals as Vitals,
                investigationResults,
                assignedDoctorName: assignedDoctor,
                assignedDoctorId,
                status: VisitStatus.NURSE_COMPLETED
            });
        } catch (err: any) {
            setSubmitError(err?.message || 'Could not save triage data.');
        } finally {
            setIsSubmitting(false);
        }
    };

    return (
        <div className="max-w-5xl mx-auto pb-12 animate-in fade-in slide-in-from-bottom-2 duration-500">
            <div className="mb-8 flex flex-col md:flex-row justify-between items-end gap-6">
                <div className="flex-1">
                    <div className="flex items-center gap-3 mb-2">
                        <div className="bg-indigo-600 text-white p-2 rounded-xl shadow-lg shadow-indigo-100">
                            <Activity size={24} />
                        </div>
                        <h2 className="text-3xl font-bold text-slate-900 tracking-tight">Clinical Triage</h2>
                    </div>
                    <div className="text-slate-500 font-medium flex items-center gap-2">
                        Patient: <span className="font-bold text-indigo-700 text-lg">{patient.fullName}</span>
                        <span className="text-slate-300">|</span>
                        <span className="text-xs font-bold text-slate-400 uppercase tracking-widest">Ref: {patient.patientNumber}</span>
                    </div>
                </div>
                <div className="w-full md:w-72 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                    <label className="block text-[10px] font-bold text-slate-400 uppercase mb-2 flex items-center gap-1.5 tracking-widest">
                        <UserPlus size={14} className="text-indigo-600" /> Assign to Physician
                    </label>
                    <SearchableSelect 
                        options={(doctors || []).map((doctor) => doctor.name)}
                        value={assignedDoctor}
                        onChange={(nextDoctor) => {
                            setAssignedDoctor(nextDoctor);
                            const selected = (doctors || []).find((doctor) => doctor.name === nextDoctor);
                            setAssignedDoctorId(selected?.practitionerId || '');
                        }}
                        placeholder={doctors.length > 0 ? 'Choose Doctor...' : 'No doctors available from roster'}
                    />
                    {doctors.length === 0 && (
                        <div className="mt-2 text-[11px] font-semibold text-amber-700">
                            No doctors are rostered for today. Please update doctor rosters first.
                        </div>
                    )}
                </div>
            </div>

            <form onSubmit={(e) => { e.preventDefault(); handleSubmit(e); }} className="space-y-8">
                {submitError && (
                    <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                        {submitError}
                    </div>
                )}
                <div className={`grid grid-cols-1 lg:grid-cols-3 gap-8 ${readOnly ? 'pointer-events-none opacity-90 select-none' : ''}`}>
                    <div className="lg:col-span-2 space-y-8">
                        <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 relative overflow-hidden">
                            <div className="absolute top-0 right-0 w-24 h-24 bg-indigo-50 rounded-full -mr-12 -mt-12 opacity-50" />
                            <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4 relative z-10">
                                <h3 className="text-xs font-bold text-indigo-700 flex items-center gap-2 uppercase tracking-widest">
                                    <Activity size={18} /> Biometrics & Vital Signs
                                </h3>
                            </div>
                            <div className="grid grid-cols-2 md:grid-cols-4 gap-6 relative z-10">
                                {config.visibleVitals.height && <VitalsInput label="Height" unit="cm" type="number" min={0} max={300} value={vitals.height} onChange={v => handleVitalsChange('height', v)} onBlur={() => handleVitalBlur('height')} error={vitalErrors.height} />}
                                {config.visibleVitals.weight && <VitalsInput label="Weight" unit="kg" type="number" min={0} max={500} value={vitals.weight} onChange={v => handleVitalsChange('weight', v)} onBlur={() => handleVitalBlur('weight')} error={vitalErrors.weight} />}
                                {config.visibleVitals.bmi && <VitalsInput label="BMI" unit="kg/m²" type="number" value={vitals.bmi} disabled />}
                                {config.visibleVitals.temp && <VitalsInput label="Temp" unit="°C" type="number" min={30} max={45} value={vitals.temp} onChange={v => handleVitalsChange('temp', v)} onBlur={() => handleVitalBlur('temp')} error={vitalErrors.temp} step="0.1" />}
                                {config.visibleVitals.systolicBP && <VitalsInput label="Systolic" unit="mmHg" type="number" min={0} max={300} value={vitals.systolicBP} onChange={v => handleVitalsChange('systolicBP', v)} onBlur={() => handleVitalBlur('systolicBP')} error={vitalErrors.systolicBP} />}
                                {config.visibleVitals.diastolicBP && <VitalsInput label="Diastolic" unit="mmHg" type="number" min={0} max={200} value={vitals.diastolicBP} onChange={v => handleVitalsChange('diastolicBP', v)} onBlur={() => handleVitalBlur('diastolicBP')} error={vitalErrors.diastolicBP} />}
                                {config.visibleVitals.heartRate && (
                                    <>
                                        <VitalsInput label="Pulse" unit="bpm" type="number" min={0} max={300} value={vitals.heartRate} onChange={v => handleVitalsChange('heartRate', v)} onBlur={() => handleVitalBlur('heartRate')} error={vitalErrors.heartRate} />
                                        <div className="space-y-2">
                                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Pulse Volume</label>
                                            <select 
                                                className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                                                value={vitals.pulseVolume}
                                                onChange={e => handleVitalsChange('pulseVolume', e.target.value)}
                                            >
                                                <option value="Normal">Normal</option>
                                                <option value="Weak">Weak</option>
                                                <option value="Bounding">Bounding</option>
                                                <option value="Thready">Thready</option>
                                            </select>
                                        </div>
                                        <div className="space-y-2">
                                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Pulse Rhythm</label>
                                            <select 
                                                className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all"
                                                value={vitals.pulseRhythm}
                                                onChange={e => handleVitalsChange('pulseRhythm', e.target.value)}
                                            >
                                                <option value="Regular">Regular</option>
                                                <option value="Irregular">Irregular</option>
                                                <option value="Irregularly Irregular">Irregularly Irregular</option>
                                            </select>
                                        </div>
                                    </>
                                )}
                                {config.visibleVitals.spo2 && <VitalsInput label="SpO2" unit="%" type="number" min={0} max={100} value={vitals.spo2} onChange={v => handleVitalsChange('spo2', v)} onBlur={() => handleVitalBlur('spo2')} error={vitalErrors.spo2} />}
                                {config.visibleVitals.respiratoryRate && <VitalsInput label="Resp Rate" unit="bpm" type="number" min={0} max={100} value={vitals.respiratoryRate} onChange={v => handleVitalsChange('respiratoryRate', v)} onBlur={() => handleVitalBlur('respiratoryRate')} error={vitalErrors.respiratoryRate} />}
                                {config.visibleVitals.vision && (
                                    <>
                                        <div className="space-y-2">
                                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Vision (L)</label>
                                            <input className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all" value={vitals.visionLeft} onChange={e => handleVitalsChange('visionLeft', e.target.value)} />
                                        </div>
                                        <div className="space-y-2">
                                            <label className="block text-[10px] font-bold text-slate-400 uppercase tracking-widest ml-1">Vision (R)</label>
                                            <input className="w-full rounded-xl border border-slate-200 p-3 text-sm font-bold text-slate-800 outline-none focus:border-indigo-500 focus:ring-4 focus:ring-indigo-50 transition-all" value={vitals.visionRight} onChange={e => handleVitalsChange('visionRight', e.target.value)} />
                                        </div>
                                    </>
                                )}
                            </div>
                        </div>

                        <InvestigationEntry 
                            investigationResults={investigationResults}
                            setInvestigationResults={setInvestigationResults}
                            config={config}
                        />
                    </div>

                    <div className="space-y-6">
                        <PatientSummaryCard patient={patient} />

                        <div className="flex flex-col gap-3">
                            {!readOnly && (
                                <button 
                                    type="submit" 
                                    disabled={isSubmitting}
                                    className="w-full py-4 bg-indigo-600 text-white rounded-2xl hover:bg-indigo-700 flex items-center justify-center gap-2 shadow-lg shadow-indigo-100 font-bold text-base transition-all active:scale-95 disabled:opacity-60 disabled:cursor-not-allowed"
                                >
                                    <Save size={20} /> {isSubmitting ? 'Saving Triage...' : 'Save Triage'}
                                </button>
                            )}
                            <button 
                                type="button" 
                                onClick={onCancel} 
                                className="w-full py-3 border border-slate-200 rounded-2xl text-slate-500 font-bold uppercase tracking-widest text-[10px] hover:bg-slate-50 transition-all"
                            >
                                {readOnly ? 'Back to List' : 'Discard Session'}
                            </button>
                        </div>
                    </div>
                </div>
            </form>
        </div>
    );
};


