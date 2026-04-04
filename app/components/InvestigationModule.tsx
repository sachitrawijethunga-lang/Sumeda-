
import React, { useState, useMemo } from 'react';
import { 
    Patient, Visit, InvestigationResult, AdminConfig, Role 
} from '../types';
import { INVESTIGATION_CATALOG } from '../constants';
import { 
    FlaskConical, Search, Calendar, TrendingUp, Plus, 
    ArrowLeft, Download, History, AlertCircle
} from 'lucide-react';
import { InvestigationEntry } from './InvestigationEntry';
import { InvestigationHistory } from './investigations/InvestigationHistory';
import { InvestigationTrends } from './investigations/InvestigationTrends';
import { exportToCSV } from '../utils/exportToCSV';
import { showAppToast } from '../utils/appToast';

interface InvestigationModuleProps {
    patient: Patient;
    visits: Visit[];
    onBack: () => void;
    config: AdminConfig;
    role: Role;
    onSaveNewResults?: (results: InvestigationResult[]) => void;
}

export const InvestigationModule: React.FC<InvestigationModuleProps> = ({
    patient,
    visits,
    onBack,
    config,
    role,
    onSaveNewResults
}) => {
    const [activeTab, setActiveTab] = useState<'history' | 'trends' | 'entry'>('history');
    const [searchTerm, setSearchTerm] = useState('');
    const [dateRange, setDateRange] = useState({ start: '', end: '' });
    const [selectedTestForTrend, setSelectedTestForTrend] = useState<string | null>(null);
    const [newInvestigations, setNewInvestigations] = useState<InvestigationResult[]>([]);
    const [entryValidationError, setEntryValidationError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);

    const allowedInvestigationSet = useMemo(() => {
        const fromConfig = Array.isArray(config.investigationCatalog) ? config.investigationCatalog : [];
        return new Set([...INVESTIGATION_CATALOG, ...fromConfig].map(item => item.trim()).filter(Boolean));
    }, [config.investigationCatalog]);

    // Flatten all investigations from all visits
    const allInvestigations = useMemo(() => {
        const results: (InvestigationResult & { visitId: string; visitDate: string })[] = [];
        (visits || [])
            .filter(v => v.patientId === patient.id)
            .forEach(v => {
                if (v.investigationResults) {
                    v.investigationResults.forEach(r => {
                        results.push({
                            ...r,
                            visitId: v.id,
                            visitDate: v.date
                        });
                    });
                }
            });
        return results.sort((a, b) => new Date(b.visitDate).getTime() - new Date(a.visitDate).getTime());
    }, [visits, patient.id]);

    // Filtered investigations
    const filteredInvestigations = useMemo(() => {
        return (allInvestigations || []).filter(inv => {
            const matchesSearch = inv.testName.toLowerCase().includes(searchTerm.toLowerCase()) || 
                                 (inv.groupName?.toLowerCase().includes(searchTerm.toLowerCase()));
            
            const invDate = new Date(inv.visitDate);
            const matchesStart = !dateRange.start || invDate >= new Date(dateRange.start);
            let matchesEnd = true;
            if (dateRange.end) {
                const endDate = new Date(dateRange.end);
                endDate.setHours(23, 59, 59, 999);
                matchesEnd = invDate <= endDate;
            }
            
            return matchesSearch && matchesStart && matchesEnd;
        });
    }, [allInvestigations, searchTerm, dateRange]);

    // Unique test names for trend selection
    const uniqueTests = useMemo(() => {
        const tests = new Set<string>();
        (allInvestigations || []).forEach(inv => {
            if (!isNaN(parseFloat(inv.value || ''))) {
                tests.add(inv.testName);
            }
        });
        return Array.from(tests);
    }, [allInvestigations]);

    // Trend data for selected test
    const trendData = useMemo(() => {
        if (!selectedTestForTrend) return [];
        return (allInvestigations || [])
            .filter(inv => inv.testName === selectedTestForTrend)
            .map(inv => ({
                date: new Date(inv.visitDate).toLocaleDateString('en-GB'),
                timestamp: new Date(inv.visitDate).getTime(),
                value: parseFloat(inv.value || '0'),
                unit: inv.unit
            }))
            .sort((a, b) => a.timestamp - b.timestamp);
    }, [allInvestigations, selectedTestForTrend]);

    return (
        <div className="flex flex-col h-full bg-slate-50 animate-in fade-in slide-in-from-bottom-2 duration-500">
            {/* Header */}
            <div className="bg-white border-b border-slate-200 px-8 py-6 flex flex-col md:flex-row md:items-center justify-between sticky top-0 z-10 gap-6">
                <div className="flex items-center gap-4">
                    <button 
                        onClick={onBack}
                        className="w-10 h-10 flex items-center justify-center hover:bg-slate-50 rounded-xl transition-all text-slate-400 hover:text-slate-600 border border-slate-200"
                    >
                        <ArrowLeft size={20} />
                    </button>
                    <div>
                        <h2 className="text-xl font-bold text-slate-900 tracking-tight flex items-center gap-2">
                            <FlaskConical className="text-indigo-600" /> Investigation Center
                        </h2>
                        <p className="text-[11px] font-bold text-slate-400 uppercase tracking-widest mt-0.5">
                            {patient.fullName} • {patient.patientNumber}
                        </p>
                    </div>
                </div>

                <div className="flex bg-slate-100 p-1 rounded-xl">
                    <button 
                        onClick={() => setActiveTab('history')}
                        className={`px-6 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${activeTab === 'history' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <History size={14} /> History
                    </button>
                    <button 
                        onClick={() => setActiveTab('trends')}
                        className={`px-6 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${activeTab === 'trends' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    >
                        <TrendingUp size={14} /> Trends
                    </button>
                    {role !== Role.PATIENT && (
                        <button 
                            onClick={() => setActiveTab('entry')}
                            className={`px-6 py-2 rounded-lg text-[11px] font-bold uppercase tracking-wider transition-all flex items-center gap-2 ${activeTab === 'entry' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                        >
                            <Plus size={14} /> New Entry
                        </button>
                    )}
                </div>
            </div>

            <div className="p-8 overflow-y-auto flex-1 custom-scrollbar">
                {actionError && (
                    <div className="mb-6 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700">
                        {actionError}
                    </div>
                )}
                {activeTab === 'history' && (
                    <div className="space-y-8 max-w-[1400px] mx-auto">
                        {/* Filters */}
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                            <div className="relative group">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-300 group-focus-within:text-indigo-500 transition-colors" size={18} />
                                <input 
                                    type="text"
                                    placeholder="Search by test name..."
                                    className="w-full pl-11 pr-4 py-3 bg-slate-50 border border-transparent rounded-xl text-sm font-medium focus:bg-white focus:border-indigo-500/20 focus:ring-4 focus:ring-indigo-500/5 transition-all outline-none"
                                    value={searchTerm}
                                    onChange={e => setSearchTerm(e.target.value)}
                                />
                            </div>
                            <div className="flex items-center gap-2">
                                <Calendar className="text-slate-300" size={18} />
                                <input 
                                    type="date"
                                    className="flex-1 px-3 py-3 bg-slate-50 border border-transparent rounded-xl text-sm font-medium focus:bg-white focus:border-indigo-500/20 focus:ring-4 focus:ring-indigo-500/5 transition-all outline-none"
                                    value={dateRange.start}
                                    onChange={e => setDateRange({...dateRange, start: e.target.value})}
                                />
                                <span className="text-slate-300 font-bold text-[10px] uppercase tracking-widest">to</span>
                                <input 
                                    type="date"
                                    className="flex-1 px-3 py-3 bg-slate-50 border border-transparent rounded-xl text-sm font-medium focus:bg-white focus:border-indigo-500/20 focus:ring-4 focus:ring-indigo-500/5 transition-all outline-none"
                                    value={dateRange.end}
                                    onChange={e => setDateRange({...dateRange, end: e.target.value})}
                                />
                            </div>
                            <div className="flex justify-end">
                                <button 
                                    onClick={() => {
                                        setActionError(null);
                                        if (filteredInvestigations.length === 0) {
                                            showAppToast({ message: 'No data available to export', type: 'warning' });
                                            return;
                                        }
                                        const exported = exportToCSV(
                                            filteredInvestigations.map(inv => ({
                                                date: new Date(inv.visitDate).toLocaleDateString('en-GB'),
                                                visitId: inv.visitId,
                                                group: inv.groupName || '',
                                                testName: inv.testName,
                                                value: inv.value || '',
                                                unit: inv.unit || '',
                                                status: inv.isAbnormal ? 'Abnormal' : 'Normal',
                                            })),
                                            `${patient.patientNumber}_investigations.csv`
                                        );
                                        if (!exported) {
                                            showAppToast({ message: 'Export failed. Please retry.', type: 'error' });
                                        }
                                    }}
                                    className="flex items-center gap-2 px-6 py-3 bg-slate-900 hover:bg-indigo-600 rounded-xl text-[11px] font-bold text-white uppercase tracking-widest transition-all shadow-lg shadow-slate-100"
                                >
                                    <Download size={16} /> Export Results
                                </button>
                            </div>
                        </div>

                        <InvestigationHistory investigations={filteredInvestigations} />
                    </div>
                )}

                {activeTab === 'trends' && (
                    <div className="max-w-[1400px] mx-auto">
                        <InvestigationTrends 
                            uniqueTests={uniqueTests}
                            selectedTest={selectedTestForTrend}
                            onSelectTest={setSelectedTestForTrend}
                            trendData={trendData}
                            allInvestigationsCount={allInvestigations.length}
                            abnormalCount={allInvestigations.filter(i => i.isAbnormal).length}
                            lastUpdated={allInvestigations[0] ? new Date(allInvestigations[0].visitDate).toLocaleDateString('en-GB') : 'N/A'}
                        />
                    </div>
                )}

                {activeTab === 'entry' && (
                    <div className="max-w-4xl mx-auto space-y-8">
                        <InvestigationEntry 
                            investigationResults={newInvestigations} 
                            setInvestigationResults={setNewInvestigations}
                            config={config}
                        />
                        
                        {newInvestigations.length > 0 && (
                            <div className="flex justify-end gap-3 bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                                <button 
                                    onClick={() => setNewInvestigations([])}
                                    className="px-6 py-3 text-[11px] font-bold text-slate-400 uppercase tracking-widest hover:text-rose-500 transition-all"
                                >
                                    Discard All
                                </button>
                                <button 
                                    onClick={() => {
                                        setEntryValidationError(null);
                                        if (onSaveNewResults) {
                                            const invalid = newInvestigations.find(r => {
                                                const testName = (r.testName || '').trim();
                                                const value = (r.value || '').trim();
                                                return !testName || !value || !allowedInvestigationSet.has(testName);
                                            });
                                            if (invalid) {
                                                setEntryValidationError('Please use valid catalog investigations and ensure every result has a value before committing.');
                                                return;
                                            }

                                            onSaveNewResults(newInvestigations);
                                            setNewInvestigations([]);
                                            setActiveTab('history');
                                        }
                                    }}
                                    className="px-10 py-3 bg-indigo-600 text-white rounded-xl text-[11px] font-bold uppercase tracking-widest shadow-lg shadow-indigo-100 hover:bg-indigo-700 transition-all active:scale-95"
                                >
                                    Commit Results
                                </button>
                            </div>
                        )}

                        {entryValidationError && (
                            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm font-semibold text-red-700">
                                {entryValidationError}
                            </div>
                        )}

                        <div className="bg-indigo-50 p-6 rounded-2xl border border-indigo-100 flex items-start gap-4">
                            <div className="w-10 h-10 rounded-xl bg-indigo-100 flex items-center justify-center text-indigo-600 shrink-0">
                                <AlertCircle size={20} />
                            </div>
                            <div>
                                <h4 className="text-xs font-bold text-indigo-900 uppercase tracking-widest mb-1">Entry Protocol</h4>
                                <p className="text-xs font-medium text-indigo-700/70 leading-relaxed">
                                    Investigations entered here will be recorded as a "Standalone Investigation Visit". 
                                    Ensure all values are double-checked against the physical report. 
                                    Abnormal values should be flagged manually if not auto-detected by the system.
                                </p>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </div>
    );
};
