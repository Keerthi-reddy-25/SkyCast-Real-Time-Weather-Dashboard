// script.js - Self-contained JS for the Weather Dashboard

const API = {
    geo: 'https://geocoding-api.open-meteo.com/v1/search',
    weather: 'https://api.open-meteo.com/v1/forecast',
    aqi: 'https://air-quality-api.open-meteo.com/v1/air-quality',
    reverse: 'https://api.bigdatacloud.net/data/reverse-geocode-client'
};

const STORAGE_KEY = 'skycast_data';
let appData = loadData();
let chartInstance = null;
let currentLoc = null;
let currentWeatherData = null;

// Initialization
document.addEventListener('DOMContentLoaded', () => {
    initTheme();
    initSettings();
    setupEvents();
    
    // Initial Load
    if (navigator.geolocation) {
        showLoading(true);
        navigator.geolocation.getCurrentPosition(
            async (pos) => {
                const lat = pos.coords.latitude;
                const lon = pos.coords.longitude;
                const locInfo = await fetchReverseGeo(lat, lon);
                await loadWeather(locInfo || { name: "Current Location", lat, lon });
                showLoading(false);
            },
            async () => {
                await loadDefault();
                showLoading(false);
            },
            { timeout: 5000 }
        );
    } else {
        loadDefault();
    }
});

// Load Default
async function loadDefault() {
    if (appData.recent.length > 0) {
        await loadWeather(appData.recent[0]);
    } else {
        await loadWeather({ name: "London", country: "United Kingdom", lat: 51.5085, lon: -0.1257 });
    }
}

// Data fetching
async function loadWeather(loc) {
    try {
        currentLoc = loc;
        showSkeletons();
        
        const params = new URLSearchParams({
            latitude: loc.lat,
            longitude: loc.lon,
            current: 'temperature_2m,relative_humidity_2m,apparent_temperature,is_day,precipitation,weather_code,wind_speed_10m,wind_direction_10m,surface_pressure',
            hourly: 'temperature_2m,weather_code,relative_humidity_2m,wind_speed_10m',
            daily: 'weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max',
            timezone: 'auto'
        });
        
        const aqiParams = new URLSearchParams({
            latitude: loc.lat,
            longitude: loc.lon,
            current: 'us_aqi',
            timezone: 'auto'
        });

        const [wRes, aRes] = await Promise.all([
            fetch(`${API.weather}?${params}`),
            fetch(`${API.aqi}?${aqiParams}`).catch(() => null)
        ]);

        if (!wRes.ok) throw new Error('Weather API failed');
        const weatherData = await wRes.json();
        
        let aqi = null;
        if (aRes && aRes.ok) {
            const aqiData = await aRes.json();
            aqi = aqiData.current?.us_aqi;
        }

        
        currentWeatherData = weatherData;
        weatherData.aqi = aqi;
        
        updateUI(weatherData, loc);
        updateChart(weatherData.hourly);
        updateMap(loc);
        
        // Save to recent
        addToRecent(loc);
        renderLists();
        
        document.getElementById('fav-btn').classList.toggle('fav-on', isFav(loc.name));

    } catch (err) {
        console.error(err);
        showError("Failed to fetch weather data.");
    }
}

async function searchCity(query) {
    try {
        const res = await fetch(`${API.geo}?name=${encodeURIComponent(query)}&count=5&language=en&format=json`);
        if (!res.ok) throw new Error('Geocoding failed');
        const data = await res.json();
        return data.results || [];
    } catch (err) {
        console.error(err);
        return [];
    }
}

async function fetchReverseGeo(lat, lon) {
    try {
        const res = await fetch(`${API.reverse}?latitude=${lat}&longitude=${lon}&localityLanguage=en`);
        if (!res.ok) return null;
        const data = await res.json();
        return {
            name: data.city || data.locality || "Unknown",
            country: data.countryName,
            lat, lon
        };
    } catch {
        return null;
    }
}

