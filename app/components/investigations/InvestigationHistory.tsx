
import React from 'react';
import { InvestigationResult } from '../../types';
import { FlaskConical, AlertCircle } from 'lucide-react';

interface InvestigationHistoryProps {
    investigations: (InvestigationResult & { visitId: string; visitDate: string })[];
}

export const InvestigationHistory: React.FC<InvestigationHistoryProps> = ({ investigations }) => {
    const groupedByType = React.useMemo(() => {
        return investigations.reduce<Record<string, (InvestigationResult & { visitId: string; visitDate: string })[]>>((acc, inv) => {
            const groupKey = (inv.groupName || 'General Investigations').trim() || 'General Investigations';
            if (!acc[groupKey]) {
                acc[groupKey] = [];
            }
            acc[groupKey].push(inv);
            return acc;
        }, {});
    }, [investigations]);

    const groupedEntries = Object.entries(groupedByType);

    return (
        <div className="bg-white rounded-[40px] border border-slate-100 shadow-sm overflow-hidden">
            {groupedEntries.length > 0 ? (
                <div className="divide-y divide-slate-100">
                    {groupedEntries.map(([groupName, groupInvestigations]) => (
                        <section key={groupName}>
                            <div className="px-8 py-4 bg-slate-50 border-b border-slate-100 flex items-center justify-between">
                                <h4 className="text-xs font-black text-slate-700 uppercase tracking-widest">{groupName}</h4>
                                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                                    {groupInvestigations.length} result{groupInvestigations.length === 1 ? '' : 's'}
                                </span>
                            </div>
                            <table className="w-full text-left border-collapse">
                                <thead>
                                    <tr className="bg-white border-b border-slate-50">
                                        <th className="px-8 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Date</th>
                                        <th className="px-8 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Investigation</th>
                                        <th className="px-8 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-center">Result</th>
                                        <th className="px-8 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest">Reference</th>
                                        <th className="px-8 py-4 text-[10px] font-black text-slate-400 uppercase tracking-widest text-right">Status</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-slate-50">
                                    {groupInvestigations.map((inv, idx) => (
                                        <tr key={`${groupName}-${idx}`} className="hover:bg-slate-50/50 transition-colors group">
                                            <td className="px-8 py-5">
                                                <div className="text-sm font-bold text-slate-700">
                                                    {new Date(inv.visitDate).toLocaleDateString(undefined, { day: '2-digit', month: 'short', year: 'numeric' })}
                                                </div>
                                                <div className="text-[10px] font-bold text-slate-400 uppercase">Visit ID: {inv.visitId.split('-').pop()}</div>
                                            </td>
                                            <td className="px-8 py-5">
                                                <div className="text-sm font-black text-teal-700 tracking-tight">{inv.testName}</div>
                                            </td>
                                            <td className="px-8 py-5 text-center">
                                                <div className={`text-base font-black tracking-tight ${inv.isAbnormal ? 'text-red-600' : 'text-slate-800'}`}>
                                                    {inv.value} <span className="text-[10px] font-bold text-slate-400 uppercase">{inv.unit}</span>
                                                </div>
                                            </td>
                                            <td className="px-8 py-5">
                                                <div className="text-xs font-bold text-slate-400 italic">
                                                    {inv.referenceRange ? `Normal: ${inv.referenceRange}` : 'Normal Range: --'}
                                                </div>
                                            </td>
                                            <td className="px-8 py-5 text-right">
                                                {inv.isAbnormal ? (
                                                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-red-50 text-red-600 rounded-full text-[10px] font-black uppercase tracking-widest">
                                                        <AlertCircle size={12} /> Abnormal
                                                    </span>
                                                ) : (
                                                    <span className="inline-flex items-center gap-1 px-3 py-1 bg-teal-50 text-teal-600 rounded-full text-[10px] font-black uppercase tracking-widest">
                                                        Normal
                                                    </span>
                                                )}
                                            </td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </section>
                    ))}
                </div>
            ) : (
                <div className="px-8 py-20 text-center">
                    <div className="flex flex-col items-center gap-4 text-slate-300">
                        <FlaskConical size={48} className="opacity-20" />
                        <p className="text-sm font-bold italic">No investigations found matching your criteria.</p>
                    </div>
                </div>
            )}
        </div>
    );
};
