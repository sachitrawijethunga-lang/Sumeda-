const mergeHeaders = (headers?: HeadersInit): Headers => {
    const result = new Headers(headers || {});
    result.set('x-silent-request', '1');
    result.set('x-request-purpose', 'background-search');
    return result;
};

export const silentFetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
    return fetch(input, {
        ...init,
        credentials: init.credentials || 'include',
        headers: mergeHeaders(init.headers),
    });
};
