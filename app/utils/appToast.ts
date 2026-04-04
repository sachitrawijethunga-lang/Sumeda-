export type AppToastType = 'info' | 'success' | 'error' | 'warning';

export type AppToastPayload = {
    message: string;
    type?: AppToastType;
};

export const APP_TOAST_EVENT = 'emrflex:app-toast';

export const showAppToast = (payload: AppToastPayload) => {
    if (typeof window === 'undefined') {
        return;
    }

    window.dispatchEvent(new CustomEvent<AppToastPayload>(APP_TOAST_EVENT, {
        detail: payload,
    }));
};
