
import React from 'react';
import { Clock } from 'lucide-react';
import { Prescription } from '../types';

interface MedicalHistoryReflectionProps {
    allergies: string[];
    chronicConditions: string[];
    familyHistory: string[];
    regularMedsCount: number;
}

export const MedicalHistoryReflection: React.FC<MedicalHistoryReflectionProps> = ({ allergies, chronicConditions, familyHistory, regularMedsCount }) => {
    return (
        <div className="lg:col-span-2 bg-white border border-slate-200 rounded-2xl p-6 shadow-sm">
            <h3 className="font-semibold text-slate-800 mb-6 flex items-center gap-2 text-sm">
                <Clock size={18} className="text-slate-500" /> Medical History Reflection
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-8">
                <div className="space-y-5">
                    <div>
                        <label className="text-xs font-medium text-slate-500 block mb-2">Known Allergies</label>
                        <div className="flex flex-wrap gap-1.5">
                            {(allergies || []).length > 0 ? allergies.map(a => (
                                <span key={a} className="bg-rose-50 text-rose-700 px-2.5 py-1 rounded-md text-xs font-medium border border-rose-100">{a}</span>
                            )) : <span className="text-slate-400 text-sm italic">No known allergies</span>}
                        </div>
                    </div>
                    <div>
                        <label className="text-xs font-medium text-slate-500 block mb-2">Chronic Conditions</label>
                        <div className="flex flex-wrap gap-1.5">
                            {(chronicConditions || []).length > 0 ? chronicConditions.map(c => (
                                <span key={c} className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200">{c}</span>
                            )) : <span className="text-slate-400 text-sm italic">None recorded</span>}
                        </div>
                    </div>
                </div>
                <div className="space-y-5">
                    <div>
                        <label className="text-xs font-medium text-slate-500 block mb-2">Family History</label>
                        <div className="flex flex-wrap gap-1.5">
                            {(familyHistory || []).length > 0 ? familyHistory.map(fh => (
                                <span key={fh} className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md text-xs font-medium border border-slate-200">{fh}</span>
                            )) : <span className="text-slate-400 text-sm italic">Clear</span>}
                        </div>
                    </div>
                    <div>
                        <label className="text-xs font-medium text-slate-500 block mb-2">Active Medications</label>
                        <div className="text-slate-900 font-medium text-sm">
                            {regularMedsCount > 0 ? `${regularMedsCount} items currently prescribed` : "No active medications"}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};
