
import React from 'react';
import { FileText, Download, ExternalLink } from 'lucide-react';

interface PortalDocumentsProps {
    documents: any[];
}

export const PortalDocuments: React.FC<PortalDocumentsProps> = ({ documents }) => {
    return (
        <div className="space-y-6 animate-in fade-in slide-in-from-right-4 duration-500">
            <h2 className="text-2xl font-bold text-slate-900 tracking-tight">Documents & Certificates</h2>
            
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {documents.length > 0 ? (
                    documents.map((doc, idx) => (
                        <div key={idx} className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm hover:shadow-md transition-all group">
                            <div className="w-12 h-12 bg-slate-50 rounded-xl flex items-center justify-center text-slate-400 group-hover:bg-teal-50 group-hover:text-[#0f766e] transition-all mb-4">
                                <FileText size={24} />
                            </div>
                            <div className="mb-6">
                                <div className="text-lg font-bold text-slate-900 mb-1">{doc.type === 'MC' ? 'Medical Certificate' : 'Medical Referral'}</div>
                                <div className="text-sm font-medium text-slate-500">{new Date(doc.date).toLocaleDateString('en-GB')}</div>
                            </div>
                            <div className="flex gap-3">
                                <button type="button" className="btn-primary flex-1 justify-center bg-slate-900 hover:bg-slate-800">
                                    <Download size={16} /> Download
                                </button>
                                <button type="button" className="btn-ghost px-2.5 py-2.5 text-slate-400 hover:bg-teal-50 hover:text-[#0f766e]" aria-label={`Open ${doc.type === 'MC' ? 'medical certificate' : 'medical referral'} details`}>
                                    <ExternalLink size={18} />
                                </button>
                            </div>
                        </div>
                    ))
                ) : (
                    <div className="col-span-full bg-slate-50 border-2 border-dashed border-slate-200 rounded-2xl p-16 text-center">
                        <FileText className="mx-auto text-slate-400 mb-4" size={48} />
                        <p className="text-slate-500 font-medium">No documents available.</p>
                    </div>
                )}
            </div>
        </div>
    );
};
