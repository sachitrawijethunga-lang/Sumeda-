import React from 'react';
import { AdminConfig as AdminConfigType, Medication } from '../types';
import { Settings, Eye, Printer, ClipboardCheck, Activity, Pill, FlaskConical, Stethoscope, User, Key, Clock, Shield } from 'lucide-react';
import { AutocompleteCatalogManager as CatalogManager } from './AutocompleteCatalogManager';
import { DrugGroupsConfig } from './DrugGroupsConfig';
import { StaffCodeManager } from './StaffCodeManager';
import { StaffAccessManager } from './StaffAccessManager';
import { PatientAccessManager } from './PatientAccessManager';
import { DiscrepancyApprovalManager } from './DiscrepancyApprovalManager';
import { AdminFormularyManager } from './AdminFormularyManager';
import { VoidedPatientsManager } from './VoidedPatientsManager';
import { applyVisibleVitalsDependencyRules } from '../lib/admin-config.ts';

interface AdminConfigProps {
    config: AdminConfigType;
    onSave: (config: AdminConfigType) => Promise<void> | void;
    drugStocks: Medication[];
    doctors: string[];
    isAdmin: boolean;
    canReadConfig: boolean;
}

interface ConfigSectionProps {
    title: string;
    icon: React.ComponentType<{ size?: number; className?: string }>;
    children: React.ReactNode;
}

interface ToggleItemProps {
    label: string;
    active: boolean;
    onClick: () => Promise<void> | void;
}

const ConfigSection: React.FC<ConfigSectionProps> = ({ title, icon: Icon, children }) => (
    <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
        <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
            <Icon size={18} className="text-teal-600" /> {title}
        </h3>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {children}
        </div>
    </div>
);

const ToggleItem: React.FC<ToggleItemProps> = ({ label, active, onClick }) => (
    <button
        type="button"
        onClick={async (e) => {
            e.preventDefault();
            await onClick();
        }}
        className={`flex items-center justify-between p-4 rounded-2xl border-2 transition-all ${active ? 'border-teal-500 bg-teal-50/30 text-teal-900' : 'border-slate-100 text-slate-400 hover:border-slate-200'}`}
    >
        <span className="text-sm font-semibold">{label}</span>
        <div className={`w-10 h-5 rounded-full relative transition-all ${active ? 'bg-teal-500' : 'bg-slate-200'}`}>
            <div className={`absolute top-1 w-3 h-3 bg-white rounded-full transition-all ${active ? 'right-1' : 'left-1'}`} />
        </div>
    </button>
);

