/**
 * The ad libraries: one screen, two sources (Facebook / TikTok).
 * The country decides the default language, the ready-made words and the
 * example in the box. "Open" opens the real library in its own window.
 */
(function () {
  'use strict';
  const { el, toast, seg, segSet, enhanceSelect, busy } = window.MGUI;
const toastN = (m, t, ms) => toast(m, t, ms, [], { near: true });
  const $ = (id) => document.getElementById(id);

  const AR = ['اطلب دلوقتي', 'شحن مجاني', 'الدفع عند الاستلام', 'لفترة محدودة', 'الكمية محدودة', 'خصم النهارده', 'توصيل لكل المحافظات', 'أصلي ومضمون', 'مصحف', 'كتب إسلامية', 'ألعاب أطفال', 'أدوات مطبخ', 'أدوات منزلية', 'أحذية', 'شنط', 'مجات', 'بوسترات', 'تيشيرتات'];
  const GULF = ['اطلب الآن', 'توصيل مجاني', 'الدفع عند الاستلام', 'عرض لفترة محدودة', 'خصم خاص', 'الكمية محدودة', 'ضمان أصلي', 'توصيل لكل المدن', 'مصحف', 'كتب إسلامية', 'ألعاب أطفال', 'أدوات مطبخ', 'أدوات منزلية', 'أحذية', 'شنط', 'مجات'];
  const EN = ['Shop now', 'Free shipping', 'Limited time', '50% off', 'Order now', 'Best seller', 'Cash on delivery', 'New arrival', 'Limited stock', 'Quran', 'Kids toys', 'Kitchen organizer', 'Shoes', 'Bags', 'Mugs', 'Posters'];
  const FR = ['Achetez maintenant', 'Livraison gratuite', 'Offre limitée', '-50%', 'Commandez', 'Meilleure vente', 'Paiement à la livraison', 'Nouveauté', 'Stock limité', 'Soldes'];
  const DE = ['Jetzt kaufen', 'Kostenloser Versand', 'Nur für kurze Zeit', '50% Rabatt', 'Jetzt bestellen', 'Bestseller', 'Neuheit', 'Sale'];
  const ES = ['Compra ahora', 'Envío gratis', 'Tiempo limitado', '50% de descuento', 'Pide ya', 'Más vendido', 'Novedad', 'Rebajas'];
  const PH_AR = 'كلمة أو اسم منتج — مثلًا: منظم مطبخ';
  const PH_EN = 'A word or product — e.g. kitchen organizer';
  const PROFILES = {
    EG: { lang: 'ar', chips: AR, ph: PH_AR },
    SA: { lang: 'ar', chips: GULF, ph: PH_AR }, AE: { lang: 'ar', chips: GULF, ph: PH_AR },
    KW: { lang: 'ar', chips: GULF, ph: PH_AR }, QA: { lang: 'ar', chips: GULF, ph: PH_AR },
    MA: { lang: 'fr', chips: FR, ph: 'Un mot ou un produit — ex. organisateur cuisine' },
    US: { lang: 'en', chips: EN, ph: PH_EN }, GB: { lang: 'en', chips: EN, ph: PH_EN },
    CA: { lang: 'en', chips: EN, ph: PH_EN }, AU: { lang: 'en', chips: EN, ph: PH_EN },
    FR: { lang: 'fr', chips: FR, ph: 'Un mot ou un produit' },
    DE: { lang: 'de', chips: DE, ph: 'Ein Wort oder Produkt' },
    ES: { lang: 'es', chips: ES, ph: 'Una palabra o producto' },
    ALL: { lang: '', chips: AR.slice(0, 6).concat(EN.slice(0, 6)), ph: PH_AR },
  };
  const TT_LANG = { ar: 'Arabic', en: 'English' };
  const SRC_KEY = 'mediagrab_ads_src';

  let ctx = { base: () => '' };
  const sec = () => $('adlib-section');
  const src = () => sec().dataset.src;

  function setVal(id, v) {
    const s = $(id);
    if (!s) return;
    s.value = v;
    s.dispatchEvent(new Event('mgs-sync'));
  }

  function applyCountry() {
    const prof = PROFILES[$('ads-country').value] || PROFILES.ALL;
    setVal('adlib-lang', prof.lang);
    setVal('ttads-lang', TT_LANG[prof.lang] || '');
    const q = $('ads-query');
    q.placeholder = prof.ph;
    q.dir = prof.ph === PH_AR ? 'rtl' : 'ltr';
    const box = $('ads-chips');
    box.textContent = '';
    box.scrollLeft = 0;
    for (const t of prof.chips) {
      const b = el('button', 'chip', t);
      b.type = 'button';
      if (!/[؀-ۿ]/.test(t)) b.dir = 'ltr';
      box.appendChild(b);
    }
  }

  function setSource(s) {
    sec().dataset.src = s;
    segSet($('ads-seg'), (b) => b.dataset.src === s);
    try { localStorage.setItem(SRC_KEY, s); } catch (e) { console.warn('[ui] storage', e); }
  }

  function open() {
    const fb = window.electronAPI && window.electronAPI.facebook;
    const query = ($('ads-query').value || '').trim();
    const country = $('ads-country').value || 'EG';
    const base = ctx.base();
    if (src() === 'tt') {
      if (!fb || !fb.openTikTokAds) return toastN('مكتبة تيك توك على الكمبيوتر بس', 'warning');
      const g = (id) => ($(id) || {}).value || '';
      busy($('ads-open-btn'));
      fb.openTikTokAds({ query, country, period: g('ttads-period'), objective: g('ttads-objective'), like: g('ttads-like'), sort: g('ttads-sort'), lang: g('ttads-lang'), base });
      return;
    }
    if (!fb || !fb.openAdLibrary) return toastN('مكتبة الإعلانات مش متاحة هنا', 'warning');
    busy($('ads-open-btn'));
    fb.openAdLibrary({
      query, country, base,
      activeStatus: $('adlib-status').value || 'active',
      mediaType: $('adlib-media').value || 'all',
      lang: $('adlib-lang').value || '',
      platform: $('adlib-platform').value || '',
      minDays: parseInt($('adlib-duration').value || '0', 10) || 0,
    });
  }

  function init(c) {
    ctx = Object.assign(ctx, c || {});
    if (!sec()) return;
    sec().querySelectorAll('select').forEach(enhanceSelect);
    seg($('ads-seg'), (b) => setSource(b.dataset.src));
    let s = 'fb';
    try { s = localStorage.getItem(SRC_KEY) || 'fb'; } catch (e) { console.warn('[ui] storage', e); }
    if (document.documentElement.classList.contains('os-android')) s = 'fb';
    setSource(s);
    $('ads-country').addEventListener('change', applyCountry);
    applyCountry();
    $('ads-chips').addEventListener('click', (e) => {
      const c2 = e.target.closest('.chip');
      if (!c2) return;
      $('ads-query').value = c2.textContent.trim();
      $('ads-query').focus();
    });
    $('ads-open-btn').addEventListener('click', open);
    $('ads-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
  }

  window.MGAds = { init };
})();
