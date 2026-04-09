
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
                    <h3 className="text-base font-black tracking-tight text-slate-700">Medical Advice & Counseling</h3>
                    <button 
                        type="button"
                        onClick={() => setAdvice(prev => [...new Set([...prev, 'Continue current management.', 'Maintain healthy diet and hydration.', 'Return if symptoms worsen.'])])}
                        className="btn-ghost px-2 py-2 text-teal-600 hover:bg-teal-50"
                    >
                        Normal
                    </button>
                </div>
                {lastPrescriptionVisit && lastPrescriptionVisit.advice && lastPrescriptionVisit.advice.length > 0 && (
                    <button 
                        type="button"
                        onClick={() => setAdvice(prev => [...new Set([...prev, ...lastPrescriptionVisit.advice!])])}
                        className="btn-ghost px-2 py-2 text-slate-500 hover:bg-slate-50 hover:text-slate-700"
                    >
                        <Clock size={12} /> Repeat Last
                    </button>
                )}
            </div>
            <div className="flex gap-2 mb-4">
                <input 
                    className="field-input flex-1 p-4 text-sm" 
                    placeholder="Counseling points..." 
                    value={newAdvice} 
                    onChange={e => setNewAdvice(e.target.value)} 
                />
                <button 
                    type="button"
                    onClick={() => { if(newAdvice) setAdvice([...advice, newAdvice]); setNewAdvice(''); }} 
                    className="btn-secondary px-5"
                    aria-label="Add advice"
                >
                    <Plus size={24}/>
                </button>
            </div>
            <ul className="space-y-2 text-sm font-medium text-slate-600">
                {(advice || []).map((a, i) => (
                    <li key={i} className="flex justify-between items-center bg-slate-50 px-5 py-2.5 rounded-2xl border border-slate-100 shadow-sm group">
                        <span>• {a}</span>
                        <button type="button" onClick={() => setAdvice(prev => prev.filter((_, idx) => idx !== i))} className="btn-ghost px-2 py-2 text-slate-300 group-hover:text-red-500" aria-label={`Remove advice ${i + 1}`}>
                            <X size={16}/>
                        </button>
                    </li>
                ))}
            </ul>
        </div>
    );
};