// Background Image Handling
function updateBackground(mapCode, isDark) {
    const bgEl = document.getElementById('bg');
    if (appData.bgStyle === 'image') {
        let query = 'weather';
        if (mapCode.b === 'bg-sunny') query = 'clear+sky+sunny';
        if (mapCode.b === 'bg-cloudy') query = 'cloudy+sky';
        if (mapCode.b === 'bg-rainy') query = 'rain+weather';
        if (mapCode.b === 'bg-snowy') query = 'snow+winter';
        if (mapCode.b === 'bg-thunder') query = 'lightning+storm';
        if (mapCode.b === 'bg-night') query = 'night+sky+stars';
        
        // Using Unsplash Source API for random weather images
        bgEl.style.backgroundImage = `url('https://source.unsplash.com/1600x900/?${query}')`;
        bgEl.style.backgroundSize = 'cover';
        bgEl.style.backgroundPosition = 'center';
        // Add overlay to ensure text is readable over photos
        bgEl.style.boxShadow = isDark ? 'inset 0 0 0 2000px rgba(15,23,42,0.85)' : 'inset 0 0 0 2000px rgba(255,255,255,0.4)';
    } else {
        bgEl.style.backgroundImage = '';
        bgEl.style.boxShadow = '';
        bgEl.className = mapCode.b;
    }
}

// UI Updating
function updateUI(data, loc) {
    removeSkeletons();
    
    const cur = data.current;
    const daily = data.daily;
    const map = getWeatherMap(cur.weather_code, cur.is_day);
    const isDark = document.body.classList.contains('dark');
    
    // Header
    document.getElementById('loc-name').textContent = `${loc.name}${loc.country ? ', ' + loc.country : ''}`;
    document.getElementById('main-temp').textContent = formatTemp(cur.temperature_2m);
    document.getElementById('main-cond').textContent = map.text;
    document.getElementById('main-icon').className = `fa-solid ${map.icon}`;
    
    updateBackground(map, isDark);
    
    // Greeting & Date
    const h = new Date().getHours();
    document.getElementById('greeting').textContent = `Good ${h < 12 ? 'Morning' : h < 18 ? 'Afternoon' : 'Evening'}!`;
    document.getElementById('main-date').textContent = new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' });
    
    // Metrics
    document.getElementById('m-feels').textContent = formatTemp(cur.apparent_temperature);
    const td = cur.apparent_temperature - cur.temperature_2m;
    document.getElementById('m-feels-d').textContent = td > 1 ? "Feels warmer" : td < -1 ? "Feels colder" : "Similar to actual";
    
    document.getElementById('m-hum').textContent = `${cur.relative_humidity_2m}%`;
    document.getElementById('m-hum-d').textContent = cur.relative_humidity_2m > 60 ? "High humidity" : cur.relative_humidity_2m < 30 ? "Dry" : "Comfortable";
    
    document.getElementById('m-wind').textContent = formatWind(cur.wind_speed_10m);
    document.getElementById('m-wind-d').textContent = getWindDir(cur.wind_direction_10m);
    
    const uv = daily?.uv_index_max?.[0] || 0;
    document.getElementById('m-uv').textContent = Math.round(uv);
    document.getElementById('m-uv-d').textContent = uv > 7 ? "High" : uv > 3 ? "Moderate" : "Low";
    
    const aqi = data.aqi;
    document.getElementById('m-aqi').innerHTML = aqi !== null ? `${aqi} <span class="aqi-badge ${aqi > 100 ? 'aqi-bad' : aqi > 50 ? 'aqi-mod' : 'aqi-good'}">${aqi > 100 ? 'Poor' : aqi > 50 ? 'Mod' : 'Good'}</span>` : "--";
    document.getElementById('m-aqi-d').textContent = "US AQI Standard";
    
    document.getElementById('m-rise').textContent = daily?.sunrise?.[0] ? formatTime(daily.sunrise[0]) : "--:--";
    document.getElementById('m-set').textContent = daily?.sunset?.[0] ? formatTime(daily.sunset[0]) : "--:--";
    
    document.getElementById('m-pres').textContent = `${cur.surface_pressure ? Math.round(cur.surface_pressure) : '--'} hPa`;
    document.getElementById('m-pres-d').textContent = "Surface Level";
    
    // Ensure visibility is properly rounded, some weather APIs give weird formats. Assuming Open-Meteo returns meters or something if present, but current doesn't have visibility in the API request above.
    document.getElementById('m-vis').textContent = "-- km";
    document.getElementById('m-vis-d').textContent = "Data unavailable";

    // Forecast
    const fcList = document.getElementById('fc-list');
    fcList.innerHTML = '';
    for(let i=0; i<Math.min(7, daily.time.length); i++) {
        const dMap = getWeatherMap(daily.weather_code[i], 1);
        fcList.innerHTML += `
            <div class="fc-item">
                <div class="fc-day">${i===0 ? 'Today' : new Date(daily.time[i]).toLocaleDateString('en-US',{weekday:'short'})}</div>
                <i class="fa-solid ${dMap.icon} fc-icon"></i>
                <div class="fc-cond">${dMap.text}</div>
                <div class="fc-temps">
                    <span>${formatTemp(daily.temperature_2m_max[i])}</span>
                    <span class="fc-min">${formatTemp(daily.temperature_2m_min[i])}</span>
                </div>
            </div>
        `;
    }
    
    // Hourly Strip
    const hStrip = document.getElementById('hourly-strip');
    hStrip.innerHTML = '';
    const now = new Date();
    const curIdx = data.hourly.time.findIndex(t => new Date(t) >= now);
    const sIdx = curIdx >= 0 ? curIdx : 0;
    
    for(let i=sIdx; i<sIdx+24; i+=2) { // Every 2 hours
        if(!data.hourly.time[i]) break;
        const hMap = getWeatherMap(data.hourly.weather_code[i], 1);
        hStrip.innerHTML += `
            <div class="h-item">
                <span class="h-time">${i===sIdx ? 'Now' : formatTime(data.hourly.time[i])}</span>
                <i class="fa-solid ${hMap.icon}"></i>
                <span class="h-temp">${formatTemp(data.hourly.temperature_2m[i])}</span>
            </div>
        `;
    }

    // AI Insights
    let aiText = `Currently ${formatTemp(cur.temperature_2m, false)} and ${map.text.toLowerCase()}. `;
    if(daily) aiText += `Expect highs around ${formatTemp(daily.temperature_2m_max[0], false)}. `;
    if(cur.precipitation > 0) aiText += "Don't forget an umbrella! ";
    else if(cur.wind_speed_10m > 20) aiText += "It's a bit windy today. ";
    else if(cur.is_day && cur.temperature_2m > 20) aiText += "Great weather for outdoor activities.";
    document.getElementById('ai-summary').textContent = aiText;
    
    // Recs
    document.getElementById('rec-clothing').textContent = cur.apparent_temperature < 10 ? "Heavy coat & layers" : cur.apparent_temperature < 20 ? "Light jacket or sweater" : "T-shirt & comfortable clothes";
    document.getElementById('rec-activity').textContent = cur.precipitation > 0 ? "Indoor activities" : aqi > 100 ? "Limit outdoor exertion" : "Good for outdoors";
    
    // Mood
    const moodScore = (cur.temperature_2m > 15 && cur.temperature_2m < 28 && cur.precipitation === 0) ? 80 : cur.precipitation > 0 ? 30 : 50;
    document.getElementById('rec-mood').innerHTML = `Weather Mood <div class="mood-bar"><div class="mood-dot" style="left:${moodScore}%"></div></div>`;
}

