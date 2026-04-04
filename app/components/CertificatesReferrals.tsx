
import React, { useState, useMemo } from 'react';
import { Patient, Visit, VisitStatus, MedicalCertificate, MedicalReferral, AdminConfig } from '../types';
import { FileText, ShieldAlert, Search, Eye, Printer, Calendar, User, Plus, CheckCircle2, X } from 'lucide-react';
import { PrintableReport } from './PrintableReport';

interface CertificatesReferralsProps {
    patients: Patient[];
    visits: Visit[];
    config: AdminConfig;
    onIssueQuickDoc: (patientId: string, doc: { type: 'certificate' | 'referral', data: any }) => void;
}

export const CertificatesReferrals: React.FC<CertificatesReferralsProps> = ({ patients, visits, config, onIssueQuickDoc }) => {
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
                    doctorName: 'Medical Physician'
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
                    doctorName: 'Medical Physician'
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
            assignedDoctorName: 'Medical Physician',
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
                doctorName: 'Medical Physician'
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
                doctorName: 'Medical Physician'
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
            <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
                <div>
                    <h2 className="text-3xl font-black text-slate-800 tracking-tight uppercase tracking-widest">Medical Documentation</h2>
                    <p className="text-slate-500 font-medium">Issue quick documents or review history.</p>
                </div>
                {activeTab !== 'quick' && (
                    <div className="relative w-full md:w-96">
                        <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                        <input 
                            type="text" 
                            placeholder="Search history..." 
                            className="w-full pl-12 pr-4 py-3 bg-white border border-slate-200 rounded-2xl shadow-sm outline-none focus:ring-4 focus:ring-teal-50 transition-all font-bold"
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                        />
                    </div>
                )}
            </div>

            <div className="flex gap-2 p-1 bg-slate-100 rounded-2xl w-fit">
                <button 
                    onClick={() => setActiveTab('quick')}
                    className={`px-8 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === 'quick' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    <Plus size={16} /> Quick Documents
                </button>
                <button 
                    onClick={() => setActiveTab('certificates')}
                    className={`px-8 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === 'certificates' ? 'bg-white text-blue-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    <FileText size={16} /> Certificates ({filteredCertificates.length})
                </button>
                <button 
                    onClick={() => setActiveTab('referrals')}
                    className={`px-8 py-2.5 rounded-xl text-[10px] font-black uppercase tracking-widest transition-all flex items-center gap-2 ${activeTab === 'referrals' ? 'bg-white text-teal-600 shadow-sm' : 'text-slate-500 hover:text-slate-700'}`}
                >
                    <ShieldAlert size={16} /> Referrals ({filteredReferrals.length})
                </button>
            </div>

            {activeTab === 'quick' ? (
                <div className="bg-white p-8 rounded-[40px] border border-slate-100 shadow-xl min-h-[600px] flex flex-col md:flex-row gap-8">
                    <div className="w-full md:w-1/3 space-y-8 border-r border-slate-100 pr-8">
                        <div className="flex items-center gap-4 mb-2">
                            <div className="bg-teal-50 p-3 rounded-2xl text-teal-600">
                                <FileText size={24} />
                            </div>
                            <div>
                                <h3 className="text-xl font-black text-slate-800 uppercase tracking-widest">Quick Documents & Referrals</h3>
                                <p className="text-[10px] text-slate-400 font-bold uppercase tracking-tighter">Generate medical certificates or referral letters independently of a clinical encounter.</p>
                            </div>
                        </div>

                        <div className="space-y-4">
                            <label className="block text-[10px] font-black text-slate-400 uppercase tracking-widest">Search & Select Patient</label>
                            <div className="relative">
                                <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                                <input 
                                    type="text" 
                                    placeholder="Name, ID, or Phone..." 
                                    className="w-full pl-12 pr-4 py-4 bg-white border border-slate-200 rounded-2xl outline-none focus:ring-4 focus:ring-teal-50 transition-all font-bold text-sm"
                                    value={quickPatientSearch}
                                    onChange={e => { setQuickPatientSearch(e.target.value); if(!e.target.value) setSelectedQuickPatient(null); }}
                                />
                                {filteredQuickPatients.length > 0 && !selectedQuickPatient && (
                                    <div className="absolute top-full left-0 right-0 mt-2 bg-white border border-slate-100 rounded-2xl shadow-2xl z-10 overflow-hidden">
                                        {filteredQuickPatients.map(p => (
                                            <button 
                                                key={p.id} 
                                                onClick={() => { setSelectedQuickPatient(p); setQuickPatientSearch(p.fullName); }}
                                                className="w-full p-4 text-left hover:bg-slate-50 flex items-center justify-between group transition-all"
                                            >
                                                <div>
                                                    <div className="font-black text-slate-800 uppercase text-xs">{p.fullName}</div>
                                                    <div className="text-[10px] text-slate-400 font-bold">{p.patientNumber} | {p.nic}</div>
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
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3">Patient Summary</h4>
                                    <div className="space-y-1">
                                        <div className="text-sm font-black text-slate-800 uppercase">{selectedQuickPatient.fullName}</div>
                                        <div className="text-[10px] text-slate-500 font-bold">
                                            <span className="font-black text-slate-800">ID:</span> {selectedQuickPatient.id}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-bold">
                                            <span className="font-black text-slate-800">Age/Sex:</span> {selectedQuickPatient.dob} / {selectedQuickPatient.sex}
                                        </div>
                                        <div className="text-[10px] text-slate-500 font-bold">
                                            <span className="font-black text-slate-800">Allergies:</span> {selectedQuickPatient.allergies.length > 0 ? selectedQuickPatient.allergies.join(', ') : 'None'}
                                        </div>
                                    </div>
                                </div>

                                <div className="bg-white p-6 rounded-3xl border border-slate-100 shadow-sm">
                                    <h4 className="text-[10px] font-black text-slate-400 uppercase tracking-widest mb-3 flex items-center gap-2">
                                        <FileText size={14} /> Past Documents
                                    </h4>
                                    <div className="space-y-2">
                                        {visits.filter(v => v.patientId === selectedQuickPatient.id && (v.medicalCertificate || v.medicalReferral)).length > 0 ? (
                                            [...visits].filter(v => v.patientId === selectedQuickPatient.id && (v.medicalCertificate || v.medicalReferral))
                                                .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
                                                .slice(0, 3)
                                                .map(v => (
                                                    <div key={v.id} className="text-[10px] font-bold text-slate-600 flex justify-between items-center p-2 bg-slate-50 rounded-xl">
                                                        <span>{v.medicalCertificate ? 'Certificate' : 'Referral'}</span>
                                                        <span>{new Date(v.date).toLocaleDateString('en-GB')}</span>
                                                    </div>
                                                ))
                                        ) : (
                                            <p className="text-[10px] text-slate-400 font-bold italic">No past documents found.</p>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-col gap-3">
                                    <button 
                                        onClick={() => setQuickDocType('certificate')}
                                        className={`w-full py-4 rounded-2xl border-2 transition-all font-black text-[10px] uppercase tracking-widest ${quickDocType === 'certificate' ? 'bg-blue-600 text-white border-blue-600 shadow-lg' : 'bg-blue-50 text-blue-600 border-transparent hover:bg-blue-100'}`}
                                    >
                                        + New Medical Certificate
                                    </button>
                                    <button 
                                        onClick={() => setQuickDocType('referral')}
                                        className={`w-full py-4 rounded-2xl border-2 transition-all font-black text-[10px] uppercase tracking-widest ${quickDocType === 'referral' ? 'bg-purple-50 text-purple-600 border-transparent hover:bg-purple-100' : 'bg-purple-50 text-purple-600 border-transparent hover:bg-purple-100'}`}
                                    >
                                        + New Referral Letter
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    <div className="flex-1 flex flex-col items-center justify-center">
                        {!selectedQuickPatient || !quickDocType ? (
                            <div className="text-center space-y-4 opacity-40">
                                <div className="w-20 h-20 bg-slate-100 rounded-full flex items-center justify-center mx-auto">
                                    <FileText size={32} className="text-slate-400" />
                                </div>
                                <p className="text-slate-500 font-black uppercase text-[10px] tracking-widest">Select a patient and document type to begin.</p>
                            </div>
                        ) : (
                            <div className="w-full h-full flex flex-col animate-in fade-in zoom-in-95">
                                <div className="flex justify-between items-center mb-6 border-b border-slate-100 pb-4">
                                    <h4 className="text-sm font-black text-blue-600 uppercase tracking-widest">
                                        {quickDocType === 'certificate' ? 'Medical Certificate (Sick Leave)' : 'Referral Letter'}
                                    </h4>
                                    <button onClick={() => setQuickDocType(null)} className="text-slate-400 hover:text-red-500"><X size={20}/></button>
                                </div>

                                <div className="flex-1 overflow-y-auto space-y-6 pr-2 scrollbar-hide">
                                    {quickDocType === 'certificate' ? (
                                        <div className="space-y-6">
                                            <div className="grid grid-cols-3 gap-4">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">Examination Date</label>
                                                    <input type="date" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50" value={certData.examinationDate} onChange={e => setCertData({...certData, examinationDate: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">Start Date</label>
                                                    <input type="date" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50" value={certData.startDate} onChange={e => setCertData({...certData, startDate: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">End Date</label>
                                                    <input type="date" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50" value={certData.endDate} onChange={e => setCertData({...certData, endDate: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black uppercase text-slate-400">Reason/Diagnosis</label>
                                                <input type="text" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50" placeholder="e.g. Acute viral fever" value={certData.diagnosis} onChange={e => setCertData({...certData, diagnosis: e.target.value})} />
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black uppercase text-slate-400">Additional Notes</label>
                                                <textarea className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-blue-50 h-32" placeholder="e.g. No COVID Contact History" value={certData.remarks} onChange={e => setCertData({...certData, remarks: e.target.value})} />
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="space-y-6">
                                            <div className="grid grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">Salutation</label>
                                                    <select className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50 appearance-none" value={refData.salutation} onChange={e => setRefData({...refData, salutation: e.target.value})}>
                                                        <option>Dear colleague</option>
                                                        <option>Dear Sir</option>
                                                        <option>Dear Madam</option>
                                                        <option>Dear Sir/Madam</option>
                                                        <option>To whom it may concern</option>
                                                        <option>Dear Doctor</option>
                                                    </select>
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">Referred Doctor Name</label>
                                                    <input type="text" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50" placeholder="e.g. Dr. John Doe" value={refData.referredDoctorName} onChange={e => setRefData({...refData, referredDoctorName: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="grid grid-cols-2 gap-4">
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">To Specialist/Department</label>
                                                    <input type="text" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50" placeholder="e.g. Cardiologist" value={refData.referredTo} onChange={e => setRefData({...refData, referredTo: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">To Facility/Hospital</label>
                                                    <input type="text" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50" placeholder="e.g. General Hospital" value={refData.facility} onChange={e => setRefData({...refData, facility: e.target.value})} />
                                                </div>
                                                <div className="space-y-2">
                                                    <label className="text-[10px] font-black uppercase text-slate-400">Reason for Referral</label>
                                                    <input type="text" className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50" placeholder="e.g. Acute chest pain" value={refData.reasonForReferral} onChange={e => setRefData({...refData, reasonForReferral: e.target.value})} />
                                                </div>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black uppercase text-slate-400">Urgency</label>
                                                <select className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50 appearance-none" value={refData.urgency} onChange={e => setRefData({...refData, urgency: e.target.value as 'Routine' | 'Urgent'})}>
                                                    <option value="Routine">Routine</option>
                                                    <option value="Urgent">Urgent</option>
                                                </select>
                                            </div>
                                            <div className="space-y-2">
                                                <label className="text-[10px] font-black uppercase text-slate-400">Clinical Notes for Specialist</label>
                                                <textarea className="w-full p-4 bg-white border border-slate-200 rounded-2xl text-sm font-bold outline-none focus:ring-4 focus:ring-purple-50 h-32" placeholder="e.g. ECG - ST Depressions (I, II, IV)" value={refData.clinicalSummary} onChange={e => setRefData({...refData, clinicalSummary: e.target.value})} />
                                            </div>
                                        </div>
                                    )}
                                </div>

                                <div className="mt-8 flex justify-end gap-4 border-t border-slate-100 pt-6">
                                    <button onClick={() => setQuickDocType(null)} className="px-8 py-3 rounded-2xl font-black text-xs uppercase tracking-widest text-slate-500 hover:bg-slate-50 transition-all">Cancel</button>
                                    <button onClick={handleQuickPreview} className="px-8 py-3 bg-slate-200 text-slate-700 rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-slate-300 transition-all">Preview & Print</button>
                                    <button onClick={handleIssue} className="px-8 py-3 bg-blue-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest hover:bg-blue-700 transition-all shadow-lg active:scale-95">Save to Record</button>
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
                                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">{new Date(visit.date).toLocaleDateString('en-GB')}</span>
                                            <span className={`text-[8px] font-black uppercase px-2 py-0.5 rounded-full ${cert.isFit ? 'bg-green-50 text-green-600' : 'bg-red-50 text-red-600'}`}>
                                                {cert.isFit ? 'Fit' : 'Unfit'}
                                            </span>
                                        </div>
                                    </div>
                                    <h3 className="text-lg font-black text-slate-800 tracking-tight mb-1 uppercase truncate">{patient.fullName}</h3>
                                    <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold mb-4">
                                        <User size={12} /> {patient.patientNumber}
                                        <span className="text-slate-200">|</span>
                                        <Calendar size={12} /> {cert.startDate} to {cert.endDate}
                                    </div>
                                    <div className="bg-slate-50 p-3 rounded-xl mb-6">
                                        <span className="text-[8px] font-black text-slate-400 uppercase block mb-1">Diagnosis</span>
                                        <p className="text-xs font-bold text-slate-700 truncate">{cert.diagnosis}</p>
                                    </div>
                                    <button 
                                        onClick={() => setSelectedDoc({ visit, patient, type: 'certificate' })}
                                        className="w-full py-3 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-black transition-all active:scale-95"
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
                                            <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest block">{new Date(visit.date).toLocaleDateString('en-GB')}</span>
                                            <span className="text-[8px] font-black uppercase px-2 py-0.5 bg-teal-50 text-teal-600 rounded-full">
                                                {referral.specialty || 'General'}
                                            </span>
                                        </div>
                                    </div>
                                    <h3 className="text-lg font-black text-slate-800 tracking-tight mb-1 uppercase truncate">{patient.fullName}</h3>
                                    <div className="flex items-center gap-2 text-[10px] text-slate-400 font-bold mb-4">
                                        <User size={12} /> {patient.patientNumber}
                                        <span className="text-slate-200">|</span>
                                        <span className="truncate">To: {referral.referredDoctorName || referral.referredTo || 'Specialist'}</span>
                                    </div>
                                    <div className="bg-slate-50 p-3 rounded-xl mb-6">
                                        <span className="text-[8px] font-black text-slate-400 uppercase block mb-1">Reason</span>
                                        <p className="text-xs font-bold text-slate-700 truncate">{referral.reasonForReferral}</p>
                                    </div>
                                    <button 
                                        onClick={() => setSelectedDoc({ visit, patient, type: 'referral' })}
                                        className="w-full py-3 bg-slate-900 text-white rounded-2xl font-black text-[10px] uppercase tracking-widest flex items-center justify-center gap-2 hover:bg-black transition-all active:scale-95"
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
                    <div className="bg-white p-5 shadow-2xl flex justify-between items-center border-b border-slate-100">
                        <div className="flex items-center gap-3">
                            <div className="bg-teal-600 p-2 rounded-xl text-white shadow-lg">
                                <Printer size={24} />
                            </div>
                            <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase tracking-widest">Document Preview</h2>
                        </div>
                        <div className="flex gap-4">
                            <button onClick={() => setSelectedDoc(null)} className="px-8 py-2.5 border-2 border-slate-200 rounded-2xl font-black text-slate-500 hover:bg-slate-50 transition-all">Dismiss</button>
                            <button onClick={() => window.print()} className="px-12 py-2.5 bg-teal-600 text-white rounded-2xl flex items-center gap-3 font-black shadow-xl hover:bg-teal-700 transition-all active:scale-95">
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
                    <div className="bg-white p-5 shadow-2xl flex justify-between items-center border-b border-slate-100">
                        <div className="flex items-center gap-3">
                            <div className="bg-teal-600 p-2 rounded-xl text-white shadow-lg">
                                <Printer size={24} />
                            </div>
                            <h2 className="text-xl font-black text-slate-800 tracking-tight uppercase tracking-widest">Quick Document Preview</h2>
                        </div>
                        <div className="flex gap-4">
                            <button onClick={() => setQuickPreviewDoc(null)} className="px-8 py-2.5 border-2 border-slate-200 rounded-2xl font-black text-slate-500 hover:bg-slate-50 transition-all">Dismiss</button>
                            <button onClick={() => window.print()} className="px-12 py-2.5 bg-teal-600 text-white rounded-2xl flex items-center gap-3 font-black shadow-xl hover:bg-teal-700 transition-all active:scale-95">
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
