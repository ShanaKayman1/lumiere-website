let allProducts = [];
let uniqueProducts = [];
let filteredProducts = [];
let favorites = JSON.parse(localStorage.getItem('lumiere_favorites')) || [];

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
function getIlsPriceNumber(rawPrice) {
    const cleaned = String(rawPrice ?? '').replace(/[^0-9.-]/g, '');
    const num = parseFloat(cleaned);
    if (isNaN(num) || num <= 0) return null;

    const config = window.LUMIERE_CONFIG || {};

    if (config.pricesAlreadyInILS === true) {
        return Math.round(num);
    }

    const rate = Number(
        config.ilsRate ||
        (typeof ILS_FIXED_RATE !== 'undefined' ? ILS_FIXED_RATE : 3.35)
    );
    const vat = Number(config.vatMultiplier || 1.18);

    return Math.round(num * rate * vat);
}

function formatPriceILS(rawPrice) {
    const ils = getIlsPriceNumber(rawPrice);
    if (ils === null) return 'Inquire';
    return `₪${ils.toLocaleString('en-IL')}`;
}

// ============================================================================
// SHARE LINK BUILDER & ONE-CLICK CLIPBOARD COPY
// ============================================================================
function buildProductShareUrl(modelNumber, itemId) {
    const url = new URL(window.location.href.split('#')[0]);
    url.search = '';
    url.searchParams.set('model', String(modelNumber).trim());
    if (itemId) {
        url.searchParams.set('id', String(itemId).trim());
    }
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

        if (btnEl) {
            const originalHtml = btnEl.dataset.origHtml || btnEl.innerHTML;
            btnEl.dataset.origHtml = originalHtml;
            btnEl.innerHTML = `<i class="fas fa-check text-emerald-700"></i><span>Copied</span>`;
            setTimeout(() => {
                btnEl.innerHTML = originalHtml;
            }, 2200);
        }
    } catch (err) {
        console.error('Copy failed:', err);
        window.prompt('Copy this direct link:', shareUrl);
    }
};