// Chart
function updateChart(hourly) {
    if(!hourly) return;
    const ctx = document.getElementById('temp-chart').getContext('2d');
    const now = new Date();
    const sIdx = Math.max(0, hourly.time.findIndex(t => new Date(t) >= now));
    
    const labels = hourly.time.slice(sIdx, sIdx+24).map(t => formatTime(t));
    let data = hourly.temperature_2m.slice(sIdx, sIdx+24);
    
    // Apply conversions for chart
    if (appData.tempUnit === 'fahrenheit') {
        data = data.map(c => (c * 9/5) + 32);
    }
    
    const isDark = document.body.classList.contains('dark');
    const textColor = isDark ? '#94a3b8' : '#64748b';
    const gridColor = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';

    if(chartInstance) chartInstance.destroy();
    
    const labelExt = appData.tempUnit === 'fahrenheit' ? '°F' : '°C';
    
    chartInstance = new Chart(ctx, {
        type: 'line',
        data: {
            labels,
            datasets: [{
                label: `Temp (${labelExt})`,
                data,
                borderColor: '#3b82f6',
                backgroundColor: 'rgba(59,130,246,0.15)',
                borderWidth: 2,
                pointRadius: 0,
                fill: true,
                tension: 0.4
            }]
        },
        options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { display: false } },
            scales: {
                x: { ticks: { color: textColor, maxTicksLimit: 6 }, grid: { display: false } },
                y: { ticks: { color: textColor }, grid: { color: gridColor } }
            },
            interaction: { intersect: false, mode: 'index' }
        }
    });
}

