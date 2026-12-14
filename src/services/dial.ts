const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';

/** Arabic-Indic digits -> Latin, strips spaces/dashes/brackets, keeps a leading + */
export const cleanPhone = (raw: string): string => {
  const latin = (raw || '').replace(/[٠-٩]/g, (d) => String(AR_DIGITS.indexOf(d)));
  const plus = latin.trim().startsWith('+') ? '+' : '';
  return plus + latin.replace(/\D/g, '');
};

export const copyText = async (text: string): Promise<boolean> => {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch { /* fall through to legacy path */ }
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
};

export const buildDialUri = (protocol: 'tel' | 'sip', phone: string, sipServer?: string): string => {
  const num = cleanPhone(phone);
  if (protocol === 'sip') {
    const host = (sipServer || '').trim().replace(/^sips?:/i, '').replace(/^\/+|\/+$/g, '');
    return host ? `sip:${num}@${host}` : `sip:${num}`;
  }
  return `tel:${num}`;
};

const PHONE_BRIDGE = 'http://127.0.0.1:47831';

const showDialToast = (msg: string): void => {
  try {
    const el = document.createElement('div');
    el.textContent = msg;
    el.dir = 'rtl';
    el.style.cssText =
      'position:fixed;bottom:24px;left:50%;transform:translateX(-50%);z-index:99999;' +
      'background:#7f1d1d;color:#fff;padding:10px 18px;border-radius:12px;font:700 13px sans-serif;' +
      'box-shadow:0 8px 24px rgba(0,0,0,.3)';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 5000);
  } catch { /* ignore */ }
};

const openTelFallback = (protocol: 'tel' | 'sip', phone: string, sipServer?: string): void => {
  const a = document.createElement('a');
  a.href = buildDialUri(protocol, phone, sipServer);
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => document.body.removeChild(a), 500);
};

const openAppProtocol = (num: string): void => {
  const a = document.createElement('a');
  a.href = `bobwich-phone://dial?number=${encodeURIComponent(num)}`;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => document.body.removeChild(a), 500);
};

/** Dials straight through the local Bobwich Phone app (http://127.0.0.1:47831).
 *  If that app is not running / reachable, falls back to the tel:/sip: link.
 *  The number is also copied to the clipboard as a last-resort fallback. */
export const dialNumber = (protocol: 'tel' | 'sip', phone: string, sipServer?: string): void => {
  const num = cleanPhone(phone);
  void copyText(num);

  if (protocol === 'sip') {
    openTelFallback(protocol, phone, sipServer);
    return;
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 4000);
  // targetAddressSpace asks Chrome/Edge (Local Network Access) to show the
  // "allow access to devices on your network" prompt for this request.
  const init: RequestInit & { targetAddressSpace?: string } = {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ number: num }),
    signal: ctrl.signal,
    targetAddressSpace: 'local',
  };
  fetch(`${PHONE_BRIDGE}/dial`, init)
    .then(async (res) => {
      clearTimeout(timer);
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.ok === false) {
        showDialToast(data.error || 'تعذر الاتصال عبر Bobwich Phone');
      }
    })
    .catch((err) => {
      clearTimeout(timer);
      console.error('[dial] Bobwich Phone bridge unreachable:', err);
      // Fallback 1: private protocol registered by Bobwich Phone (first time the
      // browser asks "Open Bobwich Phone?" - tick "Always allow").
      openAppProtocol(num);
      // Optional fallback 2: classic tel: link (MicroSIP etc.), opt-in only.
      let useTel = false;
      try { useTel = localStorage.getItem('bobwichTelFallback') === '1'; } catch { /* ignore */ }
      if (useTel) openTelFallback(protocol, phone, sipServer);
    });
};
