const $ = selector => document.querySelector(selector);
const activeTypes = new Set();
const wideMap = matchMedia('(min-width: 1025px)');

let language = localStorage.getItem('dccc-map-language') || 'uk';
let map;
let points = [];
let mapMarkers = [];
let clusterZoom = -1;
let fullscreen = false;
let preview;

const text = k => COPY[language][k] || k;
const clean = v => String(v || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
const label = type => LABELS[type]?.[language === 'uk' ? 0 : 1] || type || '';
const color = type => TYPE_COLORS[type] || '#253d40';

function setLanguage(next) {
  language = next;
  localStorage.setItem('dccc-map-language', next);
  document.documentElement.lang = next;
  document.querySelectorAll('[data-i18n]').forEach(e => e.innerHTML = text(e.dataset.i18n));
  document.querySelectorAll('[data-i18n-placeholder]').forEach(e => e.placeholder = text(e.dataset
    .i18nPlaceholder));
  document.querySelectorAll('.language-button').forEach(b => {
    const on = b.dataset.language === next;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', on)
  });
  renderFilters()
}

function dataFor(items) {
  return {
    type: 'FeatureCollection',
    features: items.map(point => ({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: point.coords
      },
      properties: {
        id: point.id,
        color: color(point.type),
        cluster: false
      }
    }))
  }
}

function clusteredData(items) {
  if (!map || map.getZoom() >= 14) return dataFor(items);
  const groups = new Map();
  items.forEach(point => {
    const pixel = map.project(point.coords),
      key = `${Math.floor(pixel.x/56)}:${Math.floor(pixel.y/56)}`;
    const group = groups.get(key) || [];
    group.push(point);
    groups.set(key, group)
  });
  return {
    type: 'FeatureCollection',
    features: [...groups.values()].map(group => {
      if (group.length === 1) {
        const point = group[0];
        return {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: point.coords
          },
          properties: {
            id: point.id,
            color: color(point.type),
            cluster: false
          }
        }
      }
      const center = group.reduce((sum, point) => [sum[0] + point.coords[0], sum[1] + point.coords[1]], [
        0, 0
      ]).map(value => value / group.length);
      return {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: center
        },
        properties: {
          cluster: true,
          point_count: group.length
        }
      }
    })
  }
}

function renderFilters() {
  const filterList = $('#filter-list');
  if (!filterList) return;
  filterList.replaceChildren();
  const types = [...new Set(points.map(point => point.type).filter(Boolean))].sort();
  if (!types.length) return;
  const reset = document.createElement('button');
  reset.className = 'filter-reset';
  reset.textContent = text('reset');
  reset.onclick = () => {
    activeTypes.clear();
    renderFilters();
    updatePoints(true)
  };
  filterList.append(reset);
  types.forEach(type => {
    const item = document.createElement('label'),
      input = document.createElement('input'),
      swatch = document.createElement('i'),
      name = document.createElement('span');
    item.className = 'filter-item';
    input.type = 'checkbox';
    input.checked = !activeTypes.size || activeTypes.has(type);
    swatch.className = 'filter-swatch';
    swatch.style.backgroundColor = color(type);
    name.textContent = label(type);
    input.onchange = () => {
      if (!activeTypes.size) types.forEach(t => activeTypes.add(t));
      input.checked ? activeTypes.add(type) : activeTypes.delete(type);
      renderFilters();
      updatePoints(true)
    };
    item.append(input, swatch, name);
    filterList.append(item)
  });
  $('#filter-count').textContent = activeTypes.size || types.length
}

function updatePoints(force = false) {
  if (!map) return;
  const zoom = Math.floor(map.getZoom());
  if (!force && zoom === clusterZoom) return;
  // Групуємо лише видимі локації, щоб лічильники кластерів відповідали фільтру.
  const visible = activeTypes.size ? points.filter(point => activeTypes.has(point.type)) : points;
  renderMarkers(visible)
}