// Events
function setupEvents() {
    const sInput = document.getElementById('search-input');
    const sDrop = document.getElementById('suggestions');
    let sTimeout;
    
    sInput.addEventListener('input', (e) => {
        clearTimeout(sTimeout);
        const q = e.target.value.trim();
        if(q.length < 2) { sDrop.classList.remove('show'); return; }
        
        sTimeout = setTimeout(async () => {
            const res = await searchCity(q);
            sDrop.innerHTML = '';
            if(res.length===0) {
                sDrop.innerHTML = '<div class="sug-item">No results</div>';
            } else {
                res.forEach(r => {
                    const d = document.createElement('div');
                    d.className = 'sug-item';
                    d.textContent = `${r.name}, ${r.admin1 ? r.admin1+', ' : ''}${r.country}`;
                    d.onclick = () => {
                        sInput.value = '';
                        sDrop.classList.remove('show');
                        loadWeather({ name: r.name, country: r.country, lat: r.latitude, lon: r.longitude });
                    };
                    sDrop.appendChild(d);
                });
            }
            sDrop.classList.add('show');
        }, 400);
    });

    document.addEventListener('click', e => {
        if(!sInput.contains(e.target) && !sDrop.contains(e.target)) sDrop.classList.remove('show');
    });

    // Voice Search
    document.getElementById('voice-btn').onclick = function() {
        const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
        if(!SR) return showError("Voice search not supported in this browser.");
        
        const rec = new SR();
        rec.onstart = () => { this.classList.add('listening'); sInput.placeholder="Listening..."; };
        rec.onresult = (e) => { sInput.value = e.results[0][0].transcript; sInput.dispatchEvent(new Event('input')); };
        rec.onend = () => { this.classList.remove('listening'); sInput.placeholder="Search city..."; };
        rec.start();
    };

    // Locate
    document.getElementById('locate-btn').onclick = () => {
        if(!navigator.geolocation) return showError("Geolocation unsupported");
        navigator.geolocation.getCurrentPosition(
            async pos => {
                const locInfo = await fetchReverseGeo(pos.coords.latitude, pos.coords.longitude);
                if(locInfo) loadWeather(locInfo);
            },
            () => showError("Location access denied")
        );
    };

    // Favorite
    document.getElementById('fav-btn').onclick = function() {
        if(!currentLoc) return;
        const exists = isFav(currentLoc.name);
        if(exists) appData.favs = appData.favs.filter(f => f.name !== currentLoc.name);
        else appData.favs.push(currentLoc);
        
        saveData();
        renderLists();
        this.classList.toggle('fav-on', !exists);
    };

    // Theme Toggle
    document.getElementById('theme-chk').onchange = function() {
        document.body.classList.toggle('dark', this.checked);
        appData.theme = this.checked ? 'dark' : 'light';
        saveData();
        
        if (currentWeatherData && currentLoc) {
            const cur = currentWeatherData.current;
            const map = getWeatherMap(cur.weather_code, cur.is_day);
            updateBackground(map, this.checked);
            updateChart(currentWeatherData.hourly); 
        }
    };

    // Navigation Menu
    document.querySelectorAll('.nav-item').forEach(item => {
        item.addEventListener('click', function() {
            // Update Active Tab
            document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
            this.classList.add('active');
            
            // Switch Page
            const targetPage = this.getAttribute('data-page');
            document.querySelectorAll('.page-view').forEach(page => {
                if (page.id === targetPage) {
                    page.classList.remove('hidden');
                    page.classList.add('active');
                } else {
                    page.classList.add('hidden');
                    page.classList.remove('active');
                }
            });
        });
    });

    // Settings Inputs
    document.querySelectorAll('input[name="temp-unit"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            appData.tempUnit = e.target.value;
            saveData();
            if (currentWeatherData && currentLoc) {
                updateUI(currentWeatherData, currentLoc);
                updateChart(currentWeatherData.hourly);
            }
        });
    });

    document.querySelectorAll('input[name="wind-unit"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            appData.windUnit = e.target.value;
            saveData();
            if (currentWeatherData && currentLoc) updateUI(currentWeatherData, currentLoc);
        });
    });

    document.querySelectorAll('input[name="bg-style"]').forEach(radio => {
        radio.addEventListener('change', (e) => {
            appData.bgStyle = e.target.value;
            saveData();
            if (currentWeatherData && currentLoc) {
                const cur = currentWeatherData.current;
                const map = getWeatherMap(cur.weather_code, cur.is_day);
                updateBackground(map, document.body.classList.contains('dark'));
            }
        });
    });
}

