import React, { useEffect, useState } from 'react';
import { Visit, Medication, VisitStatus, AdminConfig } from '../types';
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend, LineChart, Line } from 'recharts';
import { Download, Users, TrendingUp, AlertCircle, CheckCircle, Package, Activity, Banknote } from 'lucide-react';
import { exportToCSV } from '../utils/exportToCSV';

interface AdminDashboardProps {
    visits: Visit[];
    drugStocks: Medication[];
    adminConfig: AdminConfig;
}

export const AdminDashboard: React.FC<AdminDashboardProps> = ({ visits, drugStocks, adminConfig }) => {
    const [analyticsVisits, setAnalyticsVisits] = useState<Visit[]>(visits);
    const [analyticsDrugStocks, setAnalyticsDrugStocks] = useState<Medication[]>(drugStocks);

    const toCanonicalVisitStatus = (status?: string | null): VisitStatus | undefined => {
        const normalized = (status || '').trim().toLowerCase().replace(/[_-]+/g, ' ');
        if (normalized === 'pending') return VisitStatus.PENDING;
        if (normalized === 'nurse completed') return VisitStatus.NURSE_COMPLETED;
        if (normalized === 'doctor completed') return VisitStatus.DOCTOR_COMPLETED;
        if (normalized === 'dispensed') return VisitStatus.DISPENSED;
        if (normalized === 'locked') return VisitStatus.LOCKED;
        return undefined;
    };

    const analyticsDisplaySettings = {
        showTotalRevenue: true,
        showTotalProfit: true,
        showPatientVolume: true,
        showClinicalImpressions: true,
        showVisitVolumeTrend: true,
        showPopulationHealthRisks: true,
        showLowStockItems: true,
        showExpiredBatches: true,
        ...(adminConfig.analyticsDisplaySettings || {})
    };

    useEffect(() => {
        setAnalyticsVisits(visits);
    }, [visits]);

    useEffect(() => {
        setAnalyticsDrugStocks(drugStocks);
    }, [drugStocks]);

    useEffect(() => {
        let active = true;

        const loadFreshAnalytics = async () => {
            try {
                const [encountersResponse, inventoryResponse] = await Promise.all([
                    fetch('/api/fhir/Encounter', { credentials: 'include' }),
                    fetch('/api/inventory?includeInactive=true', { credentials: 'include' }),
                ]);

                if (encountersResponse.ok) {
                    const encounterPayload = await encountersResponse.json();
                    if (active && Array.isArray(encounterPayload)) {
                        setAnalyticsVisits(encounterPayload as Visit[]);
                    }
                }

                if (inventoryResponse.ok) {
                    const inventoryPayload = await inventoryResponse.json();
                    const inventoryItems = Array.isArray(inventoryPayload?.data) ? inventoryPayload.data : [];

                    const mappedStocks: Medication[] = inventoryItems.flatMap((item: any) => {
                        const lots = Array.isArray(item?.lots) ? item.lots : [];
                        if (lots.length > 0) {
                            return lots.map((lot: any) => ({
                                id: `${item.id}:${lot.batchNumber || 'UNSPECIFIED'}:${lot.expiryDate || 'na'}`,
                                name: item.genericName || '',
                                brand: lot.brand || item.brand || '',
                                form: lot.form || item.form || 'Unit',
                                strength: '',
                                stockQuantity: Number(lot.remainingQty || 0),
                                purchasePrice: Number(item.unitCost || 0),
                                sellingPrice: Number(item.unitCost || 0),
                                expiryDate: lot.expiryDate ? new Date(lot.expiryDate).toISOString().split('T')[0] : '',
                                active: item.isActive !== false,
                                batchId: lot.batchNumber || undefined,
                                formLabel: getFormLabel(lot.form || item.form || 'Unit'),
                            }));
                        }

                        return [{
                            id: item.id,
                            name: item.genericName || '',
                            brand: item.brand || '',
                            form: item.form || 'Unit',
                            strength: '',
                            stockQuantity: Number(item.currentStock || 0),
                            purchasePrice: Number(item.unitCost || 0),
                            sellingPrice: Number(item.unitCost || 0),
                            expiryDate: '',
                            active: item.isActive !== false,
                            formLabel: getFormLabel(item.form || 'Unit'),
                        }];
                    });

                    if (active) {
                        setAnalyticsDrugStocks(mappedStocks);
                    }
                }
            } catch {
                // Keep existing analytics snapshot if fresh fetch fails.
            }
        };

        void loadFreshAnalytics();

        return () => {
            active = false;
        };
    }, []);
    
    // Helper function to get label for form
    const getFormLabel = (form: string) => {
        if (!form) return '';
        const f = form.toLowerCase();
        if (f.includes('tablet')) return 'Tablet';
        if (f.includes('capsule')) return 'Capsule';
        if (f.includes('syrup')) return 'Syrup';
        return form;
    };

    // 1. Basic Stats
    const totalVisits = analyticsVisits.length;
    const completedConsults = analyticsVisits.filter(v => {
        const status = toCanonicalVisitStatus(v.status);
        return status === VisitStatus.DOCTOR_COMPLETED || status === VisitStatus.DISPENSED;
    }).length;
    const abnormalBP = analyticsVisits.filter(v => (v.vitals?.systolicBP || 0) > 140).length;
    const abnormalBMI = analyticsVisits.filter(v => (v.vitals?.bmi || 0) > 25).length;

    // 2. Financial Analytics
    let totalRevenue = 0;
    let totalCost = 0;

    analyticsVisits.forEach(v => {
        if (toCanonicalVisitStatus(v.status) === VisitStatus.DISPENSED) {
            totalRevenue += v.doctorCharge || 0;
            (v.prescriptions || []).forEach(rx => {
                const qty = rx.qtyDispensed || 0;
                totalRevenue += (rx.dispensedPrice || 0) * qty;
                totalCost += (rx.dispensedCost || 0) * qty;
            });
        }
    });

    const totalProfit = totalRevenue - totalCost;

    // 3. Clinical Trends (Top Diagnoses)
    const diagnosisCounts: Record<string, number> = {};
    analyticsVisits.forEach(v => {
        (v.problems || []).forEach(p => {
            diagnosisCounts[p.diagnosis] = (diagnosisCounts[p.diagnosis] || 0) + 1;
        });
    });

    const diagnosisData = Object.entries(diagnosisCounts)
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value)
        .slice(0, 5);

    // 4. Stock Alerts
    const lowStockCount = analyticsDrugStocks.filter((drug) => drug.active !== false && Number(drug.stockQuantity) < 50).length;
    const expiredCount = analyticsDrugStocks.filter((drug) => drug.expiryDate && new Date(drug.expiryDate) < new Date()).length;
    // 5. Patient Volume by Date
    const volumeByDate: Record<string, number> = {};
    analyticsVisits.forEach(v => {
        const date = (v.date || '').split('T')[0];  // Safe: handle undefined date
        if (date) {  // Only count visits with valid dates
            volumeByDate[date] = (volumeByDate[date] || 0) + 1;
        }
    });

    const volumeData = Object.entries(volumeByDate)
        .map(([date, count]) => ({ date, count }))
        .sort((a, b) => a.date.localeCompare(b.date))
        .slice(-7); // Last 7 days

    const healthData = [
        { name: 'High BP', value: abnormalBP, color: '#ef4444' },
        { name: 'Normal BP', value: Math.max(0, totalVisits - abnormalBP), color: '#10b981' },
    ];

    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            <div className="flex justify-between items-center">
                <div>
                    <h2 className="text-3xl font-black text-slate-800 tracking-tight uppercase tracking-widest flex items-center gap-3">
                        <Activity className="text-teal-600" /> Practice Analytics
                    </h2>
                    <p className="text-slate-500 font-medium">Comprehensive overview of clinical and financial performance.</p>
                </div>
                <div className="flex gap-3">
                    <button
                        type="button"
                        onClick={() => {
                            const exported = exportToCSV(
                                analyticsVisits.map(v => ({
                                    visitId: v.id,
                                    patientId: v.patientId,
                                    date: v.date,
                                    status: v.status,
                                    assignedDoctor: v.assignedDoctorName || '',
                                    doctorCharge: v.doctorCharge || 0,
                                    prescriptionsCount: (v.prescriptions || []).length,
                                })),
                                `analytics_export_${new Date().toISOString().slice(0, 10)}.csv`
                            );
                            if (!exported) {
                                window.alert('CSV export failed. Please retry or check browser download settings.');
                            }
                        }}
                        className="bg-white border border-slate-200 px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-widest hover:bg-slate-50 transition-all flex items-center gap-2 shadow-sm"
                    >
                        <Download size={14} /> Export Data
                    </button>
                </div>
            </div>

            {/* Financial Overview */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {analyticsDisplaySettings.showTotalRevenue && (
                    <div className="bg-slate-900 p-8 rounded-[40px] text-white shadow-2xl border-b-8 border-b-teal-500">
                        <div className="flex justify-between items-center mb-4">
                            <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Revenue</div>
                            <Banknote size={24} className="text-teal-400" />
                        </div>
                        <div className="text-4xl font-black tracking-tighter">LKR {totalRevenue.toLocaleString()}</div>
                        <div className="mt-4 text-[10px] font-bold text-slate-500 uppercase tracking-widest">Gross earnings from all visits</div>
                    </div>
                )}
                {analyticsDisplaySettings.showTotalProfit && (
                    <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm border-b-8 border-b-blue-500">
                        <div className="flex justify-between items-center mb-4">
                            <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">Total Profit</div>
                            <TrendingUp size={24} className="text-blue-500" />
                        </div>
                        <div className="text-4xl font-black tracking-tighter text-slate-800">LKR {totalProfit.toLocaleString()}</div>
                        <div className="mt-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Net margin after drug costs</div>
                    </div>
                )}
                {analyticsDisplaySettings.showPatientVolume && (
                    <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm border-b-8 border-b-orange-500">
                        <div className="flex justify-between items-center mb-4">
                            <div className="text-[10px] font-black uppercase tracking-widest text-slate-400">Patient Volume</div>
                            <Users size={24} className="text-orange-500" />
                        </div>
                        <div className="text-4xl font-black tracking-tighter text-slate-800">{totalVisits}</div>
                        <div className="mt-4 text-[10px] font-bold text-slate-400 uppercase tracking-widest">Total encounters recorded</div>
                    </div>
                )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                {/* Clinical Trends */}
                {analyticsDisplaySettings.showClinicalImpressions && (
                    <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
                        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2">
                            <Activity size={16} className="text-teal-600" /> Top Clinical Impressions
                        </h3>
                        <div className="h-80">
                            <ResponsiveContainer width="100%" height="100%">
                                <BarChart data={diagnosisData} layout="vertical" margin={{ left: 40 }}>
                                    <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#f1f5f9" />
                                    <XAxis type="number" hide />
                                    <YAxis dataKey="name" type="category" width={100} tick={{ fontSize: 10, fontWeight: 800, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                    <Tooltip cursor={{ fill: '#f8fafc' }} contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
                                    <Bar dataKey="value" fill="#0d9488" radius={[0, 10, 10, 0]} barSize={30} />
                                </BarChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                )}

                {/* Patient Volume Trend */}
                {analyticsDisplaySettings.showVisitVolumeTrend && (
                    <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
                        <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2">
                            <TrendingUp size={16} className="text-blue-600" /> Visit Volume (Last 7 Days)
                        </h3>
                        <div className="h-80">
                            <ResponsiveContainer width="100%" height="100%">
                                <LineChart data={volumeData}>
                                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                                    <XAxis dataKey="date" tick={{ fontSize: 10, fontWeight: 800, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                    <YAxis tick={{ fontSize: 10, fontWeight: 800, fill: '#64748b' }} axisLine={false} tickLine={false} />
                                    <Tooltip contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgb(0 0 0 / 0.1)' }} />
                                    <Line type="monotone" dataKey="count" stroke="#3b82f6" strokeWidth={4} dot={{ r: 6, fill: '#3b82f6', strokeWidth: 2, stroke: '#fff' }} activeDot={{ r: 8 }} />
                                </LineChart>
                            </ResponsiveContainer>
                        </div>
                    </div>
                )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
                {/* Health Risks */}
                {analyticsDisplaySettings.showPopulationHealthRisks && (
                    <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm lg:col-span-2">
                        <div className="flex justify-between items-center mb-8">
                            <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest flex items-center gap-2">
                                <AlertCircle size={16} className="text-red-600" /> Population Health Risks
                            </h3>
                            <div className="flex gap-4 text-[10px] font-black uppercase tracking-widest">
                                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-red-500"></span> High BP</span>
                                <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-teal-500"></span> Normal</span>
                            </div>
                        </div>
                        <div className="flex flex-col md:flex-row items-center gap-8">
                            <div className="h-48 w-48">
                                <ResponsiveContainer width="100%" height="100%">
                                    <PieChart>
                                        <Pie data={healthData} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={5} dataKey="value">
                                            {healthData.map((entry, index) => (
                                                <Cell key={`cell-${index}`} fill={entry.color} />
                                            ))}
                                        </Pie>
                                        <Tooltip />
                                    </PieChart>
                                </ResponsiveContainer>
                            </div>
                            <div className="flex-1 grid grid-cols-2 gap-4 w-full">
                                <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100">
                                    <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">High BP Alerts</div>
                                    <div className="text-2xl font-black text-red-600">{abnormalBP}</div>
                                    <div className="text-[10px] font-bold text-slate-400 mt-1">Patients with Systolic {'>'} 140</div>
                                </div>
                                <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100">
                                    <div className="text-[9px] font-black text-slate-400 uppercase tracking-widest mb-1">BMI Concerns</div>
                                    <div className="text-2xl font-black text-orange-600">{abnormalBMI}</div>
                                    <div className="text-[10px] font-bold text-slate-400 mt-1">Patients with BMI {'>'} 25</div>
                                </div>
                            </div>
                        </div>
                    </div>
                )}

                {/* Stock Alerts */}
                <div className="bg-white p-8 rounded-[40px] border border-slate-200 shadow-sm">
                    <h3 className="text-xs font-black text-slate-400 uppercase tracking-widest mb-8 flex items-center gap-2">
                        <Package size={16} className="text-teal-600" /> Inventory Alerts
                    </h3>
                    <div className="space-y-4">
                        {analyticsDisplaySettings.showLowStockItems && (
                            <div className={`p-6 rounded-3xl border ${lowStockCount > 0 ? 'bg-red-50 border-red-100' : 'bg-teal-50 border-teal-100'}`}>
                                <div className="flex justify-between items-center">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-slate-500">Low Stock Batches</div>
                                    <AlertCircle size={18} className={lowStockCount > 0 ? 'text-red-500' : 'text-teal-500'} />
                                </div>
                                <div className={`text-3xl font-black mt-2 ${lowStockCount > 0 ? 'text-red-600' : 'text-teal-600'}`}>{lowStockCount}</div>
                                <p className="text-[10px] font-bold text-slate-400 mt-1">Batches with less than 50 units</p>
                            </div>
                        )}
                        {analyticsDisplaySettings.showExpiredBatches && (
                            <div className={`p-6 rounded-3xl border ${expiredCount > 0 ? 'bg-red-50 border-red-100' : 'bg-teal-50 border-teal-100'}`}>
                                <div className="flex justify-between items-center">
                                    <div className="text-[10px] font-black uppercase tracking-widest text-slate-500">Expired Batches</div>
                                    <AlertCircle size={18} className={expiredCount > 0 ? 'text-red-500' : 'text-teal-500'} />
                                </div>
                                <div className={`text-3xl font-black mt-2 ${expiredCount > 0 ? 'text-red-600' : 'text-teal-600'}`}>{expiredCount}</div>
                                <p className="text-[10px] font-bold text-slate-400 mt-1">Drugs past their expiry date</p>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};
