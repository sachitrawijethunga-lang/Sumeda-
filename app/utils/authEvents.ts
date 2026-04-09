export const APP_SESSION_EXPIRED_EVENT = "emrflex:session-expired";

type SessionExpiredDetail = {
  message?: string;
};

export const dispatchSessionExpired = (detail?: SessionExpiredDetail) => {
  if (typeof window === "undefined") {
    return;
  }

  window.dispatchEvent(
    new CustomEvent<SessionExpiredDetail>(APP_SESSION_EXPIRED_EVENT, {
      detail,
    })
  );
};
