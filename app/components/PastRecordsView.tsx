
import React from 'react';
import { Visit } from '../types';
import { Clock, Eye } from 'lucide-react';

interface PastRecordsViewProps {
    history: Visit[];
    onViewReport: (visit: Visit) => void;
}

export const PastRecordsView: React.FC<PastRecordsViewProps> = ({ history, onViewReport }) => {
    return (
        <div className="bg-white border-2 border-teal-100 p-5 rounded-2xl mb-6 shadow-inner max-h-56 overflow-auto animate-in slide-in-from-top duration-300 no-print">
            <h4 className="text-[10px] font-black uppercase text-teal-800 mb-4 tracking-widest border-b border-teal-50 pb-1">Past Visits</h4>
            <div className="space-y-3">
                {(!history || history.length === 0) ? <p className="text-xs italic text-slate-300">No previous sessions found.</p> : 
                    history.map(h => (
                        <div key={h.id} className="p-3 bg-slate-50 border rounded-xl flex justify-between items-center group hover:bg-white transition-all hover:shadow-sm">
                            <div className="flex flex-col">
                                <span className="text-[10px] font-black text-slate-400 uppercase">{new Date(h.date).toLocaleDateString('en-GB')}</span>
                                <span className="text-sm font-bold text-slate-700">{(h.problems || []).map(p => p.diagnosis).join(', ') || 'Consultation'}</span>
                            </div>
                            <button onClick={() => onViewReport(h)} className="text-[10px] font-black text-teal-600 uppercase tracking-widest flex items-center gap-1 hover:underline"><Eye size={12}/> View Report</button>
                        </div>
                    ))
                }
            </div>
        </div>
    );
};
