
import React from 'react';
import { Visit, VisitStatus } from '../../types';
import { 
    Clock, 
    ChevronRight, 
    Activity, 
    AlertCircle,
    Download,
    ExternalLink
} from 'lucide-react';

interface PortalRecordsProps {
    patientVisits: Visit[];
}

export const PortalRecords: React.FC<PortalRecordsProps> = ({ patientVisits }) => {
    const [expandedVisitId, setExpandedVisitId] = React.useState<string | null>(null);

    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Medical History</h2>
            
            <div className="space-y-4">
                {patientVisits.length > 0 ? (
                    patientVisits.map(visit => (
                        <div key={visit.id} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all group">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                                <div className="flex items-center gap-5">
                                    <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-teal-50 group-hover:text-[#0f766e] transition-all">
                                        <Clock size={24} />
                                    </div>
                                    <div>
                                        <div className="flex items-center gap-2 mb-1">
                                            <span className="text-lg font-bold text-slate-900">{new Date(visit.date).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}</span>
                                            <span className="badge-muted">
                                                {visit.status}
                                            </span>
                                        </div>
                                        <div className="text-slate-500 text-sm font-medium">Consultation with {visit.assignedDoctorName || 'Medical Officer'}</div>
                                    </div>
                                </div>
                                <div className="flex items-center gap-3">
                                    <div className="text-right hidden md:block">
                                        <div className="mb-1 text-xs font-semibold text-slate-500">Diagnosis</div>
                                        <div className="text-sm font-bold text-slate-900">{visit.problems?.[0]?.diagnosis || 'General Consultation'}</div>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={() => setExpandedVisitId(prev => prev === visit.id ? null : visit.id)}
                                        className="btn-icon hover:text-[#0f766e] hover:bg-teal-50"
                                        aria-label={`Toggle record details for ${new Date(visit.date).toLocaleDateString('en-US')}`}
                                    >
                                        <ChevronRight size={20} />
                                    </button>
                                </div>
                            </div>

                            {expandedVisitId === visit.id && (
                                <div className="mt-4 border-t border-slate-100 pt-4 space-y-2">
                                    <div className="text-xs font-semibold text-slate-500">Encounter Notes</div>
                                    <div className="text-sm text-slate-700">{visit.doctorSummary || visit.presentingComplaints || 'No additional summary recorded.'}</div>
                                    {Array.isArray(visit.prescriptions) && visit.prescriptions.length > 0 ? (
                                        <div className="pt-2">
                                            <div className="mb-1 text-xs font-semibold text-slate-500">Prescriptions</div>
                                            <div className="text-sm text-slate-700">
                                                {visit.prescriptions.map(rx => `${rx.medicationName} ${rx.strength}`).join(', ')}
                                            </div>
                                        </div>
                                    ) : null}
                                </div>
                            )}
                            
                            {(visit.vitals || visit.doctorSummary) && (
                                <div className="mt-6 pt-6 border-t border-slate-100 grid grid-cols-1 md:grid-cols-3 gap-6">
                                    {visit.vitals && (
                                        <div className="space-y-3">
                                            <div className="text-xs font-semibold text-slate-500">Vitals Recorded</div>
                                            <div className="flex flex-wrap gap-2">
                                                <div className="bg-slate-50 px-3 py-2 rounded-xl">
                                                    <div className="text-xs font-semibold text-slate-500">BP</div>
                                                    <div className="text-sm font-bold text-slate-900">{visit.vitals.systolicBP}/{visit.vitals.diastolicBP}</div>
                                                </div>
                                                <div className="bg-slate-50 px-3 py-2 rounded-xl">
                                                    <div className="text-xs font-semibold text-slate-500">Temp</div>
                                                    <div className="text-sm font-bold text-slate-900">{visit.vitals.temp ?? '-'}°C</div>
                                                </div>
                                                <div className="bg-slate-50 px-3 py-2 rounded-xl">
                                                    <div className="text-xs font-semibold text-slate-500">Weight</div>
                                                    <div className="text-sm font-bold text-slate-900">{visit.vitals.weight}kg</div>
                                                </div>
                                            </div>
                                        </div>
                                    )}
                                    {visit.doctorSummary && (
                                        <div className="md:col-span-2 space-y-3">
                                            <div className="text-xs font-semibold text-slate-500">Clinical Summary</div>
                                            <p className="text-sm font-medium text-slate-600 leading-relaxed line-clamp-2">{visit.doctorSummary}</p>
                                        </div>
                                    )}
                                </div>
                            )}
                        </div>
                    ))
                ) : (
                    <div className="bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center">
                        <Clock className="mx-auto text-slate-400 mb-4" size={48} />
                        <p className="text-slate-500 font-medium text-lg">No medical records found.</p>
                        <p className="text-slate-400 text-sm mt-1">Your visit history will appear here.</p>
                    </div>
                )}
            </div>
        </div>
    );
};
