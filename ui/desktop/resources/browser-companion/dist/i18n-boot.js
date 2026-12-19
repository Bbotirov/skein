// Runs before first paint: sets the panel language early and hides untranslated markup until applyLanguage().
(function () {
  var saved = null;
  try {
    saved = localStorage.getItem('skeinLang');
  } catch (e) {
    saved = null;
  }
  var lang = saved === 'ru' || saved === 'en' ? saved : (navigator.language || 'en').toLowerCase().indexOf('ru') === 0 ? 'ru' : 'en';
  document.documentElement.lang = lang;
  document.documentElement.classList.add('i18n-pending');
  if (lang === 'ru') document.title = 'Браузерный компаньон Skein';
})();
