
import React, { useState, useMemo } from 'react';
import { Patient, Visit, VisitStatus, MedicalCertificate, MedicalReferral, AdminConfig } from '../types';
import { FileText, ShieldAlert, Search, Eye, Printer, Calendar, User, Plus, CheckCircle2, X } from 'lucide-react';
import { PrintableReport } from './PrintableReport';

interface CertificatesReferralsProps {
    patients: Patient[];
    visits: Visit[];
    config: AdminConfig;
    currentDoctorName?: string;
    onIssueQuickDoc: (patientId: string, doc: { type: 'certificate' | 'referral', data: any }) => void;
}

export const CertificatesReferrals: React.FC<CertificatesReferralsProps> = ({ patients, visits, config, currentDoctorName, onIssueQuickDoc }) => {
    const [activeTab, setActiveTab] = useState<'quick' | 'certificates' | 'referrals'>('quick');
    const [searchTerm, setSearchTerm] = useState('');
    const [selectedDoc, setSelectedDoc] = useState<{ visit: Visit, patient: Patient, type: 'certificate' | 'referral' } | null>(null);

    // Quick Doc State
    const [quickPatientSearch, setQuickPatientSearch] = useState('');
    const [selectedQuickPatient, setSelectedQuickPatient] = useState<Patient | null>(null);
    const [quickDocType, setQuickDocType] = useState<'certificate' | 'referral' | null>(null);
    const [quickPreviewDoc, setQuickPreviewDoc] = useState<{ visit: Visit, patient: Patient, type: 'certificate' | 'referral' } | null>(null);

    // Form States
    const [certData, setCertData] = useState({
        examinationDate: new Date().toISOString().split('T')[0],
        startDate: new Date().toISOString().split('T')[0],
        endDate: new Date().toISOString().split('T')[0],
        diagnosis: '',
        isFit: false,
        remarks: ''
    });

    const [refData, setRefData] = useState({
        salutation: 'Dear colleague',
        referredTo: '',
        referredDoctorName: '',
        specialty: '',
        facility: '',
        urgency: 'Routine' as 'Routine' | 'Urgent',
        clinicalSummary: '',
        reasonForReferral: ''
    });
    const resolvedDoctorName = (currentDoctorName || '').trim() || 'Medical Physician';

    const filteredQuickPatients = useMemo(() => {
        if (!quickPatientSearch) return [];
        return patients.filter(p => 
            p.fullName.toLowerCase().includes(quickPatientSearch.toLowerCase()) ||
            p.patientNumber.toLowerCase().includes(quickPatientSearch.toLowerCase()) ||
            p.nic.toLowerCase().includes(quickPatientSearch.toLowerCase())
        ).slice(0, 5);
    }, [patients, quickPatientSearch]);

    const handleIssue = () => {
        if (!selectedQuickPatient) return;
        
        if (quickDocType === 'certificate') {
            onIssueQuickDoc(selectedQuickPatient.id, {
                type: 'certificate',
                data: {
                    id: Date.now().toString(),
                    patientId: selectedQuickPatient.id,
                    patientName: selectedQuickPatient.fullName,
                    date: new Date().toISOString(),
                    examinationDate: certData.examinationDate,
                    diagnosis: certData.diagnosis,
                    startDate: certData.startDate,
                    endDate: certData.endDate,
                    isFit: certData.isFit,
                    remarks: certData.remarks,
                    doctorName: resolvedDoctorName
                }
            });
        } else if (quickDocType === 'referral') {
            onIssueQuickDoc(selectedQuickPatient.id, {
                type: 'referral',
                data: {
                    id: Date.now().toString(),
                    patientId: selectedQuickPatient.id,
                    patientName: selectedQuickPatient.fullName,
                    date: new Date().toISOString(),
                    salutation: refData.salutation,
                    referredTo: refData.referredTo,
                    referredDoctorName: refData.referredDoctorName,
                    specialty: refData.specialty,
                    facility: refData.facility,
                    urgency: refData.urgency,
                    clinicalSummary: refData.clinicalSummary,
                    reasonForReferral: refData.reasonForReferral,
                    doctorName: resolvedDoctorName
                }
            });
        }
        
        // Reset
        setSelectedQuickPatient(null);
        setQuickDocType(null);
        setQuickPatientSearch('');
        setActiveTab('certificates'); // Switch to view history
    };

    const handleQuickPreview = () => {
        if (!selectedQuickPatient || !quickDocType) return;

        const now = new Date().toISOString();
        const previewVisit: Visit = {
            id: `preview-${Date.now()}`,
            patientId: selectedQuickPatient.id,
            date: now,
            visitType: 'Quick Document Preview',
            status: visits.find(v => v.patientId === selectedQuickPatient.id)?.status || VisitStatus.DOCTOR_COMPLETED,
            assignedDoctorName: resolvedDoctorName,
            medicalCertificate: quickDocType === 'certificate' ? {
                id: `preview-cert-${Date.now()}`,
                patientId: selectedQuickPatient.id,
                patientName: selectedQuickPatient.fullName,
                date: now,
                examinationDate: certData.examinationDate,
                diagnosis: certData.diagnosis,
                startDate: certData.startDate,
                endDate: certData.endDate,
                isFit: certData.isFit,
                remarks: certData.remarks,
                doctorName: resolvedDoctorName
            } : undefined,
            medicalReferral: quickDocType === 'referral' ? {
                id: `preview-ref-${Date.now()}`,
                patientId: selectedQuickPatient.id,
                patientName: selectedQuickPatient.fullName,
                date: now,
                salutation: refData.salutation,
                referredTo: refData.referredTo,
                referredDoctorName: refData.referredDoctorName,
                specialty: refData.specialty,
                facility: refData.facility,
                urgency: refData.urgency,
                clinicalSummary: refData.clinicalSummary,
                reasonForReferral: refData.reasonForReferral,
                doctorName: resolvedDoctorName
            } : undefined,
        };

        setQuickPreviewDoc({
            visit: previewVisit,
            patient: selectedQuickPatient,
            type: quickDocType,
        });
    };

    const allCertificates = useMemo(() => {
        const certs: { visit: Visit, patient: Patient, cert: MedicalCertificate }[] = [];
        visits.forEach(v => {
            if (v.medicalCertificate) {
                const patient = patients.find(p => p.id === v.patientId);
                if (patient) certs.push({ visit: v, patient, cert: v.medicalCertificate });
            }
        });
        return certs.sort((a, b) => new Date(b.visit.date).getTime() - new Date(a.visit.date).getTime());
    }, [visits, patients]);

    const allReferrals = useMemo(() => {
        const refs: { visit: Visit, patient: Patient, referral: MedicalReferral }[] = [];
        visits.forEach(v => {
            if (v.medicalReferral) {
                const patient = patients.find(p => p.id === v.patientId);
                if (patient) refs.push({ visit: v, patient, referral: v.medicalReferral });
            }
        });
        return refs.sort((a, b) => new Date(b.visit.date).getTime() - new Date(a.visit.date).getTime());
    }, [visits, patients]);

    const filteredCertificates = allCertificates.filter(c => 
        c.patient.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        c.patient.patientNumber.toLowerCase().includes(searchTerm.toLowerCase())
    );

    const filteredReferrals = allReferrals.filter(r => 
        r.patient.fullName.toLowerCase().includes(searchTerm.toLowerCase()) ||
        r.patient.patientNumber.toLowerCase().includes(searchTerm.toLowerCase())
    );

    return (
        <div className="max-w-6xl mx-auto space-y-8 animate-in fade-in duration-500">
            <div className="flex flex-col gap-6 md:flex-row md:items-center md:justify-between">
                <div>
                    <h2 className="text-3xl font-black tracking-tight text-slate-800">Medical Documentation</h2>
                    <p className="text-slate-500 font-medium">Issue quick documents or review history.</p>
                </div>
                {activeTab !== 'quick' && (
                    <div className="relative w-full md:w-96">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input 
                            type="text" 
                            placeholder="Search history..." 
                            className="field-input w-full pl-12 pr-4 py-3 shadow-sm font-semibold"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>
                )}
            </div>

            <div className="flex w-full flex-wrap gap-2 rounded-2xl bg-slate-100 p-1 md:w-fit" role="tablist" aria-label="Medical documentation sections">
                <button 
                    type="button"
                    onClick={() => setActiveTab('quick')}
                    className={`flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold transition-all ${activeTab === 'quick' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    role="tab"
                    aria-selected={activeTab === 'quick'}
                >
                    <Plus size={16} /> Quick Documents
                </button>
                <button 
                    type="button"
                    onClick={() => setActiveTab('certificates')}
                    className={`flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold transition-all ${activeTab === 'certificates' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    role="tab"
                    aria-selected={activeTab === 'certificates'}
                >
                    <FileText size={16} /> Certificates ({filteredCertificates.length})
                </button>
                <button 
                    type="button"
                    onClick={() => setActiveTab('referrals')}
                    className={`flex items-center gap-2 rounded-xl px-6 py-2.5 text-sm font-semibold transition-all ${activeTab === 'referrals' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                    role="tab"
                    aria-selected={activeTab === 'referrals'}
                >
                    <ShieldAlert size={16} /> Referrals ({filteredReferrals.length})
                </button>
            </div>

            {activeTab === 'quick' ? (
                <div className="flex min-h-[600px] flex-col gap-8 rounded-[40px] border border-slate-100 bg-white p-6 shadow-xl lg:flex-row lg:p-8">
                    <div className="w-full space-y-8 lg:w-[340px] lg:border-r lg:border-slate-100 lg:pr-8">
                        <div className="flex items-center gap-4 mb-2">
                            <div className="bg-teal-50 p-3 rounded-2xl text-teal-600">
                                <FileText size={24} />
                            </div>
                            <div>
                                <h3 className="text-xl font-black tracking-tight text-slate-800">Quick Documents & Referrals</h3>
                                <p className="text-sm text-slate-500">Generate certificates or referral letters without opening a clinical encounter.</p>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <label className="field-label">Search & select patient</label>
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                <input 
                                    type="text" 
                                    placeholder="Name, ID, or Phone..." 
                                    className="field-input w-full pl-12 pr-4 py-4 text-sm font-semibold"
                                    value={quickPatientSearch}
                                    onChange={e => { setQuickPatientSearch(e.target.value); if(!e.target.value) setSelectedQuickPatient(null); }}
                                />
                                {filteredQuickPatients.length > 0 && !selectedQuickPatient && (
                                    <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 rounded-2xl shadow-2xl z-10 overflow-hidden">
                                        {filteredQuickPatients.map(p => (
                                            <button 
                                                type="button"
                                                key={p.id} 
                                                onClick={() => { setSelectedQuickPatient(p); setQuickPatientSearch(p.fullName); }}
                                                className="w-full p-4 text-left hover:bg-slate-50 flex items-center justify-between group transition-all"
                                            >
                                                <div>
                                                    <div className="text-sm font-black text-slate-800">{p.fullName}</div>
                                                    <div className="text-xs text-slate-400 font-medium">{p.patientNumber} | {p.nic}</div>
                                                </div>
                                                <Plus size={16} className="text-slate-200 group-hover:text-teal-600" />
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        </div>

                        {selectedQuickPatient && (
                            <div className="space-y-6 animate-in slide-in-from-left-4">
                                <div className="bg-slate-50 p-6 rounded-3xl border border-slate-100">
                                    <h4 className="app-kicker mb-3">Patient Summary</h4>
                                    <div className="space-y-1">
                                        <div className="text-sm font-black text-slate-800">{selectedQuickPatient.fullName}</div>
                                        <div className="text-xs text-slate-500 font-medium">
                                            <span className="font-black text-slate-800">ID:</span> {selectedQuickPatient.id}
                                        </div>
                                        <div className="text-xs text-slate-500 font-medium">
                                            <span className="font-black text-slate-800">Age/Sex:</span> {selectedQuickPatient.dob} / {selectedQuickPatient.sex}
                                        </div>
                                        <div className="text-xs text-slate-500 font-medium">
                                            <span className="font-black text-slate-800">Allergies:</span> {selectedQuickPatient.allergies.length > 0 ? selectedQuickPatient.allergies.join(', ') : 'None'}
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                                    <h4 className="app-kicker mb-3 flex items-center gap-2">
                                        <FileText size={14} /> Past Documents
                                    </h4>
                                    <div className="space-y-2">
                                        {visits.filter(v => v.patientId === selectedQuickPatient.id && (v.medicalCertificate || v.medicalReferral)).length > 0 ? (
                                            [...visits].filter(v => v.patientId === selectedQuickPatient.id && (v.medicalCertificate || v.medicalReferral))
                                                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                                                .slice(0, 3)
                                                .map(v => (
                                                    <div key={v.id} className="flex items-center justify-between rounded-xl bg-slate-50 p-2 text-xs font-medium text-slate-600">
                                                        <span>{v.medicalCertificate ? 'Certificate' : 'Referral'}</span>
                                                        <span>{new Date(v.date).toLocaleDateString('en-GB')}</span>
                                                    </div>
                                                ))
                                        ) : (
                                            <p className="text-xs italic text-slate-400">No past documents found.</p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-col gap-3">
                                    <button 
                                        type="button"
                                        onClick={() => setQuickDocType('certificate')}
                                        className={`w-full rounded-2xl border-2 py-4 text-sm font-semibold transition-all ${quickDocType === 'certificate' ? 'border-blue-600 bg-blue-600 text-white shadow-lg' : 'border-transparent bg-blue-50 text-blue-600 hover:bg-blue-100'}`}
                                    >
                                        + New Medical Certificate
                                    </button>
                                    <button 
                                        type="button"
                                        onClick={() => setQuickDocType('referral')}
                                        className={`w-full rounded-2xl border-2 py-4 text-sm font-semibold transition-all ${quickDocType === 'referral' ? 'border-purple-600 bg-purple-600 text-white shadow-lg' : 'border-transparent bg-purple-50 text-purple-600 hover:bg-purple-100'}`}
                                    >
                                        + New Referral Letter
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex flex-1 flex-col items-center justify-center">
                        {!selectedQuickPatient || !quickDocType ? (
                            <div className="text-center space-y-4 opacity-40">
                                <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto">
                                    <FileText size={32} className="text-slate-400" />
                                </div>
                                <p className="text-sm font-medium text-slate-500">Select a patient and document type to begin.</p>
                            </div>
                        ) : (
                            <div className="w-full h-full flex flex-col animate-in fade-in zoom-in-95">
                                <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
                                    <h4 className="text-base font-black tracking-tight text-blue-600">
                                        {quickDocType === 'certificate' ? 'Medical Certificate (Sick Leave)' : 'Referral Letter'}
                                    </h4>
                                    <button type="button" onClick={() => setQuickDocType(null)} className="btn-ghost px-2 py-2 text-slate-400 hover:bg-red-50 hover:text-red-500" aria-label="Close quick document form"><X size={20}/></button>
                                </div>

                                <div className="flex-1 overflow-y-auto space-y-6 pr-2 scrollbar-hide">
                                    {quickDocType === 'certificate' ? (
                                        <div className="space-y-6">
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                                <div className="space-y-2">
                                                    <label className="field-label">Examination date</label>
                                                    <input type="date" className="field-input w-full p-4 text-sm font-semibold" value={certData.examinationDate} onChange={e => setCertData({...certData, examinationDate: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="field-label">Start date</label>
                                                    <input type="date" className="field-input w-full p-4 text-sm font-semibold" value={certData.startDate} onChange={e => setCertData({...certData, startDate: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="field-label">End date</label>
                                                    <input type="date" className="field-input w-full p-4 text-sm font-semibold" value={certData.endDate} onChange={e => setCertData({...certData, endDate: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="field-label">Reason / Diagnosis</label>
                                                <input type="text" className="field-input w-full p-4 text-sm font-semibold" placeholder="e.g. Acute viral fever" value={certData.diagnosis} onChange={e => setCertData({...certData, diagnosis: e.target.value})} />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="field-label">Additional notes</label>
                                                <textarea className="field-input h-32 w-full p-4 text-sm font-medium" placeholder="e.g. No COVID Contact History" value={certData.remarks} onChange={e => setCertData({...certData, remarks: e.target.value})} />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-6">
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                                <div className="space-y-2">
                                                    <label className="field-label">Salutation</label>
                                                    <select className="field-input w-full appearance-none p-4 text-sm font-semibold" value={refData.salutation} onChange={e => setRefData({...refData, salutation: e.target.value})}>
                                                        <option>Dear colleague</option>
                                                        <option>Dear Sir</option>
                                                        <option>Dear Madam</option>
                                                        <option>Dear Sir/Madam</option>
                                                        <option>To whom it may concern</option>
                                                        <option>Dear Doctor</option>
                                                    </select>
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="field-label">Referred doctor name</label>
                                                    <input type="text" className="field-input w-full p-4 text-sm font-semibold" placeholder="e.g. Dr. John Doe" value={refData.referredDoctorName} onChange={e => setRefData({...refData, referredDoctorName: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                                                <div className="space-y-2">
                                                    <label className="field-label">To specialist / department</label>
                                                    <input type="text" className="field-input w-full p-4 text-sm font-semibold" placeholder="e.g. Cardiologist" value={refData.referredTo} onChange={e => setRefData({...refData, referredTo: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="field-label">To facility / hospital</label>
                                                    <input type="text" className="field-input w-full p-4 text-sm font-semibold" placeholder="e.g. General Hospital" value={refData.facility} onChange={e => setRefData({...refData, facility: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="field-label">Reason for referral</label>
                                                    <input type="text" className="field-input w-full p-4 text-sm font-semibold" placeholder="e.g. Acute chest pain" value={refData.reasonForReferral} onChange={e => setRefData({...refData, reasonForReferral: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="field-label">Urgency</label>
                                                <select className="field-input w-full appearance-none p-4 text-sm font-semibold" value={refData.urgency} onChange={e => setRefData({...refData, urgency: e.target.value as 'Routine' | 'Urgent'})}>
                                                    <option value="Routine">Routine</option>
                                                    <option value="Urgent">Urgent</option>
                                                </select>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="field-label">Clinical notes for specialist</label>
                                                <textarea className="field-input h-32 w-full p-4 text-sm font-medium" placeholder="e.g. ECG - ST Depressions (I, II, IV)" value={refData.clinicalSummary} onChange={e => setRefData({...refData, clinicalSummary: e.target.value})} />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="mt-8 flex flex-col gap-3 border-t border-slate-100 pt-6 sm:flex-row sm:justify-end">
                                    <button type="button" onClick={() => setQuickDocType(null)} className="btn-secondary">Cancel</button>
                                    <button type="button" onClick={handleQuickPreview} className="btn-secondary bg-slate-200 text-slate-700 hover:bg-slate-300">Preview & Print</button>
                                    <button type="button" onClick={handleIssue} className="btn-primary bg-blue-600 hover:bg-blue-700">Save to Record</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {activeTab === 'certificates' ? (
                        filteredCertificates.length > 0 ? (
                            filteredCertificates.map(({ visit, patient, cert }) => (
                                <div key={cert.id} className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl transition-all group">
                                    <div className="flex justify-between items-start mb-4">
                                        <div className="bg-blue-50 text-blue-600 p-3 rounded-2xl">
                                            <FileText size={24} />
                                        </div>
                                        <div className="text-right">
                                            <span className="block text-xs font-medium text-slate-400">{new Date(visit.date).toLocaleDateString('en-GB')}</span>
                                            <span className={cert.isFit ? 'badge-success' : 'badge-danger'}>
                                                {cert.isFit ? 'Fit' : 'Unfit'}
                                            </span>
                                        </div>
                                    </div>
                                    <h3 className="mb-1 truncate text-lg font-black tracking-tight text-slate-800">{patient.fullName}</h3>
                                    <div className="mb-4 flex items-center gap-2 text-xs font-medium text-slate-400">
                                        <User size={12} /> {patient.patientNumber}
                                        <span className="text-slate-200">|</span>
                                        <Calendar size={12} /> {cert.startDate} to {cert.endDate}
                                    </div>
                                    <div className="bg-slate-50 p-3 rounded-xl mb-6">
                                        <span className="mb-1 block text-xs font-medium text-slate-400">Diagnosis</span>
                                        <p className="text-xs font-bold text-slate-700 truncate">{cert.diagnosis}</p>
                                    </div>
                                    <button 
                                        type="button"
                                        onClick={() => setSelectedDoc({ visit, patient, type: 'certificate' })}
                                        className="btn-primary w-full justify-center bg-slate-900 hover:bg-black"
                                    >
                                        <Eye size={16} /> View & Reprint
                                    </button>
                                </div>
                            ))
                        ) : (
                            <div className="col-span-full py-20 text-center">
                                <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                                    <FileText size={32} />
                                </div>
                                <p className="text-slate-500 font-medium text-xs">No certificates found.</p>
                            </div>
                        )
                    ) : (
                        filteredReferrals.length > 0 ? (
                            filteredReferrals.map(({ visit, patient, referral }) => (
                                <div key={referral.id} className="bg-white p-6 rounded-[32px] border border-slate-100 shadow-sm hover:shadow-xl transition-all group">
                                    <div className="flex justify-between items-start mb-4">
                                        <div className="bg-teal-50 text-teal-600 p-3 rounded-2xl">
                                            <ShieldAlert size={24} />
                                        </div>
                                        <div className="text-right">
                                            <span className="block text-xs font-medium text-slate-400">{new Date(visit.date).toLocaleDateString('en-GB')}</span>
                                            <span className="badge-info">
                                                {referral.specialty || 'General'}
                                            </span>
                                        </div>
                                    </div>
                                    <h3 className="mb-1 truncate text-lg font-black tracking-tight text-slate-800">{patient.fullName}</h3>
                                    <div className="mb-4 flex items-center gap-2 text-xs font-medium text-slate-400">
                                        <User size={12} /> {patient.patientNumber}
                                        <span className="text-slate-200">|</span>
                                        <span className="truncate">To: {referral.referredDoctorName || referral.referredTo || 'Specialist'}</span>
                                    </div>
                                    <div className="bg-slate-50 p-3 rounded-xl mb-6">
                                        <span className="mb-1 block text-xs font-medium text-slate-400">Reason</span>
                                        <p className="text-xs font-bold text-slate-700 truncate">{referral.reasonForReferral}</p>
                                    </div>
                                    <button 
                                        type="button"
                                        onClick={() => setSelectedDoc({ visit, patient, type: 'referral' })}
                                        className="btn-primary w-full justify-center bg-slate-900 hover:bg-black"
                                    >
                                        <Eye size={16} /> View & Reprint
                                    </button>
                                </div>
                            ))
                        ) : (
                            <div className="col-span-full py-20 text-center">
                                <div className="w-16 h-16 bg-slate-50 rounded-full flex items-center justify-center mx-auto mb-4 text-slate-300">
                                    <ShieldAlert size={32} />
                                </div>
                                <p className="text-slate-500 font-medium text-xs">No referrals found.</p>
                            </div>
                        )
                    )}
                </div>
            )}

            {selectedDoc && (
                <div className="fixed inset-0 z-50 bg-slate-900/95 flex flex-col h-screen overflow-hidden backdrop-blur-md animate-in fade-in duration-300 no-print">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-white p-5 shadow-2xl">
                        <div className="flex items-center gap-3">
                            <div className="bg-teal-600 p-2 rounded-xl text-white shadow-lg">
                                <Printer size={24} />
                            </div>
                            <h2 className="text-xl font-black tracking-tight text-slate-800">Document Preview</h2>
                        </div>
                        <div className="flex gap-4">
                            <button type="button" onClick={() => setSelectedDoc(null)} className="btn-secondary">Dismiss</button>
                            <button type="button" onClick={() => window.print()} className="btn-primary bg-teal-600 hover:bg-teal-700">
                                <Printer size={24} /> Print
                            </button>
                        </div>
                    </div>
                    <div className="flex-1 overflow-auto p-12 flex justify-center bg-slate-700/50">
                        <div className="bg-white shadow-[0_40px_100px_rgba(0,0,0,0.5)] rounded-sm">
                            <PrintableReport visit={selectedDoc.visit} patient={selectedDoc.patient} type={selectedDoc.type} config={config} />
                        </div>
                    </div>
                </div>
            )}

            {quickPreviewDoc && (
                <div className="fixed inset-0 z-50 bg-slate-900/95 flex flex-col h-screen overflow-hidden backdrop-blur-md animate-in fade-in duration-300 no-print">
                    <div className="flex items-center justify-between border-b border-slate-100 bg-white p-5 shadow-2xl">
                        <div className="flex items-center gap-3">
                            <div className="bg-teal-600 p-2 rounded-xl text-white shadow-lg">
                                <Printer size={24} />
                            </div>
                            <h2 className="text-xl font-black tracking-tight text-slate-800">Quick Document Preview</h2>
                        </div>
                        <div className="flex gap-4">
                            <button type="button" onClick={() => setQuickPreviewDoc(null)} className="btn-secondary">Dismiss</button>
                            <button type="button" onClick={() => window.print()} className="btn-primary bg-teal-600 hover:bg-teal-700">
                                <Printer size={24} /> Print
                            </button>
                        </div>
                    </div>
                    <div className="flex-1 overflow-auto p-12 flex justify-center bg-slate-700/50">
                        <div className="bg-white shadow-[0_40px_100px_rgba(0,0,0,0.5)] rounded-sm">
                            <PrintableReport visit={quickPreviewDoc.visit} patient={quickPreviewDoc.patient} type={quickPreviewDoc.type} config={config} />
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};
