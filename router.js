// Lumière client-side router: real URLs for every view, category and product.
// Wraps the existing switchPage/goToCategory/openProductModal functions so
// design, pricing, wholesale gate and data source stay untouched.
(function () {
    'use strict';
    var ORIGIN = 'https://lumierefinejewelry.com';
    var applying = false;       // true while applying a route (no push)
    var suppressPush = 0;       // >0 while a wrapper calls inner nav fns
    var pushedProduct = false;  // product route was pushed by a click here
    var lastNonProductPath = '/';

    var PAGE_ROUTES = { home: '/', catalog: '/catalog', mission: '/about', contact: '/contact' };
    var ROUTE_PAGES = { '/': 'home', '/catalog': 'catalog', '/about': 'mission', '/contact': 'contact' };
    var CATEGORY_TITLES = {
        rings: 'טבעות יהלומי מעבדה', bracelets: 'צמידי יהלומי מעבדה',
        necklaces: 'שרשראות יהלומי מעבדה', earrings: 'עגילי יהלומי מעבדה',
        'engagement-rings': 'טבעות אירוסין מיהלומי מעבדה', bands: 'טבעות נישואין ופסים',
        bangles: 'צמידי זהב ויהלומים', pendants: 'תליוני יהלומי מעבדה'
    };

    function slugifyCategory(cat) {
        return String(cat || 'all').toLowerCase().trim().replace(/\s+/g, '-');
    }
    function categoryPath(cat) {
        var slug = slugifyCategory(cat);
        return (!slug || slug === 'all') ? '/catalog' : '/' + slug;
    }
    function productPath(model) { return '/product/' + encodeURIComponent(String(model).trim()); }

    function setMeta(title, description, path, image) {
        document.title = title;
        var set = function (sel, attr, val) {
            var el = document.querySelector(sel);
            if (el && val) el.setAttribute(attr, val);
        };
        set('meta[name="description"]', 'content', description);
        set('link[rel="canonical"]', 'href', ORIGIN + path);
        set('meta[property="og:title"]', 'content', title);
        set('meta[property="og:description"]', 'content', description);
        set('meta[property="og:url"]', 'content', ORIGIN + path);
        if (image) set('meta[property="og:image"]', 'content', image);
    }

    function metaForPath(path) {
        if (path === '/') setMeta('Lumière | תכשיטי יוקרה מיהלומי מעבדה',
            'גלו תכשיטי יוקרה מיהלומי מעבדה מוסמכים בזהב מלא 14K ו-18K מבית Lumière.', '/');
        else if (path === '/catalog') setMeta('הקטלוג של Lumière | תכשיטי יהלומי מעבדה',
            'כל דגמי Lumière: טבעות, צמידים, שרשראות ועגילים מיהלומי מעבדה מוסמכים, מלאי חי ומחירים.', path);
        else if (path === '/about') setMeta('הסיפור שלנו | Lumière',
            'הסיפור והמדע מאחורי יהלומי המעבדה המוסמכים של Lumière.', path);
        else if (path === '/contact') setMeta('צור קשר | Lumière',
            'פנייה וייעוץ אישי בוואטסאפ על תכשיטי יהלומי מעבדה מבית Lumière.', path);
        else if (CATEGORY_TITLES[path.slice(1)]) setMeta(CATEGORY_TITLES[path.slice(1)] + ' | Lumière',
            CATEGORY_TITLES[path.slice(1)] + ' מוסמכים בזהב מלא מבית Lumière, מלאי חי.', path);
    }

    function metaForProduct(model) {
        var p = (window.uniqueProducts || []).find(function (i) {
            return String(i.modelNumber).toLowerCase() === String(model).toLowerCase();
        });
        var name = p && p.details ? p.details : 'דגם ' + model;
        var desc = name + ' — דגם ' + model + ' מבית Lumière, יהלומי מעבדה מוסמכים בזהב מלא.';
        setMeta(name + ' | Lumière', desc, productPath(model), p && p.image);
    }

    function push(path) {
        if (applying || suppressPush > 0) return;
        if (window.location.pathname !== path) {
            history.pushState({ lumiereRoute: path }, '', path);
        }
        if (path.indexOf('/product/') !== 0) lastNonProductPath = path;
        metaForPath(path);
    }

    // ---- Wrap existing navigation functions ----
    var origSwitchPage = window.switchPage;
    if (typeof origSwitchPage === 'function') {
        window.switchPage = function (pageId) {
            var r = origSwitchPage.apply(this, arguments);
            if (PAGE_ROUTES[pageId]) push(PAGE_ROUTES[pageId]);
            return r;
        };
    }

    var origGoToCategory = window.goToCategory;
    if (typeof origGoToCategory === 'function') {
        window.goToCategory = function (categoryValue) {
            suppressPush++;
            try { var r = origGoToCategory.apply(this, arguments); }
            finally { suppressPush--; }
            push(categoryPath(categoryValue));
            return r;
        };
    }

    var origOpenProduct = window.openProductModal;
    if (typeof origOpenProduct === 'function') {
        window.openProductModal = function (modelNumber) {
            var r = origOpenProduct.apply(this, arguments);
            var path = productPath(modelNumber);
            if (!applying && suppressPush === 0 && window.location.pathname !== path) {
                pushedProduct = true;
            }
            push(path);
            if (window.location.pathname === path) metaForProduct(modelNumber);
            return r;
        };
    }

    var origCloseProduct = window.closeProductModal;
    if (typeof origCloseProduct === 'function') {
        window.closeProductModal = function () {
            var onProduct = window.location.pathname.indexOf('/product/') === 0 &&
                window.location.pathname.indexOf('/pieces') === -1;
            if (onProduct && !applying && suppressPush === 0) {
                if (pushedProduct) {
                    pushedProduct = false;
                    history.back(); // popstate applies previous route + closes
                    return;
                }
                history.replaceState({ lumiereRoute: lastNonProductPath }, '', lastNonProductPath);
                metaForPath(lastNonProductPath);
            }
            return origCloseProduct.apply(this, arguments);
        };
    }

    var origVariants = window.openModelVariantsPage;
    if (typeof origVariants === 'function') {
        window.openModelVariantsPage = function (modelNumber) {
            suppressPush++;
            try { var r = origVariants.apply(this, arguments); }
            finally { suppressPush--; }
            pushedProduct = false;
            push(productPath(modelNumber) + '/pieces');
            metaForProduct(modelNumber);
            return r;
        };
    }

    // ---- Apply a route from the URL (initial load + back/forward) ----
    function waitForProducts(cb) {
        var tries = 0;
        (function check() {
            if ((window.uniqueProducts || []).length) return cb(true);
            if (++tries > 60) return cb(false);
            setTimeout(check, 300);
        })();
    }

    function applyRoute(path) {
        applying = true;
        try {
            var productMatch = path.match(/^\/product\/([^/]+)(\/pieces)?\/?$/);
            if (productMatch) {
                var model = decodeURIComponent(productMatch[1]);
                if (typeof origSwitchPage === 'function') origSwitchPage('catalog');
                waitForProducts(function (ok) {
                    applying = true;
                    try {
                        if (ok && productMatch[2] && typeof origVariants === 'function') {
                            suppressPush++; try { origVariants(model); } finally { suppressPush--; }
                        } else if (ok && typeof origOpenProduct === 'function') {
                            origOpenProduct(model);
                        }
                        metaForProduct(model);
                    } finally { applying = false; }
                });
                return;
            }
            if (typeof origCloseProduct === 'function') origCloseProduct();
            if (ROUTE_PAGES[path]) {
                if (typeof origSwitchPage === 'function') origSwitchPage(ROUTE_PAGES[path]);
                if (path === '/catalog' && typeof origGoToCategory === 'function') {
                    suppressPush++; try { origGoToCategory('all'); } finally { suppressPush--; }
                }
            } else if (/^\/[a-z][a-z-]*\/?$/.test(path) && typeof origGoToCategory === 'function') {
                // Category slug, e.g. /rings, /engagement-rings
                suppressPush++;
                try { origGoToCategory(path.replace(/\//g, '').replace(/-/g, ' ')); }
                finally { suppressPush--; }
            } else if (typeof origSwitchPage === 'function') {
                origSwitchPage('home');
            }
            lastNonProductPath = path;
            metaForPath(path);
        } finally { applying = false; }
    }

    window.addEventListener('popstate', function () {
        pushedProduct = false;
        applyRoute(window.location.pathname);
    });

    // ---- Initial load: restore 404-redirect path, legacy ?model/?category= ----
    (function init() {
        var params = new URLSearchParams(window.location.search);
        var redirected = params.get('p'); // set by 404.html
        if (redirected) {
            history.replaceState({ lumiereRoute: redirected }, '', redirected);
            applyRoute(redirected);
            return;
        }
        var legacyModel = params.get('model');
        var legacyCategory = params.get('category');
        if (legacyModel) {
            var path = productPath(legacyModel) + (params.get('id') ? '/pieces' : '');
            history.replaceState({ lumiereRoute: path }, '', path);
            applyRoute(path);
            return;
        }
        if (legacyCategory) {
            var cpath = categoryPath(legacyCategory);
            history.replaceState({ lumiereRoute: cpath }, '', cpath);
            applyRoute(cpath);
            return;
        }
        if (window.location.pathname !== '/') applyRoute(window.location.pathname);
        else metaForPath('/');
    })();

    window.LumiereRouter = { applyRoute: applyRoute, productPath: productPath, categoryPath: categoryPath };
})();
