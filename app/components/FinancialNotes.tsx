
import React from 'react';
import { Banknote } from 'lucide-react';

interface FinancialNotesProps {
    doctorCharge: number;
    setDoctorCharge: (val: number) => void;
    noteForNurse: string;
    setNoteForNurse: (val: string) => void;
}

export const FinancialNotes: React.FC<FinancialNotesProps> = ({
    doctorCharge,
    setDoctorCharge,
    noteForNurse,
    setNoteForNurse
}) => {
    return (
        <div className="bg-slate-900 p-6 rounded-3xl shadow-xl text-white">
            <h3 className="font-black uppercase text-[10px] mb-4 tracking-widest flex items-center gap-2"><Banknote size={16}/> Financial & Dispensing Notes</h3>
            <div className="space-y-4">
                <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400">Doctor's Consultation Charge (LKR)</label>
                    <input 
                        type="number"
                        min="0"
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-lg font-black outline-none focus:ring-2 focus:ring-teal-500"
                        value={doctorCharge}
                        onChange={e => setDoctorCharge(parseInt(e.target.value) || 0)}
                    />
                </div>
                <div className="space-y-1">
                    <label className="text-[9px] font-black uppercase text-slate-400">Private Note for Nurse / Dispenser</label>
                    <textarea 
                        className="w-full bg-slate-800 border border-slate-700 rounded-xl p-3 text-sm font-medium outline-none h-24 focus:ring-2 focus:ring-teal-500"
                        placeholder="e.g. Issue generic alternative if brand out of stock..."
                        value={noteForNurse}
                        onChange={e => setNoteForNurse(e.target.value)}
                    />
                </div>
            </div>
        </div>
    );
};
