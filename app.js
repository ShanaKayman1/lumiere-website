let allProducts = [];
let uniqueProducts = [];
let filteredProducts = [];
let favorites = JSON.parse(localStorage.getItem('lumiere_favorites')) || [];

// Helper to translate dynamic values (categories, metals, colors) via index.html's tHebrew dictionary
function tr(val) {
    if (typeof window.tHebrew === 'function') return window.tHebrew(val);
    return String(val ?? '').trim();
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeJsArg(str) {
    return String(str ?? '').replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

// ============================================================================
// SHEKEL-ONLY (₪) PRICING ENGINE
// Safely strips any $, commas, or text from Google Sheet cells and converts to ₪
// ============================================================================


function getUsdPriceNumber(rawPrice) {
    const cleaned = String(rawPrice ?? '').replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    if (isNaN(num) || num <= 0) return null;
    return num;
}

function formatPriceUSD(rawPrice) {
    const usd = getUsdPriceNumber(rawPrice);
    if (usd === null) return 'לפרטים ומחיר';
    return `$${usd.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function getIlsPriceNumber(rawPrice) {
    const usd = getUsdPriceNumber(rawPrice);
    if (usd === null) return null;

    const config = window.LUMIERE_CONFIG || {};
    const rate = Number(
        config.ilsRate ||
        (typeof ILS_FIXED_RATE !== 'undefined' ? ILS_FIXED_RATE : 3.28)
    );

    // No VAT multiplication here (pre-VAT / ex-VAT shekel equivalent)
    return Math.round(usd * rate);
}

function formatPriceILS(rawPrice) {
    const ils = getIlsPriceNumber(rawPrice);
    if (ils === null) return '';
    return `₪${ils.toLocaleString('en-IL')}`;
}


// ============================================================================
// SHARE LINK BUILDER & ONE-CLICK CLIPBOARD COPY
// ============================================================================
function buildProductShareUrl(modelNumber, itemId) {
    const config = window.LUMIERE_CONFIG || {};
    const configuredOrigin = (config.shareOrigin || config.canonicalUrl || 'https://lumierefinejewelry.com')
        .replace(/\/+$/, '');
    const isPreviewHost = window.location.hostname.endsWith('.pages.dev');
    const base = isPreviewHost ? configuredOrigin : window.location.origin;

    const url = new URL('/product/' + encodeURIComponent(String(modelNumber).trim()) + (itemId ? '/pieces' : ''), base);
    return url.toString();
}

window.copyProductShareLink = async function(modelNumber, btnEl, itemId) {
    const shareUrl = buildProductShareUrl(modelNumber, itemId);

    try {
        if (navigator.clipboard && window.isSecureContext) {
            await navigator.clipboard.writeText(shareUrl);
        } else {
            const tempInput = document.createElement('textarea');
            tempInput.value = shareUrl;
            tempInput.style.position = 'fixed';
            tempInput.style.opacity = '0';
            document.body.appendChild(tempInput);
            tempInput.focus();
            tempInput.select();
            document.execCommand('copy');
            document.body.removeChild(tempInput);
        }

                window.showLumiereToast('הקישור הועתק', 2000);
     } catch (err) {
        console.error('Copy failed:', err);
               window.showLumiereToast('לא ניתן להעתיק אוטומטית — נסו שוב', 2600);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const config = window.LUMIERE_CONFIG || {};
    const waNumber = config.whatsappNumber || "972537926529";
    const defaultMsg = encodeURIComponent("שלום, אשמח לקבל פרטים וייעוץ אישי על קולקציית יהלומי המעבדה של Lumière.");
    
    document.querySelectorAll('#nav-whatsapp-btn, #hero-whatsapp-btn, #footer-whatsapp-btn, #footer-whatsapp-text, #contact-whatsapp-btn').forEach(btn => {
        if (btn) btn.href = `https://wa.me/${waNumber}?text=${defaultMsg}`;
    });

    fetchInventory();

    let _searchTimer; document.getElementById('search-input')?.addEventListener('input', () => { clearTimeout(_searchTimer); _searchTimer = setTimeout(applyFiltersAndSorting, 180); });
    document.getElementById('category-filter')?.addEventListener('change', applyFiltersAndSorting);
    document.getElementById('metal-filter')?.addEventListener('change', applyFiltersAndSorting);
    document.getElementById('sort-select')?.addEventListener('change', applyFiltersAndSorting);

    // Universal Escape key handler to close whichever pop-up is open
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const productModal = document.getElementById('product-modal');
        const favDrawer = document.getElementById('favorites-drawer');
        const authModal = document.getElementById('catalog-auth-modal');

        if (productModal && !productModal.classList.contains('hidden')) closeProductModal();
        if (favDrawer && !favDrawer.classList.contains('hidden')) closeFavoritesModal();
        if (authModal && !authModal.classList.contains('hidden') && typeof window.dismissCatalogAuthModal === 'function') {
            window.dismissCatalogAuthModal();
        }
    });

    updateFavoritesBadge();
});

function normalizeImageUrl(rawUrl) {
    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    if (!rawUrl) return fallbackImg;
    
    const url = String(rawUrl).trim();
    if (!url.startsWith('http')) return fallbackImg;

    const driveMatch = url.match(/(?:\/d\/|id=)([a-zA-Z0-9_-]{25,})/);
    if (driveMatch && url.includes('drive.google.com')) {
        return `https://drive.google.com/thumbnail?id=${driveMatch[1]}&sz=w1000`;
    }

    return url;
}

