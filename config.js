// ============================================================================
// LUMIÈRE CONFIGURATION & DAILY USD -> ILS EXCHANGE RATE SYNC
// ============================================================================

const FALLBACK_ILS_RATE = 3.35; // Safe baseline if live exchange-rate APIs are unreachable
const RATE_CACHE_KEY = 'lumiere_usd_ils_rate_v1';
const RATE_TTL_MS = 24 * 60 * 60 * 1000; // Refresh once every 24 hours

// Backward-compatible global variable
var ILS_FIXED_RATE = FALLBACK_ILS_RATE;

window.LUMIERE_CONFIG = {
    appName: "Lumière Fine Diamond Jewelry",
    brandFounder: "Shimon Elbaz",
    whatsappNumber: "972537926529",
    currency: "ILS",
    apiUrl: "https://script.google.com/macros/s/AKfycbw1eScrODHrz0xgpkfHwvA0R89-I_U4YBlHPUq7pIWwyONjLsw70qMsrrksNy9vUj9f/exec",
    fallbackImage: "https://raw.githubusercontent.com/ShanaKayman1/lumiere-website/main/lumiere-logo.png",
    instagramUrl: "https://www.instagram.com/lumiere_finejewelry",

    // Shekel Conversion Settings (converts your USD Google Sheet prices -> ₪ incl. 18% VAT)
    ilsRate: FALLBACK_ILS_RATE,
    vatMultiplier: 1.0,       // Standard 18% Israeli VAT (set to 1.0 if you prefer pre-VAT)
    rateBuffer: 0.00,          // Optional spread in ₪ (e.g., 0.05 adds 5 agorot per $1)
    pricesAlreadyInILS: false  // Keep false while your Google Sheet prices are entered in USD
};

(function syncDailyUsdToIlsRate() {
    if (window.LUMIERE_CONFIG.pricesAlreadyInILS) return;

function refreshRenderedPricesIfReady() {
    if (typeof window.applyFiltersAndSorting === 'function') {
        const grid = document.getElementById('product-grid');
        if (grid && grid.children.length > 0) {
            window.applyFiltersAndSorting();
        }
    }
    if (typeof renderLumiereEditCarousel === 'function' && Array.isArray(window.uniqueProducts) && window.uniqueProducts.length > 0) {
        renderLumiereEditCarousel(window.uniqueProducts);
    }
}


    function applyRate(rawRate) {
        const numericRate = Number(rawRate);
        // Sanity range check so malformed responses cannot distort prices
        if (!numericRate || isNaN(numericRate) || numericRate < 2.5 || numericRate > 5.5) {
            return false;
        }

        const buffer = Number(window.LUMIERE_CONFIG.rateBuffer) || 0;
        const effectiveRate = Number((numericRate + buffer).toFixed(4));

        window.LUMIERE_CONFIG.ilsRate = effectiveRate;
        ILS_FIXED_RATE = effectiveRate;
        refreshRenderedPricesIfReady();
        return true;
    }

    // 1. Load cached rate from localStorage first for instant rendering
    try {
        const cachedRaw = localStorage.getItem(RATE_CACHE_KEY);
        if (cachedRaw) {
            const cached = JSON.parse(cachedRaw);
            const age = Date.now() - Number(cached.timestamp || 0);

            if (cached.rate && age < RATE_TTL_MS) {
                applyRate(cached.rate);
                return; // Fresh (< 24h), skip network fetch
            }
            if (cached.rate) {
                applyRate(cached.rate); // Use last known rate while refreshing in background
            }
        }
    } catch (_) {
        // Ignore storage restrictions in private browsing
    }

    // 2. Fetch today's live USD -> ILS rate (Primary + Backup CORS-enabled feeds)
    const endpoints = [
        {
            url: 'https://open.er-api.com/v6/latest/USD',
            extract: (data) => data && data.rates && data.rates.ILS
        },
        {
            url: 'https://api.frankfurter.dev/v1/latest?base=USD&symbols=ILS',
            extract: (data) => data && data.rates && data.rates.ILS
        }
    ];

    (async function fetchWithFallback() {
        for (const source of endpoints) {
            try {
                const controller = new AbortController();
                const timeoutId = setTimeout(() => controller.abort(), 4500);

                const res = await fetch(source.url, { signal: controller.signal });
                clearTimeout(timeoutId);

                if (!res.ok) continue;
                const data = await res.json();
                const liveRate = Number(source.extract(data));

                if (applyRate(liveRate)) {
                    try {
                        localStorage.setItem(RATE_CACHE_KEY, JSON.stringify({
                            rate: liveRate,
                            timestamp: Date.now(),
                            provider: source.url
                        }));
                    } catch (_) {}
                    return;
                }
            } catch (_) {
                // Fall back to secondary endpoint or FALLBACK_ILS_RATE
            }
        }
    })();
})();
