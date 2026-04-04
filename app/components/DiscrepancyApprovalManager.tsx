import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, CheckCircle2, ShieldX, XCircle } from 'lucide-react';
import { DiscrepancyReviewRequest } from '../types';

export const DiscrepancyApprovalManager: React.FC = () => {
    const [requests, setRequests] = useState<DiscrepancyReviewRequest[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [actingId, setActingId] = useState<string | null>(null);

    const loadRequests = async () => {
        setIsLoading(true);
        setError(null);
        try {
            const response = await fetch('/api/admin/discrepancy-requests', {
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
            });

            if (!response.ok) {
                throw new Error(`Failed to load discrepancy requests (${response.status}).`);
            }

            const payload = await response.json();
            setRequests(Array.isArray(payload) ? payload : []);
        } catch (err) {
            console.error('Failed to load discrepancy requests:', err);
            setRequests([]);
            setError('Could not load discrepancy requests.');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadRequests();
    }, []);

    const pendingCount = useMemo(() => requests.filter(r => r.status === 'PENDING').length, [requests]);

    const reviewRequest = async (requestId: string, status: 'APPROVED' | 'REJECTED', grantAccess?: boolean, reviewNote?: string) => {
        try {
            setActingId(requestId);
            setError(null);

            const response = await fetch(`/api/admin/discrepancy-requests/${encodeURIComponent(requestId)}`, {
                method: 'PATCH',
                headers: {
                    'Content-Type': 'application/json',
                },
                credentials: 'include',
                body: JSON.stringify({
                    status,
                    grantAccess,
                    reviewNote,
                }),
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload?.error || `Failed to review request (${response.status}).`);
            }

            const updated = (await response.json()) as DiscrepancyReviewRequest;
            setRequests(prev => prev.map(item => item.id === updated.id ? updated : item));
        } catch (err: any) {
            console.error('Failed to review discrepancy request:', err);
            setError(err?.message || 'Review action failed.');
        } finally {
            setActingId(null);
        }
    };

    return (
        <div className="space-y-4">
            <button
                type="button"
                onClick={() => setIsExpanded(!isExpanded)}
                className="w-full flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-left"
            >
                <div className="flex items-center gap-3">
                    <ShieldAlert size={18} className="text-amber-600" />
                    <div>
                        <div className="text-sm font-black text-slate-800 uppercase tracking-wide">Identity Discrepancy Approval Pipeline</div>
                        <div className="text-[11px] font-semibold text-slate-500">Approve or restrict access when patient identity details mismatch.</div>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-full ${pendingCount > 0 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
                        {pendingCount} Pending
                    </span>
                    {isExpanded ? <ChevronDown size={18} className="text-slate-500" /> : <ChevronRight size={18} className="text-slate-500" />}
                </div>
            </button>

            {isExpanded && (
                <div className="space-y-3">
                    {error && (
                        <div className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-xs font-semibold text-red-700">
                            {error}
                        </div>
                    )}

                    {isLoading ? (
                        <div className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Loading discrepancy requests...</div>
                    ) : null}

                    {!isLoading && requests.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-slate-200 bg-white px-4 py-8 text-center text-sm font-medium text-slate-500">
                            No discrepancy requests found.
                        </div>
                    ) : null}

                    {requests.map((request) => {
                        const isPending = request.status === 'PENDING';
                        const isActing = actingId === request.id;

                        return (
                            <div key={request.id} className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <div className="text-sm font-black text-slate-800">{request.reason}</div>
                                        <div className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide mt-1">
                                            {request.type} • {new Date(request.createdAt).toLocaleString()}
                                        </div>
                                        <div className="text-xs text-slate-500 mt-2 space-y-1">
                                            {request.email ? <div>Email: {request.email}</div> : null}
                                            {request.providedNic ? <div>NIC: {request.providedNic}</div> : null}
                                            {request.patientId ? <div>Patient ID: {request.patientId}</div> : null}
                                        </div>
                                    </div>
                                    <span className={`text-[10px] font-black uppercase tracking-wider px-2 py-1 rounded-full ${
                                        request.status === 'PENDING'
                                            ? 'bg-amber-100 text-amber-700'
                                            : request.status === 'APPROVED'
                                            ? 'bg-emerald-100 text-emerald-700'
                                            : 'bg-rose-100 text-rose-700'
                                    }`}>
                                        {request.status}
                                    </span>
                                </div>

                                {isPending ? (
                                    <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'APPROVED', true, 'Approved and access granted.')}
                                            className="px-3 py-2 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-black uppercase tracking-wider hover:bg-emerald-100 disabled:opacity-50 flex items-center gap-1"
                                        >
                                            <CheckCircle2 size={14} /> Approve + Grant Access
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'APPROVED', false, 'Approved with access restriction.')}
                                            className="px-3 py-2 rounded-xl bg-amber-50 border border-amber-200 text-amber-700 text-[11px] font-black uppercase tracking-wider hover:bg-amber-100 disabled:opacity-50 flex items-center gap-1"
                                        >
                                            <ShieldX size={14} /> Approve + Restrict Access
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'REJECTED', false, 'Rejected due to unresolved mismatch.')}
                                            className="px-3 py-2 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-black uppercase tracking-wider hover:bg-rose-100 disabled:opacity-50 flex items-center gap-1"
                                        >
                                            <XCircle size={14} /> Reject + Restrict Access
                                        </button>
                                    </div>
                                ) : (
                                    <div className="text-[11px] text-slate-500 font-semibold uppercase tracking-wide">
                                        Reviewed: {request.reviewedAt ? new Date(request.reviewedAt).toLocaleString() : 'N/A'}
                                        {request.reviewedByEmail ? ` by ${request.reviewedByEmail}` : ''}
                                    </div>
                                )}
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