async function fetchInventory() {
    const config = window.LUMIERE_CONFIG || {};
    const loadingState = document.getElementById('loading-state');
    
    try {
        const response = await fetch(config.apiUrl);
        const data = await response.json();
        
        if (data.status === 'success' && Array.isArray(data.products)) {
            allProducts = data.products.map(p => ({
                ...p,
                image: normalizeImageUrl(p.image)
            }));
            
            const fallbackImg = config.fallbackImage || 'lumiere-logo.png';
            const modelMap = {};

            allProducts.forEach(p => {
                const modelKey = String(p.modelNumber || "").trim().toUpperCase();
                if (!modelKey) return;

                if (!modelMap[modelKey]) {
                    modelMap[modelKey] = {
                        ...p,
                        stockCount: 1,
                        allIds: [p.id]
                    };
                } else {
                    modelMap[modelKey].stockCount += 1;
                    modelMap[modelKey].allIds.push(p.id);
                    if (modelMap[modelKey].image === fallbackImg && p.image !== fallbackImg) {
                        modelMap[modelKey].image = p.image;
                    }
                }
            });

            uniqueProducts = Object.values(modelMap);
            window.uniqueProducts = uniqueProducts;
            filteredProducts = [...uniqueProducts];
            
            populateFilterDropdowns();
            renderCatalog(filteredProducts);
            renderLumiereEditCarousel(uniqueProducts);
            if (typeof window.renderDiscoverCollectionsGrid === 'function') {
                window.renderDiscoverCollectionsGrid();
            }
            if (loadingState) loadingState.classList.add('hidden');

            handleUrlDeepLinks();
        } else {
            throw new Error(data.message || "Invalid API response structure.");
        }
    } catch (error) {
        console.error("Failed to load live catalog:", error);
        if (loadingState) {
            loadingState.innerHTML = `
                <div class="text-center space-y-4 bg-white border border-cream p-10 max-w-md mx-auto">
                    <i class="fas fa-exclamation-circle text-2xl text-champagne-dark"></i>
                    <p class="text-sm text-muted font-light">לא ניתן להתחבר למלאי החי כרגע.</p>
                    <button onclick="fetchInventory()" class="bg-charcoal text-ivory px-6 py-3 text-xs hover:bg-champagne transition">
                        נסו להתחבר שוב
                    </button>
                </div>
            `;
        }
    }
}

function handleUrlDeepLinks() {
    const params = new URLSearchParams(window.location.search);
    const urlCategory = params.get('category');
    const urlModel = params.get('model');
    const urlItemId = params.get('id');

    if (urlCategory && typeof window.goToCategory === 'function') {
        window.goToCategory(urlCategory);
    }

    if (urlModel) {
        const match = uniqueProducts.find(p => String(p.modelNumber).toLowerCase() === urlModel.toLowerCase().trim());
        if (match) {
            if (urlItemId) {
                openModelVariantsPage(match.modelNumber);
            } else {
                if (typeof window.switchPage === 'function') window.switchPage('catalog');
                openProductModal(match.modelNumber);
            }
        }
    }
}

function populateFilterDropdowns() {
    const categories = [...new Set(uniqueProducts.map(p => p.category))].filter(Boolean).sort();

    const catSelect = document.getElementById('category-filter');
    if (catSelect) {
        catSelect.innerHTML = '<option value="all">כל הקטגוריות</option>';
        categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat; // Keep English internal value
            opt.textContent = tr(cat); // Display Hebrew label
            catSelect.appendChild(opt);
        });
    }

    const metalSelect = document.getElementById('metal-filter');
    if (metalSelect) {
        metalSelect.innerHTML = `
            <option value="all">כל הצבעים</option>
            <option value="Y">זהב צהוב</option>
            <option value="W">זהב לבן</option>
            <option value="R">זהב אדום</option>
        `;
    }
}

function applyFiltersAndSorting() {
    const searchTerm = (document.getElementById('search-input')?.value || '').toLowerCase().trim();
    const selectedCategory = document.getElementById('category-filter')?.value || 'all';
    const selectedMetal = document.getElementById('metal-filter')?.value || 'all';
    const sortBy = document.getElementById('sort-select')?.value || 'default';

    filteredProducts = uniqueProducts.filter(p => {
        const matchSearch = !searchTerm || 
            (p.details && p.details.toLowerCase().includes(searchTerm)) ||
            (p.modelNumber && String(p.modelNumber).toLowerCase().includes(searchTerm)) ||
            (p.category && (p.category.toLowerCase().includes(searchTerm) || tr(p.category).toLowerCase().includes(searchTerm))) ||
            (p.metal && (p.metal.toLowerCase().includes(searchTerm) || tr(p.metal).toLowerCase().includes(searchTerm))) ||
            (p.goldColor && (p.goldColor.toLowerCase().includes(searchTerm) || tr(p.goldColor).toLowerCase().includes(searchTerm))) ||
            (p.clarity && String(p.clarity).toLowerCase().includes(searchTerm)) || String(p.caratWeight||'').includes(searchTerm) || String(p.price||'').includes(searchTerm);

        const matchCategory = selectedCategory === 'all' || p.category === selectedCategory;
const matchMetal = selectedMetal === 'all' ||
    String(p.goldColor || '').trim().toUpperCase() === selectedMetal.toUpperCase() ||
    String(p.goldColor || '').trim().toUpperCase().startsWith(selectedMetal.toUpperCase());
        
        return matchSearch && matchCategory && matchMetal;
    });

   if (sortBy === 'price-asc') {
    filteredProducts.sort((a, b) => (getUsdPriceNumber(a.price) ?? Infinity) - (getUsdPriceNumber(b.price) ?? Infinity));
} else if (sortBy === 'price-desc') {
    filteredProducts.sort((a, b) => (getUsdPriceNumber(b.price) ?? -Infinity) - (getUsdPriceNumber(a.price) ?? -Infinity));
} else if (sortBy === 'carat-desc') {
        filteredProducts.sort((a, b) => parseFloat(b.caratWeight || 0) - parseFloat(a.caratWeight || 0));
    }
    window.filteredProducts = filteredProducts;
    renderCatalog(filteredProducts);
}