function addMeta(parent, key, value) {
  if (!value) return;
  const row = document.createElement('div'),
    dt = document.createElement('dt'),
    dd = document.createElement('dd');
  dt.textContent = key;
  dd.textContent = value;
  row.append(dt, dd);
  parent.append(row)
}

function addLink(parent, name, url) {
  if (!url || !/^https?:\/\//i.test(url)) return;
  const a = document.createElement('a');
  a.href = url;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = name;
  parent.append(a)
}

function openPanel(point) {
  preview?.remove();
  $('#panel-title').textContent = point.title;
  $('#panel-type').textContent = label(point.type);
  $('#panel-description').textContent = clean(point.text);
  const meta = $('#panel-meta');
  meta.replaceChildren();
  addMeta(meta, text('address'), point.address);
  addMeta(meta, text('status'), point.status);
  addMeta(meta, text('year'), point.year);
  const image = $('#panel-image'),
    wrap = $('#panel-image-wrap');
  if (/^https?:\/\//.test(point.image)) {
    image.src = point.image;
    image.alt = point.title;
    wrap.hidden = false
  } else {
    image.removeAttribute('src');
    wrap.hidden = true
  }
  const links = $('#panel-links');
  links.replaceChildren();
  point.links.forEach((url, index) => addLink(links, index ? `${text('website')} ${index+1}` : text('website'),
    url));
  addLink(links, text('directions'),
    `https://www.google.com/maps/search/?api=1&query=${point.coords[1]},${point.coords[0]}`);
  $('#info-panel').classList.add('active');
  map.flyTo({
    center: point.coords,
    zoom: Math.max(15, map.getZoom()),
    speed: 1.1,
    padding: innerWidth > 800 ? {
      left: 430,
      top: 0,
      right: 0,
      bottom: 0
    } : {
      bottom: 240,
      top: 0,
      left: 0,
      right: 0
    }
  })
}

function renderSearch(value) {
  const results = $('#search-results'),
    query = value.trim().toLowerCase();
  results.replaceChildren();
  if (!query) {
    results.hidden = true;
    return
  }
  const found = points.filter(point => `${point.title} ${point.address} ${clean(point.text)}`.toLowerCase().includes(query))
    .slice(0, 8);
  if (!found.length) {
    const emptyMessage = document.createElement('div');
    emptyMessage.className = 'search-result';
    emptyMessage.textContent = text('noResults');
    results.append(emptyMessage)
  }
  found.forEach(point => {
    const button = document.createElement('button'),
      strong = document.createElement('strong'),
      small = document.createElement('span');
    button.className = 'search-result';
    strong.textContent = point.title;
    small.textContent = label(point.type);
    button.append(strong, small);
    button.onclick = () => {
      openPanel(point);
      results.hidden = true;
      $('#search-input').value = '';
      $('#search-clear').hidden = true
    };
    results.append(button)
  });
  results.hidden = false
}

function openLocationPreview(point) {
  preview?.remove();
  $('#info-panel').classList.remove('active');
  if (!wideMap.matches) setFiltersOpen(false);
  const card = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = point.title;
  const more = document.createElement('button');
  more.dataset.i18n = 'details';
  more.textContent = text('details');
  more.onclick = () => {
    openPanel(point);
    $('#panel-close').focus();
  };
  card.className = 'location-preview';
  card.append(title, more);
  preview = new maplibregl.Popup({
      offset: 14,
      maxWidth: '210px'
    })
    .setLngLat(point.coords).setDOMContent(card).addTo(map);
  more.focus();
}

function renderMarkers(items = points) {
  preview?.remove();
  clusterZoom = Math.floor(map.getZoom());
  mapMarkers.forEach(marker => marker.remove());
  mapMarkers = [];
  clusteredData(items).features.forEach(feature => {
    const cluster = feature.properties.cluster;
    const element = document.createElement('button');
    element.type = 'button';
    element.setAttribute('aria-label', cluster ? `${feature.properties.point_count} локацій` :
      'Відкрити локацію');
    if (cluster) {
      element.className = 'cluster-marker';
      element.textContent = feature.properties.point_count;
      element.onclick = event => {
        event.stopPropagation();
        map.easeTo({
          center: feature.geometry.coordinates,
          zoom: Math.min(map.getZoom() + 2, 14)
        });
      };
    } else {
      const point = points.find(item => item.id === feature.properties.id);
      element.className = 'star-marker';
      element.setAttribute('aria-label', point.title);
      const tip = document.createElement('span');
      tip.className = 'marker-tip';
      tip.textContent = point.title;
      element.append(tip);
      element.onclick = event => {
        event.stopPropagation();
        openLocationPreview(point);
      };
    }
    mapMarkers.push(new maplibregl.Marker({
      element,
      anchor: 'center'
    }).setLngLat(feature.geometry.coordinates).addTo(map));
  });
}

function initialise() {
  map = new maplibregl.Map({
    container: 'map',
    style: './styles/minimal-light.json',
    center: [35.0572, 48.4648],
    zoom: 13
  });
  map.addControl(new maplibregl.NavigationControl(), 'bottom-right');
  map.on('load', async () => {
    map.addSource('dnipro-boundary', {
      type: 'geojson',
      data: './data/dnipro-boundary.geojson'
    });
    map.addLayer({
      id: 'boundary',
      type: 'line',
      source: 'dnipro-boundary',
      paint: {
        'line-color': '#66716d',
        'line-width': 2,
        'line-opacity': .7
      }
    });
    try {
      points = await loadLocations();
      // Довідник завантажується паралельно; чекаємо на назви й кольори до першого показу.
      await window.typeDirectoryReady;
      renderMarkers();
      map.on('moveend', () => updatePoints());
      renderFilters();
    } catch (e) {
      console.error(e)
    } finally {
      $('#map-loading').classList.add('is-hidden')
    }
  });
}

function fullscreenMap(force) {
  fullscreen = typeof force === 'boolean' ? force : !fullscreen;
  $('#map-shell').classList.toggle('is-fullscreen', fullscreen);
  document.body.classList.toggle('no-scroll', fullscreen);
  $('#map-expand span:last-child').textContent = fullscreen ? (language === 'uk' ? 'Закрити' : 'Close') :
    text('mapFullscreen');
  setTimeout(() => map.resize(), 50)
}

function setFiltersOpen(open) {
  $('#filter-list').hidden = !open;
  $('#filter-toggle').setAttribute('aria-expanded', String(open));
}

function bindUIEvents() {
  wideMap.addEventListener('change', event => setFiltersOpen(event.matches));
  document.querySelectorAll('.language-button').forEach(b => b.onclick = () => setLanguage(b.dataset.language));
  $('.menu-toggle').onclick = () => {
    const open = $('#site-nav').classList.toggle('open');
    $('.menu-toggle').setAttribute('aria-expanded', open)
  };
  document.querySelectorAll('.site-nav a').forEach(link => {
    link.onclick = () => $('#site-nav').classList.remove('open');
  });
  $('#filter-toggle').onclick = () => setFiltersOpen($('#filter-list').hidden);
  $('#search-input').oninput = e => {
    const has = !!e.target.value;
    $('#search-clear').hidden = !has;
    renderSearch(e.target.value)
  };
  $('#search-clear').onclick = () => {
    $('#search-input').value = '';
    $('#search-clear').hidden = true;
    $('#search-results').hidden = true
  };
  $('#panel-close').onclick = () => $('#info-panel').classList.remove('active');
  $('#map-expand').onclick = () => fullscreenMap();
  document.addEventListener('click', e => {
    if (!e.target.closest('.search-wrap')) $('#search-results').hidden = true;
    if (!e.target.closest('#map-filter') && !wideMap.matches) setFiltersOpen(false)
  });
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      if (fullscreen) fullscreenMap(false);
      else $('#info-panel').classList.remove('active')
    }
  });
}

setFiltersOpen(wideMap.matches);
setLanguage(language);
bindUIEvents();
initialise();
