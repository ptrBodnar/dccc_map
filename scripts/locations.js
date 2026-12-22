const SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1kOzR-QWaQoam2Rs6Ot_6rOHfEBG2q-TZlwGoB4IGJhI/gviz/tq?tqx=out:json';

function coordinates(value) {
  const n = Number(String(value || '').replace(',', '.').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : null
}

function extractLinks(html) {
  return [...String(html || '').matchAll(/href=["'](https?:\/\/[^"']+)["']/gi)].map(match => match[1])
}

/**
 * Читає колонки за позицією, а не за заголовком. У таблиці першою йде широта,
 * але MapLibre приймає [довгота, широта]. ID залежить від номера рядка:
 * після сортування таблиці він може позначати іншу локацію.
 * @returns {Array<{id: string, coords: [number, number], title: string, type: string,
 *   text: string, image: string, links: string[], address: string, status: string, year: string}>}
 */
function parseSheet(raw) {
  const rows = readSheetRows(raw);
  return rows.map((row, rowIndex) => {
    const cell = column => row.c[column]?.v || '',
      lat = coordinates(cell(0)),
      lng = coordinates(cell(1)),
      description = String(cell(4));
    return lat === null || lng === null ? null : {
      id: `point-${rowIndex}`,
      coords: [lng, lat],
      title: String(cell(2)),
      image: String(cell(3)),
      text: description,
      links: extractLinks(description),
      type: String(cell(7)).toLowerCase().trim(),
      address: '',
      status: '',
      year: ''
    }
  }).filter(Boolean)
}

async function loadLocations() {
  const response = await fetch(SHEET_URL);
  return parseSheet(await response.text());
}
