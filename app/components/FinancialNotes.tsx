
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
            <h3 className="mb-4 flex items-center gap-2 text-lg font-black tracking-tight"><Banknote size={16}/> Financial & Dispensing Notes</h3>
            <div className="space-y-4">
                <div className="space-y-1">
                    <label className="field-label text-slate-300">Doctor's consultation charge (LKR)</label>
                    <input 
                        type="number"
                        min="0"
                        className="w-full rounded-xl border border-slate-700 bg-slate-800 p-3 text-lg font-black outline-none focus:ring-2 focus:ring-teal-500"
                        value={doctorCharge}
                        onChange={e => setDoctorCharge(parseInt(e.target.value) || 0)}
                    />
                </div>
                <div className="space-y-1">
                    <label className="field-label text-slate-300">Private note for nurse / dispenser</label>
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