function resetFilters() {
    const searchEl = document.getElementById('search-input');
    const catEl = document.getElementById('category-filter');
    const metalEl = document.getElementById('metal-filter');
    const sortEl = document.getElementById('sort-select');

    if (searchEl) searchEl.value = '';
    if (catEl) catEl.value = 'all';
    if (metalEl) metalEl.value = 'all';
    if (sortEl) sortEl.value = 'default';

    filteredProducts = [...uniqueProducts];
    renderCatalog(filteredProducts);
}

function buildQuickSpecPills(p) {
    const pills = [];
    if (p.caratWeight) pills.push(`${escapeHtml(p.caratWeight)} CT`);
    if (p.metal) pills.push(escapeHtml(tr(p.metal)));
    if (p.goldColor) pills.push(escapeHtml(tr(p.goldColor)));
    if (p.stoneColor && p.clarity) pills.push(`${escapeHtml(p.stoneColor)} / ${escapeHtml(p.clarity)}`);
    else if (p.clarity) pills.push(escapeHtml(p.clarity));

    if (pills.length === 0) return '';
    return `
        <div class="flex flex-wrap gap-1.5 pt-2">
            ${pills.slice(0, 3).map(tag => `<span class="text-[10px] px-2 py-0.5 bg-ivory border border-cream text-muted">${tag}</span>`).join('')}
        </div>
    `;
}

