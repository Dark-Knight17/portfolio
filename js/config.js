/**
 * Public configuration for Portfolio Visitor Analytics.
 *
 * Note: Never put secrets, service role keys, or admin passcodes in this file.
 * This URL is intentionally public and only exposes anonymous aggregate counts
 * to visitors; the IP log endpoint is verified server-side with ADMIN_PASSCODE.
 */
window.PORTFOLIO_ANALYTICS_CONFIG = {
  endpoint: 'https://gnvureudgdcbnqcqsulr.supabase.co/functions/v1/analytics',
};
