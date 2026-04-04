
import React from 'react';
import { Plus, X, Clock } from 'lucide-react';
import { Visit } from '../types';

interface AdviceSectionProps {
    advice: string[];
    setAdvice: React.Dispatch<React.SetStateAction<string[]>>;
    newAdvice: string;
    setNewAdvice: (val: string) => void;
    lastPrescriptionVisit: Visit | null;
}

export const AdviceSection: React.FC<AdviceSectionProps> = ({
    advice,
    setAdvice,
    newAdvice,
    setNewAdvice,
    lastPrescriptionVisit
}) => {
    return (
        <div className="border border-slate-100 p-6 rounded-3xl bg-white shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <div className="flex items-center gap-3">
                    <h3 className="font-black text-slate-400 uppercase text-[10px] tracking-widest">Medical Advice & Counseling</h3>
                    <button 
                        onClick={() => setAdvice(prev => [...new Set([...prev, 'Continue current management.', 'Maintain healthy diet and hydration.', 'Return if symptoms worsen.'])])}
                        className="text-[9px] font-black text-teal-600 uppercase hover:underline"
                    >
                        Normal
                    </button>
                </div>
                {lastPrescriptionVisit && lastPrescriptionVisit.advice && lastPrescriptionVisit.advice.length > 0 && (
                    <button 
                        onClick={() => setAdvice(prev => [...new Set([...prev, ...lastPrescriptionVisit.advice!])])}
                        className="text-[9px] font-black text-slate-400 uppercase hover:text-slate-600 transition-all flex items-center gap-1"
                    >
                        <Clock size={12} /> Repeat Last
                    </button>
                )}
            </div>
            <div className="flex gap-2 mb-4">
                <input 
                    className="flex-1 border border-slate-200 rounded-2xl p-4 text-sm outline-none focus:ring-4 focus:ring-slate-50 transition-all" 
                    placeholder="Counseling points..." 
                    value={newAdvice} 
                    onChange={e => setNewAdvice(e.target.value)} 
                />
                <button 
                    onClick={() => { if(newAdvice) setAdvice([...advice, newAdvice]); setNewAdvice(''); }} 
                    className="bg-slate-100 text-slate-800 px-5 rounded-2xl hover:bg-slate-200 transition-all active:scale-95"
                >
                    <Plus size={24}/>
                </button>
            </div>
            <ul className="space-y-2 font-bold text-[11px] text-slate-600">
                {(advice || []).map((a, i) => (
                    <li key={i} className="flex justify-between items-center bg-slate-50 px-5 py-2.5 rounded-2xl border border-slate-100 shadow-sm group">
                        <span>• {a}</span>
                        <button onClick={() => setAdvice(prev => prev.filter((_, idx) => idx !== i))} className="text-slate-200 group-hover:text-red-500 transition-all">
                            <X size={16}/>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
};