document.addEventListener('DOMContentLoaded', () => {
    const config = window.LUMIERE_CONFIG || {};
    const waNumber = config.whatsappNumber || "972537926529";
    const defaultMsg = encodeURIComponent("Hello, I am interested in exploring the Lumière fine lab-grown diamond collection.");
    
    document.querySelectorAll('#nav-whatsapp-btn, #hero-whatsapp-btn, #footer-whatsapp-btn, #footer-whatsapp-text, #contact-whatsapp-btn').forEach(btn => {
        if (btn) btn.href = `https://wa.me/${waNumber}?text=${defaultMsg}`;
    });

    fetchInventory();

    document.getElementById('search-input')?.addEventListener('input', applyFiltersAndSorting);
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
                    <p class="text-sm text-muted font-light">Unable to connect to live inventory at this moment.</p>
                    <button onclick="fetchInventory()" class="bg-charcoal text-ivory px-6 py-3 text-[11px] uppercase tracking-[0.2em] hover:bg-champagne transition">
                        Retry Connection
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
    const metals = [...new Set(uniqueProducts.map(p => p.metal))].filter(Boolean).sort();

    const catSelect = document.getElementById('category-filter');
    if (catSelect) {
        catSelect.innerHTML = '<option value="all">All Categories</option>';
        categories.forEach(cat => {
            const opt = document.createElement('option');
            opt.value = cat;
            opt.textContent = cat;
            catSelect.appendChild(opt);
        });
    }

    const metalSelect = document.getElementById('metal-filter');
    if (metalSelect) {
        metalSelect.innerHTML = '<option value="all">All Materials</option>';
        metals.forEach(metal => {
            const opt = document.createElement('option');
            opt.value = metal;
            opt.textContent = metal;
            metalSelect.appendChild(opt);
        });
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
            (p.category && p.category.toLowerCase().includes(searchTerm)) ||
            (p.metal && p.metal.toLowerCase().includes(searchTerm)) ||
            (p.goldColor && p.goldColor.toLowerCase().includes(searchTerm)) ||
            (p.clarity && String(p.clarity).toLowerCase().includes(searchTerm));

        const matchCategory = selectedCategory === 'all' || p.category === selectedCategory;
        const matchMetal = selectedMetal === 'all' || p.metal === selectedMetal;

        return matchSearch && matchCategory && matchMetal;
    });

    if (sortBy === 'price-asc') {
        filteredProducts.sort((a, b) => (getIlsPriceNumber(a.price) || 0) - (getIlsPriceNumber(b.price) || 0));
    } else if (sortBy === 'price-desc') {
        filteredProducts.sort((a, b) => (getIlsPriceNumber(b.price) || 0) - (getIlsPriceNumber(a.price) || 0));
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
    if (p.metal) pills.push(escapeHtml(p.metal));
    if (p.goldColor) pills.push(escapeHtml(p.goldColor));
    if (p.stoneColor && p.clarity) pills.push(`${escapeHtml(p.stoneColor)} / ${escapeHtml(p.clarity)}`);
    else if (p.clarity) pills.push(escapeHtml(p.clarity));

    if (pills.length === 0) return '';
    return `
        <div class="flex flex-wrap gap-1.5 pt-2">
            ${pills.slice(0, 3).map(tag => `<span class="text-[10px] tracking-wider uppercase px-2 py-0.5 bg-ivory border border-cream text-muted">${tag}</span>`).join('')}
        </div>
    `;
}

function renderCatalog(products) {
    const grid = document.getElementById('product-grid');
    const emptyState = document.getElementById('empty-state');
    const resultsCount = document.getElementById('results-count');

    if (!grid) return;

    if (resultsCount) {
        resultsCount.textContent = `Showing ${products.length} unique fine jewelry design${products.length === 1 ? '' : 's'}`;
    }

    if (products.length === 0) {
        grid.innerHTML = '';
        if (emptyState) emptyState.classList.remove('hidden');
        return;
    }

    if (emptyState) emptyState.classList.add('hidden');
    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';

    grid.innerHTML = products.map(p => {
        const isFav = favorites.some(fav => String(fav.modelNumber) === String(p.modelNumber));
        const imgSrc = p.image && p.image.startsWith('http') ? p.image : fallbackImg;
        const displayName = escapeHtml(p.details || `Model ${p.modelNumber} Fine Jewelry`);
        const safeModelJs = escapeJsArg(p.modelNumber);
        const formattedIls = formatPriceILS(p.price);
        const hasNumericPrice = getIlsPriceNumber(p.price) !== null;

        return `
            <article class="bg-white border border-cream group flex flex-col justify-between transition duration-500 hover:border-champagne/60 hover:shadow-xl">
                <!-- Product Media -->
                <div class="relative bg-[#F6F3EC] aspect-square overflow-hidden cursor-pointer flex items-center justify-center" onclick="openProductModal('${safeModelJs}')">
                    <img src="${escapeHtml(imgSrc)}" alt="${displayName}" loading="lazy"
                         class="w-full h-full object-contain p-5 sm:p-6 group-hover:scale-105 transition duration-700 ease-out"
                         onerror="this.src='${escapeHtml(fallbackImg)}'">
                    
                    <span class="absolute top-3.5 left-3.5 bg-white/95 backdrop-blur-sm border border-cream px-3 py-1 text-[10px] tracking-[0.18em] uppercase text-charcoal font-medium">
                        ${p.stockCount} In Stock
                    </span>

                    <!-- Top-Right Action Stack: Wishlist + Quick Share (Always accessible on mobile & desktop) -->
                    <div class="absolute top-3.5 right-3.5 flex flex-col gap-2">
                        <button type="button" onclick="event.stopPropagation(); toggleFavorite('${safeModelJs}')"
                                title="Save to Wishlist" aria-label="Toggle Wishlist"
                                class="w-10 h-10 bg-white/95 backdrop-blur-sm border border-cream flex items-center justify-center text-charcoal hover:border-champagne hover:text-champagne transition">
                            <i class="${isFav ? 'fas text-champagne' : 'far'} fa-heart text-sm"></i>
                        </button>
                        <button type="button" onclick="event.stopPropagation(); copyProductShareLink('${safeModelJs}', this)"
                                title="Copy Direct Link" aria-label="Copy Share Link"
                                class="w-10 h-10 bg-white/95 backdrop-blur-sm border border-cream flex items-center justify-center text-charcoal hover:border-champagne hover:text-champagne-dark transition sm:opacity-0 sm:group-hover:opacity-100">
                            <i class="fas fa-link text-xs"></i>
                        </button>
                    </div>

                    <div class="hidden sm:block absolute inset-x-0 bottom-0 bg-charcoal/90 text-ivory py-2.5 text-center text-[10px] uppercase tracking-[0.22em] opacity-0 translate-y-2 group-hover:opacity-100 group-hover:translate-y-0 transition duration-300">
                        Inspect Specifications
                    </div>
                </div>

                <!-- Card Body -->
                <div class="p-5 sm:p-6 flex-1 flex flex-col justify-between space-y-5">
                    <div class="space-y-1.5">
                        <div class="flex items-center justify-between text-[10px] text-muted tracking-[0.2em] uppercase">
                            <span class="text-champagne-dark font-medium">${escapeHtml(p.category || 'Fine Jewelry')}</span>
                            <span>Model ${escapeHtml(p.modelNumber)}</span>
                        </div>
                        <h3 class="font-serif text-xl font-normal text-charcoal cursor-pointer group-hover:text-champagne-dark transition line-clamp-2 leading-snug"
                            onclick="openProductModal('${safeModelJs}')">
                            ${displayName}
                        </h3>
                        ${buildQuickSpecPills(p)}
                    </div>

                    <!-- Shekel Price & Details CTA -->
                    <div class="flex items-end justify-between pt-4 border-t border-cream gap-3">
                        <div>
                            <span class="font-serif text-2xl font-medium text-charcoal leading-none block">${formattedIls}</span>
                            ${hasNumericPrice ? `<span class="text-[10px] text-muted font-light tracking-wider uppercase mt-1 block">Incl. VAT</span>` : ''}
                        </div>
                        <button type="button" onclick="openProductModal('${safeModelJs}')"
                                class="text-[10px] uppercase tracking-[0.2em] text-charcoal font-medium hover:text-champagne-dark transition flex items-center gap-1.5 py-1 shrink-0">
                            <span>Details</span>
                            <i class="fas fa-arrow-right text-[9px]"></i>
                        </button>
                    </div>
                </div>
            </article>
        `;
    }).join('');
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
        const displayName = escapeHtml(p.details || `Model ${p.modelNumber}`);
        const catLabel = escapeHtml(p.category || 'Fine Jewelry');
        const imgSrc = p.image && p.image.startsWith('http') ? p.image : fallbackImg;
        const formattedIls = formatPriceILS(p.price);

        return `
            <button type="button"
                    ${isClone ? 'aria-hidden="true" tabindex="-1"' : ''}
                    onclick="openProductModal('${safeModelJs}')"
                    class="luxury-carousel-card w-[240px] sm:w-[285px] shrink-0 text-left group focus:outline-none">
                <div class="aspect-square bg-[#F4F3F0] overflow-hidden mb-3.5 relative flex items-center justify-center p-5">
                    <img src="${escapeHtml(imgSrc)}" alt="${displayName}" loading="lazy"
                         class="w-full h-full object-contain group-hover:scale-105 transition duration-700 ease-out"
                         onerror="this.src='${escapeHtml(fallbackImg)}'">
                </div>
                <p class="text-[10px] uppercase tracking-[0.2em] text-champagne-dark font-medium">${catLabel}</p>
                <h3 class="font-serif text-lg sm:text-xl text-charcoal group-hover:text-champagne-dark transition truncate mt-0.5">${displayName}</h3>
                <p class="text-xs text-muted mt-1">Starting from ${formattedIls}</p>
            </button>
        `;
    };

    const baseHtml = editItems.map(p => buildCardHtml(p, false)).join('');
    const cloneHtml = editItems.map(p => buildCardHtml(p, true)).join('');
    track.innerHTML = baseHtml + cloneHtml;
    if (viewport) viewport.scrollLeft = 0;
}
function openProductModal(modelNumber) {
    const p = uniqueProducts.find(item => String(item.modelNumber) === String(modelNumber));
    if (!p) return;

    const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
    const imgSrc = p.image && p.image.startsWith('http') ? p.image : fallbackImg;
    const isFav = favorites.some(fav => String(fav.modelNumber) === String(p.modelNumber));
    const displayName = escapeHtml(p.details || `Model ${p.modelNumber} Fine Jewelry`);
    const safeModelJs = escapeJsArg(p.modelNumber);
    const formattedIls = formatPriceILS(p.price);
    const hasNumericPrice = getIlsPriceNumber(p.price) !== null;

    const modalImg = document.getElementById('modal-image');
    if (modalImg) {
        modalImg.src = imgSrc;
        modalImg.onerror = function() { this.src = fallbackImg; };
    }
    
    const specRows = [
        ['Model Number', p.modelNumber],
        ['Gold / Metal', p.metal],
        ['Gold Tone', p.goldColor],
        ['Total Carat Weight', p.caratWeight ? `${p.caratWeight} CT` : null],
        ['Diamond Color', p.stoneColor],
        ['Diamond Clarity', p.clarity],
        ['Stone Count', p.stoneAmount],
        ['Gold Weight', p.itemWeight ? `${p.itemWeight} GR` : null]
    ].filter(([, val]) => Boolean(val));

    let specsHtml = specRows.map(([label, val]) => `
        <div class="flex justify-between py-2 border-b border-cream/80 text-xs">
            <span class="text-muted font-light">${escapeHtml(label)}</span>
            <span class="font-medium text-charcoal">${escapeHtml(val)}</span>
        </div>
    `).join('');

    specsHtml += `
        <div class="flex justify-between items-center py-2.5 border-b border-cream text-xs">
            <span class="text-muted font-light">Live Stock</span>
            <button type="button" onclick="openModelVariantsPage('${safeModelJs}')" 
                    class="font-medium text-champagne-dark underline hover:text-charcoal transition cursor-pointer flex items-center gap-1.5 py-0.5"
                    title="Inspect each individual certified piece ID in stock">
                <span>View ${p.stockCount} Piece${p.stockCount === 1 ? '' : 's'} in Stock</span>
                <i class="fas fa-arrow-right text-[9px]"></i>
            </button>
        </div>
    `;

    const detailsContainer = document.getElementById('modal-details-container');
    if (detailsContainer) {
        detailsContainer.innerHTML = `
            <div class="space-y-4 sm:space-y-5">
                <div class="space-y-1.5">
                    <div class="flex items-center justify-between sm:pr-10">
                        <span class="text-[10px] uppercase tracking-[0.24em] text-champagne-dark font-semibold">${escapeHtml(p.category || 'Fine Jewelry')}</span>
                        <span class="text-[11px] uppercase tracking-widest text-muted">Model ${escapeHtml(p.modelNumber)}</span>
                    </div>
                    <h2 class="font-serif text-2xl sm:text-3xl font-normal text-charcoal leading-tight">${displayName}</h2>
                </div>

                <div class="pb-3 border-b border-cream flex flex-wrap items-baseline gap-2.5">
                    <span class="font-serif text-3xl font-medium text-charcoal">${formattedIls}</span>
                    ${hasNumericPrice ? `<span class="text-[11px] text-muted font-light uppercase tracking-widest">Incl. VAT (כולל מע״מ)</span>` : ''}
                </div>
                
                <div class="space-y-0.5">
                    ${specsHtml}
                </div>
            </div>

            <div class="space-y-3 pt-6">
                <button type="button" onclick="inquireProductWhatsApp('${safeModelJs}', '${escapeJsArg(p.price)}')"
                        class="w-full bg-charcoal text-ivory py-4 text-[11px] tracking-[0.22em] uppercase hover:bg-champagne transition flex items-center justify-center gap-2.5">
                    <i class="fab fa-whatsapp text-base"></i>
                    <span>Inquire With Concierge</span>
                </button>

                <div class="grid grid-cols-3 gap-2">
                    <button type="button" onclick="openModelVariantsPage('${safeModelJs}')"
                            class="border border-cream bg-ivory py-3 px-2 text-[10px] tracking-[0.12em] uppercase text-charcoal hover:border-champagne transition flex items-center justify-center gap-1.5">
                        <i class="far fa-gem text-champagne-dark"></i>
                        <span>All ${p.stockCount} IDs</span>
                    </button>
                    <button type="button" onclick="toggleFavorite('${safeModelJs}'); openProductModal('${safeModelJs}');"
                            class="border border-cream bg-white py-3 px-2 text-[10px] tracking-[0.12em] uppercase text-charcoal hover:border-champagne hover:text-champagne-dark transition flex items-center justify-center gap-1.5">
                        <i class="${isFav ? 'fas text-champagne' : 'far'} fa-heart"></i>
                        <span>${isFav ? 'Saved' : 'Wishlist'}</span>
                    </button>
                    <button type="button" onclick="copyProductShareLink('${safeModelJs}', this)"
                            class="border border-cream bg-white py-3 px-2 text-[10px] tracking-[0.12em] uppercase text-charcoal hover:border-champagne hover:text-champagne-dark transition flex items-center justify-center gap-1.5">
                        <i class="fas fa-link text-[10px]"></i>
                        <span>Share</span>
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

    if (badgeEl) badgeEl.textContent = `Model ${modelNumber} • ${matchingPieces.length} Certified Piece${matchingPieces.length === 1 ? '' : 's'} Ready`;
    if (titleEl) titleEl.textContent = first.details || `Available Pieces for Model ${modelNumber}`;

    if (!grid) return;

    if (matchingPieces.length === 0) {
        grid.innerHTML = `<div class="col-span-full text-center py-12 text-muted text-sm">No individual pieces found in stock for this model.</div>`;
    } else {
        const fallbackImg = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.fallbackImage) || 'lumiere-logo.png';
        const waNumber = (window.LUMIERE_CONFIG && window.LUMIERE_CONFIG.whatsappNumber) || "972537926529";

        grid.innerHTML = matchingPieces.map(piece => {
            const imgSrc = piece.image && piece.image.startsWith('http') ? piece.image : fallbackImg;
            const formattedIls = formatPriceILS(piece.price);
            const hasNumericPrice = getIlsPriceNumber(piece.price) !== null;
            const safeModelJs = escapeJsArg(piece.modelNumber);
            const safeIdJs = escapeJsArg(piece.id);
            const shareUrl = buildProductShareUrl(piece.modelNumber, piece.id);

            const certDisplay = piece.certificate
                ? (String(piece.certificate).startsWith('http')
                    ? `<a href="${escapeHtml(piece.certificate)}" target="_blank" rel="noopener" class="text-champagne-dark underline hover:text-charcoal">View Certificate &rarr;</a>`
                    : `<span class="font-medium text-charcoal">${escapeHtml(piece.certificate)}</span>`)
                : null;

            const specList = [
                ['Item ID', `#${piece.id}`, true],
                ['Model Number', piece.modelNumber, false],
                ['Metal', piece.metal, false],
                ['Gold Color', piece.goldColor, false],
                ['Carat Weight', piece.caratWeight ? `${piece.caratWeight} CT` : null, false],
                ['Diamond Color', piece.stoneColor, false],
                ['Clarity', piece.clarity, false],
                ['Stone Amount', piece.stoneAmount, false],
                ['Item Weight', piece.itemWeight ? `${piece.itemWeight} GR` : null, false]
            ].filter(([, val]) => Boolean(val));

            let rowsHtml = specList.map(([label, val, bold]) => `
                <div class="flex justify-between py-1.5 border-b border-cream/80">
                    <span class="text-muted font-light">${escapeHtml(label)}</span>
                    <span class="${bold ? 'font-semibold' : 'font-medium'} text-charcoal">${escapeHtml(val)}</span>
                </div>
            `).join('');

            if (certDisplay) {
                rowsHtml += `
                    <div class="flex justify-between py-1.5 border-b border-cream/80">
                        <span class="text-muted font-light">Certificate</span>
                        ${certDisplay}
                    </div>
                `;
            }

            const clientLine = getLoggedInCustomerLine();
            const waMsg = encodeURIComponent(
                `Hello Lumière, I am interested in this specific in-stock piece:${clientLine}\n• Item ID: #${piece.id}\n• Model: ${piece.modelNumber}\n• Description: ${piece.details || ''}\n• Carat: ${piece.caratWeight || '-'} CT | Color: ${piece.stoneColor || '-'} | Clarity: ${piece.clarity || '-'}\n• Price: ${formattedIls} (Incl. VAT)\n• Link: ${shareUrl}`
            );

            return `
                <article class="bg-white border border-cream flex flex-col justify-between overflow-hidden transition duration-500 hover:border-champagne/60 hover:shadow-xl">
                    <div>
                        <div class="relative h-64 bg-[#F6F3EC] overflow-hidden flex items-center justify-center">
                            <img src="${escapeHtml(imgSrc)}" alt="Item #${escapeHtml(piece.id)}" loading="lazy"
                                 class="w-full h-full object-contain p-5"
                                 onerror="this.src='${escapeHtml(fallbackImg)}'">
                            <span class="absolute top-3.5 left-3.5 bg-charcoal text-ivory px-3 py-1 text-[10px] font-medium tracking-[0.2em] uppercase">
                                ID #${escapeHtml(piece.id)}
                            </span>
                            <span class="absolute top-3.5 right-3.5 bg-white/95 text-emerald-800 px-2.5 py-1 text-[10px] font-medium tracking-[0.16em] uppercase border border-cream">
                                Ready Stock
                            </span>
                        </div>

                        <div class="p-5 sm:p-6 space-y-4">
                            <div class="border-b border-cream pb-3">
                                <span class="text-[10px] uppercase tracking-[0.22em] text-champagne-dark font-medium block">Individual Certified Piece</span>
                                <div class="flex items-baseline justify-between mt-1.5">
                                    <div class="flex items-baseline gap-2">
                                        <span class="font-serif text-2xl font-medium text-charcoal">${formattedIls}</span>
                                        ${hasNumericPrice ? `<span class="text-[10px] text-muted uppercase tracking-wider">Incl. VAT</span>` : ''}
                                    </div>
                                    <span class="text-xs text-muted">ID #${escapeHtml(piece.id)}</span>
                                </div>
                                ${piece.details ? `<p class="text-xs text-muted font-light mt-2 line-clamp-2">${escapeHtml(piece.details)}</p>` : ''}
                            </div>

                            <div class="space-y-0.5 text-xs">
                                ${rowsHtml}
                            </div>
                        </div>
                    </div>

                    <div class="p-5 sm:p-6 pt-0 space-y-2.5">
                        <a href="https://wa.me/${waNumber}?text=${waMsg}" target="_blank" rel="noopener"
                           class="w-full bg-charcoal text-ivory py-3.5 text-[11px] tracking-[0.2em] uppercase hover:bg-champagne transition flex items-center justify-center gap-2">
                            <i class="fab fa-whatsapp text-sm"></i>
                            <span>Inquire ID #${escapeHtml(piece.id)}</span>
                        </a>
                        <button type="button" onclick="copyProductShareLink('${safeModelJs}', this, '${safeIdJs}')"
                                class="w-full border border-cream bg-ivory py-2.5 text-[10px] tracking-[0.18em] uppercase text-charcoal hover:border-champagne transition flex items-center justify-center gap-1.5">
                            <i class="fas fa-link text-[10px]"></i>
                            <span>Copy Link to ID #${escapeHtml(piece.id)}</span>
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
    renderCatalog(filteredProducts);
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
                <p class="font-serif text-xl text-charcoal">Your wishlist is empty</p>
                <p class="text-xs text-muted font-light max-w-xs mx-auto">Tap the heart icon on any jewelry piece to curate your personal shortlist.</p>
            </div>
        `;
    } else {
        container.innerHTML = favorites.map(f => {
            const liveItem = uniqueProducts.find(item => String(item.modelNumber) === String(f.modelNumber)) || f;
            const displayName = escapeHtml(liveItem.details || `Model ${liveItem.modelNumber}`);
            const safeModelJs = escapeJsArg(liveItem.modelNumber);
            const formattedIls = formatPriceILS(liveItem.price);
            return `
                <div class="flex items-center gap-3.5 p-3.5 bg-ivory border border-cream hover:border-champagne/60 transition">
                    <img src="${escapeHtml(liveItem.image || fallbackImg)}" alt="${displayName}"
                         onclick="closeFavoritesModal(); openProductModal('${safeModelJs}');"
                         class="w-16 h-16 object-contain p-1.5 bg-white border border-cream cursor-pointer shrink-0"
                         onerror="this.src='${escapeHtml(fallbackImg)}'">
                    <div class="flex-1 min-w-0 cursor-pointer" onclick="closeFavoritesModal(); openProductModal('${safeModelJs}');">
                        <span class="text-[10px] uppercase tracking-widest text-champagne-dark block">Model ${escapeHtml(liveItem.modelNumber)}</span>
                        <h4 class="font-serif text-base text-charcoal truncate">${displayName}</h4>
                        <p class="text-xs text-muted">${formattedIls} &bull; ${liveItem.stockCount || 1} in stock</p>
                    </div>
                    <button type="button" onclick="copyProductShareLink('${safeModelJs}', this)"
                            title="Copy Direct Link"
                            class="text-muted hover:text-champagne-dark p-2 transition">
                        <i class="fas fa-link text-xs"></i>
                    </button>
                    <button type="button" onclick="toggleFavorite('${safeModelJs}'); openFavoritesModal();"
                            aria-label="Remove item"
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
        if (user && (user.fullName || user.pointOfContact)) {
            return `\nClient: ${user.fullName || ''}${user.pointOfContact ? ' (' + user.pointOfContact + ')' : ''}`;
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
        `Hello Lumière, I am interested in the following piece:${clientLine}\n• Model: ${model}\n• Listed Price: ${formattedIls} (Incl. VAT)\n• Link: ${shareUrl}\nCould you please share live availability and details?`
    );
    window.open(`https://wa.me/${waNumber}?text=${message}`, '_blank', 'noopener');
}

function inquireWishlistWhatsApp() {
    if (favorites.length === 0) return;
    const config = window.LUMIERE_CONFIG || {};
    const waNumber = config.whatsappNumber || "972537926529";
    const clientLine = getLoggedInCustomerLine();
    
    const itemsText = favorites.map(f => {
        const liveItem = uniqueProducts.find(item => String(item.modelNumber) === String(f.modelNumber)) || f;
        return `• ${liveItem.details || 'Model ' + liveItem.modelNumber} (Model: ${liveItem.modelNumber}) — ${formatPriceILS(liveItem.price)} (${liveItem.stockCount || 1} in stock)\n  ${buildProductShareUrl(liveItem.modelNumber)}`;
    }).join('\n');

    const message = encodeURIComponent(
        `Hello Lumière, I would like to inquire about my saved wishlist pieces:${clientLine}\n\n${itemsText}\n\nCould you please share more details and availability?`
    );
    window.open(`https://wa.me/${waNumber}?text=${message}`, '_blank', 'noopener');
}
