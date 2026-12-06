(function (root) {
  const DEFAULT_LOCALE = 'en';
  const LOCALE_META = {
    en: { label: 'English', dir: 'ltr' },
    ar: { label: 'العربية (Arabic RTL)', dir: 'rtl' },
    es: { label: 'Español (Spanish)', dir: 'ltr' },
    fr: { label: 'Français (French)', dir: 'ltr' },
    de: { label: 'Deutsch (German)', dir: 'ltr' },
    zh: { label: '简体中文 (Chinese)', dir: 'ltr' },
    ja: { label: '日本語 (Japanese)', dir: 'ltr' },
    pt: { label: 'Português (Portuguese)', dir: 'ltr' },
    ko: { label: '한국어 (Korean)', dir: 'ltr' }
  };

  const I18N = Object.assign({}, root.CODEPULSE_I18N_LOCALES || {});
  root.CODEPULSE_I18N = { DEFAULT_LOCALE, LOCALE_META, I18N };
})(typeof globalThis !== 'undefined' ? globalThis : window);
