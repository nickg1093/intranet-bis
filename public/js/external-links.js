export const TPL_URL='https://veneziatpl.onrender.com/';
// Dispatch remains the OS/browser's decision. No guessed WebAPK/package ID,
// installation detection, delayed popups or third-party redirect service.
export function tplExternalTarget(userAgent,standalone) {
  if(standalone && /Android/.test(userAgent) && /Chrome\//.test(userAgent))
    return 'intent://veneziatpl.onrender.com/#Intent;scheme=https;action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;S.browser_fallback_url='+encodeURIComponent(TPL_URL)+';end';
  return TPL_URL;
}
export function initExternalLinks() {
  const link=document.querySelector('[data-external-tpl]');if(!link)return;
  const standalone=matchMedia('(display-mode: standalone)').matches || navigator.standalone===true;
  link.href=tplExternalTarget(navigator.userAgent,standalone);
  // iOS, desktop and unsupported browsers retain an ordinary external HTTPS link.
  link.target='_blank';link.rel='noopener noreferrer external';
}