const CATALOG_BATCH = 30;
let catalogShown = CATALOG_BATCH;
let catalogCurrent = [];
let catalogObserver = null;
function catalogCardHtml(p, fallbackImg) {
        const isFav = favorites.some(fav => String(fav.modelNumber) === String(p.modelNumber));
        const imgSrc = p.image && p.image.startsWith('http') ? p.image.replace('sz=w1000','sz=w600') : fallbackImg;
        const displayName = escapeHtml(p.details || `דגם ${p.modelNumber}`);
        const safeModelJs = escapeJsArg(p.modelNumber);
        const formattedUsd = formatPriceUSD(p.price);
const formattedIls = formatPriceILS(p.price);
const hasNumericPrice = getUsdPriceNumber(p.price) !== null;


        return `
            <article class="bg-white border border-cream group flex flex-col justify-between transition duration-500 hover:border-champagne/60 hover:shadow-xl">
                <!-- Product Media -->
                <div class="relative bg-[#F6F3EC] aspect-square overflow-hidden cursor-pointer flex items-center justify-center" onclick="openProductModal('${safeModelJs}')">
                    <img src="${escapeHtml(imgSrc)}" alt="${displayName}" loading="lazy" decoding="async"
                         class="w-full h-full object-contain p-5 sm:p-6 group-hover:scale-105 transition duration-700 ease-out"
                                                  onerror="this.onerror=null;this.src='${escapeHtml(fallbackImg)}'">
                    
                    <span class="absolute top-3.5 right-3.5 bg-white/95 backdrop-blur-sm border border-cream px-3 py-1 text-[10px] text-charcoal font-medium">
                        ${p.stockCount} במלאי
                    </span>

                    <!-- Top-Left Action Stack: Wishlist + Quick Share (RTL) -->
                    <div class="absolute top-3.5 left-3.5 flex flex-col gap-2">
                        <button type="button" onclick="event.stopPropagation(); toggleFavorite('${safeModelJs}')"
                                title="שמור לרשימת המשאלות" aria-label="שמור לרשימת המשאלות"
                                class="w-10 h-10 bg-white/95 backdrop-blur-sm border border-cream flex items-center justify-center text-charcoal hover:border-champagne hover:text-champagne transition">
                            <i class="${isFav ? 'fas text-champagne' : 'far'} fa-heart text-sm"></i>
                        </button>
                                               <button type="button" onclick="event.stopPropagation(); copyProductShareLink('${safeModelJs}', this)"
                                title="העתק קישור ישיר" aria-label="העתק קישור ישיר"
                                class="w-10 h-10 bg-white/95 backdrop-blur-sm border border-cream flex items-center justify-center text-charcoal hover:border-champagne hover:text-champagne-dark transition">
<i class="fas fa-link text-xs"></i>
                        </button>
                    </div>

                    <div class="hidden sm:block absolute inset-x-0 bottom-0 bg-charcoal/90 text-ivory py-2.5 text-center text-xs opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition duration-300">
                        לצפייה במפרט המלא
                    </div>
                </div>

                <!-- Card Body -->
                <div class="p-5 sm:p-6 flex-1 flex flex-col justify-between space-y-5">
                    <div class="space-y-1.5">
                        <div class="flex flex-col gap-0.5 text-[10px] leading-tight text-muted">
                            <span class="text-champagne-dark font-medium">${escapeHtml(tr(p.category) || 'תכשיטי יוקרה')}</span>
                            <span class="whitespace-nowrap overflow-hidden text-ellipsis" style="font-size:10px">דגם <span dir="ltr">${escapeHtml(p.modelNumber)}</span></span>
                        </div>
                        <h3 class="font-serif text-xl font-normal text-charcoal cursor-pointer group-hover:text-champagne-dark transition  leading-snug"
                            onclick="openProductModal('${safeModelJs}')">
                            ${displayName}
                        </h3>
                        ${buildQuickSpecPills(p)}
                    </div>

                    <!-- Shekel Price & Details CTA -->
                    <div class="flex items-end justify-between pt-4 border-t border-cream gap-3">
                       <div>
    <span class="font-serif text-2xl font-medium text-charcoal leading-none block" dir="ltr">${formattedUsd}</span><span class="text-[11px] text-muted block mt-1" dir="ltr">${formattedIls}</span>
</div>
                        <button type="button" onclick="openProductModal('${safeModelJs}')"
                                class="text-xs text-charcoal font-medium hover:text-champagne-dark transition flex items-center gap-1.5 py-1 shrink-0">
                            <span>פרטים</span>
                            <i class="fas fa-arrow-left text-[9px]"></i>
                        </button>
                    </div>
                </div>
            </article>
        `;
}
function renderCatalog(products, keepShown) {
    const grid = document.getElementById('product-grid');
    const emptyState = document.getElementById('empty-state');
    const resultsCount = document.getElementById('results-count');
    if (!grid) return;
    catalogCurrent = products;
    if (!keepShown) catalogShown = CATALOG_BATCH;
    if (resultsCount) resultsCount.textContent = products.length === 1 ? 'מוצג דגם ייחודי אחד' : `מוצגים ${products.length} דגמים ייחודיים`;
    if (products.length === 0) { grid.innerHTML=''; if(emptyState) emptyState.classList.remove('hidden'); return; }
    if (emptyState) emptyState.classList.add('hidden');
    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    grid.innerHTML = products.slice(0, catalogShown).map(p => catalogCardHtml(p, fallbackImg)).join('');
    let sentinel = document.getElementById('catalog-sentinel');
    if (!sentinel) { sentinel = document.createElement('div'); sentinel.id='catalog-sentinel'; sentinel.style.height='1px'; grid.after(sentinel); }
    if (catalogObserver) catalogObserver.disconnect();
    if (catalogShown < products.length) {
        catalogObserver = new IntersectionObserver(entries => {
            if (!entries[0].isIntersecting) return;
            catalogShown += CATALOG_BATCH;
            grid.innerHTML = catalogCurrent.slice(0, catalogShown).map(p => catalogCardHtml(p, fallbackImg)).join('');
            if (catalogShown >= catalogCurrent.length) catalogObserver.disconnect();
        }, { rootMargin: '600px' });
        catalogObserver.observe(sentinel);
    }
}

// Renders "The Lumière Edit" carousel using 1 representative piece from each real category
function renderLumiereEditCarousel(products) {
    const track = document.getElementById('home-carousel-track');
    const viewport = document.getElementById('home-carousel-viewport');
    if (!track || !Array.isArray(products) || products.length === 0) return;

    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    const seenCategories = new Set();
    const editItems = [];

    for (const p of products) {
        const catKey = String(p.category || '').trim().toLowerCase();
        if (!catKey || catKey === 'pendant' || catKey === 'pendants' || seenCategories.has(catKey)) continue;
        seenCategories.add(catKey);
        editItems.push(p);
    }

    if (editItems.length === 0) return;

       const buildCardHtml = (p, isClone = false) => {
        const safeModelJs = escapeJsArg(p.modelNumber);
        const displayName = escapeHtml(p.details || `דגם ${p.modelNumber}`);
        const catLabel = escapeHtml(tr(p.category) || 'תכשיטי יוקרה');
        const imgSrc = p.image && p.image.startsWith('http') ? p.image : fallbackImg;
const formattedUsd = formatPriceUSD(p.price);
const formattedIls = formatPriceILS(p.price);
const hasNumericPrice = getUsdPriceNumber(p.price) !== null;

        return `
            <button type="button" dir="rtl"
                    ${isClone ? 'aria-hidden="true" tabindex="-1"' : ''}
                    onclick="openProductModal('${safeModelJs}')"
                    class="luxury-carousel-card w-[230px] sm:w-[275px] shrink-0 text-right group focus:outline-none">
                <div class="aspect-[4/5] rounded-2xl bg-ivory border border-cream/90 shadow-sm overflow-hidden mb-4 relative flex items-center justify-center p-5 transition duration-500 ease-out group-hover:border-champagne/60 group-hover:shadow-xl">
                    <img src="${escapeHtml(imgSrc)}" alt="${displayName}" loading="lazy" decoding="async"
                         class="w-full h-full object-contain group-hover:scale-105 transition duration-700 ease-out"
                         onerror="this.onerror=null;this.src='${escapeHtml(fallbackImg)}'">
                </div>
                <p class="text-[11px] text-champagne-dark font-medium tracking-wide">${catLabel}</p>
                <h3 class="font-serif text-lg sm:text-xl text-charcoal group-hover:text-champagne-dark transition  mt-0.5">${displayName}</h3>
                <div class="mt-1">
    <span class="text-sm font-medium text-charcoal block" dir="ltr">החל מ-${formattedUsd}</span>
</div>
            </button>
        `;
    };


    const baseHtml = editItems.map(p => buildCardHtml(p, false)).join('');
    const cloneHtml = editItems.map(p => buildCardHtml(p, true)).join('');
    track.innerHTML = baseHtml + cloneHtml;
    if (viewport) viewport.scrollLeft = 0;
}