export const AdminConfig: React.FC<AdminConfigProps> = ({ config: initialConfig, onSave, drugStocks, doctors, isAdmin, canReadConfig }) => {
    const [config, setConfig] = React.useState<AdminConfigType>(initialConfig);
    const [isSaving, setIsSaving] = React.useState(false);

    React.useEffect(() => {
        setConfig(initialConfig);
    }, [initialConfig]);

    const analyticsDisplaySettings = {
        showTotalRevenue: true,
        showTotalProfit: true,
        showPatientVolume: true,
        showClinicalImpressions: true,
        showVisitVolumeTrend: true,
        showPopulationHealthRisks: true,
        showLowStockItems: true,
        showExpiredBatches: true,
        showTotalInventoryValue: true,
        ...(config.analyticsDisplaySettings || {})
    };

    const discrepancySettings = {
        autoRestrictAccess: false,
        requireAdminApprovalForIdentityMismatch: true,
        allowApproveWithRestriction: true,
        ...(config.discrepancySettings || {})
    };

    const queueSettings = {
        consultationMinutes: 12,
        lateGraceMinutes: 15,
        ...(config.queueSettings || {})
    };

    const hasUnsavedChanges = JSON.stringify(config) !== JSON.stringify(initialConfig);

    const saveConfig = (nextConfig: AdminConfigType) => {
        setConfig(nextConfig);
    };

    const persistConfig = async () => {
        if (!hasUnsavedChanges) return;
        const mainScrollContainer = document.querySelector('main.overflow-auto') as HTMLElement | null;
        const previousContainerScrollTop = mainScrollContainer?.scrollTop ?? 0;

        setIsSaving(true);
        try {
            await onSave(config);
        } finally {
            setIsSaving(false);
        }

        if (mainScrollContainer) {
            requestAnimationFrame(() => {
                mainScrollContainer.scrollTop = previousContainerScrollTop;
            });
        }
    };

    const discardChanges = () => {
        setConfig(initialConfig);
    };

    const handleToggleVitals = async (field: keyof AdminConfigType['visibleVitals']) => {
        const nextVisibleVitals = applyVisibleVitalsDependencyRules({
            ...config.visibleVitals,
            [field]: !config.visibleVitals[field]
        });

        await saveConfig({
            ...config,
            visibleVitals: nextVisibleVitals
        });
    };

    const handleToggleClerking = async (field: keyof AdminConfigType['visibleClerkingFields']) => {
        await saveConfig({
            ...config,
            visibleClerkingFields: {
                ...config.visibleClerkingFields,
                [field]: !config.visibleClerkingFields[field]
            }
        });
    };

    const handleTogglePrint = async (field: keyof AdminConfigType['printSettings']) => {
        await saveConfig({
            ...config,
            printSettings: {
                ...config.printSettings,
                [field]: !config.printSettings[field]
            }
        });
    };

    const handleToggleCertificate = async (field: keyof AdminConfigType['certificateSettings']) => {
        await saveConfig({
            ...config,
            certificateSettings: {
                ...config.certificateSettings,
                [field]: !config.certificateSettings[field]
            }
        });
    };

    const handleToggleReferral = async (field: keyof AdminConfigType['referralSettings']) => {
        await saveConfig({
            ...config,
            referralSettings: {
                ...config.referralSettings,
                [field]: !config.referralSettings[field]
            }
        });
    };

    const handleTogglePortal = async (field: keyof AdminConfigType['portalSettings']) => {
        await saveConfig({
            ...config,
            portalSettings: {
                ...config.portalSettings,
                [field]: !config.portalSettings[field]
            }
        });
    };

    const handleToggleAnalyticsDisplay = async (field: keyof AdminConfigType['analyticsDisplaySettings']) => {
        await saveConfig({
            ...config,
            analyticsDisplaySettings: {
                ...analyticsDisplaySettings,
                [field]: !analyticsDisplaySettings[field]
            }
        });
    };

    return (
        <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500">
            <div className="flex items-center gap-4 mb-8">
                <div className="bg-slate-900 text-white p-3 rounded-2xl shadow-xl">
                    <Settings size={32} />
                </div>
                <div>
                    <h2 className="text-3xl font-black tracking-tight text-slate-800">System Configuration</h2>
                    <p className="text-slate-500 font-medium">Customize clinical workflows and documentation standards.</p>
                </div>
            </div>

            <div className="sticky top-3 z-20 flex flex-col gap-3 rounded-3xl border border-slate-200 bg-white/95 p-4 shadow-sm backdrop-blur sm:flex-row sm:items-center sm:justify-between">
                <div>
                    <div className="text-sm font-semibold text-slate-900">Configuration changes stay local until you save.</div>
                    <div className="text-sm text-slate-500">
                        {hasUnsavedChanges ? 'You have unsaved updates ready to apply.' : 'No pending changes.'}
                    </div>
                </div>
                <div className="flex flex-col gap-3 sm:flex-row">
                    <button type="button" onClick={discardChanges} disabled={!hasUnsavedChanges || isSaving} className="btn-secondary">
                        Discard changes
                    </button>
                    <button type="button" onClick={() => void persistConfig()} disabled={!hasUnsavedChanges || isSaving} className="btn-primary">
                        {isSaving ? 'Saving...' : 'Save changes'}
                    </button>
                </div>
            </div>

            <ConfigSection title="Visible Vital Signs (Nurse Triage)" icon={Activity}>
                <ToggleItem label="Height" active={config.visibleVitals.height} onClick={() => handleToggleVitals('height')} />
                <ToggleItem label="Weight" active={config.visibleVitals.weight} onClick={() => handleToggleVitals('weight')} />
                <ToggleItem label="BMI" active={config.visibleVitals.bmi} onClick={() => handleToggleVitals('bmi')} />
                <ToggleItem label="Temperature" active={config.visibleVitals.temp} onClick={() => handleToggleVitals('temp')} />
                <ToggleItem label="Systolic BP" active={config.visibleVitals.systolicBP} onClick={() => handleToggleVitals('systolicBP')} />
                <ToggleItem label="Diastolic BP" active={config.visibleVitals.diastolicBP} onClick={() => handleToggleVitals('diastolicBP')} />
                <ToggleItem label="Heart Rate" active={config.visibleVitals.heartRate} onClick={() => handleToggleVitals('heartRate')} />
                <ToggleItem label="SpO2" active={config.visibleVitals.spo2} onClick={() => handleToggleVitals('spo2')} />
                <ToggleItem label="Resp Rate" active={config.visibleVitals.respiratoryRate} onClick={() => handleToggleVitals('respiratoryRate')} />
                <ToggleItem label="Vision" active={config.visibleVitals.vision} onClick={() => handleToggleVitals('vision')} />
            </ConfigSection>

            <ConfigSection title="Clinical Clerking Fields (Doctor)" icon={ClipboardCheck}>
                <ToggleItem label="Presenting Complaints" active={config.visibleClerkingFields.presentingComplaints} onClick={() => handleToggleClerking('presentingComplaints')} />
                <ToggleItem label="Social/Lifestyle History" active={config.visibleClerkingFields.socialLifestyleHistory} onClick={() => handleToggleClerking('socialLifestyleHistory')} />
                <ToggleItem label="Physical Examination" active={config.visibleClerkingFields.physicalExam} onClick={() => handleToggleClerking('physicalExam')} />
                <ToggleItem label="Mental Health Modules" active={config.visibleClerkingFields.mentalHealth} onClick={() => handleToggleClerking('mentalHealth')} />
            </ConfigSection>

            <ConfigSection title="Printable Report Elements" icon={Printer}>
                <ToggleItem label="Show Clinic Header" active={config.printSettings.showClinicHeader} onClick={() => handleTogglePrint('showClinicHeader')} />
                <ToggleItem label="Show Patient Info" active={config.printSettings.showPatientInfo} onClick={() => handleTogglePrint('showPatientInfo')} />
                <ToggleItem label="Show Vitals" active={config.printSettings.showVitals} onClick={() => handleTogglePrint('showVitals')} />
                <ToggleItem label="Show Medical History" active={config.printSettings.showHistory} onClick={() => handleTogglePrint('showHistory')} />
                <ToggleItem label="Show Physical Exam" active={config.printSettings.showExam} onClick={() => handleTogglePrint('showExam')} />
                <ToggleItem label="Show Mental Health" active={config.printSettings.showMentalHealth} onClick={() => handleTogglePrint('showMentalHealth')} />
                <ToggleItem label="Show Diagnosis" active={config.printSettings.showDiagnosis} onClick={() => handleTogglePrint('showDiagnosis')} />
                <ToggleItem label="Show Investigations" active={config.printSettings.showInvestigations} onClick={() => handleTogglePrint('showInvestigations')} />
                <ToggleItem label="Show Advice" active={config.printSettings.showAdvice} onClick={() => handleTogglePrint('showAdvice')} />
                <ToggleItem label="Show Summary" active={config.printSettings.showSummary} onClick={() => handleTogglePrint('showSummary')} />
                <ToggleItem label="Show Prescription" active={config.printSettings.showPrescription} onClick={() => handleTogglePrint('showPrescription')} />
                <ToggleItem label="Show Footer" active={config.printSettings.showFooter} onClick={() => handleTogglePrint('showFooter')} />
            </ConfigSection>

            <ConfigSection title="Medical Certificate Elements" icon={Printer}>
                <ToggleItem label="Show Diagnosis" active={config.certificateSettings.showDiagnosis} onClick={() => handleToggleCertificate('showDiagnosis')} />
                <ToggleItem label="Show Duration" active={config.certificateSettings.showDuration} onClick={() => handleToggleCertificate('showDuration')} />
                <ToggleItem label="Show Fit Status" active={config.certificateSettings.showFitStatus} onClick={() => handleToggleCertificate('showFitStatus')} />
                <ToggleItem label="Show Remarks" active={config.certificateSettings.showRemarks} onClick={() => handleToggleCertificate('showRemarks')} />
            </ConfigSection>

            <ConfigSection title="Specialist Referral Elements" icon={Printer}>
                <ToggleItem label="Show Clinical Summary" active={config.referralSettings.showClinicalSummary} onClick={() => handleToggleReferral('showClinicalSummary')} />
                <ToggleItem label="Show Reason" active={config.referralSettings.showReason} onClick={() => handleToggleReferral('showReason')} />
                <ToggleItem label="Show Specialty" active={config.referralSettings.showSpecialty} onClick={() => handleToggleReferral('showSpecialty')} />
            </ConfigSection>

            <ConfigSection title="Investigation Catalog Management" icon={FlaskConical}>
                <CatalogManager 
                    key="investigations-catalog"
                    title="Investigations"
                    items={config.investigationCatalog}
                    onAdd={(item) => saveConfig({ ...config, investigationCatalog: [...config.investigationCatalog, item] })}
                    onRemove={(item) => saveConfig({ ...config, investigationCatalog: config.investigationCatalog.filter(i => i !== item) })}
                    placeholder="Add new investigation..."
                    searchEndpoint="/api/openmrs/concepts/tests/search"
                />
            </ConfigSection>

            <ConfigSection title="Diagnosis Catalog Management" icon={Stethoscope}>
                <CatalogManager 
                    key="diagnoses-catalog"
                    title="Diagnoses"
                    items={config.diagnosisCatalog}
                    onAdd={(item) => saveConfig({ ...config, diagnosisCatalog: [...config.diagnosisCatalog, item] })}
                    onRemove={(item) => saveConfig({ ...config, diagnosisCatalog: config.diagnosisCatalog.filter(i => i !== item) })}
                    placeholder="Add new diagnosis..."
                    searchEndpoint="/api/openmrs/concepts/diagnoses/search"
                />
            </ConfigSection>

            <ConfigSection title="Allergy Catalog Management" icon={Activity}>
                <CatalogManager 
                    key="allergies-catalog"
                    title="Allergies"
                    items={config.allergyCatalog}
                    onAdd={(item) => saveConfig({ ...config, allergyCatalog: [...config.allergyCatalog, item] })}
                    onRemove={(item) => saveConfig({ ...config, allergyCatalog: config.allergyCatalog.filter(i => i !== item) })}
                    placeholder="Add new allergy..."
                    searchEndpoint="/api/openmrs/concepts/allergies/search"
                />
            </ConfigSection>

            <ConfigSection title="Vitals Thresholds" icon={Activity}>
                {Object.entries(config.vitalsThresholds || {}).map(([key, value]) => (
                    <div key={key} className="flex flex-col gap-2 p-4 border border-slate-100 rounded-2xl bg-slate-50/30">
                        <span className="text-xs font-semibold text-slate-500">{key.replace(/([A-Z])/g, ' $1')}</span>
                        <input 
                            type="number" 
                            min="0"
                            step="0.1"
                            className="field-input px-3 py-2 font-semibold"
                            value={value}
                            onChange={(e) => {
                                saveConfig({
                                    ...config,
                                    vitalsThresholds: {
                                        ...config.vitalsThresholds,
                                        [key]: parseFloat(e.target.value) || 0
                                    }
                                });
                            }}
                        />
                    </div>
                ))}
            </ConfigSection>

            <ConfigSection title="Family History Catalog Management" icon={Activity}>
                <CatalogManager 
                    key="family-history-catalog"
                    title="Family History"
                    items={config.familyHistoryCatalog}
                    onAdd={(item) => saveConfig({ ...config, familyHistoryCatalog: [...config.familyHistoryCatalog, item] })}
                    onRemove={(item) => saveConfig({ ...config, familyHistoryCatalog: config.familyHistoryCatalog.filter(i => i !== item) })}
                    placeholder="Add new family history item..."
                    searchEndpoint="/api/openmrs/concepts/diagnoses/search"
                />
            </ConfigSection>

            <ConfigSection title="Chronic Conditions Catalog Management" icon={Activity}>
                <CatalogManager 
                    key="chronic-conditions-catalog"
                    title="Chronic Conditions"
                    items={config.chronicConditionsCatalog}
                    onAdd={(item) => saveConfig({ ...config, chronicConditionsCatalog: [...config.chronicConditionsCatalog, item] })}
                    onRemove={(item) => saveConfig({ ...config, chronicConditionsCatalog: config.chronicConditionsCatalog.filter(i => i !== item) })}
                    placeholder="Add new chronic condition..."
                    searchEndpoint="/api/openmrs/concepts/diagnoses/search"
                />
            </ConfigSection>

            <ConfigSection title="Registration Settings" icon={Settings}>
                <ToggleItem 
                    label="Enable Existing Reg No" 
                    active={config.enableExistingRegNo} 
                    onClick={() => saveConfig({ ...config, enableExistingRegNo: !config.enableExistingRegNo })} 
                />
            </ConfigSection>

            {canReadConfig ? (
                <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                    <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                        <Key size={18} className="text-teal-600" /> Staff Registration Codes (Server-Side Managed)
                    </h3>
                    {isAdmin ? <StaffCodeManager /> : <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-500">Staff registration code management is available to administrators only.</div>}
                </div>
            ) : null}

            {canReadConfig ? (
                <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                    <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                        <User size={18} className="text-teal-600" /> Staff Access Control
                    </h3>
                    {isAdmin ? <StaffAccessManager /> : <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-500">Staff access control is available to administrators only.</div>}
                </div>
            ) : null}

            {canReadConfig ? (
                <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                    <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                        <User size={18} className="text-teal-600" /> Patient Portal Access Control
                    </h3>
                    {isAdmin ? <PatientAccessManager /> : <div className="rounded-2xl border border-slate-100 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-500">Patient access control is available to administrators only.</div>}
                </div>
            ) : null}

            <ConfigSection title="Patient Portal & Online Services" icon={Settings}>
                <ToggleItem label="Enable Patient Portal" active={config.portalSettings.enabled} onClick={() => handleTogglePortal('enabled')} />
                <ToggleItem label="Show Appointments Section" active={config.portalSettings.showAppointments} onClick={() => handleTogglePortal('showAppointments')} />
                <ToggleItem label="Allow Online Appointment Requests" active={config.portalSettings.allowAppointmentRequests} onClick={() => handleTogglePortal('allowAppointmentRequests')} />
                <ToggleItem label="Show Vital Signs Trends" active={config.portalSettings.showVitalsTrends} onClick={() => handleTogglePortal('showVitalsTrends')} />
                <ToggleItem label="Show Prescriptions" active={config.portalSettings.showPrescriptions} onClick={() => handleTogglePortal('showPrescriptions')} />
                <ToggleItem label="Show Medical Documents" active={config.portalSettings.showDocuments} onClick={() => handleTogglePortal('showDocuments')} />
            </ConfigSection>

            <ConfigSection title="Identity Discrepancy Policies" icon={User}>
                <ToggleItem
                    label="Require Admin Approval for Mismatch"
                    active={discrepancySettings.requireAdminApprovalForIdentityMismatch}
                    onClick={() => saveConfig({
                        ...config,
                        discrepancySettings: {
                            ...discrepancySettings,
                            requireAdminApprovalForIdentityMismatch: !discrepancySettings.requireAdminApprovalForIdentityMismatch,
                        }
                    })}
                />
                <ToggleItem
                    label="Auto Restrict Until Review"
                    active={discrepancySettings.autoRestrictAccess}
                    onClick={() => saveConfig({
                        ...config,
                        discrepancySettings: {
                            ...discrepancySettings,
                            autoRestrictAccess: !discrepancySettings.autoRestrictAccess,
                        }
                    })}
                />
                <ToggleItem
                    label="Allow Approve with Restriction"
                    active={discrepancySettings.allowApproveWithRestriction}
                    onClick={() => saveConfig({
                        ...config,
                        discrepancySettings: {
                            ...discrepancySettings,
                            allowApproveWithRestriction: !discrepancySettings.allowApproveWithRestriction,
                        }
                    })}
                />
            </ConfigSection>

            <ConfigSection title="Queue Policy Settings" icon={Clock}>
                <div className="flex flex-col gap-2 p-4 border border-slate-100 rounded-2xl bg-slate-50/30">
                    <span className="text-xs font-semibold text-slate-500">Consultation Minutes per Patient</span>
                    <input
                        type="number"
                        min="3"
                        max="120"
                        className="field-input px-3 py-2 font-semibold"
                        value={queueSettings.consultationMinutes}
                        onChange={(e) => {
                            saveConfig({
                                ...config,
                                queueSettings: {
                                    ...queueSettings,
                                    consultationMinutes: Math.max(3, Math.min(120, parseInt(e.target.value || '12', 10) || 12)),
                                }
                            });
                        }}
                    />
                </div>
                <div className="flex flex-col gap-2 p-4 border border-slate-100 rounded-2xl bg-slate-50/30">
                    <span className="text-xs font-semibold text-slate-500">Late Arrival Grace (Minutes)</span>
                    <input
                        type="number"
                        min="0"
                        max="180"
                        className="field-input px-3 py-2 font-semibold"
                        value={queueSettings.lateGraceMinutes}
                        onChange={(e) => {
                            saveConfig({
                                ...config,
                                queueSettings: {
                                    ...queueSettings,
                                    lateGraceMinutes: Math.max(0, Math.min(180, parseInt(e.target.value || '15', 10) || 15)),
                                }
                            });
                        }}
                    />
                </div>
            </ConfigSection>

            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                    <Shield size={18} className="text-teal-600" /> Patient Identity Review Queue
                </h3>
                <DiscrepancyApprovalManager />
            </div>

            {isAdmin ? (
                <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                    <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                        <Shield size={18} className="text-teal-600" /> Voided Patient Records
                    </h3>
                    <VoidedPatientsManager />
                </div>
            ) : null}

            <ConfigSection title="Analytics Display Settings" icon={Eye}>
                <ToggleItem label="Show Total Revenue" active={analyticsDisplaySettings.showTotalRevenue} onClick={() => handleToggleAnalyticsDisplay('showTotalRevenue')} />
                <ToggleItem label="Show Total Profit" active={analyticsDisplaySettings.showTotalProfit} onClick={() => handleToggleAnalyticsDisplay('showTotalProfit')} />
                <ToggleItem label="Show Patient Volume" active={analyticsDisplaySettings.showPatientVolume} onClick={() => handleToggleAnalyticsDisplay('showPatientVolume')} />
                <ToggleItem label="Show Clinical Impressions" active={analyticsDisplaySettings.showClinicalImpressions} onClick={() => handleToggleAnalyticsDisplay('showClinicalImpressions')} />
                <ToggleItem label="Show Visit Volume Trend" active={analyticsDisplaySettings.showVisitVolumeTrend} onClick={() => handleToggleAnalyticsDisplay('showVisitVolumeTrend')} />
                <ToggleItem label="Show Population Health Risks" active={analyticsDisplaySettings.showPopulationHealthRisks} onClick={() => handleToggleAnalyticsDisplay('showPopulationHealthRisks')} />
                <ToggleItem label="Show Low Stock Items" active={analyticsDisplaySettings.showLowStockItems} onClick={() => handleToggleAnalyticsDisplay('showLowStockItems')} />
                <ToggleItem label="Show Expired Batches" active={analyticsDisplaySettings.showExpiredBatches} onClick={() => handleToggleAnalyticsDisplay('showExpiredBatches')} />
            </ConfigSection>

            <ConfigSection title="Standard Doctor Charges" icon={Settings}>
                {doctors.map((doctor) => (
                    <div key={doctor} className="flex flex-col gap-2 p-4 border border-slate-100 rounded-2xl bg-slate-50/30">
                        <span className="text-xs font-semibold text-slate-500">{doctor}</span>
                        <div className="flex items-center gap-2">
                            <span className="text-xs font-bold text-slate-400">LKR</span>
                            <input 
                                type="number" 
                                className="field-input px-3 py-2 font-semibold"
                                value={config.doctorCharges?.[doctor] || 0}
                                onChange={(e) => {
                                    saveConfig({
                                        ...config,
                                        doctorCharges: {
                                            ...config.doctorCharges,
                                            [doctor]: parseInt(e.target.value) || 0
                                        }
                                    });
                                }}
                            />
                        </div>
                    </div>
                ))}
            </ConfigSection>

            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                    <Pill size={18} className="text-teal-600" /> Drug Groups (Prescription Templates)
                </h3>
                <DrugGroupsConfig config={config} onSave={saveConfig} drugStocks={drugStocks} />
            </div>

            <div className="bg-white p-8 rounded-[40px] shadow-sm border border-slate-100">
                <h3 className="mb-8 flex items-center gap-2 border-b border-slate-50 pb-4 text-sm font-semibold text-slate-600">
                    <Pill size={18} className="text-teal-600" /> Local Pharmacy Formulary (Master Catalog Filter)
                </h3>
                <AdminFormularyManager />
            </div>
        </div>
    );
};
