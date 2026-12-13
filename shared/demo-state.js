/* Shared by the three standalone Chinese demos on the same browser origin. */
const SaishengDemo = (() => {
  const prefix = 'saisheng-direct-v1:';
  const primaryRep = 'DB-26118';
  const secondaryRep = 'DB-26113';

  function read(key, fallback) {
    try {
      return JSON.parse(localStorage.getItem(prefix + key)) ?? fallback;
    } catch {
      return fallback;
    }
  }

  function write(key, value) {
    localStorage.setItem(prefix + key, JSON.stringify(value));
    window.dispatchEvent(new CustomEvent('saisheng-demo-change', { detail: key }));
  }

  function update(key, fallback, transform) {
    const value = transform(read(key, fallback));
    write(key, value);
    return value;
  }

  function uid() {
    const bytes = crypto.getRandomValues(new Uint8Array(12));
    return Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
  }

  function watch(keys, listener) {
    window.addEventListener('storage', event => {
      if (keys.some(key => event.key === prefix + key)) listener();
    });
    window.addEventListener('saisheng-demo-change', event => {
      if (keys.includes(event.detail)) listener();
    });
  }

  return { primaryRep, secondaryRep, read, write, update, uid, watch };
})();
