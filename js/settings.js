// What the page keeps in this browser: the token, whose repository it reads, the theme, and
// whether the example base is shown. The account's name is typed by him, never written in the code.

const KEYS = {
  token: 'lehre:token',
  owner: 'lehre:owner',
  repo: 'lehre:repo',
  theme: 'lehre:theme',
  demo: 'lehre:demo',
};

export const DEFAULT_REPO = 'lehre-base';

const get = key => {
  try {
    return localStorage.getItem(key) ?? '';
  } catch (error) {
    return '';
  }
};

export const readSettings = () => ({
  token: get(KEYS.token),
  owner: get(KEYS.owner),
  repo: get(KEYS.repo) || DEFAULT_REPO,
  theme: get(KEYS.theme),
  demo: get(KEYS.demo) === '1',
});

/** Keeps the given values (an empty one is removed). Returns the browser's refusal as text, or null. */
export const writeSettings = patch => {
  try {
    for (const [name, value] of Object.entries(patch)) {
      const text = value === true ? '1' : value === false ? '' : String(value).trim();

      if (text) {
        localStorage.setItem(KEYS[name], text);
      } else {
        localStorage.removeItem(KEYS[name]);
      }
    }

    return null;
  } catch (error) {
    return String(error);
  }
};