function updateMap(loc) {
    const mapFrame = document.getElementById('weather-map');
    if (mapFrame && loc) {
        // Embed Windy.com map for the location
        mapFrame.src = `https://embed.windy.com/embed2.html?lat=${loc.lat}&lon=${loc.lon}&zoom=7&level=surface&overlay=wind&menu=&message=&marker=&calendar=&pressure=&type=map&location=coordinates&detail=&detailLat=${loc.lat}&detailLon=${loc.lon}&metricWind=${appData.windUnit === 'mph' ? 'mph' : 'km%2Fh'}&metricTemp=${appData.tempUnit === 'fahrenheit' ? '%C2%B0F' : '%C2%B0C'}&radarRange=-1`;
    }
}

// LocalStorage Utils
function loadData() {
    const d = localStorage.getItem(STORAGE_KEY);
    return d ? JSON.parse(d) : { recent: [], favs: [], theme: 'light', tempUnit: 'celsius', windUnit: 'kmh', bgStyle: 'image' };
}
function saveData() { localStorage.setItem(STORAGE_KEY, JSON.stringify(appData)); }

function initTheme() {
    if(appData.theme === 'dark') {
        document.body.classList.add('dark');
        document.getElementById('theme-chk').checked = true;
    }
}

function initSettings() {
    // Set radios based on saved preferences
    document.querySelector(`input[name="temp-unit"][value="${appData.tempUnit || 'celsius'}"]`).checked = true;
    document.querySelector(`input[name="wind-unit"][value="${appData.windUnit || 'kmh'}"]`).checked = true;
    document.querySelector(`input[name="bg-style"][value="${appData.bgStyle || 'image'}"]`).checked = true;
}

function addToRecent(loc) {
    appData.recent = appData.recent.filter(r => r.name !== loc.name);
    appData.recent.unshift(loc);
    if(appData.recent.length > 5) appData.recent.pop();
    saveData();
}

function isFav(name) { return appData.favs.some(f => f.name === name); }

function renderLists() {
    const rList = document.getElementById('recent-list');
    const fList = document.getElementById('fav-list');
    
    rList.innerHTML = appData.recent.length ? '' : '<div class="sb-empty">No recent searches</div>';
    appData.recent.forEach(r => {
        const li = document.createElement('li'); li.className = 'sb-item';
        li.innerHTML = `<span>${r.name}</span> <button class="del"><i class="fa-solid fa-xmark"></i></button>`;
        li.querySelector('span').onclick = () => loadWeather(r);
        li.querySelector('.del').onclick = (e) => { e.stopPropagation(); appData.recent = appData.recent.filter(x=>x.name!==r.name); saveData(); renderLists(); };
        rList.appendChild(li);
    });

    fList.innerHTML = appData.favs.length ? '' : '<div class="sb-empty">No favorites saved</div>';
    appData.favs.forEach(f => {
        const li = document.createElement('li'); li.className = 'sb-item';
        li.innerHTML = `<span>${f.name}</span> <button class="del"><i class="fa-solid fa-xmark"></i></button>`;
        li.querySelector('span').onclick = () => loadWeather(f);
        li.querySelector('.del').onclick = (e) => { e.stopPropagation(); appData.favs = appData.favs.filter(x=>x.name!==f.name); saveData(); renderLists(); if(currentLoc?.name === f.name) document.getElementById('fav-btn').classList.remove('fav-on'); };
        fList.appendChild(li);
    });
}

