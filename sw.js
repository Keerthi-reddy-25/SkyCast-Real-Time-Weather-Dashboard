// sw.js - Service Worker for PWA

const CACHE_NAME = 'skycast-v1';
const ASSETS_TO_CACHE = [
    './',
    './index.html',
    './style.css',
    './js/app.js',
    './js/api.js',
    './js/ui.js',
    './js/utils.js',
    './js/storage.js',
    './js/charts.js',
    'https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700&family=Outfit:wght@400;600;700&display=swap',
    'https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.0/css/all.min.css',
    'https://cdn.jsdelivr.net/npm/chart.js'
];

// Install Event
self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
        .then(cache => {
            console.log('Opened cache');
            return cache.addAll(ASSETS_TO_CACHE);
        })
    );
});

// Activate Event
self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys().then(cacheNames => {
            return Promise.all(
                cacheNames.map(cacheName => {
                    if (cacheName !== CACHE_NAME) {
                        return caches.delete(cacheName);
                    }
                })
            );
        })
    );
});

// Fetch Event
self.addEventListener('fetch', event => {
    // Exclude API calls from cache to always get fresh data if online
    if (event.request.url.includes('api.open-meteo.com') || 
        event.request.url.includes('geocoding-api.open-meteo.com') ||
        event.request.url.includes('air-quality-api.open-meteo.com')) {
        
        event.respondWith(
            fetch(event.request).catch(() => {
                // Return a custom offline response or cached API data if implemented
                return new Response(JSON.stringify({ error: "Offline mode. No recent weather data." }), {
                    headers: { 'Content-Type': 'application/json' }
                });
            })
        );
        return;
    }

    event.respondWith(
        caches.match(event.request)
        .then(response => {
            if (response) {
                return response;
            }
            return fetch(event.request).then(
                response => {
                    // Check if we received a valid response
                    if(!response || response.status !== 200 || response.type !== 'basic') {
                        return response;
                    }

                    // IMPORTANT: Clone the response. A response is a stream
                    // and because we want the browser to consume the response
                    // as well as the cache consuming the response, we need
                    // to clone it so we have two streams.
                    var responseToCache = response.clone();

                    caches.open(CACHE_NAME)
                    .then(cache => {
                        cache.put(event.request, responseToCache);
                    });

                    return response;
                }
            );
        }).catch(() => {
            // Fallback for offline mode if index.html is missing
        })
    );
});