function openProductModal(modelNumber) { try{let r=JSON.parse(localStorage.getItem('lumiere_recent')||'[]');r=[modelNumber,...r.filter(x=>x!==modelNumber)].slice(0,8);localStorage.setItem('lumiere_recent',JSON.stringify(r));}catch(e){}
    const p = uniqueProducts.find(item => String(item.modelNumber) === String(modelNumber));
    if (!p) return;

    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    const imgSrc = p.image && p.image.startsWith('http') ? p.image : fallbackImg;
    const isFav = favorites.some(fav => String(fav.modelNumber) === String(p.modelNumber));
    const displayName = escapeHtml(p.details || `דגם ${p.modelNumber}`);
    const safeModelJs = escapeJsArg(p.modelNumber);
const formattedUsd = formatPriceUSD(p.price);
const formattedIls = formatPriceILS(p.price);
const hasNumericPrice = getUsdPriceNumber(p.price) !== null;

    const modalImg = document.getElementById('modal-image');
    if (modalImg) {
        modalImg.src = imgSrc;
        modalImg.onerror = function() { this.src = fallbackImg; };
    }
    
    const specRows = [
        ['מספר דגם', p.modelNumber],
        ['זהב / חומר', p.metal ? tr(p.metal) : null],
        ['גוון זהב', p.goldColor ? tr(p.goldColor) : null],
        ['משקל קראט כולל', p.caratWeight ? `${p.caratWeight} CT` : null],
        ['צבע יהלום', p.stoneColor],
        ['ניקיון יהלום', p.clarity],
        ['מספר אבנים', p.stoneAmount],
        ['משקל זהב', p.itemWeight ? `${p.itemWeight} GR` : null]
    ].filter(([, val]) => Boolean(val));

    let specsHtml = specRows.map(([label, val]) => `
        <div class="flex justify-between py-2 border-b border-cream/80 text-xs">
            <span class="text-muted font-light">${escapeHtml(label)}</span>
            <span class="font-medium text-charcoal" dir="auto">${escapeHtml(val)}</span>
        </div>
    `).join('');

    specsHtml += `
        <div class="flex justify-between items-center py-2.5 border-b border-cream text-xs">
            <span class="text-muted font-light">מלאי חי</span>
            <button type="button" onclick="openModelVariantsPage('${safeModelJs}')" 
                    class="font-medium text-champagne-dark underline hover:text-charcoal transition cursor-pointer flex items-center gap-1.5 py-0.5"
                    title="לצפייה בכל פריט ומזהה ייחודי במלאי">
                <span>לצפייה ב-${p.stockCount} פריטים במלאי</span>
                <i class="fas fa-arrow-left text-[9px]"></i>
            </button>
        </div>
    `;

    const detailsContainer = document.getElementById('modal-details-container');
    if (detailsContainer) {
        detailsContainer.innerHTML = `
            <div class="space-y-4 sm:space-y-5">
                <div class="space-y-1.5">
                    <div class="flex items-center justify-between sm:pl-10">
                        <span class="text-xs text-champagne-dark font-semibold">${escapeHtml(tr(p.category) || 'תכשיטי יוקרה')}</span>
                        <span class="text-xs text-muted">דגם <span dir="ltr">${escapeHtml(p.modelNumber)}</span></span>
                    </div>
                    <h2 class="font-serif text-2xl sm:text-3xl font-normal text-charcoal leading-tight">${displayName}</h2>
                </div>

               <div class="pb-3 border-b border-cream">
    <span class="font-serif text-3xl font-medium text-charcoal block leading-none" dir="ltr">${formattedUsd}</span>
    ${hasNumericPrice ? `<span class="text-xs text-muted font-light mt-1.5 block" dir="ltr">${formattedIls} • לפני מע״מ</span>` : ''}
</div>
                
                <div class="space-y-0.5">
                    ${specsHtml}
                </div>
            </div>

            <div class="space-y-3 pt-6">
                                <button type="button" onclick="inquireProductWhatsApp('${safeModelJs}', '${escapeJsArg(p.price)}')"
                        class="w-full bg-charcoal text-ivory py-4 text-xs font-medium hover:bg-champagne transition flex items-center justify-center gap-2.5">
                    <i class="fab fa-whatsapp text-base"></i>
                    <span>בירור וייעוץ אישי בוואטסאפ</span>
                </button>
                <button type="button" onclick="openContactForModel('${safeModelJs}')"
                        class="w-full border border-cream bg-ivory py-2.5 text-[11px] text-muted hover:text-charcoal hover:border-champagne transition">
                    שליחת פנייה / בקשה לעיצוב אישי על דגם זה
                </button>

                <div class="grid grid-cols-3 gap-2">
                    <button type="button" onclick="openModelVariantsPage('${safeModelJs}')"
                            class="border border-cream bg-ivory py-3 px-2 text-[11px] text-charcoal hover:border-champagne transition flex items-center justify-center gap-1.5">
                        <i class="far fa-gem text-champagne-dark"></i>
                        <span>כל ה-${p.stockCount}</span>
                    </button>
                    <button type="button" onclick="toggleFavorite('${safeModelJs}'); openProductModal('${safeModelJs}');"
                            class="border border-cream bg-white py-3 px-2 text-[11px] text-charcoal hover:border-champagne hover:text-champagne-dark transition flex items-center justify-center gap-1.5">
                        <i class="${isFav ? 'fas text-champagne' : 'far'} fa-heart"></i>
                        <span>${isFav ? 'נשמר' : 'שמירה'}</span>
                    </button>
                    <button type="button" onclick="copyProductShareLink('${safeModelJs}', this)"
                            class="border border-cream bg-white py-3 px-2 text-[11px] text-charcoal hover:border-champagne hover:text-champagne-dark transition flex items-center justify-center gap-1.5">
                        <i class="fas fa-link text-[10px]"></i>
                        <span>שיתוף</span>
                    </button>
                </div>
            </div>
        `;
    }

    document.getElementById('product-modal')?.classList.remove('hidden');
    if (typeof window.syncBodyScrollLock === 'function') window.syncBodyScrollLock();
}