// UI Utils
function showSkeletons() {
    document.querySelectorAll('.skel').forEach(el => el.style.color = 'transparent');
    document.getElementById('main-icon').className = 'fa-solid fa-cloud skel';
}
function removeSkeletons() {
    document.querySelectorAll('.skel').forEach(el => el.style.color = '');
    document.getElementById('main-icon').classList.remove('skel');
}
function showLoading(show) { document.getElementById('loading-overlay').style.display = show ? 'flex' : 'none'; }
function showError(msg) {
    const t = document.getElementById('error-toast');
    t.textContent = msg; t.style.display = 'block';
    setTimeout(() => t.style.display = 'none', 3000);
}

// Helpers
function formatTemp(celsius, includeSymbol = true) {
    let val = celsius;
    let sym = '°';
    if (appData.tempUnit === 'fahrenheit') {
        val = (celsius * 9/5) + 32;
    }
    return `${Math.round(val)}${includeSymbol ? sym : (appData.tempUnit === 'fahrenheit' ? '°F' : '°C')}`;
}

function formatWind(kmh) {
    let val = kmh;
    let unit = 'km/h';
    if (appData.windUnit === 'mph') {
        val = kmh * 0.621371;
        unit = 'mph';
    }
    return `${Math.round(val)} ${unit}`;
}

function formatTime(iso) { return new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit' }); }
function getWindDir(d) {
    const s = ['N','NE','E','SE','S','SW','W','NW'];
    return s[Math.floor(((d + 22.5) % 360) / 45)];
}
function getWeatherMap(code, isDay=1) {
    const maps = {
        0: isDay ? {i:'fa-sun',t:'Clear',b:'bg-sunny'} : {i:'fa-moon',t:'Clear',b:'bg-night'},
        1: isDay ? {i:'fa-cloud-sun',t:'Mostly Clear',b:'bg-sunny'} : {i:'fa-cloud-moon',t:'Mostly Clear',b:'bg-night'},
        2: {i:'fa-cloud',t:'Partly Cloudy',b:'bg-cloudy'},
        3: {i:'fa-cloud',t:'Overcast',b:'bg-cloudy'},
        45: {i:'fa-smog',t:'Fog',b:'bg-cloudy'},
        48: {i:'fa-smog',t:'Freezing Fog',b:'bg-cloudy'},
        51: {i:'fa-cloud-rain',t:'Light Drizzle',b:'bg-rainy'},
        53: {i:'fa-cloud-rain',t:'Drizzle',b:'bg-rainy'},
        55: {i:'fa-cloud-showers-heavy',t:'Heavy Drizzle',b:'bg-rainy'},
        61: {i:'fa-cloud-rain',t:'Light Rain',b:'bg-rainy'},
        63: {i:'fa-cloud-showers-heavy',t:'Rain',b:'bg-rainy'},
        65: {i:'fa-cloud-showers-heavy',t:'Heavy Rain',b:'bg-rainy'},
        71: {i:'fa-snowflake',t:'Light Snow',b:'bg-snowy'},
        73: {i:'fa-snowflake',t:'Snow',b:'bg-snowy'},
        75: {i:'fa-snowflake',t:'Heavy Snow',b:'bg-snowy'},
        77: {i:'fa-snowflake',t:'Snow Grains',b:'bg-snowy'},
        80: {i:'fa-cloud-showers-water',t:'Rain Showers',b:'bg-rainy'},
        81: {i:'fa-cloud-showers-water',t:'Heavy Showers',b:'bg-rainy'},
        82: {i:'fa-cloud-showers-water',t:'Violent Showers',b:'bg-rainy'},
        85: {i:'fa-snowflake',t:'Snow Showers',b:'bg-snowy'},
        86: {i:'fa-snowflake',t:'Heavy Snow Showers',b:'bg-snowy'},
        95: {i:'fa-bolt',t:'Thunderstorm',b:'bg-thunder'},
        96: {i:'fa-bolt',t:'Thunderstorm w/ Hail',b:'bg-thunder'},
        99: {i:'fa-bolt',t:'Severe Thunderstorm',b:'bg-thunder'}
    };
    return maps[code] || {i:'fa-cloud',t:'Unknown',b:'bg-cloudy'};
}
