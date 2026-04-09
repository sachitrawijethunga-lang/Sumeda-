import React, { useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, ShieldAlert, CheckCircle2, ShieldX, XCircle } from 'lucide-react';
import { DiscrepancyReviewRequest } from '../types';

export const DiscrepancyApprovalManager: React.FC = () => {
    const [requests, setRequests] = useState<DiscrepancyReviewRequest[]>([]);
    const [isLoading, setIsLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [isExpanded, setIsExpanded] = useState(false);
    const [actingId, setActingId] = useState<string | null>(null);
    const [manualPatientIdByRequest, setManualPatientIdByRequest] = useState<Record<string, string>>({});
    const [patientSearchByRequest, setPatientSearchByRequest] = useState<Record<string, string>>({});
    const [patientSearchResultsByRequest, setPatientSearchResultsByRequest] = useState<Record<string, Array<{ id: string; fullName: string; patientNumber?: string; nic?: string }>>>({});
    const [searchingRequestId, setSearchingRequestId] = useState<string | null>(null);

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

    const reviewRequest = async (requestId: string, status: 'APPROVED' | 'REJECTED', grantAccess?: boolean, reviewNote?: string, patientId?: string) => {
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
                    patientId: patientId || undefined,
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

    const searchPatients = async (requestId: string) => {
        const query = (patientSearchByRequest[requestId] || '').trim();
        if (!query) {
            setPatientSearchResultsByRequest(prev => ({ ...prev, [requestId]: [] }));
            return;
        }

        try {
            setSearchingRequestId(requestId);
            setError(null);
            const response = await fetch(`/api/fhir/Patient?search=${encodeURIComponent(query)}&limit=10`, {
                credentials: 'include',
            });

            if (!response.ok) {
                const payload = await response.json().catch(() => ({}));
                throw new Error(payload?.error || `Patient search failed (${response.status}).`);
            }

            const payload = await response.json();
            const rows = Array.isArray(payload?.data) ? payload.data : [];
            setPatientSearchResultsByRequest(prev => ({
                ...prev,
                [requestId]: rows.map((row: any) => ({
                    id: row.id,
                    fullName: row.fullName,
                    patientNumber: row.patientNumber,
                    nic: row.nic,
                })),
            }));
        } catch (err: any) {
            console.error('Failed to search patients for discrepancy review:', err);
            setError(err?.message || 'Patient search failed.');
            setPatientSearchResultsByRequest(prev => ({ ...prev, [requestId]: [] }));
        } finally {
            setSearchingRequestId(null);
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
                        <div className="text-base font-semibold text-slate-800">Identity discrepancy approval queue</div>
                        <div className="text-sm text-slate-500">Approve or restrict access when patient identity details mismatch.</div>
                        <div className="mt-1 text-xs text-slate-500">
                            Use <span className="font-semibold text-slate-700">Search Patient</span> below to find an existing patient by name, NIC, or patient number before approving the link.
                        </div>
                    </div>
                </div>
                <div className="flex items-center gap-3">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${pendingCount > 0 ? 'bg-amber-100 text-amber-700' : 'bg-emerald-100 text-emerald-700'}`}>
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
                        <div className="text-sm font-medium text-slate-500">Loading discrepancy requests...</div>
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
                                        <div className="mt-1 text-xs font-medium text-slate-500">
                                            {request.type} • {new Date(request.createdAt).toLocaleString()}
                                        </div>
                                        <div className="text-xs text-slate-500 mt-2 space-y-1">
                                            {request.email ? <div>Email: {request.email}</div> : null}
                                            {request.providedNic ? <div>NIC: {request.providedNic}</div> : null}
                                            {request.patientId ? <div>Patient ID: {request.patientId}</div> : null}
                                        </div>
                                    </div>
                                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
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
                                    <div className="space-y-3">
                                        {(request.candidateMatches && request.candidateMatches.length > 0) ? (
                                            <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3 space-y-2">
                                                <div className="text-xs font-semibold text-indigo-700">Suggested matches</div>
                                                {request.candidateMatches.map((candidate) => (
                                                    <div key={`${request.id}-${candidate.patientId}`} className="rounded-lg border border-indigo-100 bg-white px-3 py-2 flex items-center justify-between gap-3">
                                                        <div className="text-xs text-slate-700">
                                                            <div className="font-bold">{candidate.fullName}</div>
                                                            <div className="text-[11px] text-slate-500">
                                                                {candidate.patientNumber ? `No: ${candidate.patientNumber} • ` : ''}
                                                                Score: {candidate.score}
                                                            </div>
                                                            <div className="text-xs font-medium text-indigo-700">{candidate.matchReasons.join(' • ')}</div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={isActing}
                                                            onClick={() => reviewRequest(request.id, 'APPROVED', true, `Approved with explicit patient link ${candidate.patientId}.`, candidate.patientId)}
                                                            className="btn-primary px-3 py-2 text-xs hover:bg-indigo-700 disabled:opacity-50"
                                                        >
                                                            Link + Approve
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}

                                        <div className="flex flex-wrap items-center gap-2">
                                            <input
                                                type="text"
                                                value={patientSearchByRequest[request.id] || ''}
                                                onChange={(event) => setPatientSearchByRequest(prev => ({ ...prev, [request.id]: event.target.value }))}
                                                placeholder="Search patient by name / NIC / number"
                                                className="field-input min-w-[240px] px-3 py-2 text-sm"
                                            />
                                            <button
                                                type="button"
                                                disabled={isActing || searchingRequestId === request.id}
                                                onClick={() => { void searchPatients(request.id); }}
                                                className="btn-secondary px-3 py-2 text-sm disabled:opacity-50"
                                            >
                                                {searchingRequestId === request.id ? 'Searching...' : 'Search Patient'}
                                            </button>
                                            <input
                                                type="text"
                                                value={manualPatientIdByRequest[request.id] || ''}
                                                onChange={(event) => setManualPatientIdByRequest(prev => ({ ...prev, [request.id]: event.target.value }))}
                                                placeholder="Manual patient UUID"
                                                className="field-input min-w-[240px] px-3 py-2 text-sm"
                                            />
                                            <button
                                                type="button"
                                                disabled={isActing || !(manualPatientIdByRequest[request.id] || '').trim()}
                                                onClick={() => reviewRequest(request.id, 'APPROVED', true, 'Approved with manual patient link.', (manualPatientIdByRequest[request.id] || '').trim())}
                                                className="btn-secondary bg-indigo-50 px-3 py-2 text-sm text-indigo-700 hover:bg-indigo-100 disabled:opacity-50"
                                            >
                                                Approve + Manual Link
                                            </button>
                                        </div>

                                        {(patientSearchResultsByRequest[request.id] || []).length > 0 ? (
                                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3 space-y-2">
                                                <div className="text-xs font-semibold text-slate-600">Search results</div>
                                                {(patientSearchResultsByRequest[request.id] || []).map((patient) => (
                                                    <div key={`${request.id}-${patient.id}`} className="rounded-lg border border-slate-200 bg-white px-3 py-2 flex items-center justify-between gap-3">
                                                        <div className="text-xs text-slate-700">
                                                            <div className="font-bold">{patient.fullName}</div>
                                                            <div className="text-[11px] text-slate-500">
                                                                {patient.patientNumber ? `No: ${patient.patientNumber}` : patient.id}
                                                                {patient.nic ? ` • ${patient.nic}` : ''}
                                                            </div>
                                                        </div>
                                                        <button
                                                            type="button"
                                                            disabled={isActing}
                                                            onClick={() => reviewRequest(request.id, 'APPROVED', true, `Approved with searched patient link ${patient.id}.`, patient.id)}
                                                            className="btn-primary px-3 py-2 text-xs hover:bg-indigo-700 disabled:opacity-50"
                                                        >
                                                            Link + Approve
                                                        </button>
                                                    </div>
                                                ))}
                                            </div>
                                        ) : null}

                                        <div className="flex flex-wrap gap-2">
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'APPROVED', true, 'Approved and access granted.')}
                                            className="btn-secondary min-h-10 px-3 py-2 text-sm text-emerald-700 hover:border-emerald-200 hover:bg-emerald-50 disabled:opacity-50"
                                        >
                                            <CheckCircle2 size={14} /> Approve + Grant Access
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'APPROVED', false, 'Approved with access restriction.')}
                                            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-700 transition-all hover:bg-amber-100 hover:border-amber-300 disabled:cursor-not-allowed disabled:opacity-50"
                                        >
                                            <ShieldX size={14} /> Approve + Restrict Access
                                        </button>
                                        <button
                                            type="button"
                                            disabled={isActing}
                                            onClick={() => reviewRequest(request.id, 'REJECTED', false, 'Rejected due to unresolved mismatch.')}
                                            className="btn-secondary min-h-10 px-3 py-2 text-sm text-rose-700 hover:border-rose-200 hover:bg-rose-50 disabled:opacity-50"
                                        >
                                            <XCircle size={14} /> Reject + Restrict Access
                                        </button>
                                    </div>
                                    </div>
                                ) : (
                                    <div className="text-xs font-medium text-slate-500">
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
