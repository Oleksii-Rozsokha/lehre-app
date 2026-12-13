// Sets his theme before the first paint (a plain script in <head>, so the page never flashes the
// other one). No choice kept → the system's theme, by the style sheet.
(() => {
  try {
    const theme = localStorage.getItem('lehre:theme');

    if (theme === 'light' || theme === 'dark') {
      document.documentElement.dataset.theme = theme;
    }
  } catch (error) {
    // storage refused: the system's theme
  }
})();
