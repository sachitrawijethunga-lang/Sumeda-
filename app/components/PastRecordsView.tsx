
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
            <h4 className="app-section-title mb-4 border-b border-teal-50 pb-2">Past Visits</h4>
            <div className="space-y-3">
                {(!history || history.length === 0) ? <p className="text-xs italic text-slate-300">No previous sessions found.</p> : 
                    history.map(h => (
                        <div key={h.id} className="flex items-center justify-between gap-3 rounded-xl border bg-slate-50 p-3 transition-all hover:bg-white hover:shadow-sm">
                            <div className="flex flex-col">
                                <span className="app-meta">{new Date(h.date).toLocaleDateString('en-GB')}</span>
                                <span className="text-sm font-bold text-slate-700">{(h.problems || []).map(p => p.diagnosis).join(', ') || 'Consultation'}</span>
                            </div>
                            <button type="button" onClick={() => onViewReport(h)} className="btn-ghost px-3 py-2 text-teal-700 hover:bg-teal-50"><Eye size={14}/> View report</button>
                        </div>
                    ))
                }
            </div>
        </div>
    );
};