function closeProductModal() {
    document.getElementById('product-modal')?.classList.add('hidden');
    if (typeof window.syncBodyScrollLock === 'function') window.syncBodyScrollLock();
}

function openModelVariantsPage(modelNumber) {
    closeProductModal();

    const targetModel = String(modelNumber || "").trim().toUpperCase();
    const matchingPieces = allProducts.filter(item =>
        String(item.modelNumber || "").trim().toUpperCase() === targetModel
    );

    const first = matchingPieces[0] || {};
    const badgeEl = document.getElementById('variants-model-badge');
    const titleEl = document.getElementById('variants-model-title');
    const grid = document.getElementById('variants-grid');

    if (badgeEl) badgeEl.textContent = `דגם ${modelNumber} • ${matchingPieces.length} פריטים זמינים במלאי`;
    if (titleEl) titleEl.textContent = first.details || `פריטים זמינים עבור דגם ${modelNumber}`;

    if (!grid) return;

    if (matchingPieces.length === 0) {
        grid.innerHTML = `<div class="col-span-full text-center py-12 text-muted text-sm">לא נמצאו פריטים בודדים במלאי עבור דגם זה.</div>`;
    } else {
        const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
        const waNumber = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.whatsappNumber) || "972537926529";

        grid.innerHTML = matchingPieces.map(piece => {
            const imgSrc = piece.image && piece.image.startsWith('http') ? piece.image : fallbackImg;
const formattedUsd = formatPriceUSD(piece.price);
const formattedIls = formatPriceILS(piece.price);
const hasNumericPrice = getUsdPriceNumber(piece.price) !== null;
            const safeModelJs = escapeJsArg(piece.modelNumber);
            const safeIdJs = escapeJsArg(piece.id);
            const shareUrl = buildProductShareUrl(piece.modelNumber, piece.id);

            const certDisplay = piece.certificate
                ? (String(piece.certificate).startsWith('http')
                    ? `<a href="${escapeHtml(piece.certificate)}" target="_blank" rel="noopener" class="text-champagne-dark underline hover:text-charcoal">צפה בתעודה &larr;</a>`
                    : `<span class="font-medium text-charcoal" dir="ltr">${escapeHtml(piece.certificate)}</span>`)
                : null;

            const specList = [
                ['מזהה פריט', `#${piece.id}`, true],
                ['מספר דגם', piece.modelNumber, false],
                ['זהב / חומר', piece.metal ? tr(piece.metal) : null, false],
                ['צבע זהב', piece.goldColor ? tr(piece.goldColor) : null, false],
                ['משקל קראט', piece.caratWeight ? `${piece.caratWeight} CT` : null, false],
                ['צבע יהלום', piece.stoneColor, false],
                ['ניקיון', piece.clarity, false],
                ['מספר אבנים', piece.stoneAmount, false],
                ['משקל פריט', piece.itemWeight ? `${piece.itemWeight} GR` : null, false]
            ].filter(([, val]) => Boolean(val));

            let rowsHtml = specList.map(([label, val, bold]) => `
                <div class="flex justify-between py-1.5 border-b border-cream/80">
                    <span class="text-muted font-light">${escapeHtml(label)}</span>
                    <span class="${bold ? 'font-semibold' : 'font-medium'} text-charcoal" dir="auto">${escapeHtml(val)}</span>
                </div>
            `).join('');

            if (certDisplay) {
                rowsHtml += `
                    <div class="flex justify-between py-1.5 border-b border-cream/80">
                        <span class="text-muted font-light">תעודה</span>
                        ${certDisplay}
                    </div>
                `;
            }

            const clientLine = getLoggedInCustomerLine();
            const waMsg = encodeURIComponent(
                `שלום Lumière, אני מתעניין/ת בפריט הספציפי הבא מהמלאי:${clientLine}\n• מזהה פריט: #${piece.id}\n• דגם: ${piece.modelNumber}\n• תיאור: ${piece.details || ''}\n• קראט: ${piece.caratWeight || '-'} CT | צבע: ${piece.stoneColor || '-'} | ניקיון: ${piece.clarity || '-'}\n• מחיר: ${formattedIls} (כולל מע״מ)\n• קישור: ${shareUrl}`
            );

            return `
                <article class="bg-white border border-cream flex flex-col justify-between overflow-hidden transition duration-500 hover:border-champagne/60 hover:shadow-xl">
                    <div>
                        <div class="relative h-64 bg-[#F6F3EC] overflow-hidden flex items-center justify-center">
                            <img src="${escapeHtml(imgSrc)}" alt="פריט #${escapeHtml(piece.id)}" loading="lazy"
                                 class="w-full h-full object-contain p-5"
                         onerror="this.onerror=null;this.src='${escapeHtml(fallbackImg)}'">
                            <span class="absolute top-3.5 right-3.5 bg-charcoal text-ivory px-3 py-1 text-[10px] font-medium" dir="ltr">
                                ID #${escapeHtml(piece.id)}
                            </span>
                            <span class="absolute top-3.5 left-3.5 bg-white/95 text-emerald-800 px-2.5 py-1 text-[10px] font-medium border border-cream">
                                זמין במלאי
                            </span>
                        </div>

                        <div class="p-5 sm:p-6 space-y-4">
                            <div class="border-b border-cream pb-3">
                                <span class="text-xs text-champagne-dark font-medium block">פריט יחיד ומוסמך</span>
                                <div class="flex items-baseline justify-between mt-1.5">
                                    <div class="flex items-baseline gap-2">
                                        <span class="font-serif text-2xl font-medium text-charcoal" dir="ltr">${formattedIls}</span>
                                        ${hasNumericPrice ? `<span class="text-[10px] text-muted">כולל מע״מ</span>` : ''}
                                    </div>
                                    <span class="text-xs text-muted" dir="ltr">ID #${escapeHtml(piece.id)}</span>
                                </div>
                                ${piece.details ? `<p class="text-xs text-muted font-light mt-2 ">${escapeHtml(piece.details)}</p>` : ''}
                            </div>

                            <div class="space-y-0.5 text-xs">
                                ${rowsHtml}
                            </div>
                        </div>
                    </div>

                    <div class="p-5 sm:p-6 pt-0 space-y-2.5">
                        <a href="https://wa.me/${waNumber}?text=${waMsg}" target="_blank" rel="noopener"
                           class="w-full bg-charcoal text-ivory py-3.5 text-xs font-medium hover:bg-champagne transition flex items-center justify-center gap-2">
                            <i class="fab fa-whatsapp text-sm"></i>
                            <span>בירור לגבי פריט <span dir="ltr">#${escapeHtml(piece.id)}</span></span>
                        </a>
                        <button type="button" onclick="copyProductShareLink('${safeModelJs}', this, '${safeIdJs}')"
                                class="w-full border border-cream bg-ivory py-2.5 text-[11px] text-charcoal hover:border-champagne transition flex items-center justify-center gap-1.5">
                            <i class="fas fa-link text-[10px]"></i>
                            <span>העתק קישור לפריט <span dir="ltr">#${escapeHtml(piece.id)}</span></span>
                        </button>
                    </div>
                </article>
            `;
        }).join('');
    }

    if (typeof switchPage === 'function') {
        switchPage('model-variants');
    }
}

