
import React from 'react';
import { Patient } from '../types';
import { Heart, User } from 'lucide-react';
import { calculateAge } from '../constants';

interface PatientSummaryCardProps {
    patient: Patient;
}

export const PatientSummaryCard: React.FC<PatientSummaryCardProps> = ({ patient }) => {
    return (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden">
            <div className="bg-[#102a3a] p-4 text-white flex items-center gap-2">
                <User size={18} className="text-teal-400" />
                <h3 className="text-sm font-semibold tracking-wide">Patient Summary</h3>
            </div>
            <div className="p-6 space-y-4">
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                    <span className="text-xs text-slate-500 font-medium">Age / Sex</span>
                    <span className="text-sm font-bold text-slate-900">{calculateAge(patient.dob)} / {patient.sex}</span>
                </div>
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                    <span className="text-xs text-slate-500 font-medium">Blood Group</span>
                    <span className="text-sm font-bold text-slate-900">{patient.bloodGroup || 'N/A'}</span>
                </div>
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                    <span className="text-xs text-slate-500 font-medium">Email</span>
                    <span className="text-sm font-bold text-slate-900 break-all text-right">{patient.email || 'N/A'}</span>
                </div>
                <div className="flex justify-between items-center border-b border-slate-50 pb-3">
                    <span className="text-xs text-slate-500 font-medium">Occupation</span>
                    <span className="text-sm font-bold text-slate-900">{patient.occupation || 'N/A'}</span>
                </div>
                <div className="space-y-2">
                    <span className="text-xs text-slate-500 font-medium block">Chronic Conditions</span>
                    <div className="flex flex-wrap gap-1.5">
                        {(patient.chronicConditions || []).map((c, i) => (
                            <span key={i} className="bg-slate-100 text-slate-700 px-2.5 py-1 rounded-md text-xs font-medium">{c}</span>
                        ))}
                        {(patient.chronicConditions || []).length === 0 && <span className="text-xs text-slate-400 italic">None recorded</span>}
                    </div>
                </div>
                <div className="space-y-2">
                    <span className="text-xs text-slate-500 font-medium block">Allergies</span>
                    <div className="flex flex-wrap gap-1.5">
                        {(patient.allergies || []).map((a, i) => (
                            <span key={i} className="bg-rose-50 text-rose-600 px-2.5 py-1 rounded-md text-xs font-medium border border-rose-100">{a}</span>
                        ))}
                        {(patient.allergies || []).length === 0 && <span className="text-xs text-slate-400 italic">No known allergies</span>}
                    </div>
                </div>
            </div>
        </div>
    );
};
