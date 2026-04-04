
import React from 'react';
import { ShieldAlert, AlertTriangle } from 'lucide-react';

interface ClinicalAlertsProps {
    alerts: string[];
}

export const ClinicalAlerts: React.FC<ClinicalAlertsProps> = ({ alerts }) => {
    return (
        <div className="lg:col-span-1 bg-white border border-rose-200 rounded-2xl p-6 shadow-sm">
            <div className="flex items-center justify-between mb-4">
                <h3 className="font-semibold text-rose-700 flex items-center gap-2 text-sm">
                    <ShieldAlert size={18} /> Clinical Alerts
                </h3>
                {(alerts || []).length > 0 && (
                    <span className="bg-rose-100 text-rose-700 text-xs font-bold px-2.5 py-0.5 rounded-full">
                        {alerts.length} Active
                    </span>
                )}
            </div>
            <div className="space-y-2">
                {(alerts || []).map((alert, i) => (
                    <div key={i} className="bg-rose-50 border border-rose-100 px-4 py-3 rounded-xl text-rose-700 font-medium text-sm flex items-start gap-3 shadow-sm transition-all hover:translate-x-1">
                        <AlertTriangle size={16} className="shrink-0 mt-0.5" />
                        <span>{alert}</span>
                    </div>
                ))}
                {(alerts || []).length === 0 && (
                    <div className="text-slate-500 text-sm py-6 text-center bg-slate-50 rounded-xl border border-dashed border-slate-200">
                        No critical alerts detected.
                    </div>
                )}
            </div>
        </div>
    );
};