function toggleFavorite(modelNumber) {
    const p = uniqueProducts.find(item => String(item.modelNumber) === String(modelNumber));
    if (!p) return;

    const index = favorites.findIndex(fav => String(fav.modelNumber) === String(modelNumber));
    if (index > -1) {
        favorites.splice(index, 1);
    } else {
        favorites.push(p);
    }

    localStorage.setItem('lumiere_favorites', JSON.stringify(favorites));
    updateFavoritesBadge();
    renderCatalog(filteredProducts, true);
}

function updateFavoritesBadge() {
    const badge = document.getElementById('favorites-badge');
    if (!badge) return;
    if (favorites.length > 0) {
        badge.textContent = favorites.length;
        badge.classList.remove('hidden');
    } else {
        badge.classList.add('hidden');
    }
}

function openFavoritesModal() {
    const container = document.getElementById('favorites-list-container');
    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    if (!container) return;

    if (favorites.length === 0) {
        container.innerHTML = `
            <div class="text-center py-20 space-y-3">
                <i class="far fa-heart text-3xl text-champagne"></i>
                <p class="font-serif text-xl text-charcoal">רשימת המשאלות שלך ריקה</p>
                <p class="text-xs text-muted font-light max-w-xs mx-auto">לחצו על סמל הלב בכל תכשיט כדי לשמור את הפריטים שאהבתם.</p>
            </div>
        `;
    } else {
        container.innerHTML = favorites.map(f => {
            const liveItem = uniqueProducts.find(item => String(item.modelNumber) === String(f.modelNumber)) || f;
            const displayName = escapeHtml(liveItem.details || `דגם ${liveItem.modelNumber}`);
            const safeModelJs = escapeJsArg(liveItem.modelNumber);
            const formattedIls = formatPriceILS(liveItem.price);
            return `
                <div class="flex items-center gap-3.5 p-3.5 bg-ivory border border-cream hover:border-champagne/60 transition">
                    <img src="${escapeHtml(liveItem.image || fallbackImg)}" alt="${displayName}"
                         onclick="closeFavoritesModal(); openProductModal('${safeModelJs}');"
                         class="w-16 h-16 object-contain p-1.5 bg-white border border-cream cursor-pointer shrink-0"
                         onerror="this.onerror=null;this.src='${escapeHtml(fallbackImg)}'">
                    <div class="flex-1 min-w-0 cursor-pointer" onclick="closeFavoritesModal(); openProductModal('${safeModelJs}');">
                        <span class="text-[11px] text-champagne-dark block">דגם <span dir="ltr">${escapeHtml(liveItem.modelNumber)}</span></span>
                        <h4 class="font-serif text-base text-charcoal ">${displayName}</h4>
                        <p class="text-xs text-muted"><span dir="ltr">${formattedIls}</span> &bull; ${liveItem.stockCount || 1} במלאי</p>
                    </div>
                    <button type="button" onclick="copyProductShareLink('${safeModelJs}', this)"
                            title="העתק קישור ישיר"
                            class="text-muted hover:text-champagne-dark p-2 transition">
                        <i class="fas fa-link text-xs"></i>
                    </button>
                                        <button type="button" onclick="const c=document.getElementById('favorites-list-container');const t=c?c.scrollTop:0;toggleFavorite('${safeModelJs}');openFavoritesModal();if(c)c.scrollTop=t;"
                            aria-label="הסר פריט"
                            class="text-muted hover:text-red-600 p-2 transition">
                        <i class="fas fa-times text-xs"></i>
                    </button>
                </div>
            `;
        }).join('');
    }

    document.getElementById('favorites-drawer')?.classList.remove('hidden');
    if (typeof window.syncBodyScrollLock === 'function') window.syncBodyScrollLock();
}

function closeFavoritesModal() {
    document.getElementById('favorites-drawer')?.classList.add('hidden');
    if (typeof window.syncBodyScrollLock === 'function') window.syncBodyScrollLock();
}

function getLoggedInCustomerLine() {
    try {
        const raw = localStorage.getItem('lumiere_catalog_customer_v1');
        const user = raw ? JSON.parse(raw) : null;
        const name = (user?.fullName || '').trim();
        const poc = (user?.pointOfContact || '').trim();
        if (name || poc) {
            return `\nלקוח: ${name || poc}${name && poc && poc !== name ? ` (${poc})` : ''}`;
        }
    } catch (_) {}
    return '';
}


function inquireProductWhatsApp(model, price) {
    const config = window.LUMIERE_CONFIG || {};
    const waNumber = config.whatsappNumber || "972537926529";
    const clientLine = getLoggedInCustomerLine();
    const formattedIls = formatPriceILS(price);
    const shareUrl = buildProductShareUrl(model);

    const message = encodeURIComponent(
        `שלום Lumière, אני מתעניין/ת בפריט הבא:${clientLine}\n• דגם: ${model}\n• מחיר מופיע: ${formattedIls} (כולל מע״מ)\n• קישור: ${shareUrl}\nאשמח לקבל פרטים וזמינות.`
    );
    const waUrl = `https://wa.me/${waNumber}?text=${message}`;
    const opened = window.open(waUrl, '_blank', 'noopener');
    if (!opened) window.location.href = waUrl;
}

function inquireWishlistWhatsApp() {
    if (favorites.length === 0) {
        if (typeof window.switchPage === 'function') {
            closeFavoritesModal();
            window.goToCategory ? window.goToCategory('all') : window.switchPage('catalog');
        }
        return;
    }
    const config = window.LUMIERE_CONFIG || {};
    const waNumber = config.whatsappNumber || "972537926529";
    const clientLine = getLoggedInCustomerLine();
    
    const itemsText = favorites.map(f => {
        const liveItem = uniqueProducts.find(item => String(item.modelNumber) === String(f.modelNumber)) || f;
        return `• ${liveItem.details || 'דגם ' + liveItem.modelNumber} (דגם: ${liveItem.modelNumber}) — ${formatPriceILS(liveItem.price)} (${liveItem.stockCount || 1} במלאי)\n  ${buildProductShareUrl(liveItem.modelNumber)}`;
    }).join('\n');

    const message = encodeURIComponent(
        `שלום Lumière, אשמח לקבל פרטים על הפריטים ששמרתי ברשימת המשאלות:${clientLine}\n\n${itemsText}\n\nאשמח לפרטים נוספים וזמינות.`
    );
    const waUrl = `https://wa.me/${waNumber}?text=${message}`;
    const opened = window.open(waUrl, '_blank', 'noopener');
    if (!opened) window.location.href = waUrl;
}
